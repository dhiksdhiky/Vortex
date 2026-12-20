(() => {
  "use strict";

  if (window.__vortexPriceAnalyzerLoaded) {
    return;
  }
  window.__vortexPriceAnalyzerLoaded = true;

  const BADGE_ATTR = "data-vortex-price-badge";
  const PID_ATTR = "data-vortex-pid";

  function detectMarketplace(hostname) {
    const h = String(hostname || (window.location && window.location.hostname) || "").toLowerCase();
    if (h.includes("shopee.co.id")) return "shopee";
    if (h.includes("tokopedia.com")) return "tokopedia";
    return null;
  }

  function cleanText(s) {
    return String(s || "").replace(/\s+/g, " ").trim();
  }

  function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function extractSearchQuery(marketplace) {
    try {
      const u = new URL(window.location.href);
      if (marketplace === "shopee") {
        const kw = u.searchParams.get("keyword") || u.searchParams.get("q");
        if (kw) return kw.trim();
      } else if (marketplace === "tokopedia") {
        const q = u.searchParams.get("q") || u.searchParams.get("keyword");
        if (q) return q.trim();
      }
    } catch (_) {}
    const input = document.querySelector(
      'input[type="search"], input[name="keyword"], input[data-unify="Search"], input[aria-label*="Cari"]'
    );
    return input && input.value ? cleanText(input.value) : cleanText(document.title);
  }

  function normalizeAbsoluteUrl(href) {
    if (!href) return "";
    try {
      const u = new URL(href, window.location.href);
      // Unwrap Tokopedia ad redirect target if visible in `r` param
      if (u.hostname.includes("ta.tokopedia.com") && u.searchParams.get("r")) {
        const target = u.searchParams.get("r");
        if (target && target.startsWith("http")) return target;
      }
      return u.href;
    } catch (_) {
      return String(href);
    }
  }

  function parseShopeeCard(el, index) {
    const anchor =
      el.tagName === "A" ? el : el.querySelector('a[href*="-i."], a[href*="/product/"], a[href]');
    const rawHref = anchor ? anchor.getAttribute("href") || anchor.href : "";
    const url = normalizeAbsoluteUrl(rawHref);
    if (!url || !/(?:-i\.\d+\.\d+|\/product\/\d+\/\d+)/.test(url)) {
      return null;
    }

    const fullText = cleanText(el.textContent || "");
    if (!/rp/i.test(fullText)) return null;

    // Prefer non-price descriptive line for title
    let title = "";
    const imgAlt = el.querySelector("img[alt]");
    if (imgAlt && cleanText(imgAlt.getAttribute("alt")).length >= 8) {
      title = cleanText(imgAlt.getAttribute("alt"));
    }
    if (!title) {
      const titleCand = el.querySelector(
        '[data-sqe="name"], .line-clamp-2, [class*="line-clamp"], [aria-label]'
      );
      if (titleCand) {
        title = cleanText(titleCand.textContent || titleCand.getAttribute("aria-label") || "");
      }
    }
    if (!title) {
      title = fullText.split(/rp\s*[\d.]/i)[0].trim().slice(0, 140);
    }
    if (!title || title.length < 3) return null;

    const priceMatches = fullText.match(/Rp\s*[\d.,]+(?:\s*-\s*Rp?\s*[\d.,]+)?/gi) || [];
    const priceText = priceMatches[0] || "";
    const originalPriceText = priceMatches.length > 1 ? priceMatches[1] : "";

    const ratingMatch = fullText.match(/\b([3-5][.,]\d)\b/);
    const ratingText = ratingMatch ? ratingMatch[1] : "";

    const soldMatch = fullText.match(/(\d+(?:[.,]\d+)?\s*(?:rb|ribu|k|jt)?\+?\s*terjual)/i);
    const soldText = soldMatch ? soldMatch[1] : "";

    let location = "";
    const locEl = el.querySelector('[data-testid="spnSRPProdTabShopLoc"], [aria-label*="Lokasi"]');
    if (locEl) {
      location = cleanText(locEl.textContent || "");
    } else {
      const locMatch = fullText.match(
        /\b((?:KOTA|KAB\.?)\s+[A-Z ]{3,22}|Jakarta(?:\s+(?:Pusat|Barat|Timur|Selatan|Utara))?|Bandung|Surabaya|Bekasi|Tangerang(?:\s+Selatan)?|Depok|Bogor|Semarang|Yogyakarta|Medan|Malang|Sidoarjo|Denpasar|Makassar)\b/i
      );
      if (locMatch) location = cleanText(locMatch[1]);
    }

    let shopBadge = "";
    if (/\bMall\b/i.test(fullText) || el.querySelector('[alt*="Mall"]')) {
      shopBadge = "Mall";
    } else if (/Star\+/i.test(fullText)) {
      shopBadge = "Star+";
    } else if (/\bStar\b/i.test(fullText)) {
      shopBadge = "Star";
    }

    const isAd =
      Boolean(el.querySelector('[data-sqe="ad"], [aria-label*="Iklan"], [aria-label*="Ad"]')) ||
      /(?:^|\s)(Ad|Iklan)(?:\s|$)/.test(fullText.slice(0, 60)) ||
      /shopee.*\/promo|ad_type=/i.test(url);

    const pid = `vp_${index}`;
    el.setAttribute(PID_ATTR, pid);

    return {
      id: pid,
      marketplace: "shopee",
      title: title.slice(0, 180),
      priceText,
      originalPriceText,
      ratingText,
      soldText,
      location,
      shopBadge,
      isAd,
      url,
    };
  }

  function parseTokopediaCard(el, index) {
    const anchor = el.tagName === "A" ? el : el.querySelector('a[href*="tokopedia.com/"], a[href^="/"]');
    const rawHref = anchor ? anchor.getAttribute("href") || anchor.href : "";
    const url = normalizeAbsoluteUrl(rawHref);
    if (!url || !/tokopedia\.com\/[^/]+\/[^/]+/i.test(url)) return null;
    if (/\/(search|p|find|discovery|promo|official-store)\/?(?:\?|$)/i.test(url)) return null;

    const fullText = cleanText(el.textContent || "");
    if (!/rp/i.test(fullText)) return null;

    let title = "";
    const titleEl = el.querySelector(
      '[data-testid="spnSRPProdName"], [data-testid="linkProductName"], img[alt]'
    );
    if (titleEl) {
      title = cleanText(
        titleEl.tagName === "IMG" ? titleEl.getAttribute("alt") : titleEl.textContent
      );
    }
    if (!title) {
      title = fullText.split(/rp\s*[\d.]/i)[0].trim().slice(0, 140);
    }
    if (!title || title.length < 3) return null;

    const priceEl = el.querySelector(
      '[data-testid="spnSRPProdPrice"], [data-testid="linkProductPrice"]'
    );
    const origPriceEl = el.querySelector('[data-testid="lblProductSlashPrice"]');
    const priceMatches = fullText.match(/Rp\s*[\d.,]+(?:\s*-\s*Rp?\s*[\d.,]+)?/gi) || [];
    const priceText = priceEl ? cleanText(priceEl.textContent) : priceMatches[0] || "";
    const originalPriceText = origPriceEl
      ? cleanText(origPriceEl.textContent)
      : priceMatches.length > 1
      ? priceMatches[1]
      : "";

    const ratingMatch = fullText.match(/\b([3-5][.,]\d)\b/);
    const ratingText = ratingMatch ? ratingMatch[1] : "";

    const soldMatch = fullText.match(/(\d+(?:[.,]\d+)?\s*(?:rb|ribu|k|jt)?\+?\s*terjual)/i);
    const soldText = soldMatch ? soldMatch[1] : "";

    let location = "";
    const locEl = el.querySelector(
      '[data-testid="spnSRPProdTabShopLoc"], [data-testid="linkShopLocation"]'
    );
    if (locEl) {
      location = cleanText(locEl.textContent);
    } else {
      const locMatch = fullText.match(
        /\b((?:Kota|Kab\.?)\s+[A-Z ]{3,22}|Jakarta(?:\s+(?:Pusat|Barat|Timur|Selatan|Utara))?|Bandung|Surabaya|Bekasi|Tangerang(?:\s+Selatan)?|Depok|Bogor|Semarang|Yogyakarta|Medan|Malang|Sidoarjo|Denpasar|Makassar)\b/i
      );
      if (locMatch) location = cleanText(locMatch[1]);
    }

    let shopBadge = "";
    if (/Official\s*Store/i.test(fullText) || el.querySelector('[aria-label*="Official"]')) {
      shopBadge = "Official Store";
    } else if (/Power\s*Merchant/i.test(fullText) || el.querySelector('[aria-label*="Power Merchant"]')) {
      shopBadge = "Power Merchant";
    } else if (/\bMall\b/i.test(fullText)) {
      shopBadge = "Mall";
    }

    const isAd =
      Boolean(el.querySelector('[data-testid*="Ads"], [data-testid*="ads"], [aria-label*="Ad"]')) ||
      String(rawHref).includes("ta.tokopedia.com") ||
      /(?:^|\s)(Ad|Iklan)(?:\s|$)/.test(fullText.slice(0, 40));

    const pid = `vp_${index}`;
    el.setAttribute(PID_ATTR, pid);

    return {
      id: pid,
      marketplace: "tokopedia",
      title: title.slice(0, 180),
      priceText,
      originalPriceText,
      ratingText,
      soldText,
      location,
      shopBadge,
      isAd,
      url,
    };
  }

  function collectCandidateNodes(marketplace) {
    let nodes = [];
    if (marketplace === "tokopedia") {
      nodes = Array.from(
        document.querySelectorAll('[data-testid="master-product-card"], [data-testid="divProductWrapper"]')
      );
      if (nodes.length === 0) {
        const anchors = Array.from(document.querySelectorAll('a[href*="tokopedia.com/"], a[href^="/"]'));
        const seen = new Set();
        for (const a of anchors) {
          const href = a.getAttribute("href") || "";
          if (!/\/[^/]+\/[^/]+/.test(href)) continue;
          if (!/rp/i.test(a.textContent || "")) continue;
          const card = a.closest("div") || a;
          if (!seen.has(card)) {
            seen.add(card);
            nodes.push(card);
          }
        }
      }
    } else if (marketplace === "shopee") {
      nodes = Array.from(
        document.querySelectorAll('li.shopee-search-item-result__item, [data-sqe="item"]')
      );
      if (nodes.length === 0) {
        const anchors = Array.from(document.querySelectorAll('a[href*="-i."], a[href*="/product/"]'));
        const seen = new Set();
        for (const a of anchors) {
          if (!/rp/i.test(a.textContent || "")) continue;
          const card = a.closest("li") || a;
          if (!seen.has(card)) {
            seen.add(card);
            nodes.push(card);
          }
        }
      }
    }
    return nodes;
  }

  async function extractSearchCards() {
    const marketplace = detectMarketplace();
    if (!marketplace) {
      return { ok: false, error: "Halaman ini bukan Shopee atau Tokopedia." };
    }

    // Wait briefly for SPA hydration if search results are still loading
    let nodes = collectCandidateNodes(marketplace);
    let waited = 0;
    while (nodes.length === 0 && waited < 4000) {
      await waitMs(300);
      waited += 300;
      nodes = collectCandidateNodes(marketplace);
    }

    // Clear stale PID stamps
    document.querySelectorAll(`[${PID_ATTR}]`).forEach((el) => el.removeAttribute(PID_ATTR));

    const items = [];
    const seenUrls = new Set();
    let idx = 0;
    for (const node of nodes) {
      const parsed =
        marketplace === "shopee" ? parseShopeeCard(node, idx) : parseTokopediaCard(node, idx);
      if (!parsed) continue;
      const dedupKey = parsed.url.split("?")[0];
      if (seenUrls.has(dedupKey)) {
        node.removeAttribute(PID_ATTR);
        continue;
      }
      seenUrls.add(dedupKey);
      items.push(parsed);
      idx += 1;
      if (items.length >= 60) break;
    }

    return {
      ok: true,
      marketplace,
      searchQuery: extractSearchQuery(marketplace),
      pageUrl: window.location.href,
      items,
    };
  }

  function clearBadges() {
    document.querySelectorAll(`[${BADGE_ATTR}]`).forEach((el) => el.remove());
    document.querySelectorAll("[data-vortex-highlight]").forEach((el) => {
      el.style.outline = "";
      el.style.outlineOffset = "";
      el.style.boxShadow = "";
      el.removeAttribute("data-vortex-highlight");
    });
  }

  function formatCompactRp(num) {
    const n = Number(num);
    if (!Number.isFinite(n) || n <= 0) return "";
    return `Rp${Math.round(n).toLocaleString("id-ID")}`;
  }

  function injectBadges(rankedItems) {
    clearBadges();
    if (!Array.isArray(rankedItems)) return 0;
    let count = 0;

    for (const item of rankedItems) {
      if (!item || !item.id) continue;
      const card = document.querySelector(`[${PID_ATTR}="${item.id}"]`);
      if (!card) continue;

      const computed = window.getComputedStyle ? window.getComputedStyle(card) : null;
      if (computed && computed.position === "static") {
        card.style.position = "relative";
      }

      const rank = item.finalRank || item.rank || null;
      const score = Math.round(Number(item.finalScore != null ? item.finalScore : item.worthItScore) || 0);
      const unitPrice = item.landedPricePerUnit || item.estimatedPricePerUnit || 0;
      const unitName = item.normalizedUnit || "";
      const hasRedFlags = Array.isArray(item.redFlags) && item.redFlags.length > 0;

      let bg = "rgba(2, 6, 23, 0.90)";
      let border = "rgba(56, 189, 248, 0.55)";
      let accent = "#38bdf8";
      let tagText = rank ? `#${rank} ${score}` : "SKIP";

      if (item.isRelevant === false) {
        border = "rgba(100, 116, 139, 0.55)";
        accent = "#94a3b8";
        tagText = "Skip";
      } else if (rank && rank <= 3 && !hasRedFlags) {
        bg = "rgba(6, 78, 59, 0.92)";
        border = "rgba(52, 211, 153, 0.85)";
        accent = "#6ee7b7";
        tagText = `#${rank} BEST VALUE`;
      } else if (hasRedFlags) {
        bg = "rgba(136, 19, 55, 0.92)";
        border = "rgba(251, 113, 133, 0.85)";
        accent = "#fda4af";
        tagText = rank ? `#${rank} Red Flag` : "Red Flag";
      } else if (item.needsDeepInspect) {
        bg = "rgba(120, 53, 15, 0.92)";
        border = "rgba(251, 191, 36, 0.85)";
        accent = "#fcd34d";
        tagText = rank ? `#${rank} Cek Varian` : "Cek Varian";
      }

      const badge = document.createElement("div");
      badge.setAttribute(BADGE_ATTR, "1");
      badge.style.cssText = [
        "position:absolute",
        "top:6px",
        "left:6px",
        "z-index:20",
        "pointer-events:none",
        `background:${bg}`,
        `border:1px solid ${border}`,
        `color:${accent}`,
        "border-radius:6px",
        "padding:2px 6px",
        "font-family:ui-monospace,SFMono-Regular,Consolas,monospace",
        "font-size:10px",
        "font-weight:700",
        "line-height:1.25",
        "box-shadow:0 2px 8px rgba(0,0,0,0.45)",
        "max-width:calc(100% - 12px)",
        "white-space:nowrap",
        "overflow:hidden",
        "text-overflow:ellipsis",
      ].join(";");

      const extra =
        item.isRelevant !== false && unitPrice && unitName
          ? ` | ${formatCompactRp(unitPrice)}/${unitName}`
          : item.isRelevant !== false && score > 0
          ? ` | ${score}pts`
          : "";
      badge.textContent = `${tagText}${extra}`;
      card.appendChild(badge);
      count += 1;
    }

    return count;
  }

  function scrollAndHighlight(pid) {
    if (!pid) return false;
    const card = document.querySelector(`[${PID_ATTR}="${pid}"]`);
    if (!card) return false;
    try {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_) {}
    card.setAttribute("data-vortex-highlight", "1");
    card.style.outline = "2px solid #10b981";
    card.style.outlineOffset = "2px";
    card.style.boxShadow = "0 0 0 6px rgba(16, 185, 129, 0.25)";
    setTimeout(() => {
      if (card.getAttribute("data-vortex-highlight") === "1") {
        card.style.outline = "";
        card.style.outlineOffset = "";
        card.style.boxShadow = "";
        card.removeAttribute("data-vortex-highlight");
      }
    }, 2500);
    return true;
  }

  window.__vortexPriceAnalyzer = {
    detectMarketplace,
    extractSearchCards,
    injectBadges,
    clearBadges,
    scrollAndHighlight,
  };

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || window !== window.top) return false;
      if (message.type === "PRICE_EXTRACT_SEARCH") {
        extractSearchCards()
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ ok: false, error: err.message }));
        return true;
      }
      if (message.type === "PRICE_INJECT_BADGES") {
        const count = injectBadges(message.items || []);
        sendResponse({ ok: true, count });
        return false;
      }
      if (message.type === "PRICE_CLEAR_BADGES") {
        clearBadges();
        sendResponse({ ok: true });
        return false;
      }
      if (message.type === "PRICE_SCROLL_HIGHLIGHT") {
        const found = scrollAndHighlight(message.id);
        sendResponse({ ok: found });
        return false;
      }
      return false;
    });
  }
})();
