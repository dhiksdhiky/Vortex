(() => {
  "use strict";

  const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

  const MODEL_CAPABILITIES = {
    "gemini-helium": {
      label: "gemini-helium (Default)",
      levels: ["minimal", "low", "medium", "high", "xhigh"],
      defaultLevel: "high",
      inputPer1M: 0.3,
      outputPer1M: 2.5,
    },
    "gemini-4-hydrogen": {
      label: "gemini-4-hydrogen",
      levels: ["low", "medium", "high", "xhigh"],
      defaultLevel: "high",
      inputPer1M: 0.5,
      outputPer1M: 3.0,
    },
    "gemini-4-neon": {
      label: "gemini-4-neon",
      levels: ["low", "medium", "high", "xhigh"],
      defaultLevel: "high",
      inputPer1M: 1.5,
      outputPer1M: 10.0,
    },
    "gemini-4-carbon": {
      label: "gemini-4-carbon",
      levels: ["low", "medium", "high"],
      defaultLevel: "medium",
      inputPer1M: 2.5,
      outputPer1M: 15.0,
    },
    "gemini-3.5-flash-lite": {
      label: "gemini-3.5-flash-lite",
      levels: ["minimal", "low", "medium", "high"],
      defaultLevel: "medium",
      inputPer1M: 0.1,
      outputPer1M: 0.4,
    },
  };

  function getModelCapabilities(modelId) {
    const id = String(modelId || "gemini-helium").trim().toLowerCase();
    if (MODEL_CAPABILITIES[id]) return MODEL_CAPABILITIES[id];
    if (id.includes("carbon")) return MODEL_CAPABILITIES["gemini-4-carbon"];
    if (id.includes("neon")) return MODEL_CAPABILITIES["gemini-4-neon"];
    if (id.includes("hydrogen")) return MODEL_CAPABILITIES["gemini-4-hydrogen"];
    if (id.includes("flash-lite")) return MODEL_CAPABILITIES["gemini-3.5-flash-lite"];
    if (id.includes("helium")) return MODEL_CAPABILITIES["gemini-helium"];
    // Safe fallback for custom/unknown Gemini models
    return {
      label: id,
      levels: ["low", "medium", "high"],
      defaultLevel: "high",
      inputPer1M: 0.5,
      outputPer1M: 3.0,
    };
  }

  function normalizeThinkingLevel(modelId, requestedLevel) {
    const caps = getModelCapabilities(modelId);
    const req = String(requestedLevel || caps.defaultLevel).trim().toLowerCase();
    if (caps.levels.includes(req)) {
      return { level: req, adjusted: false, supportedLevels: [...caps.levels] };
    }
    let fallback = caps.defaultLevel;
    if (req === "minimal" && !caps.levels.includes("minimal")) {
      fallback = caps.levels.includes("low") ? "low" : caps.levels[0];
    } else if (req === "xhigh" && !caps.levels.includes("xhigh")) {
      fallback = caps.levels.includes("high") ? "high" : caps.levels[caps.levels.length - 1];
    }
    return { level: fallback, adjusted: true, supportedLevels: [...caps.levels] };
  }

  function resolveTaskConfig(taskType, settings = {}) {
    const primaryModel =
      String(settings.customModel || "").trim() ||
      String(settings.model || "gemini-helium").trim();
    const userLevel = String(settings.thinkingLevel || "high").trim().toLowerCase();
    const smartThinking = settings.smartThinking !== false;
    const useFast = settings.useFastModelForLightTasks !== false;
    const fastModel =
      String(settings.fastModel || "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite";

    const full = () => ({
      model: primaryModel,
      thinkingLevel: normalizeThinkingLevel(primaryModel, userLevel).level,
      routeTag: "full",
    });

    switch (String(taskType || "")) {
      case "reader":
      case "shop_deep":
      case "visual_explain":
        return full();
      case "test_connection":
        return {
          model: primaryModel,
          thinkingLevel: normalizeThinkingLevel(primaryModel, "minimal").level,
          routeTag: "ping",
        };
      case "scraper_headers":
      case "scraper_next": {
        const m = useFast ? fastModel : primaryModel;
        const lvl = smartThinking ? "minimal" : userLevel;
        return {
          model: m,
          thinkingLevel: normalizeThinkingLevel(m, lvl).level,
          routeTag: useFast ? "fast" : smartThinking ? "light" : "full",
        };
      }
      case "scraper_clean":
      case "scraper_filter": {
        const m = useFast ? fastModel : primaryModel;
        const lvl = smartThinking ? "low" : userLevel;
        return {
          model: m,
          thinkingLevel: normalizeThinkingLevel(m, lvl).level,
          routeTag: useFast ? "fast" : smartThinking ? "smart_low" : "full",
        };
      }
      case "scraper_validate": {
        const lvl = smartThinking ? "low" : userLevel;
        return {
          model: primaryModel,
          thinkingLevel: normalizeThinkingLevel(primaryModel, lvl).level,
          routeTag: smartThinking ? "smart_low" : "full",
        };
      }
      case "scraper_insight": {
        const lvl = smartThinking ? "medium" : userLevel;
        return {
          model: primaryModel,
          thinkingLevel: normalizeThinkingLevel(primaryModel, lvl).level,
          routeTag: smartThinking ? "smart_med" : "full",
        };
      }
      case "shop_quick":
      case "visual_ocr":
      case "visual_translate": {
        const lvl = smartThinking ? "low" : userLevel;
        return {
          model: primaryModel,
          thinkingLevel: normalizeThinkingLevel(primaryModel, lvl).level,
          routeTag: smartThinking ? "smart_low" : "full",
        };
      }
      case "visual_table": {
        const lvl = smartThinking ? "medium" : userLevel;
        return {
          model: primaryModel,
          thinkingLevel: normalizeThinkingLevel(primaryModel, lvl).level,
          routeTag: smartThinking ? "smart_med" : "full",
        };
      }
      default:
        return full();
    }
  }

  function cleanProductDescription(rawDesc, maxLen = 1200) {
    let text = String(rawDesc || "");
    // Strip SEO hashtag chains (3+ consecutive hashtags)
    text = text.replace(/(^|\s)(?:#[a-z0-9_]{2,}\s*){3,}/gi, " ");
    // Strip repeated decorative separators
    text = text.replace(/[=*~_\-\u2022\u00b7\u2605\u2606]{4,}/g, " ");
    // Collapse whitespace
    text = text.replace(/\r?\n\s*\r?\n+/g, "\n").replace(/[ \t]{2,}/g, " ").trim();
    const limit = Math.max(200, Number(maxLen) || 1200);
    if (text.length > limit) text = text.slice(0, limit).trim();
    return text;
  }

  function computeUsageAndCost(modelId, usageMetadata) {
    const u = usageMetadata || {};
    const promptTokenCount = Number(u.promptTokenCount) || 0;
    const candidatesTokenCount = Number(u.candidatesTokenCount) || 0;
    const thoughtsTokenCount = Number(u.thoughtsTokenCount) || 0;
    const totalTokenCount =
      Number(u.totalTokenCount) || promptTokenCount + candidatesTokenCount + thoughtsTokenCount;
    const caps = getModelCapabilities(modelId);
    const costIn = (promptTokenCount / 1_000_000) * caps.inputPer1M;
    const costOut = ((candidatesTokenCount + thoughtsTokenCount) / 1_000_000) * caps.outputPer1M;
    return {
      usage: {
        promptTokenCount,
        candidatesTokenCount,
        thoughtsTokenCount,
        totalTokenCount,
      },
      estimatedCostUsd: Number((costIn + costOut).toFixed(6)),
    };
  }

  function extractNonThoughtText(responseJson) {
    const candidates = Array.isArray(responseJson && responseJson.candidates)
      ? responseJson.candidates
      : [];
    const parts = candidates[0] && candidates[0].content && Array.isArray(candidates[0].content.parts)
      ? candidates[0].content.parts
      : [];
    const textParts = parts
      .filter((p) => p && !p.thought && typeof p.text === "string")
      .map((p) => p.text);
    const joined = textParts.join("").trim();
    if (!joined) {
      const finishReason = candidates[0]?.finishReason || "EMPTY";
      throw new Error(`Respons Gemini kosong (finishReason: ${finishReason}).`);
    }
    return joined;
  }

  function stripCodeFences(rawText) {
    let txt = String(rawText || "").trim();
    const fence = txt.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fence) txt = fence[1].trim();
    return txt;
  }

  function sleepWithSignal(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new Error("Scan dibatalkan."));
        return;
      }
      const timer = setTimeout(resolve, ms);
      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new Error("Scan dibatalkan."));
          },
          { once: true }
        );
      }
    });
  }

  async function fetchAvailableModels(apiKey, signal) {
    const cleanKey = String(apiKey || "").trim();
    if (!cleanKey) throw new Error("API Key Google AI Studio belum diisi.");
    const resp = await fetch(`${API_BASE}/models?pageSize=100`, {
      method: "GET",
      headers: {
        "x-goog-api-key": cleanKey,
      },
      signal,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `HTTP ${resp.status}`;
      throw new Error(`Gagal memuat daftar model: ${msg}`);
    }
    const rawModels = Array.isArray(data.models) ? data.models : [];
    const supported = rawModels
      .filter((m) => {
        const methods = Array.isArray(m.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];
        const name = String(m.name || "");
        return (
          methods.includes("generateContent") &&
          name.includes("gemini") &&
          !/(embedding|imagen|tts|veo|lyria|audio|live|robotics|computer-use)/i.test(name)
        );
      })
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter(Boolean);

    return Array.from(new Set(supported));
  }

  async function generateStructuredJson({
    apiKey,
    model = "gemini-helium",
    thinkingLevel = "high",
    systemInstruction = "",
    promptText = "",
    responseSchema,
    maxOutputTokens = 32768,
    signal,
    retries = 2,
  }) {
    const cleanKey = String(apiKey || "").trim();
    if (!cleanKey) throw new Error("API Key Google AI Studio belum diisi.");
    const cleanModel = String(model || "gemini-helium").trim();
    const normThink = normalizeThinkingLevel(cleanModel, thinkingLevel);
    const url = `${API_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent`;

    const body = {
      contents: [{ role: "user", parts: [{ text: String(promptText || "") }] }],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens,
        thinkingConfig: {
          thinkingLevel: normThink.level,
        },
      },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }
    if (responseSchema) {
      body.generationConfig.responseSchema = responseSchema;
    }

    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (signal && signal.aborted) {
        throw new Error("Scan dibatalkan.");
      }
      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cleanKey,
          },
          body: JSON.stringify(body),
          signal,
        });
        const respJson = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const apiMsg = respJson?.error?.message || `HTTP ${resp.status}`;
          const retryable = resp.status === 429 || resp.status >= 500;
          if (retryable && attempt < retries) {
            await sleepWithSignal(800 * Math.pow(2, attempt), signal);
            continue;
          }
          throw new Error(`Gemini API ${resp.status}: ${apiMsg}`);
        }
        const rawText = extractNonThoughtText(respJson);
        const parsed = JSON.parse(stripCodeFences(rawText));
        const { usage, estimatedCostUsd } = computeUsageAndCost(cleanModel, respJson.usageMetadata);
        return {
          data: parsed,
          usage,
          estimatedCostUsd,
          model: cleanModel,
          effectiveThinkingLevel: normThink.level,
          thinkingAdjusted: normThink.adjusted,
          supportedLevels: normThink.supportedLevels,
        };
      } catch (err) {
        if (err && (err.name === "AbortError" || err.message === "Scan dibatalkan.")) {
          throw new Error("Scan dibatalkan.");
        }
        lastError = err;
        if (attempt < retries && /HTTP (429|5\d\d)|network|fetch/i.test(String(err.message || ""))) {
          await sleepWithSignal(800 * Math.pow(2, attempt), signal);
          continue;
        }
        break;
      }
    }
    throw lastError || new Error("Permintaan ke Gemini gagal.");
  }

  async function testConnection({ apiKey, model = "gemini-helium", thinkingLevel = "high", signal }) {
    const started = Date.now();
    const cleanKey = String(apiKey || "").trim();
    const cleanModel = String(model || "gemini-helium").trim();
    const normThink = normalizeThinkingLevel(cleanModel, thinkingLevel);

    if (!cleanKey) {
      return {
        ok: false,
        model: cleanModel,
        effectiveThinkingLevel: normThink.level,
        thinkingAdjusted: normThink.adjusted,
        supportedLevels: normThink.supportedLevels,
        latencyMs: 0,
        availableModels: [],
        error: "API Key Google AI Studio belum diisi.",
      };
    }

    let availableModels = [];
    let listError = null;
    try {
      availableModels = await fetchAvailableModels(cleanKey, signal);
    } catch (err) {
      listError = err.message || String(err);
    }

    try {
      const pingThink = normalizeThinkingLevel(cleanModel, "minimal").level;
      const ping = await generateStructuredJson({
        apiKey: cleanKey,
        model: cleanModel,
        thinkingLevel: pingThink,
        promptText: 'Balas JSON {"ok": true} untuk tes koneksi.',
        responseSchema: {
          type: "OBJECT",
          properties: {
            ok: { type: "BOOLEAN" },
          },
          required: ["ok"],
        },
        maxOutputTokens: 8192,
        retries: 0,
        signal,
      });

      return {
        ok: Boolean(ping.data && ping.data.ok),
        model: cleanModel,
        effectiveThinkingLevel: normThink.level,
        thinkingAdjusted: Boolean(normThink.adjusted),
        supportedLevels: normThink.supportedLevels,
        latencyMs: Date.now() - started,
        availableModels,
        listWarning: listError,
        usage: ping.usage,
        estimatedCostUsd: ping.estimatedCostUsd,
      };
    } catch (err) {
      return {
        ok: false,
        model: cleanModel,
        effectiveThinkingLevel: normThink.level,
        thinkingAdjusted: normThink.adjusted,
        supportedLevels: normThink.supportedLevels,
        latencyMs: Date.now() - started,
        availableModels,
        error: err.message || listError || "Tes koneksi gagal.",
      };
    }
  }

  const QUICK_SCAN_SCHEMA = {
    type: "OBJECT",
    properties: {
      summary: { type: "STRING" },
      items: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            id: { type: "STRING" },
            isRelevant: { type: "BOOLEAN" },
            categoryTag: { type: "STRING" },
            normalizedUnit: { type: "STRING" },
            estimatedPricePerUnit: { type: "NUMBER" },
            needsDeepInspect: { type: "BOOLEAN" },
            worthItScore: { type: "NUMBER" },
            shortReason: { type: "STRING" },
          },
          required: [
            "id",
            "isRelevant",
            "categoryTag",
            "normalizedUnit",
            "estimatedPricePerUnit",
            "needsDeepInspect",
            "worthItScore",
            "shortReason",
          ],
        },
      },
    },
    required: ["summary", "items"],
  };

  const DEEP_RERANK_SCHEMA = {
    type: "OBJECT",
    properties: {
      executiveRecommendation: { type: "STRING" },
      items: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            id: { type: "STRING" },
            finalRank: { type: "NUMBER" },
            finalScore: { type: "NUMBER" },
            bestVariantName: { type: "STRING" },
            bestVariantPrice: { type: "NUMBER" },
            estimatedShipping: { type: "NUMBER" },
            landedCost: { type: "NUMBER" },
            normalizedUnit: { type: "STRING" },
            landedPricePerUnit: { type: "NUMBER" },
            pros: {
              type: "ARRAY",
              items: { type: "STRING" },
            },
            redFlags: {
              type: "ARRAY",
              items: { type: "STRING" },
            },
            shortReason: { type: "STRING" },
          },
          required: [
            "id",
            "finalRank",
            "finalScore",
            "bestVariantName",
            "bestVariantPrice",
            "landedCost",
            "normalizedUnit",
            "landedPricePerUnit",
            "pros",
            "redFlags",
            "shortReason",
          ],
        },
      },
    },
    required: ["executiveRecommendation", "items"],
  };

  function escPipeCell(v) {
    if (v == null || v === "") return "";
    return String(v).replace(/[\r\n|]+/g, " ").replace(/\s{2,}/g, " ").trim();
  }

  function buildQuickScanPrompt({ searchQuery, marketplace, customPrompt, items }) {
    const header = "id|title|price|max|rat|sold|loc|badge|unit|rpUnit|ambig";
    const rows = (Array.isArray(items) ? items : []).map((it) => {
      const maxVal =
        it.maxPrice && Number(it.maxPrice) !== Number(it.price) ? it.maxPrice : "";
      const ratVal = it.rating ? it.rating : "";
      const soldVal = it.soldCount ? it.soldCount : "";
      const unitVal = it.normalizedUnit || "";
      const rpUnitVal = it.estimatedPricePerUnit ? it.estimatedPricePerUnit : "";
      const ambigVal = it.needsDeepInspect ? "1" : "0";
      return [
        escPipeCell(it.id),
        escPipeCell(it.title),
        escPipeCell(it.price || ""),
        escPipeCell(maxVal),
        escPipeCell(ratVal),
        escPipeCell(soldVal),
        escPipeCell(it.location || ""),
        escPipeCell(it.shopBadge || ""),
        escPipeCell(unitVal),
        escPipeCell(rpUnitVal),
        ambigVal,
      ].join("|");
    });

    return [
      `Kamu adalah analis belanja marketplace Indonesia (Shopee & Tokopedia).`,
      `Marketplace: ${marketplace || "unknown"}`,
      `Query Pencarian: "${searchQuery || ""}"`,
      `Kriteria/Catatan User: "${customPrompt || "Tidak ada catatan khusus, cari nilai terbaik (harga per unit, kualitas, rating, reputasi toko)."}"`,
      ``,
      `Tugas untuk SETIAP baris kandidat (kolom kosong = tidak tersedia, ambig=1 artinya indikasi multi-varian/ambigu):`,
      `1. Tentukan isRelevant (false jika produk nyasar, aksesoris, masker/skincare saat cari makanan, dll., atau melanggar kriteria user).`,
      `2. Beri categoryTag singkat (contoh: cair_pasteurisasi, bubuk, non_relevan, ori, dll.).`,
      `3. Normalisasi satuan ke 100g, 100ml, atau pcs (jika tidak bisa diketahui isi string kosong dan 0). Hitung estimatedPricePerUnit (Rp per satuan normalisasi).`,
      `4. Tandai needsDeepInspect=true bila judul ambigu, rentang harga (max terisi), multi-varian ukuran (seperti 250g/500g/1kg), atau berat bersih tidak jelas.`,
      `5. Beri worthItScore 0-100 (0 jika isRelevant=false) dan shortReason 1 kalimat ringkas bahasa Indonesia.`,
      `6. Tulis summary 1-2 kalimat hasil pemindaian awal.`,
      ``,
      `Daftar Kandidat (Pipe Table):`,
      header,
      ...rows,
    ].join("\n");
  }

  function buildDeepRerankPrompt({ searchQuery, marketplace, customPrompt, pdpItems }) {
    const compact = (Array.isArray(pdpItems) ? pdpItems : []).map((it) => {
      const obj = {
        id: it.id,
        title: it.title,
        variants: (Array.isArray(it.variants) ? it.variants : []).slice(0, 15),
        shippingCost: it.shippingCost == null ? null : it.shippingCost,
        description: cleanProductDescription(it.description || "", 1200),
        reviews: (Array.isArray(it.reviews) ? it.reviews : []).slice(0, 10),
      };
      if (it.shopName) obj.shopName = it.shopName;
      if (it.shopBadge) obj.shopBadge = it.shopBadge;
      const city = it.location || it.shopCity || "";
      if (city) obj.shopCity = city;
      if (it.rating) obj.rating = it.rating;
      if (it.soldCount) obj.soldCount = it.soldCount;
      if (it.shippingText) obj.shippingText = it.shippingText;
      return obj;
    });

    return [
      `Kamu adalah analis nilai produk mendalam untuk Shopee & Tokopedia.`,
      `Marketplace: ${marketplace || "unknown"}`,
      `Query Pencarian: "${searchQuery || ""}"`,
      `Kriteria/Catatan User: "${customPrompt || "Pilih produk & varian spesifik paling worth-it berdasarkan landed cost (harga varian + ongkir) per unit, reputasi toko, dan review kritis."}"`,
      ``,
      `Tugas untuk SETIAP produk hasil inspeksi PDP:`,
      `1. Pilih SATU varian spesifik terbaik yang tersedia (inStock != false) dan sesuai kriteria user.`,
      `2. Hitung landedCost = bestVariantPrice + estimatedShipping (gunakan 0 jika Gratis Ongkir atau jika ongkir tidak tersedia, catat di shortReason bila ongkir tidak terdeteksi).`,
      `3. Hitung landedPricePerUnit sesuai normalizedUnit (100g, 100ml, atau pcs).`,
      `4. Ekstrak pros (maks 3 poin singkat) dan redFlags (maks 4 poin masalah nyata dari deskripsi atau review bintang 1-3, misal basi di jalan, bocor, berat kurang, packing buruk, palsu).`,
      `5. Urutkan finalRank mulai dari 1 (terbaik) dengan finalScore 0-100.`,
      `6. Tulis executiveRecommendation (2-3 kalimat tegas): sebutkan produk & varian mana yang harus dipilih dan alasannya.`,
      ``,
      `Data PDP Lengkap JSON:`,
      JSON.stringify(compact),
    ].join("\n");
  }

  async function generateMultimodal({
    apiKey,
    model = "gemini-helium",
    thinkingLevel = "high",
    systemInstruction = "",
    contents = [],
    maxOutputTokens = 32768,
    signal,
    retries = 2,
  }) {
    const cleanKey = String(apiKey || "").trim();
    if (!cleanKey) throw new Error("API Key Google AI Studio belum diisi di Settings.");
    const cleanModel = String(model || "gemini-helium").trim();
    const normThink = normalizeThinkingLevel(cleanModel, thinkingLevel);
    const url = `${API_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent`;

    const body = {
      contents: Array.isArray(contents) ? contents : [],
      generationConfig: {
        maxOutputTokens,
        thinkingConfig: {
          thinkingLevel: normThink.level,
        },
      },
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }

    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (signal && signal.aborted) {
        throw new Error("Permintaan dibatalkan.");
      }
      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": cleanKey,
          },
          body: JSON.stringify(body),
          signal,
        });
        const respJson = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const apiMsg = respJson?.error?.message || `HTTP ${resp.status}`;
          const retryable = resp.status === 429 || resp.status >= 500;
          if (retryable && attempt < retries) {
            await sleepWithSignal(800 * Math.pow(2, attempt), signal);
            continue;
          }
          throw new Error(`Gemini API ${resp.status}: ${apiMsg}`);
        }
        const text = extractNonThoughtText(respJson);
        const { usage, estimatedCostUsd } = computeUsageAndCost(cleanModel, respJson.usageMetadata);
        return {
          text,
          usage,
          estimatedCostUsd,
          model: cleanModel,
          effectiveThinkingLevel: normThink.level,
          thinkingAdjusted: normThink.adjusted,
          supportedLevels: normThink.supportedLevels,
        };
      } catch (err) {
        if (err && (err.name === "AbortError" || err.message === "Permintaan dibatalkan.")) {
          throw new Error("Permintaan dibatalkan.");
        }
        lastError = err;
        if (attempt < retries && /HTTP (429|5\d\d)|network|fetch/i.test(String(err.message || ""))) {
          await sleepWithSignal(800 * Math.pow(2, attempt), signal);
          continue;
        }
        break;
      }
    }
    throw lastError || new Error("Permintaan multimodal Gemini gagal.");
  }

  const api = {
    API_BASE,
    MODEL_CAPABILITIES,
    getModelCapabilities,
    normalizeThinkingLevel,
    resolveTaskConfig,
    cleanProductDescription,
    fetchAvailableModels,
    generateStructuredJson,
    generateMultimodal,
    testConnection,
    QUICK_SCAN_SCHEMA,
    DEEP_RERANK_SCHEMA,
    buildQuickScanPrompt,
    buildDeepRerankPrompt,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.__vortexGeminiClient = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
