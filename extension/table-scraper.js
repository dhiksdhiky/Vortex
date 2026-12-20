(() => {
  "use strict";

  const PICKER_OVERLAY_ID = "vortex-scraper-picker-overlay";
  const NEXT_PICKER_OVERLAY_ID = "vortex-scraper-next-picker-overlay";
  const HL_ROOT_ID = "vortex-scraper-hl-root";
  const domRegistry = new Map();

  function cleanText(s) {
    return String(s || "").replace(/\s+/g, " ").trim();
  }

  function isIgnoredNoiseAncestor(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.id === HL_ROOT_ID || el.id === PICKER_OVERLAY_ID || el.id === NEXT_PICKER_OVERLAY_ID) return true;
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "NAV" || tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") return true;
    return false;
  }

  function isElementVisible(el) {
    if (!el || typeof window === "undefined" || !window.getComputedStyle) return true;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    } catch (_) {}
    return true;
  }

  // ==================== HTML <table> Extractor (colspan + rowspan) ====================

  function expandTableMatrix(tableEl) {
    const trNodes = Array.from(tableEl.querySelectorAll ? tableEl.querySelectorAll("tr") : []);
    if (trNodes.length === 0) return null;

    const grid = [];
    const spanMap = new Map(); // "r:c" -> text

    let maxCols = 0;
    for (let r = 0; r < trNodes.length; r += 1) {
      const tr = trNodes[r];
      const cellNodes = Array.from(tr.children || []).filter((c) => {
        const t = String(c.tagName || "").toUpperCase();
        return t === "TH" || t === "TD";
      });
      if (cellNodes.length === 0) continue;

      const rowVals = [];
      let c = 0;
      const fillSpansAtCursor = () => {
        while (spanMap.has(`${r}:${c}`)) {
          rowVals[c] = spanMap.get(`${r}:${c}`);
          c += 1;
        }
      };

      for (const cell of cellNodes) {
        fillSpansAtCursor();
        const text = cleanText(cell.textContent || "");
        const colspan = Math.max(1, parseInt(cell.getAttribute ? cell.getAttribute("colspan") : "1", 10) || 1);
        const rowspan = Math.max(1, parseInt(cell.getAttribute ? cell.getAttribute("rowspan") : "1", 10) || 1);

        for (let dc = 0; dc < colspan; dc += 1) {
          rowVals[c + dc] = text;
          for (let dr = 1; dr < rowspan; dr += 1) {
            spanMap.set(`${r + dr}:${c + dc}`, text);
          }
        }
        c += colspan;
      }
      fillSpansAtCursor();

      if (rowVals.length > maxCols) maxCols = rowVals.length;
      grid.push({
        values: rowVals,
        isHeaderTag:
          (tr.parentElement && String(tr.parentElement.tagName || "").toUpperCase() === "THEAD") ||
          cellNodes.every((cn) => String(cn.tagName || "").toUpperCase() === "TH"),
      });
    }

    if (grid.length === 0 || maxCols === 0) return null;

    const normalizedRows = grid.map((row) => {
      const out = [];
      for (let i = 0; i < maxCols; i += 1) {
        out.push(row.values[i] != null ? String(row.values[i]) : "");
      }
      return { values: out, isHeaderTag: row.isHeaderTag };
    });

    let headers = [];
    let dataRows = [];
    if (normalizedRows[0].isHeaderTag && normalizedRows.length >= 2) {
      headers = normalizedRows[0].values.map((h, i) => cleanText(h) || `Col ${i + 1}`);
      dataRows = normalizedRows.slice(1).map((r) => r.values);
    } else if (normalizedRows.length >= 2) {
      // Heuristic: if row 0 is short non-numeric labels, treat as header
      const looksHeader = normalizedRows[0].values.every(
        (v) => v.length <= 42 && !/^\s*rp\s*\d/i.test(v)
      );
      if (looksHeader) {
        headers = normalizedRows[0].values.map((h, i) => cleanText(h) || `Col ${i + 1}`);
        dataRows = normalizedRows.slice(1).map((r) => r.values);
      } else {
        headers = Array.from({ length: maxCols }, (_, i) => `Col ${i + 1}`);
        dataRows = normalizedRows.map((r) => r.values);
      }
    } else {
      headers = Array.from({ length: maxCols }, (_, i) => `Col ${i + 1}`);
      dataRows = normalizedRows.map((r) => r.values);
    }

    // Filter completely blank rows
    const nonEmptyRows = dataRows.filter((r) => r.some((cell) => cleanText(cell) !== ""));
    if (nonEmptyRows.length === 0) return null;

    return { headers, rows: nonEmptyRows };
  }

  function extractHtmlTables(root = document) {
    const tables = root && root.querySelectorAll ? Array.from(root.querySelectorAll("table")) : [];
    const results = [];
    let tIdx = 0;

    for (const table of tables) {
      if (!isElementVisible(table)) continue;
      if (table.closest && table.closest(".md-view")) continue;
      const expanded = expandTableMatrix(table);
      if (!expanded || expanded.rows.length === 0) continue;

      const enabledCols = expanded.headers.map(() => true);
      tIdx += 1;
      const tblId = `tbl_${tIdx}`;
      domRegistry.set(tblId, { items: [table], label: `Tabel #${tIdx}` });
      results.push({
        id: tblId,
        sourceType: "table",
        label: `Tabel #${tIdx} (${expanded.rows.length} baris x ${expanded.headers.length} kolom)`,
        headers: expanded.headers,
        enabledCols,
        rows: expanded.rows,
        signature: `table_${expanded.headers.join("|").slice(0, 60)}`,
      });
    }
    return results;
  }

  // ==================== Sibling Cluster Detection (Cards / Lists) ====================

  function buildChildSignature(el) {
    if (!el || el.nodeType !== 1) return "";
    const tag = String(el.tagName || "").toUpperCase();
    const directChildren = Array.from(el.children || [])
      .slice(0, 8)
      .map((c) => String(c.tagName || "").toUpperCase());
    return `${tag}(${directChildren.join(",")})`;
  }

  const OVERLAY_NOISE_TEXT_RE = /^(produk serupa|find similar|lihat lainnya|see more)$/i;
  const BADGE_NOISE_RE = /^(produk serupa|find similar|ad|iklan|star\+?|mall|mall\s*\|\s*ori|ori|promo xtra|komisi xtra|garansi harga terbaik|cod|gratis ongkir|cashback xtra|harga termurah|pilihan lokal|termurah)$/i;

  function pickBestProductLink(cardEl) {
    if (!cardEl) return "";
    let links = [];
    if (cardEl.tagName === "A" && cardEl.getAttribute && cardEl.getAttribute("href")) {
      links.push(cardEl);
    }
    if (typeof cardEl.querySelectorAll === "function") {
      links = links.concat(Array.from(cardEl.querySelectorAll("a[href]")));
    } else if (typeof cardEl.querySelector === "function") {
      const a = cardEl.querySelector("a[href]");
      if (a) links.push(a);
    }
    let fallback = "";
    for (const a of links) {
      const raw = (a.getAttribute && a.getAttribute("href")) || a.href || "";
      if (!raw) continue;
      if (!fallback) fallback = raw;
      if (!/find_similar_products|javascript:/i.test(raw)) {
        fallback = raw;
        break;
      }
    }
    if (fallback && typeof window !== "undefined" && window.location && window.location.href) {
      try {
        fallback = new URL(fallback, window.location.href).href;
      } catch (_) {}
    }
    return fallback;
  }

  function pickBestProductImage(cardEl) {
    if (!cardEl) return "";
    let imgs = [];
    if (typeof cardEl.querySelectorAll === "function") {
      imgs = Array.from(cardEl.querySelectorAll("img[src]"));
    } else if (typeof cardEl.querySelector === "function") {
      const imgEl = cardEl.querySelector("img[src]");
      if (imgEl) imgs.push(imgEl);
    }
    let fallback = "";
    for (const imgEl of imgs) {
      const src = (imgEl.getAttribute && imgEl.getAttribute("src")) || imgEl.src || "";
      if (!src || /^data:image\/svg/i.test(src)) continue;
      if (!fallback) fallback = src;
      const alt = String((imgEl.getAttribute && imgEl.getAttribute("alt")) || "").toLowerCase();
      if (!/(badge|label|flag|overlay|icon|promo)/i.test(alt) && !/(badge|label|flag)/i.test(src)) {
        return src;
      }
    }
    return fallback;
  }

  function walkLeafTexts(cardEl, maxDepth = 18) {
    const fields = [];
    const seenTexts = new Set();
    const walker = (node, depth) => {
      if (!node || depth > maxDepth) return;
      if (node.nodeType === 3) {
        const t = cleanText(node.nodeValue || "");
        if (t && t.length <= 240 && !seenTexts.has(t)) {
          seenTexts.add(t);
          fields.push(t);
        }
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = String(node.tagName || "").toUpperCase();
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG" || tag === "NOSCRIPT") return;
      const children = node.childNodes ? Array.from(node.childNodes) : [];
      if (children.length === 0) {
        const t = cleanText(node.textContent || "");
        if (t && t.length <= 240 && !seenTexts.has(t)) {
          seenTexts.add(t);
          fields.push(t);
        }
        return;
      }
      for (const ch of children) {
        walker(ch, depth + 1);
      }
    };
    walker(cardEl, 0);
    return fields;
  }

  function extractFieldsFromCard(cardEl) {
    const rawFields = walkLeafTexts(cardEl, 18);
    const cleanedFields = rawFields.filter((t) => !OVERLAY_NOISE_TEXT_RE.test(t));
    const fields = cleanedFields.length > 0 ? cleanedFields : rawFields;
    const link = pickBestProductLink(cardEl);
    const img = pickBestProductImage(cardEl);
    return { texts: fields.slice(0, 10), link, img };
  }

  // ==================== Structured Marketplace Product Extractor ====================

  function extractMarketplaceProducts(root = document) {
    if (!root || typeof root.querySelectorAll !== "function") return [];

    const selectorGroups = [
      { name: "Shopee", selector: 'li.shopee-search-item-result__item, [data-sqe="item"]' },
      { name: "Tokopedia", selector: '[data-testid="master-product-card"]' },
    ];

    let cards = [];
    for (const grp of selectorGroups) {
      try {
        const found = Array.from(root.querySelectorAll(grp.selector)).filter((el) =>
          isElementVisible(el)
        );
        if (found.length >= 3) {
          cards = found;
          break;
        }
      } catch (_) {}
    }
    if (cards.length < 3) return [];

    const locationRe = /^(kab\.|kota\s|jakarta|bandung|surabaya|tangerang|bekasi|depok|bogor|medan|semarang|yogyakarta|jogja|malang|sidoarjo|serang|bali|denpasar|makassar|palembang|pekanbaru|batam|solo|surakarta|jember|gresik|karawang|cikarang|luar negeri|cirebon|pontianak|banjarmasin|samarinda|lampung|padang|manado)/i;

    const rawRows = [];
    for (const card of cards) {
      const texts = walkLeafTexts(card, 18).filter((t) => !BADGE_NOISE_RE.test(t));
      let price = "";
      let rating = "";
      let sold = "";
      let location = "";
      let title = "";

      const titleCandidates = [];
      for (const t of texts) {
        if (!price && /^rp\s?[\d.,]+/i.test(t)) {
          price = t;
          continue;
        }
        if (!rating && /^[1-5][.,]\d$/.test(t)) {
          rating = t.replace(",", ".");
          continue;
        }
        if (!sold && /(terjual|sold)/i.test(t)) {
          sold = t;
          continue;
        }
        if (/^-?\d+%$/.test(t) || /^\d+\s*-\s*\d+\s*hari$/i.test(t) || /^estimasi/i.test(t)) {
          continue;
        }
        if (!location && t.length <= 36 && locationRe.test(t)) {
          location = t;
          continue;
        }
        if (t.length >= 10 && !/^rp\s?[\d.,]+/i.test(t) && !/(hari|jam)\b/i.test(t)) {
          titleCandidates.push(t);
        }
      }

      if (titleCandidates.length > 0) {
        titleCandidates.sort((a, b) => b.length - a.length);
        title = titleCandidates[0];
      }
      if (!location) {
        for (let i = texts.length - 1; i >= 0; i -= 1) {
          const t = texts[i];
          if (
            t !== title &&
            t !== price &&
            t !== rating &&
            t !== sold &&
            t.length >= 3 &&
            t.length <= 28 &&
            !/(rp|%|hari|jam|\d{4,}|terjual|sold|promo|komisi|star|mall|gratis|cod)/i.test(t)
          ) {
            location = t;
            break;
          }
        }
      }

      const link = pickBestProductLink(card);
      const img = pickBestProductImage(card);
      if (title || price || link) {
        rawRows.push([title, price, rating, sold, location, link, img]);
      }
    }

    if (rawRows.length < 3) return [];

    const allHeaders = ["Judul", "Harga", "Rating", "Terjual", "Lokasi", "Link", "Image"];
    const keepIdx = [];
    for (let c = 0; c < allHeaders.length; c += 1) {
      if (rawRows.some((r) => cleanText(r[c]) !== "")) keepIdx.push(c);
    }
    if (keepIdx.length === 0) return [];

    const headers = keepIdx.map((idx) => allHeaders[idx]);
    const rows = rawRows.map((r) => keepIdx.map((idx) => r[idx]));
    domRegistry.set("mkt_1", { items: cards, label: "Produk Halaman" });
    return [
      {
        id: "mkt_1",
        sourceType: "marketplace",
        label: `Produk Halaman (${rows.length} baris x ${headers.length} kolom)`,
        headers,
        enabledCols: headers.map(() => true),
        rows,
        signature: "marketplace_products",
      },
    ];
  }

  function buildDatasetFromClusterNodes(nodes, id, labelPrefix, signature) {
    const extracted = nodes.map((n) => extractFieldsFromCard(n));
    const maxTextCols = Math.max(0, ...extracted.map((e) => e.texts.length));
    const hasLink = extracted.some((e) => Boolean(e.link));
    const hasImg = extracted.some((e) => Boolean(e.img));

    const headers = [];
    for (let i = 0; i < maxTextCols; i += 1) {
      headers.push(`Col ${i + 1}`);
    }
    if (hasLink) headers.push("Link");
    if (hasImg) headers.push("Image");

    if (headers.length === 0) return null;

    const rawRows = extracted.map((e) => {
      const row = [];
      for (let i = 0; i < maxTextCols; i += 1) {
        row.push(e.texts[i] || "");
      }
      if (hasLink) row.push(e.link || "");
      if (hasImg) row.push(e.img || "");
      return row;
    });

    // Prune completely empty columns
    const keepIdx = [];
    for (let c = 0; c < headers.length; c += 1) {
      if (rawRows.some((r) => cleanText(r[c]) !== "")) keepIdx.push(c);
    }
    if (keepIdx.length === 0) return null;

    const finalHeaders = keepIdx.map((idx) => headers[idx]);
    const finalRows = rawRows
      .map((r) => keepIdx.map((idx) => r[idx]))
      .filter((r) => r.some((val) => cleanText(val) !== ""));

    if (finalRows.length < 2) return null;

    return {
      id,
      sourceType: "list",
      label: `${labelPrefix} (${finalRows.length} baris x ${finalHeaders.length} kolom)`,
      headers: finalHeaders,
      enabledCols: finalHeaders.map(() => true),
      rows: finalRows,
      signature: signature || `list_${finalHeaders.length}`,
    };
  }

  function detectSiblingClusters(root = document, minSiblings = 3) {
    const parents = root && root.querySelectorAll ? Array.from(root.querySelectorAll("*")) : [];
    const candidates = [];

    for (const parent of parents) {
      if (isIgnoredNoiseAncestor(parent)) continue;
      if (parent.closest && isIgnoredNoiseAncestor(parent.closest("nav"))) continue;
      const children = Array.from(parent.children || []).filter((c) => c.nodeType === 1);
      if (children.length < minSiblings) continue;

      const bySig = new Map();
      for (const ch of children) {
        const tag = String(ch.tagName || "").toUpperCase();
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "BR" || tag === "HR" || tag === "OPTION") continue;
        const sig = buildChildSignature(ch);
        if (!bySig.has(sig)) bySig.set(sig, []);
        bySig.get(sig).push(ch);
      }

      for (const [sig, nodes] of bySig.entries()) {
        if (nodes.length < minSiblings) continue;
        const avgLen =
          nodes.reduce((sum, n) => sum + cleanText(n.textContent || "").length, 0) / nodes.length;
        if (avgLen < 8 || avgLen > 1200) continue;
        candidates.push({
          parent,
          sig,
          nodes,
          score: nodes.length * Math.min(220, avgLen),
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    const results = [];
    const usedParents = new Set();
    let idx = 0;

    for (const cand of candidates) {
      // Skip duplicate/nested candidate sharing exact same parent or too similar
      if (usedParents.has(cand.parent)) continue;
      usedParents.add(cand.parent);
      idx += 1;
      const ds = buildDatasetFromClusterNodes(
        cand.nodes,
        `lst_${idx}`,
        `List #${idx}`,
        `cluster_${cand.sig}`
      );
      if (!ds) continue;
      domRegistry.set(ds.id, { items: cand.nodes, label: `List #${idx}` });
      results.push(ds);
      if (results.length >= 6) break;
    }

    return results;
  }

  function detectAllDatasets(root = document) {
    domRegistry.clear();
    const mkt = extractMarketplaceProducts(root);
    const tables = extractHtmlTables(root);
    const lists = detectSiblingClusters(root, 3);
    const datasets = [...mkt, ...tables, ...lists];
    return {
      ok: true,
      pageUrl: (typeof window !== "undefined" && window.location && window.location.href) || "",
      pageTitle: (root && root.title) || "",
      datasets,
    };
  }

  // ==================== In-Page Green Dataset Highlight Overlay ====================

  function clearDatasetHighlight() {
    if (typeof document === "undefined" || typeof document.getElementById !== "function") return false;
    const old = document.getElementById(HL_ROOT_ID);
    if (old && typeof old.remove === "function") old.remove();
    return true;
  }

  function highlightDatasetById(datasetId, displayTitle = "") {
    clearDatasetHighlight();
    if (
      typeof document === "undefined" ||
      !document.body ||
      typeof document.createElement !== "function"
    ) {
      return { ok: false, reason: "no_dom" };
    }
    const entry = domRegistry.get(datasetId);
    if (!entry || !Array.isArray(entry.items) || entry.items.length === 0) {
      return { ok: false, reason: "not_in_registry" };
    }

    const scrollX = typeof window !== "undefined" ? Number(window.scrollX) || 0 : 0;
    const scrollY = typeof window !== "undefined" ? Number(window.scrollY) || 0 : 0;

    const rects = [];
    const maxDraw = 80;
    for (let i = 0; i < entry.items.length && rects.length < maxDraw; i += 1) {
      const el = entry.items[i];
      if (!el || typeof el.getBoundingClientRect !== "function") continue;
      const r = el.getBoundingClientRect();
      if (!r || (r.width <= 0 && r.height <= 0)) continue;
      rects.push({
        left: r.left + scrollX,
        top: r.top + scrollY,
        right: r.right + scrollX,
        bottom: r.bottom + scrollY,
        width: r.width,
        height: r.height,
      });
    }
    if (rects.length === 0) return { ok: false, reason: "no_visible_rects" };

    let minL = Infinity;
    let minT = Infinity;
    let maxR = -Infinity;
    let maxB = -Infinity;
    for (const r of rects) {
      if (r.left < minL) minL = r.left;
      if (r.top < minT) minT = r.top;
      if (r.right > maxR) maxR = r.right;
      if (r.bottom > maxB) maxB = r.bottom;
    }

    const root = document.createElement("div");
    root.id = HL_ROOT_ID;
    root.style.cssText =
      "position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;z-index:2147483640;";

    // Individual green item frames
    for (const r of rects) {
      const itemBox = document.createElement("div");
      itemBox.style.cssText = [
        "position:absolute",
        `left:${Math.round(r.left)}px`,
        `top:${Math.round(r.top)}px`,
        `width:${Math.round(r.width)}px`,
        `height:${Math.round(r.height)}px`,
        "border:1.5px solid rgba(34,197,94,0.72)",
        "background:rgba(34,197,94,0.05)",
        "border-radius:4px",
        "box-sizing:border-box",
        "pointer-events:none",
      ].join(";");
      root.appendChild(itemBox);
    }

    // Outer green bounding frame
    const outer = document.createElement("div");
    const pad = 2;
    outer.style.cssText = [
      "position:absolute",
      `left:${Math.round(Math.max(0, minL - pad))}px`,
      `top:${Math.round(Math.max(0, minT - pad))}px`,
      `width:${Math.round(maxR - minL + pad * 2)}px`,
      `height:${Math.round(maxB - minT + pad * 2)}px`,
      "border:2.5px solid #22c55e",
      "border-radius:6px",
      "box-sizing:border-box",
      "pointer-events:none",
    ].join(";");
    root.appendChild(outer);

    // Floating green badge pill
    const pill = document.createElement("div");
    const titleStr = String(displayTitle || entry.label || "Dataset").replace(/\s*\(\d+ baris.*\)$/i, "");
    pill.textContent = `${titleStr} \u00b7 ${entry.items.length} items`;
    pill.style.cssText = [
      "position:absolute",
      `left:${Math.round(Math.max(4, minL - pad))}px`,
      `top:${Math.round(Math.max(4, minT - 28))}px`,
      "background:rgba(22,163,74,0.95)",
      "color:#ffffff",
      "padding:3px 10px",
      "border-radius:6px",
      "font-size:12px",
      "font-weight:700",
      "font-family:system-ui,-apple-system,sans-serif",
      "box-shadow:0 3px 10px rgba(0,0,0,0.35)",
      "white-space:nowrap",
      "pointer-events:none",
    ].join(";");
    root.appendChild(pill);

    document.body.appendChild(root);
    return { ok: true, count: entry.items.length, drawn: rects.length };
  }

  // ==================== Auto-Scroll & Row Merge/Deduplication ====================

  async function progressiveAutoScroll(steps = 4, stepDelayMs = 340) {
    if (
      typeof document === "undefined" ||
      !document.documentElement ||
      typeof window === "undefined" ||
      typeof window.scrollTo !== "function"
    ) {
      return { ok: true, scrolledHeight: 0 };
    }
    const count = Math.max(1, Math.min(8, parseInt(steps, 10) || 4));
    const delay = Math.max(100, Math.min(1000, parseInt(stepDelayMs, 10) || 340));
    let lastH = 0;
    for (let i = 1; i <= count; i += 1) {
      const h = document.documentElement.scrollHeight || 1600;
      lastH = h;
      const targetY = i === count ? h : Math.round((h * i) / count);
      try {
        window.scrollTo({ top: targetY, behavior: "instant" });
      } catch (_) {
        try {
          window.scrollTo(0, targetY);
        } catch (__) {}
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    return { ok: true, scrolledHeight: lastH };
  }

  async function autoScrollAndExtract() {
    await progressiveAutoScroll(4, 340);
    return detectAllDatasets(document);
  }

  function mergeDatasets(baseDs, incomingDs) {
    if (!baseDs) return { dataset: incomingDs, addedCount: incomingDs ? incomingDs.rows.length : 0 };
    if (!incomingDs || !Array.isArray(incomingDs.rows)) return { dataset: baseDs, addedCount: 0 };

    const baseCols = baseDs.headers.length;
    const seen = new Set(baseDs.rows.map((r) => JSON.stringify(r)));
    const mergedRows = [...baseDs.rows];
    let addedCount = 0;

    for (const row of incomingDs.rows) {
      const normalized = [];
      for (let i = 0; i < baseCols; i += 1) {
        normalized.push(row[i] != null ? String(row[i]) : "");
      }
      const key = JSON.stringify(normalized);
      if (!seen.has(key)) {
        seen.add(key);
        mergedRows.push(normalized);
        addedCount += 1;
      }
    }

    const updated = {
      ...baseDs,
      rows: mergedRows,
      label: `${String(baseDs.label || "Data").replace(/\s*\(\d+ baris.*\)$/i, "")} (${mergedRows.length} baris x ${baseCols} kolom)`,
    };
    return { dataset: updated, addedCount };
  }

  // ==================== Interactive Point & Click Picker ====================

  function findBestClusterForClickedElement(targetEl) {
    if (!targetEl || targetEl.nodeType !== 1) return null;
    const table = targetEl.closest ? targetEl.closest("table") : null;
    if (table) {
      const expanded = expandTableMatrix(table);
      if (expanded && expanded.rows.length >= 1) {
        return {
          nodes: [table],
          dataset: {
            id: `pick_${Date.now()}`,
            sourceType: "table",
            label: `Picked Table (${expanded.rows.length} baris x ${expanded.headers.length} kolom)`,
            headers: expanded.headers,
            enabledCols: expanded.headers.map(() => true),
            rows: expanded.rows,
            signature: `table_${expanded.headers.join("|").slice(0, 60)}`,
          },
        };
      }
    }

    let cur = targetEl;
    for (let depth = 0; depth < 6 && cur && cur.parentElement; depth += 1) {
      const parent = cur.parentElement;
      const sig = buildChildSignature(cur);
      const matching = Array.from(parent.children || []).filter(
        (ch) => ch.nodeType === 1 && buildChildSignature(ch) === sig
      );
      if (matching.length >= 2) {
        const ds = buildDatasetFromClusterNodes(
          matching,
          `pick_${Date.now()}`,
          "Picked List",
          `cluster_${sig}`
        );
        if (ds) return { nodes: matching, dataset: ds };
      }
      cur = parent;
    }
    return null;
  }

  function startElementPicker() {
    const old = document.getElementById(PICKER_OVERLAY_ID);
    if (old && old.remove) old.remove();
    if (typeof window.__vortexPickerCleanup === "function") {
      try {
        window.__vortexPickerCleanup();
      } catch (_) {}
    }

    const banner = document.createElement("div");
    banner.id = PICKER_OVERLAY_ID;
    banner.style.cssText = [
      "position:fixed",
      "top:12px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:2147483647",
      "padding:5px 10px 5px 14px",
      "border-radius:999px",
      "background:rgba(2,6,23,0.95)",
      "border:1px solid rgba(16,185,129,0.75)",
      "color:#6ee7b7",
      "font-family:ui-monospace,SFMono-Regular,Consolas,monospace",
      "font-size:12px",
      "font-weight:700",
      "pointer-events:auto",
      "display:flex",
      "align-items:center",
      "gap:8px",
      "box-shadow:0 4px 16px rgba(0,0,0,0.45)",
    ].join(";");
    const labelSpan = document.createElement("span");
    labelSpan.textContent = "Klik item list / baris tabel | Esc / Klik kanan batal";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Batal";
    cancelBtn.style.cssText = [
      "cursor:pointer",
      "background:rgba(244,63,94,0.22)",
      "border:1px solid rgba(244,63,94,0.65)",
      "color:#fda4af",
      "border-radius:999px",
      "padding:1px 8px",
      "font-size:11px",
      "font-weight:700",
      "font-family:inherit",
    ].join(";");
    banner.appendChild(labelSpan);
    banner.appendChild(cancelBtn);

    const hoverBox = document.createElement("div");
    hoverBox.style.cssText = [
      "position:fixed",
      "display:none",
      "z-index:2147483646",
      "border:2px solid #10b981",
      "background:rgba(16,185,129,0.14)",
      "pointer-events:none",
      "border-radius:4px",
      "box-sizing:border-box",
    ].join(";");

    const cleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKey, true);
      if (document.removeEventListener) {
        document.removeEventListener("keydown", onKey, true);
      }
      if (banner.remove) banner.remove();
      if (hoverBox.remove) hoverBox.remove();
      window.__vortexPickerCleanup = null;
    };

    const emitCancel = () => {
      cleanup();
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "SCRAPER_PICKER_CANCELLED" });
      }
    };

    const onMove = (e) => {
      const target = e.target;
      if (
        !target ||
        target === banner ||
        target === hoverBox ||
        (typeof banner.contains === "function" && banner.contains(target)) ||
        !target.getBoundingClientRect
      ) {
        return;
      }
      const r = target.getBoundingClientRect();
      hoverBox.style.display = "block";
      hoverBox.style.left = `${r.left}px`;
      hoverBox.style.top = `${r.top}px`;
      hoverBox.style.width = `${r.width}px`;
      hoverBox.style.height = `${r.height}px`;
    };

    const onKey = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        emitCancel();
      }
    };

    const onContextMenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      emitCancel();
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.target;
      if (
        target === banner ||
        (typeof banner.contains === "function" && banner.contains(target))
      ) {
        emitCancel();
        return;
      }
      cleanup();
      const picked = findBestClusterForClickedElement(target);
      if (picked && picked.nodes && picked.dataset) {
        domRegistry.set(picked.dataset.id, {
          items: picked.nodes,
          label: picked.dataset.sourceType === "table" ? "Picked Table" : "Picked List",
        });
        try {
          highlightDatasetById(picked.dataset.id);
        } catch (_) {}
      }
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        if (picked && picked.dataset) {
          chrome.runtime.sendMessage({ type: "SCRAPER_PICKER_RESULT", dataset: picked.dataset });
        } else {
          chrome.runtime.sendMessage({ type: "SCRAPER_PICKER_CANCELLED" });
        }
      }
    };

    window.__vortexPickerCleanup = cleanup;
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKey, true);
    if (document.addEventListener) {
      document.addEventListener("keydown", onKey, true);
    }
    if (typeof window.focus === "function") {
      try {
        window.focus();
      } catch (_) {}
    }
    const mount = document.body || document.documentElement;
    if (mount && mount.appendChild) {
      mount.appendChild(banner);
      mount.appendChild(hoverBox);
    }
    return true;
  }

  // ==================== Auto-Pagination (Next Button Detection & Picker) ====================

  function isElementClickableNext(el) {
    if (!el || el.nodeType !== 1) return false;
    if (!isElementVisible(el)) return false;
    if (el.disabled === true) return false;
    const getAttr = (k) => (typeof el.getAttribute === "function" ? el.getAttribute(k) : null);
    if (getAttr("disabled") !== null) return false;
    if (String(getAttr("aria-disabled") || "").toLowerCase() === "true") return false;
    if (/\bdisabled\b/i.test(String(el.className || ""))) return false;
    if (typeof el.closest === "function") {
      if (
        el.closest(".md-view") ||
        el.closest(`#${HL_ROOT_ID}`) ||
        el.closest(`#${PICKER_OVERLAY_ID}`) ||
        el.closest(`#${NEXT_PICKER_OVERLAY_ID}`)
      ) {
        return false;
      }
    }
    return true;
  }

  function escapeAttrVal(v) {
    return String(v || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function isSafeClassName(cls) {
    if (!cls || typeof cls !== "string") return false;
    if (cls.length < 2 || cls.length > 36) return false;
    if (/^\d/.test(cls)) return false;
    if (/^(css|sc|jsx|emotion|svelte|tw)-[a-z0-9]+$/i.test(cls)) return false;
    return /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls);
  }

  function matchesUniquely(root, selector, targetEl) {
    if (!root || typeof root.querySelectorAll !== "function") return false;
    try {
      const list = Array.from(root.querySelectorAll(selector));
      return list.length === 1 && list[0] === targetEl;
    } catch (_) {
      return false;
    }
  }

  function buildUniqueSelector(el, root = document) {
    if (!el || el.nodeType !== 1) return "";
    const tag = String(el.tagName || "div").toLowerCase();
    const getAttr = (k) => (typeof el.getAttribute === "function" ? el.getAttribute(k) : null);

    if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id)) {
      const sel = `#${el.id}`;
      if (matchesUniquely(root, sel, el)) return sel;
    }

    if (tag === "a" && String(getAttr("rel") || "").toLowerCase() === "next") {
      const sel = 'a[rel="next"]';
      if (matchesUniquely(root, sel, el)) return sel;
    }

    const testId = getAttr("data-testid");
    if (testId) {
      const sel = `${tag}[data-testid="${escapeAttrVal(testId)}"]`;
      if (matchesUniquely(root, sel, el)) return sel;
    }

    const ariaLabel = getAttr("aria-label");
    if (ariaLabel) {
      const sel = `${tag}[aria-label="${escapeAttrVal(ariaLabel)}"]`;
      if (matchesUniquely(root, sel, el)) return sel;
    }

    const parts = [];
    let cur = el;
    for (let depth = 0; depth < 4 && cur && cur.nodeType === 1; depth += 1) {
      const cTag = String(cur.tagName || "").toLowerCase();
      if (!cTag || cTag === "html" || cTag === "body") break;
      const clsRaw = typeof cur.className === "string" ? cur.className : "";
      const safeClasses = clsRaw.split(/\s+/).filter(isSafeClassName).slice(0, 3);
      const classSeg = cTag + (safeClasses.length ? `.${safeClasses.slice(0, 2).join(".")}` : "");
      const hasDirectionalClass = safeClasses.some((c) => /(next|right|forward|arrow)/i.test(c));
      if (depth === 0 && hasDirectionalClass) {
        const dirSeg = `${cTag}.${safeClasses.join(".")}`;
        if (matchesUniquely(root, dirSeg, el)) return dirSeg;
      }

      // Prefer selector without brittle :nth-of-type first
      if (safeClasses.length > 0 && matchesUniquely(root, [classSeg, ...parts].join(" > "), el)) {
        return [classSeg, ...parts].join(" > ");
      }

      let seg = classSeg;
      if (cur.parentElement && cur.parentElement.children) {
        const sameTag = Array.from(cur.parentElement.children).filter(
          (ch) => ch && ch.tagName === cur.tagName
        );
        if (sameTag.length > 1) {
          const idx = sameTag.indexOf(cur);
          if (idx >= 0) seg += `:nth-of-type(${idx + 1})`;
        }
      }
      parts.unshift(seg);
      const candidate = parts.join(" > ");
      if (matchesUniquely(root, candidate, el)) return candidate;
      cur = cur.parentElement;
    }
    return parts.join(" > ") || tag;
  }

  function findNextButton(root = document, customSelector = "") {
    if (!root || typeof root.querySelector !== "function") return null;

    // 0. Custom picked selector first
    const custom = String(customSelector || "").trim();
    if (custom) {
      try {
        const el = root.querySelector(custom);
        if (isElementClickableNext(el)) {
          return { el, selector: custom, strategy: "custom" };
        }
      } catch (_) {}
    }

    // 1. Standard rel="next"
    try {
      const relNext = root.querySelector('a[rel="next"]');
      if (isElementClickableNext(relNext)) {
        return { el: relNext, selector: 'a[rel="next"]', strategy: "rel_next" };
      }
    } catch (_) {}

    if (typeof root.querySelectorAll !== "function") return null;

    const labelNextRe = /\b(next|next\s*page|berikutnya|selanjutnya|halaman\s*berikutnya|load\s*more|muat\s*lebih\s*banyak)\b/i;
    const labelPrevRe = /\b(prev|previous|sebelumnya|kembali)\b/i;
    const textNextRe = /^(next|next\s*page|berikutnya|selanjutnya|load\s*more|muat\s*lebih\s*banyak|tampilkan\s*lebih\s*banyak|>|\u203a|\u00bb|\u2192|>>)$/i;

    const clickables = Array.from(root.querySelectorAll('a, button, [role="button"]'));

    // 2a. aria-label / title heuristics
    for (const el of clickables) {
      if (!isElementClickableNext(el)) continue;
      const getAttr = (k) => (typeof el.getAttribute === "function" ? el.getAttribute(k) : null);
      const aria = cleanText(getAttr("aria-label") || "");
      const title = cleanText(getAttr("title") || "");
      const combined = `${aria} ${title}`.trim();
      if (combined && labelNextRe.test(combined) && !labelPrevRe.test(combined)) {
        return { el, selector: buildUniqueSelector(el, root), strategy: "aria_label" };
      }
    }

    // 2b. Short visible text heuristics
    for (const el of clickables) {
      if (!isElementClickableNext(el)) continue;
      const txt = cleanText(el.textContent || "");
      if (txt && txt.length <= 28 && textNextRe.test(txt)) {
        return { el, selector: buildUniqueSelector(el, root), strategy: "text" };
      }
    }

    // 2c. Semantic pagination directional classes / data-testid (e.g. Shopee right arrow icon button)
    const dirClassRe = /(shopee-icon-button--right|pagination[-_ ]?next|next[-_ ]?page|btn[-_ ]?next|page[-_ ]?next)/i;
    const prevExcludeRe = /(prev|left|back)/i;
    for (const el of clickables) {
      if (!isElementClickableNext(el)) continue;
      const getAttr = (k) => (typeof el.getAttribute === "function" ? el.getAttribute(k) : "");
      const cls = String(el.className || "");
      const tid = String(getAttr("data-testid") || "");
      const combined = `${cls} ${tid}`;
      if (dirClassRe.test(combined) && !prevExcludeRe.test(combined)) {
        return { el, selector: buildUniqueSelector(el, root), strategy: "icon_class" };
      }
    }

    // 3. Active page number N -> sibling N + 1 (includes Shopee solid--primary active pill)
    try {
      const actives = Array.from(
        root.querySelectorAll(
          '[aria-current="page"], .active, [class*="active"], [class*="solid--primary"], [class*="current"]'
        )
      );
      for (const act of actives) {
        const txt = cleanText(act.textContent || "");
        if (!/^\d{1,3}$/.test(txt)) continue;
        const pageNum = parseInt(txt, 10);
        if (pageNum < 1 || pageNum > 999) continue;
        const nextStr = String(pageNum + 1);
        const container =
          (typeof act.closest === "function"
            ? act.closest(
                'nav, ul, ol, [role="navigation"], [class*="paginat"], [class*="page-controller"]'
              )
            : null) || act.parentElement;
        if (!container || typeof container.querySelectorAll !== "function") continue;
        const nums = Array.from(container.querySelectorAll('a, button, [role="button"]'));
        for (const cand of nums) {
          if (!isElementClickableNext(cand)) continue;
          if (cleanText(cand.textContent || "") === nextStr) {
            return { el: cand, selector: buildUniqueSelector(cand, root), strategy: "page_number" };
          }
        }
      }
    } catch (_) {}

    return null;
  }

  function getPageDataFingerprint(signature = "", root = document) {
    const out = detectAllDatasets(root);
    const list = Array.isArray(out.datasets) ? out.datasets : [];
    const ds = (signature && list.find((d) => d.signature === signature)) || list[0] || null;
    const rows = ds && Array.isArray(ds.rows) ? ds.rows : [];
    return `${out.pageUrl || ""}|${rows.length}|${JSON.stringify(rows.slice(0, 2))}|${JSON.stringify(rows.slice(-2))}`;
  }

  function collectNextButtonCandidates(root = document) {
    if (!root || typeof root.querySelectorAll !== "function") return [];
    const clickables = Array.from(root.querySelectorAll('a, button, [role="button"]'));
    const scored = [];
    const seenSel = new Set();

    const hintRe = /(next|berikut|selanjut|more|muat|paginat|page|arrow|right|forward|>|\u203a|\u00bb|\u2192)/i;
    for (const el of clickables) {
      if (!isElementClickableNext(el)) continue;
      const getAttr = (k) => (typeof el.getAttribute === "function" ? el.getAttribute(k) : "");
      const text = cleanText(el.textContent || "");
      const aria = cleanText(getAttr("aria-label") || "");
      const title = cleanText(getAttr("title") || "");
      const cls = String(el.className || "").slice(0, 80);
      const inPagContainer = Boolean(
        typeof el.closest === "function" &&
          el.closest('nav, footer, [role="navigation"], [class*="paginat"], [class*="page-controller"]')
      );
      const looksHint = hintRe.test(`${text} ${aria} ${title} ${cls}`);
      const isShortNum = /^\d{1,3}$/.test(text);
      if (!inPagContainer && !looksHint) continue;
      if (text.length > 40) continue;

      const selector = buildUniqueSelector(el, root);
      if (!selector || seenSel.has(selector)) continue;
      seenSel.add(selector);

      let score = 0;
      if (inPagContainer) score += 3;
      if (looksHint) score += 4;
      if (!isShortNum) score += 1;
      if (/(prev|left|back|sebelum)/i.test(`${text} ${aria} ${title} ${cls}`)) score -= 5;

      scored.push({
        score,
        tag: String(el.tagName || "").toLowerCase(),
        text,
        aria,
        title,
        cls,
        selector,
      });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 18).map((c, idx) => ({
      idx,
      tag: c.tag,
      text: c.text,
      aria: c.aria,
      title: c.title,
      cls: c.cls,
      selector: c.selector,
    }));
  }

  function clickNextPage(customSelector = "", signature = "") {
    const found = findNextButton(document, customSelector);
    if (!found || !found.el) {
      return { ok: false, reason: "not_found" };
    }
    const beforeUrl =
      (typeof window !== "undefined" && window.location && window.location.href) || "";
    const beforeFingerprint = getPageDataFingerprint(signature, document);

    try {
      if (typeof found.el.scrollIntoView === "function") {
        found.el.scrollIntoView({ behavior: "instant", block: "center" });
      }
      if (found.el.style) {
        const prevOutline = found.el.style.outline;
        found.el.style.outline = "2px solid #f59e0b";
        setTimeout(() => {
          try {
            found.el.style.outline = prevOutline || "";
          } catch (_) {}
        }, 700);
      }
      found.el.click();
      return {
        ok: true,
        strategy: found.strategy,
        selector: found.selector,
        beforeUrl,
        beforeFingerprint,
      };
    } catch (err) {
      return {
        ok: false,
        reason: "click_error",
        error: err && err.message ? err.message : String(err),
      };
    }
  }

  function startNextButtonPicker() {
    const old = document.getElementById(NEXT_PICKER_OVERLAY_ID);
    if (old && old.remove) old.remove();
    if (typeof window.__vortexPickerCleanup === "function") {
      try {
        window.__vortexPickerCleanup();
      } catch (_) {}
    }

    const banner = document.createElement("div");
    banner.id = NEXT_PICKER_OVERLAY_ID;
    banner.style.cssText = [
      "position:fixed",
      "top:12px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:2147483647",
      "padding:5px 10px 5px 14px",
      "border-radius:999px",
      "background:rgba(2,6,23,0.95)",
      "border:1px solid rgba(245,158,11,0.85)",
      "color:#fcd34d",
      "font-family:ui-monospace,SFMono-Regular,Consolas,monospace",
      "font-size:12px",
      "font-weight:700",
      "pointer-events:auto",
      "display:flex",
      "align-items:center",
      "gap:8px",
      "box-shadow:0 4px 16px rgba(0,0,0,0.45)",
    ].join(";");
    const labelSpan = document.createElement("span");
    labelSpan.textContent = "Klik tombol Next | Esc / Klik kanan batal";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Batal";
    cancelBtn.style.cssText = [
      "cursor:pointer",
      "background:rgba(244,63,94,0.22)",
      "border:1px solid rgba(244,63,94,0.65)",
      "color:#fda4af",
      "border-radius:999px",
      "padding:1px 8px",
      "font-size:11px",
      "font-weight:700",
      "font-family:inherit",
    ].join(";");
    banner.appendChild(labelSpan);
    banner.appendChild(cancelBtn);

    const hoverBox = document.createElement("div");
    hoverBox.style.cssText = [
      "position:fixed",
      "display:none",
      "z-index:2147483646",
      "border:2px solid #f59e0b",
      "background:rgba(245,158,11,0.16)",
      "pointer-events:none",
      "border-radius:4px",
      "box-sizing:border-box",
    ].join(";");

    const cleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKey, true);
      if (document.removeEventListener) {
        document.removeEventListener("keydown", onKey, true);
      }
      if (banner.remove) banner.remove();
      if (hoverBox.remove) hoverBox.remove();
      window.__vortexPickerCleanup = null;
    };

    const emitCancel = () => {
      cleanup();
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "SCRAPER_PICKER_CANCELLED" });
      }
    };

    const onMove = (e) => {
      const target = e.target;
      if (
        !target ||
        target === banner ||
        target === hoverBox ||
        (typeof banner.contains === "function" && banner.contains(target)) ||
        !target.getBoundingClientRect
      ) {
        return;
      }
      const r = target.getBoundingClientRect();
      hoverBox.style.display = "block";
      hoverBox.style.left = `${r.left}px`;
      hoverBox.style.top = `${r.top}px`;
      hoverBox.style.width = `${r.width}px`;
      hoverBox.style.height = `${r.height}px`;
    };

    const onKey = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        emitCancel();
      }
    };

    const onContextMenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      emitCancel();
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.target;
      if (
        target === banner ||
        (typeof banner.contains === "function" && banner.contains(target))
      ) {
        emitCancel();
        return;
      }
      cleanup();
      const btn =
        (target && typeof target.closest === "function"
          ? target.closest('a, button, [role="button"]')
          : null) || target;
      const selector = buildUniqueSelector(btn, document);
      const getAttr = (k) => (btn && typeof btn.getAttribute === "function" ? btn.getAttribute(k) : "");
      const label = cleanText(btn?.textContent || getAttr("aria-label") || getAttr("title") || selector).slice(0, 32);
      if (btn && btn.style) {
        const prevOut = btn.style.outline;
        btn.style.outline = "2px solid #f59e0b";
        setTimeout(() => {
          btn.style.outline = prevOut || "";
        }, 1200);
      }
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        if (selector) {
          chrome.runtime.sendMessage({ type: "SCRAPER_NEXT_PICKED", selector, label });
        } else {
          chrome.runtime.sendMessage({ type: "SCRAPER_PICKER_CANCELLED" });
        }
      }
    };

    window.__vortexPickerCleanup = cleanup;
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKey, true);
    if (document.addEventListener) {
      document.addEventListener("keydown", onKey, true);
    }
    if (typeof window.focus === "function") {
      try {
        window.focus();
      } catch (_) {}
    }
    const mount = document.body || document.documentElement;
    if (mount && mount.appendChild) {
      mount.appendChild(banner);
      mount.appendChild(hoverBox);
    }
    return true;
  }

  // ==================== Safe Exporters (CSV, TSV, JSON, MD) ====================

  function getActiveProjection(dataset) {
    if (!dataset || !Array.isArray(dataset.headers)) return { headers: [], rows: [] };
    const enabled = Array.isArray(dataset.enabledCols)
      ? dataset.enabledCols
      : dataset.headers.map(() => true);
    const idxs = [];
    for (let i = 0; i < dataset.headers.length; i += 1) {
      if (enabled[i] !== false) idxs.push(i);
    }
    const headers = idxs.map((i) => String(dataset.headers[i] || `Col ${i + 1}`));
    const rows = (Array.isArray(dataset.rows) ? dataset.rows : []).map((r) =>
      idxs.map((i) => (r && r[i] != null ? String(r[i]) : ""))
    );
    return { headers, rows };
  }

  function sanitizeCsvFormula(val, guard = true) {
    const s = String(val == null ? "" : val).replace(/\r?\n/g, " ");
    if (!guard || !s) return s;
    // Allow plain negative numbers like "-12.5" while blocking formulas (=, +, -, @, tab, CR)
    if (/^-\d+(?:[.,]\d+)?$/.test(s)) return s;
    if (/^[=+\-@\t\r]/.test(s)) {
      return `'${s}`;
    }
    return s;
  }

  function toCsv(dataset, opts = {}) {
    const guard = opts.formulaGuard !== false;
    const { headers, rows } = getActiveProjection(dataset);
    if (headers.length === 0) return "";
    const esc = (v) => {
      const s = sanitizeCsvFormula(v, guard);
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [headers.map(esc).join(",")];
    for (const r of rows) lines.push(r.map(esc).join(","));
    return `\uFEFF${lines.join("\n")}`;
  }

  function toTsv(dataset) {
    const { headers, rows } = getActiveProjection(dataset);
    if (headers.length === 0) return "";
    const esc = (v) => String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ");
    const lines = [headers.map(esc).join("\t")];
    for (const r of rows) lines.push(r.map(esc).join("\t"));
    return lines.join("\n");
  }

  function toJson(dataset) {
    const { headers, rows } = getActiveProjection(dataset);
    const out = rows.map((r) => {
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = r[i] != null ? r[i] : "";
      });
      return obj;
    });
    return JSON.stringify(out, null, 2);
  }

  function toMarkdownTable(dataset) {
    const { headers, rows } = getActiveProjection(dataset);
    if (headers.length === 0) return "";
    const esc = (v) => String(v == null ? "" : v).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
    const head = `| ${headers.map(esc).join(" | ")} |`;
    const sep = `| ${headers.map(() => "---").join(" | ")} |`;
    const body = rows.map((r) => `| ${r.map(esc).join(" | ")} |`);
    return [head, sep, ...body].join("\n");
  }

  const api = {
    expandTableMatrix,
    extractHtmlTables,
    extractMarketplaceProducts,
    detectSiblingClusters,
    detectAllDatasets,
    progressiveAutoScroll,
    autoScrollAndExtract,
    mergeDatasets,
    startElementPicker,
    highlightDatasetById,
    clearDatasetHighlight,
    collectNextButtonCandidates,
    isElementClickableNext,
    buildUniqueSelector,
    findNextButton,
    getPageDataFingerprint,
    clickNextPage,
    startNextButtonPicker,
    getActiveProjection,
    sanitizeCsvFormula,
    toCsv,
    toTsv,
    toJson,
    toMarkdownTable,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.__vortexTableScraper = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
