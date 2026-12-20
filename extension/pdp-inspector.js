(() => {
  "use strict";

  function cleanText(s) {
    return String(s || "").replace(/\s+/g, " ").trim();
  }

  function waitMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function detectMarketplace() {
    const h = String((window.location && window.location.hostname) || "").toLowerCase();
    if (h.includes("shopee.co.id")) return "shopee";
    if (h.includes("tokopedia.com")) return "tokopedia";
    return "unknown";
  }

  function parseLowestRupiahFromText(text) {
    const raw = String(text || "");
    if (/gratis\s*ongkir|rp\s*0\b/i.test(raw)) return 0;
    const matches = raw.match(/Rp\.?\s*[\d.,]+(?:\s*(?:rb|ribu|k|jt))?/gi) || [];
    const vals = [];
    for (const m of matches) {
      const low = m.toLowerCase().replace(/rp\.?/g, "").trim();
      const numMatch = low.match(/(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt)?/);
      if (!numMatch) continue;
      let numStr = numMatch[1];
      if (numStr.includes(",") && numStr.includes(".")) {
        numStr = numStr.replace(/\./g, "").replace(",", ".");
      } else if (numStr.includes(",")) {
        numStr = numStr.replace(",", ".");
      } else if (/^\d{1,3}(\.\d{3})+$/.test(numStr)) {
        numStr = numStr.replace(/\./g, "");
      }
      const base = parseFloat(numStr);
      if (!Number.isFinite(base)) continue;
      const mult = numMatch[2] === "jt" ? 1_000_000 : numMatch[2] ? 1_000 : 1;
      const val = Math.round(base * mult);
      if (val >= 0) vals.push(val);
    }
    return vals.length > 0 ? Math.min(...vals) : null;
  }

  function readJsonLdProduct() {
    const out = { title: "", description: "", price: null, rating: 0, shopName: "" };
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const sc of scripts) {
      try {
        const parsed = JSON.parse(sc.textContent || "");
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const obj of list) {
          if (!obj || typeof obj !== "object") continue;
          const t = String(obj["@type"] || "").toLowerCase();
          if (t === "product" || obj.offers) {
            if (!out.title && obj.name) out.title = cleanText(obj.name);
            if (!out.description && obj.description) out.description = cleanText(obj.description);
            const offers = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
            if (offers) {
              const p = Number(offers.lowPrice || offers.price);
              if (Number.isFinite(p) && p > 0) out.price = Math.round(p);
              if (offers.seller && offers.seller.name) {
                out.shopName = cleanText(offers.seller.name);
              }
            }
            if (obj.aggregateRating && Number(obj.aggregateRating.ratingValue)) {
              out.rating = Number(obj.aggregateRating.ratingValue);
            }
          }
        }
      } catch (_) {}
    }
    return out;
  }

  function readCurrentDisplayedPrice(marketplace) {
    const selectors =
      marketplace === "tokopedia"
        ? ['[data-testid="lblPDPDetailProductPrice"]', '[data-testid="pdpPrice"]']
        : ['[class*="IZPeQz"]', '[class*="pqTWkA"]', '[data-testid="pdp-price"]'];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && /rp/i.test(el.textContent || "")) {
        const p = parseLowestRupiahFromText(el.textContent);
        if (p && p > 0) return p;
      }
    }
    const bodyText = document.body ? document.body.textContent || "" : "";
    const firstRp = bodyText.slice(0, 4000).match(/Rp\s*[\d.,]+/i);
    return firstRp ? parseLowestRupiahFromText(firstRp[0]) : null;
  }

  function isDisabledChip(btn) {
    if (!btn) return true;
    if (btn.disabled) return true;
    if (btn.getAttribute("aria-disabled") === "true") return true;
    const cls = String(btn.className || "").toLowerCase();
    if (cls.includes("disabled") || cls.includes("out-of-stock")) return true;
    return false;
  }

  async function extractVariants(marketplace, basePrice) {
    let buttons = [];
    if (marketplace === "tokopedia") {
      buttons = Array.from(
        document.querySelectorAll(
          '[data-testid="pdpVariantContainer"] button, [data-testid^="btnVariant"]'
        )
      );
    } else if (marketplace === "shopee") {
      buttons = Array.from(
        document.querySelectorAll(
          'section button[aria-label], .product-variation, button.product-variation'
        )
      ).filter((b) => {
        const txt = cleanText(b.textContent || b.getAttribute("aria-label") || "");
        if (!txt || txt.length > 48) return false;
        if (/(keranjang|beli\s*sekarang|chat|favorit|laporkan|kirim|salin|lihat\s*toko|voucher)/i.test(txt)) {
          return false;
        }
        return true;
      });
    }

    const variants = [];
    const seenNames = new Set();
    const capped = buttons.slice(0, 12);

    for (const btn of capped) {
      const name = cleanText(btn.textContent || btn.getAttribute("aria-label") || "");
      if (!name || seenNames.has(name.toLowerCase())) continue;
      seenNames.add(name.toLowerCase());

      if (isDisabledChip(btn)) {
        variants.push({ name, price: null, inStock: false });
        continue;
      }

      try {
        btn.click();
        await waitMs(220);
      } catch (_) {}
      const displayed = readCurrentDisplayedPrice(marketplace);
      variants.push({
        name,
        price: displayed || basePrice || null,
        inStock: true,
      });
    }

    return variants;
  }

  function extractShipping(marketplace) {
    const selectors =
      marketplace === "tokopedia"
        ? ['[data-testid="pdpShipmentContainer"]', '[data-testid*="Shipping"]']
        : ['[class*="shipping"]', '[aria-label*="Ongkos"]', '[aria-label*="Ongkir"]'];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const t = cleanText(el.textContent || "");
        if (t && /(ongkir|pengiriman|gratis|rp)/i.test(t)) {
          return {
            shippingText: t.slice(0, 180),
            shippingCost: parseLowestRupiahFromText(t),
          };
        }
      }
    }

    const bodyText = cleanText(document.body ? document.body.textContent || "" : "");
    const shipMatch = bodyText.match(
      /(?:Ongkos\s*Kirim|Ongkir|Pengiriman\s*Mulai)[^.|\n]{0,100}(?:Gratis(?:\s*Ongkir)?|Rp\.?\s*[\d.,]+)/i
    );
    if (shipMatch) {
      return {
        shippingText: cleanText(shipMatch[0]).slice(0, 180),
        shippingCost: parseLowestRupiahFromText(shipMatch[0]),
      };
    }
    if (/gratis\s*ongkir/i.test(bodyText.slice(0, 6000))) {
      return { shippingText: "Gratis Ongkir", shippingCost: 0 };
    }
    return { shippingText: "", shippingCost: null };
  }

  function extractDescription(marketplace, fallbackDesc) {
    const selectors =
      marketplace === "tokopedia"
        ? ['[data-testid="lblPDPDescriptionProduk"]', '[data-testid="pdpDescription"]']
        : ['[class*="product-detail"]', '[class*="f7AUkj"]', 'section[class*="description"]'];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && cleanText(el.textContent).length >= 20) {
        return cleanText(el.textContent).slice(0, 2000);
      }
    }
    return cleanText(fallbackDesc || "").slice(0, 2000);
  }

  function extractShopInfo(marketplace, fallbackShop) {
    let shopName = fallbackShop || "";
    let shopBadge = "";
    let shopCity = "";
    const selectors =
      marketplace === "tokopedia"
        ? ['[data-testid="llbPDPFooterShopName"]']
        : ['[class*="shop-name"]', 'a[href*="/shop/"]'];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && cleanText(el.textContent)) {
        shopName = cleanText(el.textContent).slice(0, 80);
        break;
      }
    }
    const headerSample = cleanText(document.body ? document.body.textContent || "" : "").slice(0, 8000);
    if (/Official\s*Store/i.test(headerSample)) shopBadge = "Official Store";
    else if (/\bMall\b/i.test(headerSample)) shopBadge = "Mall";
    else if (/Power\s*Merchant/i.test(headerSample)) shopBadge = "Power Merchant";
    else if (/Star\+/i.test(headerSample)) shopBadge = "Star+";

    const locMatch = headerSample.match(
      /(?:Dikirim\s*Dari|Lokasi)[:\s]+([A-Za-z .]{3,30})/i
    );
    if (locMatch) shopCity = cleanText(locMatch[1]);

    return { shopName, shopBadge, shopCity };
  }

  async function extractCriticalReviews(marketplace) {
    // Try clicking 1-3 star filter buttons if visible
    const filterButtons = Array.from(document.querySelectorAll("button")).filter((b) => {
      const t = cleanText(b.textContent || "");
      return /^(?:1|2|3)\s*(?:bintang|star|\*)$/i.test(t) || /^bintang\s*[1-3]$/i.test(t);
    });
    if (filterButtons.length > 0) {
      try {
        filterButtons[0].click();
        await waitMs(450);
      } catch (_) {}
    }

    const reviewSelectors =
      marketplace === "tokopedia"
        ? ['[data-testid="lblItemUlasan"]', '[data-testid^="review-"]']
        : ['.shopee-product-rating__main', '[data-testid="review-item"]'];

    let nodes = [];
    for (const sel of reviewSelectors) {
      nodes = Array.from(document.querySelectorAll(sel));
      if (nodes.length > 0) break;
    }

    const reviews = [];
    const seen = new Set();
    for (const node of nodes) {
      const txt = cleanText(node.textContent || "");
      if (!txt || txt.length < 10) continue;
      const key = txt.slice(0, 80).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      let stars = 0;
      const starEl = node.querySelector('[aria-label*="bintang"], [aria-label*="star"]');
      if (starEl) {
        const sm = String(starEl.getAttribute("aria-label") || "").match(/([1-5])/);
        if (sm) stars = parseInt(sm[1], 10);
      } else if (filterButtons.length > 0) {
        const btnMatch = cleanText(filterButtons[0].textContent).match(/([1-3])/);
        if (btnMatch) stars = parseInt(btnMatch[1], 10);
      }

      reviews.push({
        stars,
        text: txt.slice(0, 220),
      });
      if (reviews.length >= 10) break;
    }

    return reviews;
  }

  async function inspectPdp() {
    const marketplace = detectMarketplace();
    let waited = 0;
    while (waited < 7000) {
      const h1 = document.querySelector("h1");
      if (h1 && cleanText(h1.textContent).length >= 5) break;
      await waitMs(350);
      waited += 350;
    }

    // Gentle scroll to trigger lazy-loaded description, shipping, and reviews
    try {
      const maxH = document.documentElement ? document.documentElement.scrollHeight || 2000 : 2000;
      window.scrollTo(0, Math.round(maxH * 0.45));
      await waitMs(450);
      window.scrollTo(0, Math.round(maxH * 0.78));
      await waitMs(450);
      window.scrollTo(0, 0);
      await waitMs(200);
    } catch (_) {}

    const ld = readJsonLdProduct();
    const h1El = document.querySelector(
      'h1[data-testid="lblPDPDetailProductName"], h1'
    );
    const title = cleanText((h1El && h1El.textContent) || ld.title || document.title);
    const basePrice = readCurrentDisplayedPrice(marketplace) || ld.price || null;
    const variants = await extractVariants(marketplace, basePrice);
    const shipping = extractShipping(marketplace);
    const description = extractDescription(marketplace, ld.description);
    const shop = extractShopInfo(marketplace, ld.shopName);
    const reviews = await extractCriticalReviews(marketplace);

    return {
      ok: true,
      marketplace,
      url: window.location.href,
      title: title.slice(0, 220),
      price: basePrice,
      rating: ld.rating || 0,
      variants,
      description,
      shippingText: shipping.shippingText,
      shippingCost: shipping.shippingCost,
      shopName: shop.shopName,
      shopBadge: shop.shopBadge,
      shopCity: shop.shopCity,
      reviews,
    };
  }

  window.__vortexInspectPdp = inspectPdp;
})();
