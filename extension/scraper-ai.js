(() => {
  "use strict";

  const NOISE_ROW_RE = /^(produk serupa|find similar|iklan|ad|sponsored|memuat|loading|\.\.\.)$/i;

  function cleanStr(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  }

  function parseLooseNumber(val) {
    if (typeof val === "number" && Number.isFinite(val)) return val;
    const raw = cleanStr(val);
    if (!raw) return null;

    const lower = raw.toLowerCase();
    // Handle Indonesian suffixes: 1,5rb / 2rb+ / 1,2jt / 3k / 1.5m
    const suffixMatch = lower.match(/(-?\d+(?:[.,]\d+)?)\s*(rb|ribu|jt|juta|k|m)\b/);
    if (suffixMatch) {
      let num = parseFloat(suffixMatch[1].replace(",", "."));
      if (Number.isNaN(num)) return null;
      const unit = suffixMatch[2];
      if (unit === "rb" || unit === "ribu" || unit === "k") num *= 1000;
      else if (unit === "jt" || unit === "juta" || unit === "m") num *= 1_000_000;
      return Math.round(num * 100) / 100;
    }

    // Handle Rupiah / thousand-separated integers like "Rp 1.655.000" or "Rp45.000"
    let stripped = lower.replace(/rp\.?\s*/gi, "").replace(/[^\d.,\-]/g, "").trim();
    if (!stripped || !/\d/.test(stripped)) return null;

    // Multiple dots as thousand separators: 1.655.000
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(stripped)) {
      stripped = stripped.replace(/\./g, "").replace(",", ".");
    } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(stripped)) {
      stripped = stripped.replace(/,/g, "");
    } else if (/^-?\d+,\d{1,2}$/.test(stripped)) {
      stripped = stripped.replace(",", ".");
    } else if (/^-?\d+\.\d{3}$/.test(stripped) && /rp/i.test(raw)) {
      stripped = stripped.replace(/\./g, "");
    } else {
      stripped = stripped.replace(/,/g, "");
    }

    const parsed = parseFloat(stripped);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // ==================== 1. AI Smart Next-Page Fallback ====================

  const NEXT_BTN_SCHEMA = {
    type: "OBJECT",
    properties: {
      index: { type: "NUMBER" },
      reason: { type: "STRING" },
    },
    required: ["index", "reason"],
  };

  function buildNextButtonPrompt(candidates, pageUrl = "") {
    const lines = (Array.isArray(candidates) ? candidates : []).slice(0, 18).map((c) => {
      const esc = (s) => cleanStr(s).replace(/\|/g, " ").slice(0, 48);
      return `${c.idx}|${esc(c.tag)}|${esc(c.text)}|${esc(c.aria || c.title)}|${esc(c.cls)}`;
    });
    return [
      `Pilih SATU tombol pagination "Next Page / Halaman Berikutnya / Load More" dari daftar kandidat elemen halaman web.`,
      `URL: ${pageUrl || "-"}`,
      `Jika tidak ada tombol Next yang aktif/valid, balas index = -1.`,
      `Jangan pilih tombol Prev/Sebelumnya/angka halaman saat ini.`,
      ``,
      `Kandidat (idx|tag|text|aria_or_title|class):`,
      ...lines,
    ].join("\n");
  }

  // ==================== 2. AI Rapihin (Clean & Normalize) ====================

  const CLEAN_PLAN_SCHEMA = {
    type: "OBJECT",
    properties: {
      headers: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
      dropCols: {
        type: "ARRAY",
        items: { type: "NUMBER" },
      },
      colTypes: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
      summary: { type: "STRING" },
    },
    required: ["headers", "dropCols", "colTypes", "summary"],
  };

  function buildCleanPlanPrompt(dataset, pageTitle = "") {
    const headers = Array.isArray(dataset && dataset.headers) ? dataset.headers : [];
    const sampleRows = (Array.isArray(dataset && dataset.rows) ? dataset.rows : []).slice(0, 6);
    return [
      `Kamu adalah asisten pembersih tabel hasil scrape web.`,
      `Judul halaman: ${pageTitle || "-"}`,
      `Jumlah kolom WAJIB persis ${headers.length}.`,
      `Header saat ini: ${JSON.stringify(headers)}`,
      `Sample ${sampleRows.length} baris:`,
      JSON.stringify(sampleRows),
      ``,
      `Tugas:`,
      `1. "headers": nama kolom singkat, rapi, deskriptif (maks 2-3 kata, panjang array = ${headers.length}).`,
      `2. "dropCols": indeks 0-based kolom yang duplikat, kosong, atau noise (misal tombol "Produk Serupa"). Kosongkan [] jika semua kolom berguna.`,
      `3. "colTypes": tipe normalisasi tiap kolom (panjang array = ${headers.length}), pilih salah satu: "text", "currency", "number", "rating", "url", "image".`,
      `4. "summary": 1 kalimat singkat perubahan yang disarankan (bahasa Indonesia).`,
    ].join("\n");
  }

  function applyCleanPlanLocally(dataset, plan) {
    if (!dataset || !Array.isArray(dataset.headers) || !Array.isArray(dataset.rows)) {
      return { dataset, droppedColsCount: 0, normalizedColsCount: 0 };
    }
    const origCount = dataset.headers.length;
    const rawHeaders = Array.isArray(plan && plan.headers) ? plan.headers : [];
    const rawTypes = Array.isArray(plan && plan.colTypes) ? plan.colTypes : [];
    const dropSet = new Set(
      (Array.isArray(plan && plan.dropCols) ? plan.dropCols : [])
        .map((n) => parseInt(n, 10))
        .filter((n) => !Number.isNaN(n) && n >= 0 && n < origCount)
    );

    const keepIdx = [];
    for (let i = 0; i < origCount; i += 1) {
      if (!dropSet.has(i)) keepIdx.push(i);
    }
    // Always preserve at least 1 column
    if (keepIdx.length === 0) {
      keepIdx.push(0);
    }

    const nextHeaders = keepIdx.map((i) => {
      const h = cleanStr(rawHeaders[i]);
      return (h || dataset.headers[i] || `Col ${i + 1}`).slice(0, 36);
    });

    let normalizedColsCount = 0;
    const colTypes = keepIdx.map((i) => {
      const t = String(rawTypes[i] || "text").trim().toLowerCase();
      if (t === "currency" || t === "number" || t === "rating") normalizedColsCount += 1;
      return t;
    });

    const seen = new Set();
    const nextRows = [];
    for (const row of dataset.rows) {
      const outRow = keepIdx.map((srcIdx, outPos) => {
        const raw = row && row[srcIdx] != null ? String(row[srcIdx]) : "";
        const type = colTypes[outPos];
        if (type === "url" || type === "image") {
          return raw.trim();
        }
        const cleaned = cleanStr(raw);
        if (type === "currency" || type === "number") {
          const num = parseLooseNumber(cleaned);
          if (num !== null) return String(Math.round(num * 100) / 100);
          return cleaned;
        }
        if (type === "rating") {
          const num = parseLooseNumber(cleaned);
          if (num !== null && num >= 0 && num <= 5) return num.toFixed(1);
          return cleaned;
        }
        return cleaned;
      });
      const key = JSON.stringify(outRow);
      if (!seen.has(key)) {
        seen.add(key);
        nextRows.push(outRow);
      }
    }

    const baseLabel = String(dataset.label || "Dataset").replace(/\s*\(\d+ baris.*\)$/i, "");
    return {
      dataset: {
        ...dataset,
        headers: nextHeaders,
        enabledCols: nextHeaders.map(() => true),
        rows: nextRows,
        label: `${baseLabel} (${nextRows.length} baris x ${nextHeaders.length} kolom)`,
      },
      droppedColsCount: origCount - keepIdx.length,
      normalizedColsCount,
    };
  }

  // ==================== 3. AI Validasi Isi ====================

  const VALIDATE_SCHEMA = {
    type: "OBJECT",
    properties: {
      qualityScore: { type: "NUMBER" },
      summary: { type: "STRING" },
      issues: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
      invalidRowIndices: {
        type: "ARRAY",
        items: { type: "NUMBER" },
      },
    },
    required: ["qualityScore", "summary", "issues", "invalidRowIndices"],
  };

  function scanLocalAnomalies(dataset) {
    const headers = Array.isArray(dataset && dataset.headers) ? dataset.headers : [];
    const rows = Array.isArray(dataset && dataset.rows) ? dataset.rows : [];
    const invalidIndices = [];
    const issueNotes = [];
    const sampleFlagged = [];

    const priceCol = headers.findIndex((h) => /(harga|price|biaya|cost|rp)/i.test(String(h)));
    const ratingCol = headers.findIndex((h) => /(rating|bintang|star)/i.test(String(h)));
    const linkCol = headers.findIndex((h) => /(link|url|href)/i.test(String(h)));

    let noiseCount = 0;
    let dupHeaderCount = 0;
    let badPriceCount = 0;
    let badRatingCount = 0;
    let badLinkCount = 0;

    rows.forEach((row, idx) => {
      const cells = headers.map((_, c) => cleanStr(row && row[c]));
      let rowBadReason = "";

      const nonUrlText = cells.filter((_, c) => c !== linkCol && !/^https?:\/\//i.test(cells[c]));
      const allEmptyOrNoise =
        nonUrlText.length > 0 && nonUrlText.every((t) => !t || NOISE_ROW_RE.test(t));
      if (allEmptyOrNoise) {
        noiseCount += 1;
        rowBadReason = "baris kosong/noise";
      }

      if (!rowBadReason && headers.length >= 2) {
        const matchesHeader = cells.every(
          (val, c) => val.toLowerCase() === cleanStr(headers[c]).toLowerCase()
        );
        if (matchesHeader) {
          dupHeaderCount += 1;
          rowBadReason = "duplikat header";
        }
      }

      if (!rowBadReason && priceCol >= 0 && cells[priceCol]) {
        const p = parseLooseNumber(cells[priceCol]);
        if (p !== null && p <= 0) {
          badPriceCount += 1;
          rowBadReason = "harga 0/negatif";
        }
      }

      if (!rowBadReason && ratingCol >= 0 && cells[ratingCol]) {
        const r = parseLooseNumber(cells[ratingCol]);
        if (r !== null && (r < 0 || r > 5)) {
          badRatingCount += 1;
          rowBadReason = "rating tidak wajar";
        }
      }

      if (!rowBadReason && linkCol >= 0 && cells[linkCol]) {
        if (!/^(https?:\/\/|\/)/i.test(cells[linkCol]) || /^javascript:/i.test(cells[linkCol])) {
          badLinkCount += 1;
          rowBadReason = "URL rusak";
        }
      }

      if (rowBadReason) {
        invalidIndices.push(idx);
        if (sampleFlagged.length < 10) {
          sampleFlagged.push({ index: idx, reason: rowBadReason, row: cells.slice(0, 6) });
        }
      }
    });

    if (noiseCount > 0) issueNotes.push(`${noiseCount} baris kosong/noise`);
    if (dupHeaderCount > 0) issueNotes.push(`${dupHeaderCount} baris duplikat header`);
    if (badPriceCount > 0) issueNotes.push(`${badPriceCount} baris harga <= 0`);
    if (badRatingCount > 0) issueNotes.push(`${badRatingCount} baris rating di luar 0-5`);
    if (badLinkCount > 0) issueNotes.push(`${badLinkCount} baris URL tidak valid`);

    return { invalidIndices, issueNotes, sampleFlagged };
  }

  function buildValidatePrompt(dataset, localScan) {
    const headers = Array.isArray(dataset && dataset.headers) ? dataset.headers : [];
    const rows = Array.isArray(dataset && dataset.rows) ? dataset.rows : [];
    const flaggedSet = new Set(
      (localScan && Array.isArray(localScan.invalidIndices) ? localScan.invalidIndices : []).slice(0, 8)
    );
    const sampleItems = [];
    for (const idx of flaggedSet) {
      if (rows[idx]) sampleItems.push({ index: idx, row: rows[idx].slice(0, 7) });
    }
    for (let i = 0; i < rows.length && sampleItems.length < 15; i += 1) {
      if (!flaggedSet.has(i)) sampleItems.push({ index: i, row: rows[i].slice(0, 7) });
    }

    return [
      `Kamu adalah auditor kualitas data hasil scrape web.`,
      `Total baris: ${rows.length}`,
      `Headers: ${JSON.stringify(headers)}`,
      `Temuan lokal otomatis: ${JSON.stringify((localScan && localScan.issueNotes) || [])}`,
      `Indeks invalid terdeteksi lokal: ${JSON.stringify((localScan && localScan.invalidIndices) || [])}`,
      `Sampel baris (0-based index):`,
      JSON.stringify(sampleItems),
      ``,
      `Tugas:`,
      `1. Beri qualityScore 0-100.`,
      `2. Tulis summary 1 kalimat singkat bahasa Indonesia.`,
      `3. Tulis issues (maks 4 poin singkat masalah nyata).`,
      `4. Kembalikan invalidRowIndices (gabungkan temuan lokal yg valid + baris sampel yang jelas sampah/nyasar/promo).`,
    ].join("\n");
  }

  function dropInvalidRowsLocally(dataset, invalidIndices) {
    if (!dataset || !Array.isArray(dataset.rows)) {
      return { dataset, removedCount: 0 };
    }
    const badSet = new Set(
      (Array.isArray(invalidIndices) ? invalidIndices : [])
        .map((n) => parseInt(n, 10))
        .filter((n) => !Number.isNaN(n) && n >= 0 && n < dataset.rows.length)
    );
    if (badSet.size === 0) return { dataset, removedCount: 0 };
    const nextRows = dataset.rows.filter((_, idx) => !badSet.has(idx));
    const baseLabel = String(dataset.label || "Dataset").replace(/\s*\(\d+ baris.*\)$/i, "");
    const colCount = Array.isArray(dataset.headers) ? dataset.headers.length : 0;
    return {
      dataset: {
        ...dataset,
        rows: nextRows,
        label: `${baseLabel} (${nextRows.length} baris x ${colCount} kolom)`,
      },
      removedCount: badSet.size,
    };
  }

  // ==================== 4. Natural Language Filter & Sort ====================

  const FILTER_SORT_SCHEMA = {
    type: "OBJECT",
    properties: {
      filters: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            colIndex: { type: "NUMBER" },
            op: { type: "STRING" },
            value: { type: "STRING" },
            values: {
              type: "ARRAY",
              items: { type: "STRING" },
            },
          },
          required: ["colIndex", "op"],
        },
      },
      sort: {
        type: "OBJECT",
        properties: {
          colIndex: { type: "NUMBER" },
          dir: { type: "STRING" },
        },
      },
      summary: { type: "STRING" },
    },
    required: ["filters", "summary"],
  };

  function buildFilterSortPrompt(headers, sampleRows, query) {
    return [
      `Ubah permintaan filter/sort bahasa natural user menjadi aturan JSON.`,
      `Headers (gunakan indeks 0-based): ${JSON.stringify(headers)}`,
      `Sample 3 baris: ${JSON.stringify((Array.isArray(sampleRows) ? sampleRows : []).slice(0, 3))}`,
      `Permintaan user: "${cleanStr(query)}"`,
      ``,
      `Operator yang didukung untuk "op":`,
      `- "contains", "not_contains", "eq" (string di "value")`,
      `- "in_any" (array string di "values", contoh: ["bandung", "jakarta"])`,
      `- "lt", "lte", "gt", "gte" (angka di "value", misal "75000" atau "4.8")`,
      `Untuk "sort" (opsional): { "colIndex": <int>, "dir": "asc" | "desc" }`,
      `Tulis "summary" 1 kalimat singkat menjelaskan aturan yang diterapkan.`,
    ].join("\n");
  }

  function applyFilterSortLocally(rows, spec) {
    const src = Array.isArray(rows) ? rows : [];
    const filters = Array.isArray(spec && spec.filters) ? spec.filters : [];

    let out = src.filter((row) => {
      for (const f of filters) {
        if (!f || typeof f.colIndex !== "number") continue;
        const cellRaw = row && row[f.colIndex] != null ? String(row[f.colIndex]) : "";
        const cellLower = cellRaw.toLowerCase();
        const op = String(f.op || "").toLowerCase();
        const targetStr = String(f.value != null ? f.value : "").toLowerCase();

        if (op === "contains") {
          if (!cellLower.includes(targetStr)) return false;
        } else if (op === "not_contains") {
          if (cellLower.includes(targetStr)) return false;
        } else if (op === "eq") {
          const cn = parseLooseNumber(cellRaw);
          const tn = parseLooseNumber(f.value);
          if (cn !== null && tn !== null) {
            if (cn !== tn) return false;
          } else if (cellLower.trim() !== targetStr.trim()) {
            return false;
          }
        } else if (op === "in_any") {
          const vals = Array.isArray(f.values)
            ? f.values.map((x) => String(x || "").toLowerCase()).filter(Boolean)
            : targetStr
                .split(/[,|]+/)
                .map((x) => x.trim())
                .filter(Boolean);
          if (vals.length > 0 && !vals.some((v) => cellLower.includes(v))) return false;
        } else if (op === "lt" || op === "lte" || op === "gt" || op === "gte") {
          const cn = parseLooseNumber(cellRaw);
          const tn = parseLooseNumber(f.value);
          if (cn === null || tn === null) return false;
          if (op === "lt" && !(cn < tn)) return false;
          if (op === "lte" && !(cn <= tn)) return false;
          if (op === "gt" && !(cn > tn)) return false;
          if (op === "gte" && !(cn >= tn)) return false;
        }
      }
      return true;
    });

    if (spec && spec.sort && typeof spec.sort.colIndex === "number" && spec.sort.colIndex >= 0) {
      const sCol = spec.sort.colIndex;
      const mult = String(spec.sort.dir || "asc").toLowerCase() === "desc" ? -1 : 1;
      out = [...out].sort((a, b) => {
        const av = a && a[sCol] != null ? String(a[sCol]) : "";
        const bv = b && b[sCol] != null ? String(b[sCol]) : "";
        const an = parseLooseNumber(av);
        const bn = parseLooseNumber(bv);
        if (an !== null && bn !== null) return (an - bn) * mult;
        if (an !== null) return -1;
        if (bn !== null) return 1;
        return av.localeCompare(bv, "id") * mult;
      });
    }

    return out;
  }

  // ==================== 5. AI Insight (Stats + Markdown Summary) ====================

  function computeLocalDatasetStats(dataset) {
    const headers = Array.isArray(dataset && dataset.headers) ? dataset.headers : [];
    const rows = Array.isArray(dataset && dataset.rows) ? dataset.rows : [];
    const columns = [];

    headers.forEach((h, idx) => {
      const name = String(h || `Col ${idx + 1}`);
      if (/(link|url|image|img|foto|gambar)/i.test(name)) return;

      const vals = rows.map((r) => cleanStr(r && r[idx])).filter(Boolean);
      if (vals.length === 0) return;

      const nums = vals
        .map((v) => parseLooseNumber(v))
        .filter((n) => n !== null)
        .sort((a, b) => a - b);

      if (nums.length >= Math.max(2, Math.floor(vals.length * 0.4))) {
        const sum = nums.reduce((a, b) => a + b, 0);
        const mid = Math.floor(nums.length / 2);
        const median =
          nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];
        columns.push({
          name,
          type: "numeric",
          count: nums.length,
          min: nums[0],
          max: nums[nums.length - 1],
          avg: Math.round((sum / nums.length) * 100) / 100,
          median: Math.round(median * 100) / 100,
        });
      } else {
        const freq = new Map();
        for (const v of vals) {
          const shortV = v.slice(0, 40);
          freq.set(shortV, (freq.get(shortV) || 0) + 1);
        }
        const top = Array.from(freq.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([value, count]) => ({ value, count }));
        columns.push({
          name,
          type: "categorical",
          uniqueCount: freq.size,
          top,
        });
      }
    });

    return { totalRows: rows.length, columns };
  }

  function buildInsightPrompt(dataset, stats, pageTitle = "") {
    const sampleRows = (Array.isArray(dataset && dataset.rows) ? dataset.rows : []).slice(0, 5);
    return [
      `Buatkan insight singkat (3-5 bullet Markdown rapi, bahasa Indonesia) dari dataset hasil scrape halaman web.`,
      `Judul halaman: ${pageTitle || "-"}`,
      `Fokus pada: rentang/median angka (harga/rating/terjual), pola dominan (lokasi/kategori/brand), dan catatan penting/anomali bila ada.`,
      `Statistik lokal: ${JSON.stringify(stats)}`,
      `Headers: ${JSON.stringify((dataset && dataset.headers) || [])}`,
      `Sample 5 baris: ${JSON.stringify(sampleRows)}`,
    ].join("\n");
  }

  const api = {
    parseLooseNumber,
    NEXT_BTN_SCHEMA,
    buildNextButtonPrompt,
    CLEAN_PLAN_SCHEMA,
    buildCleanPlanPrompt,
    applyCleanPlanLocally,
    VALIDATE_SCHEMA,
    scanLocalAnomalies,
    buildValidatePrompt,
    dropInvalidRowsLocally,
    FILTER_SORT_SCHEMA,
    buildFilterSortPrompt,
    applyFilterSortLocally,
    computeLocalDatasetStats,
    buildInsightPrompt,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.__vortexScraperAi = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
