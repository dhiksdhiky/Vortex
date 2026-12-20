(() => {
  "use strict";

  function toNumberLocale(raw) {
    const cleaned = String(raw || "").trim().replace(/\s+/g, "");
    if (!cleaned) return NaN;
    // Handle Indonesian dot thousand separator vs decimal comma (e.g. "15.500", "1,5", "1.250,50")
    if (cleaned.includes(",") && cleaned.includes(".")) {
      return parseFloat(cleaned.replace(/\./g, "").replace(",", "."));
    }
    if (cleaned.includes(",")) {
      return parseFloat(cleaned.replace(",", "."));
    }
    // Single or multiple dots: treat as thousand separator when followed by 3 digits
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      return parseFloat(cleaned.replace(/\./g, ""));
    }
    return parseFloat(cleaned);
  }

  function parseSingleRupiahToken(token) {
    const m = String(token || "")
      .toLowerCase()
      .replace(/rp\.?/g, "")
      .trim()
      .match(/(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta)?/);
    if (!m) return null;
    const base = toNumberLocale(m[1]);
    if (!Number.isFinite(base) || base <= 0) return null;
    const suffix = m[2] || "";
    if (suffix === "jt" || suffix === "juta") return Math.round(base * 1_000_000);
    if (suffix === "rb" || suffix === "ribu" || suffix === "k") return Math.round(base * 1_000);
    return Math.round(base);
  }

  function parseRupiah(text) {
    const raw = String(text || "").trim();
    if (!raw) return { minPrice: null, maxPrice: null, isRange: false };

    const rangeParts = raw.split(/\s*(?:-|to|s\/d|~)\s*/i).filter(Boolean);
    const values = [];
    for (const part of rangeParts) {
      const val = parseSingleRupiahToken(part);
      if (val !== null && val > 0) values.push(val);
    }
    if (values.length === 0) {
      const matches = raw.match(/rp\.?\s*\d+(?:[.,]\d+)*(?:\s*(?:rb|ribu|k|jt|juta))?/gi) || [];
      for (const tok of matches) {
        const val = parseSingleRupiahToken(tok);
        if (val !== null && val > 0) values.push(val);
      }
    }
    if (values.length === 0) return { minPrice: null, maxPrice: null, isRange: false };

    const minPrice = Math.min(...values);
    const maxPrice = Math.max(...values);
    return {
      minPrice,
      maxPrice,
      isRange: maxPrice > minPrice,
    };
  }

  function parseSoldCount(text) {
    const raw = String(text || "").toLowerCase().trim();
    if (!raw) return 0;
    const m = raw.match(/(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)?\+?\s*(?:terjual|sold)?/);
    if (!m) return 0;
    const base = toNumberLocale(m[1]);
    if (!Number.isFinite(base) || base < 0) return 0;
    const suffix = m[2] || "";
    if (suffix === "jt" || suffix === "juta") return Math.round(base * 1_000_000);
    if (suffix === "rb" || suffix === "ribu" || suffix === "k") return Math.round(base * 1_000);
    return Math.round(base);
  }

  function parseRating(text) {
    const raw = String(text || "").trim().replace(",", ".");
    if (!raw) return 0;
    const m = raw.match(/([0-5](?:\.\d+)?)/);
    if (!m) return 0;
    const val = parseFloat(m[1]);
    if (!Number.isFinite(val) || val < 0 || val > 5) return 0;
    return Math.round(val * 100) / 100;
  }

  function normalizeUnitMeasure(amount, rawUnit) {
    const u = String(rawUnit || "").toLowerCase().replace(/\./g, "");
    if (!Number.isFinite(amount) || amount <= 0) return null;

    if (u === "kg" || u === "kilo" || u === "kilogram") {
      return { baseType: "weight", baseAmount: amount * 1000, normalizedUnit: "100g", factor: 100 };
    }
    if (u === "ons") {
      return { baseType: "weight", baseAmount: amount * 100, normalizedUnit: "100g", factor: 100 };
    }
    if (u === "g" || u === "gr" || u === "gram" || u === "grm") {
      return { baseType: "weight", baseAmount: amount, normalizedUnit: "100g", factor: 100 };
    }
    if (u === "l" || u === "lt" || u === "ltr" || u === "liter" || u === "litre") {
      return { baseType: "volume", baseAmount: amount * 1000, normalizedUnit: "100ml", factor: 100 };
    }
    if (u === "ml" || u === "cc") {
      return { baseType: "volume", baseAmount: amount, normalizedUnit: "100ml", factor: 100 };
    }
    if (
      [
        "pcs",
        "pc",
        "butir",
        "biji",
        "pack",
        "pak",
        "sachet",
        "sct",
        "botol",
        "btl",
        "kaleng",
        "lembar",
        "lbr",
        "roll",
        "kapsul",
        "tablet",
        "strip",
        "bungkus",
        "bks",
        "kotak",
        "box",
        "pasang",
        "set",
      ].includes(u)
    ) {
      return { baseType: "count", baseAmount: amount, normalizedUnit: "pcs", factor: 1 };
    }
    return null;
  }

  function detectAmbiguousText(text) {
    const s = String(text || "").toLowerCase();
    if (!s) return true;
    // Slash multi-size patterns like "250g/500g/1kg" or "500ml / 1l"
    const unitMentions =
      s.match(/\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|grm|g|ons|ml|cc|l|lt|ltr|liter|pcs|butir|pack|sachet)\b/gi) || [];
    const hasSlashSizes =
      /\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|ml|l|liter|pcs|butir)\s*[\/|]\s*\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|ml|l|liter|pcs|butir)/i.test(
        s
      );
    const hasRangeSizes =
      /\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|ml|l|liter|pcs)\s*(?:-|s\/d|~)\s*\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|ml|l|liter|pcs)/i.test(
        s
      );
    const hasVarianCue = /\b(?:pilih\s*ukuran|multi\s*varian|berbagai\s*ukuran|all\s*size\s*varian|varian\s*berat)\b/i.test(
      s
    );
    if (hasSlashSizes || hasRangeSizes || hasVarianCue) return true;
    if (unitMentions.length >= 2) {
      // Distinguish "2x500g" multipack from "500g 1kg" ambiguous listing
      const isMultipack = /\b\d+\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|ml|l|liter|pcs)/i.test(s);
      if (!isMultipack) {
        const distinct = new Set(unitMentions.map((x) => x.replace(/\s+/g, "").toLowerCase()));
        if (distinct.size >= 2) return true;
      }
    }
    return false;
  }

  function parseUnitSpec(title, extraText = "") {
    const combined = `${String(title || "")} ${String(extraText || "")}`.trim();
    const isAmbiguous = detectAmbiguousText(String(title || ""));

    const UNIT_RE_SRC =
      "(kg|kilo|kilogram|ons|gram|grm|gr|g|liter|litre|ltr|lt|l|ml|cc|pcs|pc|butir|biji|pack|pak|sachet|sct|botol|btl|kaleng|lembar|lbr|roll|kapsul|tablet|strip|bungkus|bks|kotak|box|pasang|set)";

    // 1. Multipack: e.g. "2x500g", "3 x 250 ml", "10x50gr"
    const multiRe = new RegExp(`\\b(\\d{1,3})\\s*[x×]\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT_RE_SRC}\\b`, "i");
    const mMulti = combined.match(multiRe);
    if (mMulti) {
      const count = parseInt(mMulti[1], 10);
      const each = toNumberLocale(mMulti[2]);
      const norm = normalizeUnitMeasure(count * each, mMulti[3]);
      if (norm && count > 0) {
        return {
          ...norm,
          rawMatch: mMulti[0].trim(),
          packCount: count,
          eachAmount: each,
          isAmbiguous,
        };
      }
    }

    // 2. "isi 10 pcs" / "isi 30 butir"
    const isiRe = new RegExp(`\\bisi\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT_RE_SRC}?\\b`, "i");
    const mIsi = combined.match(isiRe);
    if (mIsi) {
      const qty = toNumberLocale(mIsi[1]);
      const unitToken = mIsi[2] || "pcs";
      const norm = normalizeUnitMeasure(qty, unitToken);
      if (norm) {
        return {
          ...norm,
          rawMatch: mIsi[0].trim(),
          packCount: qty,
          eachAmount: 1,
          isAmbiguous,
        };
      }
    }

    // 3. Single weight/volume first (prefer weight/volume over generic "1 pack")
    const measureRe =
      /\b(\d+(?:[.,]\d+)?)\s*(kg|kilo|kilogram|ons|gram|grm|gr|g|liter|litre|ltr|lt|l|ml|cc)\b/i;
    const mMeasure = combined.match(measureRe);
    if (mMeasure) {
      const amount = toNumberLocale(mMeasure[1]);
      const norm = normalizeUnitMeasure(amount, mMeasure[2]);
      if (norm) {
        return {
          ...norm,
          rawMatch: mMeasure[0].trim(),
          packCount: 1,
          eachAmount: amount,
          isAmbiguous,
        };
      }
    }

    // 4. Single count unit
    const countRe =
      /\b(\d+(?:[.,]\d+)?)\s*(pcs|pc|butir|biji|pack|pak|sachet|sct|botol|btl|kaleng|lembar|lbr|roll|kapsul|tablet|strip|bungkus|bks|kotak|box|pasang|set)\b/i;
    const mCount = combined.match(countRe);
    if (mCount) {
      const amount = toNumberLocale(mCount[1]);
      const norm = normalizeUnitMeasure(amount, mCount[2]);
      if (norm) {
        return {
          ...norm,
          rawMatch: mCount[0].trim(),
          packCount: 1,
          eachAmount: amount,
          isAmbiguous,
        };
      }
    }

    return {
      baseType: null,
      baseAmount: null,
      normalizedUnit: null,
      factor: null,
      rawMatch: "",
      packCount: null,
      eachAmount: null,
      isAmbiguous: true,
    };
  }

  function computeUnitPrice(price, unitSpec) {
    const p = Number(price);
    if (!Number.isFinite(p) || p <= 0 || !unitSpec || !unitSpec.baseAmount || !unitSpec.factor) {
      return { normalizedUnit: null, pricePerUnit: null };
    }
    const perUnit = Math.round((p / unitSpec.baseAmount) * unitSpec.factor);
    return {
      normalizedUnit: unitSpec.normalizedUnit,
      pricePerUnit: Number.isFinite(perUnit) && perUnit > 0 ? perUnit : null,
    };
  }

  function inferSimpleCategory(title, searchQuery) {
    const t = String(title || "").toLowerCase();
    const q = String(searchQuery || "").toLowerCase();
    if (q.includes("putih telur")) {
      if (/(masker|peel\s*off|skincare|serum|pemisah|separator|saringan|whisk|alat|cetakan|kocokan)/.test(t)) {
        return { isRelevant: false, categoryTag: "non_relevan" };
      }
      if (/(bubuk|powder|kering|tepung|albumin)/.test(t)) {
        return { isRelevant: true, categoryTag: "bubuk" };
      }
      if (/(cair|liquid|pasteurisasi|pasteurized|beku|frozen|botol|pack|kg|ml|liter)/.test(t)) {
        return { isRelevant: true, categoryTag: "cair_pasteurisasi" };
      }
    }
    return { isRelevant: true, categoryTag: "umum" };
  }

  function computeShopBonus(badgeText) {
    const b = String(badgeText || "").toLowerCase();
    if (b.includes("mall") || b.includes("official")) return 10;
    if (b.includes("power") || b.includes("star+")) return 6;
    if (b.includes("star")) return 3;
    return 0;
  }

  function computeOfflineQuickRank(items, opts = {}) {
    const skipAds = opts.skipAds !== false;
    const minRating = Number.isFinite(Number(opts.minRating)) ? Number(opts.minRating) : 0;
    const searchQuery = String(opts.searchQuery || "");

    const processed = [];
    for (const raw of Array.isArray(items) ? items : []) {
      if (skipAds && raw.isAd) continue;
      const ratingVal = Number.isFinite(Number(raw.rating)) ? Number(raw.rating) : parseRating(raw.ratingText);
      if (minRating > 0 && ratingVal > 0 && ratingVal < minRating) continue;

      const priceInfo =
        Number.isFinite(Number(raw.price)) && Number(raw.price) > 0
          ? { minPrice: Number(raw.price), maxPrice: Number(raw.maxPrice || raw.price), isRange: Boolean(raw.isRange) }
          : parseRupiah(raw.priceText);
      const unitSpec = raw.unitSpec || parseUnitSpec(raw.title);
      const unitPrice = computeUnitPrice(priceInfo.minPrice, unitSpec);
      const soldCount =
        Number.isFinite(Number(raw.soldCount)) && Number(raw.soldCount) > 0
          ? Number(raw.soldCount)
          : parseSoldCount(raw.soldText);
      const rel = inferSimpleCategory(raw.title, searchQuery);
      const needsDeepInspect = Boolean(
        priceInfo.isRange || unitSpec.isAmbiguous || !unitSpec.normalizedUnit
      );

      processed.push({
        ...raw,
        price: priceInfo.minPrice,
        maxPrice: priceInfo.maxPrice,
        isRange: priceInfo.isRange,
        rating: ratingVal,
        soldCount,
        unitSpec,
        normalizedUnit: unitPrice.normalizedUnit || "",
        estimatedPricePerUnit: unitPrice.pricePerUnit,
        isRelevant: rel.isRelevant,
        categoryTag: rel.categoryTag,
        needsDeepInspect,
      });
    }

    // Score unit price relative to same normalizedUnit peer group
    const peersByUnit = new Map();
    for (const item of processed) {
      if (!item.isRelevant || !item.normalizedUnit || !item.estimatedPricePerUnit) continue;
      if (!peersByUnit.has(item.normalizedUnit)) peersByUnit.set(item.normalizedUnit, []);
      peersByUnit.get(item.normalizedUnit).push(item.estimatedPricePerUnit);
    }

    for (const item of processed) {
      if (!item.isRelevant) {
        item.worthItScore = 0;
        item.shortReason = "Kemungkinan produk tidak relevan (filter lokal offline).";
        continue;
      }
      let priceScore = 25;
      if (item.normalizedUnit && item.estimatedPricePerUnit) {
        const list = peersByUnit.get(item.normalizedUnit) || [];
        const minU = Math.min(...list);
        const maxU = Math.max(...list);
        if (maxU > minU) {
          priceScore = Math.round(50 * (1 - (item.estimatedPricePerUnit - minU) / (maxU - minU)));
        } else {
          priceScore = 40;
        }
      }
      const ratingScore = item.rating > 0 ? Math.round((item.rating / 5) * 20) : 10;
      const soldScore = item.soldCount > 0 ? Math.min(20, Math.round(Math.log10(item.soldCount + 1) * 6)) : 0;
      const badgeScore = computeShopBonus(item.shopBadge);
      const rawScore = priceScore + ratingScore + soldScore + badgeScore;
      item.worthItScore = Math.max(1, Math.min(100, rawScore));

      const parts = [];
      if (item.estimatedPricePerUnit && item.normalizedUnit) {
        parts.push(`${formatRupiah(item.estimatedPricePerUnit)}/${item.normalizedUnit}`);
      } else {
        parts.push("satuan belum jelas");
      }
      if (item.rating > 0) parts.push(`rating ${item.rating}`);
      if (item.soldCount > 0) parts.push(`terjual ${item.soldCount}`);
      item.shortReason = item.needsDeepInspect
        ? `Offline: ${parts.join(", ")}. Perlu cek varian.`
        : `Offline: ${parts.join(", ")}.`;
    }

    processed.sort((a, b) => {
      if (a.isRelevant !== b.isRelevant) return a.isRelevant ? -1 : 1;
      if (b.worthItScore !== a.worthItScore) return b.worthItScore - a.worthItScore;
      return (a.estimatedPricePerUnit || Infinity) - (b.estimatedPricePerUnit || Infinity);
    });

    let rank = 1;
    for (const item of processed) {
      if (item.isRelevant) {
        item.rank = rank;
        rank += 1;
      } else {
        item.rank = null;
      }
    }

    return processed;
  }

  function computeOfflineDeepRank(pdpList, quickItems) {
    const quickMap = new Map();
    for (const q of Array.isArray(quickItems) ? quickItems : []) {
      quickMap.set(q.id, q);
    }

    const enriched = [];
    for (const pdp of Array.isArray(pdpList) ? pdpList : []) {
      const base = quickMap.get(pdp.id) || {};
      const variants = Array.isArray(pdp.variants) ? pdp.variants : [];
      const inStockVariants = variants.filter((v) => v.inStock !== false && Number(v.price) > 0);
      const shippingCost = Number.isFinite(Number(pdp.shippingCost)) ? Number(pdp.shippingCost) : null;

      let bestVariant = null;
      for (const v of inStockVariants) {
        let spec = parseUnitSpec(v.name || "");
        if (!spec.normalizedUnit) {
          spec = parseUnitSpec(pdp.title || base.title || "", pdp.description || "");
        }
        const landed = Number(v.price) + (shippingCost || 0);
        const uPrice = computeUnitPrice(landed, spec);
        const cand = {
          name: v.name || "Standar",
          price: Number(v.price),
          shippingCost,
          landedCost: landed,
          normalizedUnit: uPrice.normalizedUnit || base.normalizedUnit || "",
          landedPricePerUnit: uPrice.pricePerUnit,
        };
        if (!bestVariant) {
          bestVariant = cand;
        } else if (
          cand.landedPricePerUnit &&
          bestVariant.landedPricePerUnit &&
          cand.landedPricePerUnit < bestVariant.landedPricePerUnit
        ) {
          bestVariant = cand;
        } else if (!bestVariant.landedPricePerUnit && cand.landedCost < bestVariant.landedCost) {
          bestVariant = cand;
        }
      }

      if (!bestVariant) {
        const fallbackPrice = Number(pdp.price) || Number(base.price) || 0;
        const spec = parseUnitSpec(pdp.title || base.title || "", pdp.description || "");
        const landed = fallbackPrice + (shippingCost || 0);
        const uPrice = computeUnitPrice(landed, spec);
        bestVariant = {
          name: "Varian Utama",
          price: fallbackPrice,
          shippingCost,
          landedCost: landed,
          normalizedUnit: uPrice.normalizedUnit || base.normalizedUnit || "",
          landedPricePerUnit: uPrice.pricePerUnit,
        };
      }

      const criticalReviews = (Array.isArray(pdp.reviews) ? pdp.reviews : []).filter(
        (r) => Number(r.stars) > 0 && Number(r.stars) <= 3
      );
      const redFlags = [];
      for (const r of criticalReviews.slice(0, 3)) {
        if (r.text) redFlags.push(`[${r.stars}*] ${String(r.text).slice(0, 90)}`);
      }

      enriched.push({
        ...base,
        ...pdp,
        id: pdp.id,
        bestVariantName: bestVariant.name,
        bestVariantPrice: bestVariant.price,
        estimatedShipping: bestVariant.shippingCost,
        landedCost: bestVariant.landedCost,
        normalizedUnit: bestVariant.normalizedUnit,
        landedPricePerUnit: bestVariant.landedPricePerUnit,
        pros: [
          pdp.shopBadge ? `Toko ${pdp.shopBadge}` : "",
          shippingCost === 0 ? "Gratis Ongkir" : "",
        ].filter(Boolean),
        redFlags,
      });
    }

    const peers = new Map();
    for (const e of enriched) {
      if (e.normalizedUnit && e.landedPricePerUnit) {
        if (!peers.has(e.normalizedUnit)) peers.set(e.normalizedUnit, []);
        peers.get(e.normalizedUnit).push(e.landedPricePerUnit);
      }
    }

    for (const e of enriched) {
      let score = 50;
      if (e.normalizedUnit && e.landedPricePerUnit) {
        const list = peers.get(e.normalizedUnit) || [];
        const minU = Math.min(...list);
        const maxU = Math.max(...list);
        score =
          maxU > minU
            ? Math.round(40 + 45 * (1 - (e.landedPricePerUnit - minU) / (maxU - minU)))
            : 75;
      }
      score += computeShopBonus(e.shopBadge) / 2;
      score -= Math.min(15, (e.redFlags?.length || 0) * 5);
      e.finalScore = Math.max(1, Math.min(100, Math.round(score)));
      e.worthItScore = e.finalScore;
    }

    enriched.sort((a, b) => b.finalScore - a.finalScore);
    enriched.forEach((item, idx) => {
      item.finalRank = idx + 1;
      item.rank = idx + 1;
    });

    const top = enriched[0];
    const executiveRecommendation = top
      ? `Mode offline (tanpa API key): ${top.title} varian "${top.bestVariantName}" (${formatRupiah(
          top.landedCost
        )} termasuk ongkir terdeteksi) jadi pilihan paling hemat.`
      : "Tidak ada data PDP yang cukup untuk diranking.";

    return {
      items: enriched,
      executiveRecommendation,
    };
  }

  function formatRupiah(num) {
    const n = Number(num);
    if (!Number.isFinite(n) || n <= 0) return "-";
    return `Rp ${Math.round(n).toLocaleString("id-ID")}`;
  }

  function csvCell(val) {
    const s = String(val == null ? "" : val).replace(/\r?\n/g, " ");
    if (/[",\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function formatCsvReport(state) {
    const items = Array.isArray(state && state.results) ? state.results : [];
    const header = [
      "Rank",
      "Score",
      "Relevant",
      "Title",
      "Category",
      "BestVariant",
      "Price",
      "Shipping",
      "LandedCost",
      "Unit",
      "PricePerUnit",
      "Rating",
      "Sold",
      "ShopBadge",
      "Location",
      "NeedsDeep",
      "Reason",
      "Pros",
      "RedFlags",
      "URL",
    ];
    const rows = [header.join(",")];
    for (const it of items) {
      rows.push(
        [
          it.finalRank || it.rank || "",
          it.finalScore || it.worthItScore || 0,
          it.isRelevant === false ? "No" : "Yes",
          it.title || "",
          it.categoryTag || "",
          it.bestVariantName || "",
          it.bestVariantPrice || it.price || "",
          it.estimatedShipping == null ? "" : it.estimatedShipping,
          it.landedCost || "",
          it.normalizedUnit || "",
          it.landedPricePerUnit || it.estimatedPricePerUnit || "",
          it.rating || "",
          it.soldCount || "",
          it.shopBadge || "",
          it.location || "",
          it.needsDeepInspect ? "Yes" : "No",
          it.shortReason || "",
          Array.isArray(it.pros) ? it.pros.join("; ") : "",
          Array.isArray(it.redFlags) ? it.redFlags.join("; ") : "",
          it.url || "",
        ]
          .map(csvCell)
          .join(",")
      );
    }
    return `\uFEFF${rows.join("\n")}`;
  }

  function formatMarkdownReport(state) {
    const items = Array.isArray(state && state.results) ? state.results : [];
    const lines = [];
    lines.push(`# Vortex Value Analyzer Report`);
    lines.push(`- Query: ${state?.searchQuery || "-"}`);
    lines.push(`- Marketplace: ${state?.marketplace || "-"}`);
    lines.push(`- Mode: ${state?.lastMode || "quick"} (${state?.usedModel || "offline"})`);
    if (state?.customPrompt) lines.push(`- Kriteria: ${state.customPrompt}`);
    if (state?.executiveRecommendation) {
      lines.push(``);
      lines.push(`> **Rekomendasi:** ${state.executiveRecommendation}`);
    }
    lines.push(``);
    lines.push(`| # | Skor | Produk | Varian Terbaik | Harga | Ongkir | Per Unit | Catatan |`);
    lines.push(`|---:|---:|---|---|---:|---:|---:|---|`);
    for (const it of items) {
      if (it.isRelevant === false) continue;
      const r = it.finalRank || it.rank || "-";
      const s = it.finalScore || it.worthItScore || 0;
      const unitStr =
        it.landedPricePerUnit || it.estimatedPricePerUnit
          ? `${formatRupiah(it.landedPricePerUnit || it.estimatedPricePerUnit)}/${it.normalizedUnit || "u"}`
          : "-";
      const shipStr =
        it.estimatedShipping == null
          ? "-"
          : it.estimatedShipping === 0
          ? "Gratis"
          : formatRupiah(it.estimatedShipping);
      const priceStr = formatRupiah(it.bestVariantPrice || it.price);
      const titleLink = it.url ? `[${String(it.title || "").replace(/\|/g, "/")}](${it.url})` : String(it.title || "");
      const note = String(it.shortReason || (it.redFlags || []).join("; ") || "-").replace(/\|/g, "/");
      lines.push(`| ${r} | ${s} | ${titleLink} | ${it.bestVariantName || "-"} | ${priceStr} | ${shipStr} | ${unitStr} | ${note} |`);
    }
    return lines.join("\n");
  }

  const api = {
    parseRupiah,
    parseSoldCount,
    parseRating,
    parseUnitSpec,
    computeUnitPrice,
    computeOfflineQuickRank,
    computeOfflineDeepRank,
    formatRupiah,
    formatCsvReport,
    formatMarkdownReport,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.__vortexPriceParser = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
