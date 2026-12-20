(() => {
  "use strict";

  const ANALYZER_SETTINGS_KEY = "vortexAnalyzerSettings";
  const DEFAULT_AZ_SETTINGS = {
    apiKey: "",
    model: "gemini-helium",
    customModel: "",
    thinkingLevel: "high",
    smartThinking: true,
    useFastModelForLightTasks: true,
    fastModel: "gemini-3.5-flash-lite",
    topN: 5,
    delayMinMs: 1500,
    delayMaxMs: 3500,
    skipAds: true,
    minRating: 4.5,
    promptHistory: [],
    discoveredModels: [],
  };

  const state = {
    tabId: null,
    domain: "",
    isMarketplace: false,
    mode: "quick", // quick | deep
    settings: { ...DEFAULT_AZ_SETTINGS },
    scanState: null,
    selectedIds: new Set(),
    expandedIds: new Set(),
    pollTimer: null,
  };

  const els = {
    tabMedia: document.getElementById("tab-media"),
    tabAnalyzer: document.getElementById("tab-analyzer"),
    modeQuick: document.getElementById("btn-az-mode-quick"),
    modeDeep: document.getElementById("btn-az-mode-deep"),
    btnRun: document.getElementById("btn-az-run"),
    btnStop: document.getElementById("btn-az-stop"),
    btnClear: document.getElementById("btn-az-clear"),
    prompt: document.getElementById("az-prompt"),
    promptHistory: document.getElementById("az-prompt-history"),
    progressBox: document.getElementById("az-progress"),
    progressText: document.getElementById("az-progress-text"),
    progressFill: document.getElementById("az-progress-fill"),
    execRec: document.getElementById("az-exec-rec"),
    actionBar: document.getElementById("az-action-bar"),
    summaryText: document.getElementById("az-summary-text"),
    btnDeepSelected: document.getElementById("btn-az-deep-selected"),
    results: document.getElementById("az-results"),
    footer: document.getElementById("az-footer"),
    usageText: document.getElementById("az-usage-text"),
    btnCopyMd: document.getElementById("btn-az-copy-md"),
    btnExportCsv: document.getElementById("btn-az-export-csv"),
    // Settings fields
    setKey: document.getElementById("set-ai-key"),
    btnToggleKey: document.getElementById("btn-toggle-ai-key"),
    btnTestConn: document.getElementById("btn-test-ai-conn"),
    testStatus: document.getElementById("ai-test-status"),
    setModel: document.getElementById("set-ai-model"),
    setCustomModel: document.getElementById("set-ai-custom-model"),
    setThinking: document.getElementById("set-ai-thinking"),
    setSmartThinking: document.getElementById("set-ai-smart-thinking"),
    setUseFast: document.getElementById("set-ai-use-fast"),
    setFastModel: document.getElementById("set-ai-fast-model"),
    dailyUsageText: document.getElementById("ai-daily-usage-text"),
    btnResetDailyUsage: document.getElementById("btn-reset-daily-usage"),
    setTopN: document.getElementById("set-ai-topn"),
    setDelayMin: document.getElementById("set-ai-delay-min"),
    setDelayMax: document.getElementById("set-ai-delay-max"),
    setMinRating: document.getElementById("set-ai-min-rating"),
    setSkipAds: document.getElementById("set-ai-skip-ads"),
  };

  const parser = globalThis.__vortexPriceParser;
  const gemini = globalThis.__vortexGeminiClient;

  function sendRuntime(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(resp || { ok: false, error: "No response" });
      });
    });
  }

  function setFeedback(text, kind) {
    if (window.__vortexPopup && typeof window.__vortexPopup.setFeedback === "function") {
      window.__vortexPopup.setFeedback(text, kind);
    }
  }

  function isMarketplaceHost(hostname) {
    const h = String(hostname || "").toLowerCase();
    return h.includes("shopee.co.id") || h.includes("tokopedia.com");
  }

  function switchTab(view) {
    const isAz = view === "analyzer";
    els.tabMedia.classList.toggle("active", !isAz);
    els.tabMedia.setAttribute("aria-selected", !isAz ? "true" : "false");
    els.tabAnalyzer.classList.toggle("active", isAz);
    els.tabAnalyzer.setAttribute("aria-selected", isAz ? "true" : "false");
    if (window.__vortexPopup && typeof window.__vortexPopup.setActiveView === "function") {
      window.__vortexPopup.setActiveView(isAz ? "analyzer" : "media");
    }
    if (isAz && typeof state.tabId === "number") {
      refreshScanState();
    }
  }

  function getSelectedModelId() {
    const custom = String((els.setCustomModel && els.setCustomModel.value) || "").trim();
    return custom || String((els.setModel && els.setModel.value) || "gemini-helium").trim();
  }

  function syncThinkingOptions() {
    if (!gemini || !els.setThinking) return;
    const modelId = getSelectedModelId();
    const caps = gemini.getModelCapabilities(modelId);
    const prev = els.setThinking.value;
    let clamped = false;

    Array.from(els.setThinking.options).forEach((opt) => {
      const supported = caps.levels.includes(opt.value);
      opt.disabled = !supported;
      opt.hidden = false;
    });

    if (!caps.levels.includes(prev)) {
      const norm = gemini.normalizeThinkingLevel(modelId, prev);
      els.setThinking.value = norm.level;
      clamped = norm.adjusted;
    }

    if (clamped && els.testStatus) {
      els.testStatus.className = "test-status warn";
      els.testStatus.textContent = `Thinking level disesuaikan ke "${els.setThinking.value}" untuk ${modelId}.`;
    }
  }

  function appendModelsToSelect(selectEl, models) {
    if (!selectEl || !Array.isArray(models) || models.length === 0) return;
    const existing = new Set(Array.from(selectEl.options).map((o) => o.value));
    for (const m of models) {
      if (!m || existing.has(m)) continue;
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = `${m} (live)`;
      selectEl.appendChild(opt);
      existing.add(m);
    }
  }

  function appendDiscoveredModels(models) {
    appendModelsToSelect(els.setModel, models);
    appendModelsToSelect(els.setFastModel, models);
  }

  function populateSettingsUi() {
    const s = state.settings;
    els.setKey.value = s.apiKey || "";
    if (Array.isArray(s.discoveredModels) && s.discoveredModels.length > 0) {
      appendDiscoveredModels(s.discoveredModels);
    }
    const modelVal = s.model || "gemini-helium";
    if (!Array.from(els.setModel.options).some((o) => o.value === modelVal)) {
      const opt = document.createElement("option");
      opt.value = modelVal;
      opt.textContent = modelVal;
      els.setModel.appendChild(opt);
    }
    els.setModel.value = modelVal;
    els.setCustomModel.value = s.customModel || "";
    els.setThinking.value = s.thinkingLevel || "high";
    if (els.setSmartThinking) els.setSmartThinking.checked = s.smartThinking !== false;
    if (els.setUseFast) els.setUseFast.checked = s.useFastModelForLightTasks !== false;
    if (els.setFastModel) {
      const fastVal = s.fastModel || "gemini-3.5-flash-lite";
      if (!Array.from(els.setFastModel.options).some((o) => o.value === fastVal)) {
        const opt = document.createElement("option");
        opt.value = fastVal;
        opt.textContent = fastVal;
        els.setFastModel.appendChild(opt);
      }
      els.setFastModel.value = fastVal;
    }
    els.setTopN.value = String(Math.max(3, Math.min(12, Number(s.topN) || 5)));
    els.setDelayMin.value = String(Math.max(500, Math.min(10000, Number(s.delayMinMs) || 1500)));
    els.setDelayMax.value = String(Math.max(1000, Math.min(15000, Number(s.delayMaxMs) || 3500)));
    els.setMinRating.value = String(Number.isFinite(Number(s.minRating)) ? Number(s.minRating) : 4.5);
    els.setSkipAds.checked = s.skipAds !== false;
    syncThinkingOptions();
  }

  async function loadSettings() {
    const res = await chrome.storage.local.get(ANALYZER_SETTINGS_KEY);
    const saved = res && res[ANALYZER_SETTINGS_KEY];
    state.settings = {
      ...DEFAULT_AZ_SETTINGS,
      ...(saved && typeof saved === "object" ? saved : {}),
    };
    populateSettingsUi();
    renderPromptHistory();
  }

  async function saveSettingsFromUi() {
    const delayMin = Math.max(500, Math.min(10000, parseInt(els.setDelayMin.value, 10) || 1500));
    const delayMax = Math.max(delayMin, Math.min(15000, parseInt(els.setDelayMax.value, 10) || 3500));
    const modelId = getSelectedModelId();
    const normThink = gemini
      ? gemini.normalizeThinkingLevel(modelId, els.setThinking.value)
      : { level: els.setThinking.value || "high" };

    const next = {
      ...state.settings,
      apiKey: String(els.setKey.value || "").trim(),
      model: els.setModel.value || "gemini-helium",
      customModel: String(els.setCustomModel.value || "").trim(),
      thinkingLevel: normThink.level,
      smartThinking: els.setSmartThinking ? Boolean(els.setSmartThinking.checked) : true,
      useFastModelForLightTasks: els.setUseFast ? Boolean(els.setUseFast.checked) : true,
      fastModel: els.setFastModel ? els.setFastModel.value || "gemini-3.5-flash-lite" : "gemini-3.5-flash-lite",
      topN: Math.max(3, Math.min(12, parseInt(els.setTopN.value, 10) || 5)),
      delayMinMs: delayMin,
      delayMaxMs: delayMax,
      minRating: Math.max(0, Math.min(5, parseFloat(els.setMinRating.value) || 0)),
      skipAds: Boolean(els.setSkipAds.checked),
    };
    state.settings = next;
    await chrome.storage.local.set({ [ANALYZER_SETTINGS_KEY]: next });
    populateSettingsUi();
  }

  async function resetSettings() {
    state.settings = { ...DEFAULT_AZ_SETTINGS };
    await chrome.storage.local.set({ [ANALYZER_SETTINGS_KEY]: state.settings });
    populateSettingsUi();
    els.testStatus.className = "test-status";
    els.testStatus.textContent = "Pengaturan AI direset ke default.";
  }

  async function savePromptHistory(promptText) {
    const clean = String(promptText || "").trim();
    if (!clean) return;
    const prev = Array.isArray(state.settings.promptHistory) ? state.settings.promptHistory : [];
    const next = [clean, ...prev.filter((p) => p !== clean)].slice(0, 5);
    state.settings.promptHistory = next;
    await chrome.storage.local.set({ [ANALYZER_SETTINGS_KEY]: state.settings });
    renderPromptHistory();
  }

  function renderPromptHistory() {
    const hist = Array.isArray(state.settings.promptHistory) ? state.settings.promptHistory : [];
    els.promptHistory.innerHTML = "";
    if (hist.length === 0) return;

    const lbl = document.createElement("span");
    lbl.className = "az-chips-label";
    lbl.textContent = "Riwayat:";
    els.promptHistory.appendChild(lbl);

    for (const p of hist) {
      const wrap = document.createElement("span");
      wrap.className = "az-chip-wrap";

      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "az-chip";
      chip.title = `Klik untuk pakai kembali: ${p}`;
      chip.textContent = p.length > 30 ? `${p.slice(0, 30)}...` : p;
      chip.addEventListener("click", () => {
        els.prompt.value = p;
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "az-chip-del";
      delBtn.title = "Hapus dari riwayat";
      delBtn.setAttribute("aria-label", `Hapus riwayat: ${p}`);
      delBtn.textContent = "\u00d7";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const cur = Array.isArray(state.settings.promptHistory) ? state.settings.promptHistory : [];
        state.settings.promptHistory = cur.filter((x) => x !== p);
        await chrome.storage.local.set({ [ANALYZER_SETTINGS_KEY]: state.settings });
        renderPromptHistory();
      });

      wrap.append(chip, delBtn);
      els.promptHistory.appendChild(wrap);
    }
  }

  function setMode(mode) {
    state.mode = mode === "deep" ? "deep" : "quick";
    els.modeQuick.classList.toggle("active", state.mode === "quick");
    els.modeDeep.classList.toggle("active", state.mode === "deep");
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
      await refreshScanState();
    }, 650);
  }

  function updateSelectedButton() {
    const count = state.selectedIds.size;
    els.btnDeepSelected.textContent = `Deep Scan Selected (${count})`;
    els.btnDeepSelected.disabled = count === 0;
  }

  function renderScanState(st) {
    state.scanState = st || null;
    const status = (st && st.status) || "idle";
    const isRunning = status === "running_quick" || status === "running_deep";

    els.btnRun.classList.toggle("hidden", isRunning);
    els.btnStop.classList.toggle("hidden", !isRunning);
    els.btnClear.disabled = isRunning;

    if (isRunning) {
      startPolling();
      els.progressBox.classList.remove("hidden");
      els.progressText.textContent = st.phaseText || "Memproses...";
      const total = Number(st.progressTotal) || 0;
      const done = Number(st.progressDone) || 0;
      const pct = status === "running_quick" ? 30 : total > 0 ? Math.round((done / total) * 100) : 15;
      els.progressFill.style.width = `${Math.max(8, Math.min(100, pct))}%`;
    } else {
      stopPolling();
      els.progressBox.classList.add("hidden");
    }

    if (st && st.customPrompt && !els.prompt.value) {
      els.prompt.value = st.customPrompt;
    }

    if (st && st.executiveRecommendation) {
      els.execRec.classList.remove("hidden");
      els.execRec.textContent = st.executiveRecommendation;
    } else {
      els.execRec.classList.add("hidden");
    }

    const items = Array.isArray(st && st.results) ? st.results : [];
    if (status === "error" && st && st.error) {
      els.results.innerHTML = "";
      const errBox = document.createElement("div");
      errBox.className = "empty-box";
      errBox.style.borderColor = "rgba(244,63,94,0.5)";
      errBox.style.color = "#fda4af";
      errBox.textContent = `Gagal: ${st.error}`;
      els.results.appendChild(errBox);
      els.actionBar.classList.add("hidden");
      els.footer.classList.add("hidden");
      return;
    }

    if (items.length === 0) {
      els.actionBar.classList.add("hidden");
      els.footer.classList.add("hidden");
      if (!isRunning) {
        els.results.innerHTML =
          status === "cancelled"
            ? '<div class="empty-box">Scan dibatalkan. Klik Scan untuk mengulang.</div>'
            : '<div class="empty-box">Buka halaman pencarian Shopee / Tokopedia lalu klik Scan.</div>';
      }
      return;
    }

    // Auto-select Top-N + ambiguous candidates on first render after 1-Scan
    if (state.selectedIds.size === 0 && status === "quick_done") {
      const topN = Math.max(3, Math.min(12, Number(state.settings.topN) || 5));
      const rel = items.filter((x) => x.isRelevant !== false);
      rel.slice(0, topN).forEach((x) => state.selectedIds.add(x.id));
      rel
        .slice(topN)
        .filter((x) => x.needsDeepInspect)
        .slice(0, 3)
        .forEach((x) => state.selectedIds.add(x.id));
    }

    els.actionBar.classList.remove("hidden");
    const relCount = items.filter((x) => x.isRelevant !== false).length;
    els.summaryText.textContent = `${relCount} relevan (${st.usedModel || "offline"})`;
    updateSelectedButton();

    const frag = document.createDocumentFragment();
    for (const item of items) {
      const card = document.createElement("article");
      const rank = item.finalRank || item.rank || null;
      const score = Math.round(
        Number(item.finalScore != null ? item.finalScore : item.worthItScore) || 0
      );
      const hasRedFlags = Array.isArray(item.redFlags) && item.redFlags.length > 0;
      card.className = "az-card";
      if (item.isRelevant === false) card.classList.add("is-irrelevant");
      else if (hasRedFlags) card.classList.add("is-flagged");
      else if (rank && rank <= 3) card.classList.add("is-top");

      const head = document.createElement("div");
      head.className = "az-card-head";

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = state.selectedIds.has(item.id);
      chk.setAttribute("aria-label", `Pilih ${item.title || item.id} untuk Deep Scan`);
      chk.addEventListener("change", () => {
        if (chk.checked) state.selectedIds.add(item.id);
        else state.selectedIds.delete(item.id);
        updateSelectedButton();
      });

      const mainCol = document.createElement("div");
      mainCol.className = "az-card-main";

      const badges = document.createElement("div");
      badges.className = "az-badges";

      const addBadge = (txt, cls) => {
        const b = document.createElement("span");
        b.className = `az-badge mono ${cls}`;
        b.textContent = txt;
        badges.appendChild(b);
      };

      if (item.isRelevant === false) {
        addBadge("SKIP", "az-badge-sl");
      } else if (rank && rank <= 3 && !hasRedFlags) {
        addBadge(`#${rank} BEST`, "az-badge-em");
      } else if (rank) {
        addBadge(`#${rank}`, "az-badge-sl");
      }
      if (item.isRelevant !== false) {
        addBadge(`${score}/100`, score >= 75 ? "az-badge-em" : score >= 50 ? "az-badge-am" : "az-badge-rs");
      }
      if (item.needsDeepInspect && !item.deepInspected) {
        addBadge("Cek Varian", "az-badge-am");
      }
      if (hasRedFlags) {
        addBadge(`${item.redFlags.length} Red Flag`, "az-badge-rs");
      }
      if (item.categoryTag && item.categoryTag !== "umum") {
        addBadge(item.categoryTag, "az-badge-sl");
      }

      const titleEl = document.createElement("div");
      titleEl.className = "az-title";
      titleEl.textContent = item.title || "Produk";

      const metricsEl = document.createElement("div");
      metricsEl.className = "az-metrics mono";
      const fmtRp = parser ? parser.formatRupiah : (n) => `Rp ${n}`;
      const priceShown = item.bestVariantPrice || item.price;
      const unitShown = item.landedPricePerUnit || item.estimatedPricePerUnit;
      const metricParts = [];
      if (priceShown) metricParts.push(fmtRp(priceShown));
      if (item.estimatedShipping === 0) metricParts.push("Gratis Ongkir");
      else if (item.estimatedShipping > 0) metricParts.push(`+${fmtRp(item.estimatedShipping)} ongkir`);
      if (unitShown && item.normalizedUnit) metricParts.push(`${fmtRp(unitShown)}/${item.normalizedUnit}`);
      if (item.rating > 0) metricParts.push(`*${item.rating}`);
      if (item.soldCount > 0) metricParts.push(`${item.soldCount} terjual`);
      metricsEl.textContent = metricParts.join(" | ");

      const reasonEl = document.createElement("div");
      reasonEl.className = "az-reason";
      reasonEl.textContent = item.bestVariantName
        ? `Varian: ${item.bestVariantName} - ${item.shortReason || ""}`
        : item.shortReason || "";

      mainCol.append(badges, titleEl, metricsEl, reasonEl);
      head.append(chk, mainCol);

      const actions = document.createElement("div");
      actions.className = "az-card-actions";

      const btnLihat = document.createElement("button");
      btnLihat.type = "button";
      btnLihat.className = "btn btn-secondary btn-sm";
      btnLihat.textContent = "Lihat";
      btnLihat.addEventListener("click", () => {
        if (typeof state.tabId === "number") {
          chrome.tabs.sendMessage(state.tabId, { type: "PRICE_SCROLL_HIGHLIGHT", id: item.id });
        }
      });

      const btnBuka = document.createElement("button");
      btnBuka.type = "button";
      btnBuka.className = "btn btn-secondary btn-sm";
      btnBuka.textContent = "Buka";
      btnBuka.addEventListener("click", () => {
        if (item.url) chrome.tabs.create({ url: item.url, active: true });
      });

      const btnDetail = document.createElement("button");
      btnDetail.type = "button";
      btnDetail.className = "btn btn-secondary btn-sm";
      const isExpanded = state.expandedIds.has(item.id);
      btnDetail.textContent = isExpanded ? "Tutup" : "Detail";

      const detailBox = document.createElement("div");
      detailBox.className = isExpanded ? "az-detail" : "az-detail hidden";

      if (isExpanded) {
        const metaLine = document.createElement("div");
        metaLine.className = "mono";
        metaLine.textContent = `Toko: ${item.shopName || item.shopBadge || "-"} (${item.shopCity || item.location || "-"})`;
        detailBox.appendChild(metaLine);

        if (Array.isArray(item.variants) && item.variants.length > 0) {
          const vLabel = document.createElement("strong");
          vLabel.textContent = `Varian (${item.variants.length}):`;
          detailBox.appendChild(vLabel);
          const vUl = document.createElement("ul");
          for (const v of item.variants.slice(0, 10)) {
            const li = document.createElement("li");
            li.className = "mono";
            li.textContent = `${v.name}: ${v.inStock === false ? "Habis" : fmtRp(v.price)}`;
            vUl.appendChild(li);
          }
          detailBox.appendChild(vUl);
        }
        if (Array.isArray(item.pros) && item.pros.length > 0) {
          const pLabel = document.createElement("strong");
          pLabel.style.color = "#6ee7b7";
          pLabel.textContent = "Pros:";
          detailBox.appendChild(pLabel);
          const pUl = document.createElement("ul");
          item.pros.forEach((p) => {
            const li = document.createElement("li");
            li.textContent = p;
            pUl.appendChild(li);
          });
          detailBox.appendChild(pUl);
        }
        if (Array.isArray(item.redFlags) && item.redFlags.length > 0) {
          const rLabel = document.createElement("strong");
          rLabel.style.color = "#fda4af";
          rLabel.textContent = "Red Flags:";
          detailBox.appendChild(rLabel);
          const rUl = document.createElement("ul");
          item.redFlags.forEach((rf) => {
            const li = document.createElement("li");
            li.textContent = rf;
            rUl.appendChild(li);
          });
          detailBox.appendChild(rUl);
        }
      }

      btnDetail.addEventListener("click", () => {
        if (state.expandedIds.has(item.id)) state.expandedIds.delete(item.id);
        else state.expandedIds.add(item.id);
        renderScanState(state.scanState);
      });

      actions.append(btnLihat, btnBuka, btnDetail);
      card.append(head, actions, detailBox);
      frag.appendChild(card);
    }

    els.results.innerHTML = "";
    els.results.appendChild(frag);

    els.footer.classList.remove("hidden");
    const u = (st && st.usage) || {};
    const cost = Number((st && st.estimatedCostUsd) || 0);
    els.usageText.textContent = `In: ${u.promptTokenCount || 0} | Thk: ${u.thoughtsTokenCount || 0} | Out: ${u.candidatesTokenCount || 0} | $${cost.toFixed(4)}`;
  }

  async function refreshDailyUsage() {
    if (!els.dailyUsageText) return;
    const res = await sendRuntime({ type: "VORTEX_GET_DAILY_USAGE" });
    if (res && res.ok && res.usage) {
      const u = res.usage;
      els.dailyUsageText.textContent = `Hari ini: ${u.totalTokens || 0} tok (In:${u.promptTokens || 0} Thk:${u.thoughtTokens || 0} Out:${u.outputTokens || 0}) | $${Number(u.estimatedCostUsd || 0).toFixed(4)}`;
    }
  }

  async function refreshScanState() {
    if (typeof state.tabId !== "number") return;
    const res = await sendRuntime({ type: "PRICE_GET_STATE", tabId: state.tabId });
    if (res && res.ok) {
      renderScanState(res.state);
    }
  }

  async function handleTestConnection() {
    const apiKey = String(els.setKey.value || "").trim();
    const model = getSelectedModelId();
    const thinkingLevel = els.setThinking.value || "high";
    els.btnTestConn.disabled = true;
    els.btnTestConn.textContent = "Testing...";
    els.testStatus.className = "test-status";
    els.testStatus.textContent = `Menguji ${model} (${thinkingLevel})...`;

    try {
      const res = await sendRuntime({
        type: "PRICE_TEST_CONNECTION",
        apiKey,
        model,
        thinkingLevel,
      });
      if (res && Array.isArray(res.availableModels) && res.availableModels.length > 0) {
        appendDiscoveredModels(res.availableModels);
        state.settings.discoveredModels = res.availableModels;
        await chrome.storage.local.set({ [ANALYZER_SETTINGS_KEY]: state.settings });
      }
      if (res && res.ok) {
        els.setThinking.value = res.effectiveThinkingLevel || thinkingLevel;
        syncThinkingOptions();
        const extra = res.thinkingAdjusted ? ` (adjusted from ${thinkingLevel})` : "";
        const mCount = Array.isArray(res.availableModels) ? res.availableModels.length : 0;
        els.testStatus.className = "test-status ok";
        els.testStatus.textContent = `OK ${res.latencyMs}ms | ${res.model} @ ${res.effectiveThinkingLevel}${extra}${mCount ? ` | ${mCount} models loaded` : ""}`;
      } else {
        els.testStatus.className = "test-status err";
        els.testStatus.textContent = `Gagal: ${(res && res.error) || "Unknown error"}`;
      }
    } finally {
      els.btnTestConn.disabled = false;
      els.btnTestConn.textContent = "Test Connection";
    }
  }

  function bindEvents() {
    els.tabMedia.addEventListener("click", () => switchTab("media"));
    els.tabAnalyzer.addEventListener("click", () => switchTab("analyzer"));
    els.modeQuick.addEventListener("click", () => setMode("quick"));
    els.modeDeep.addEventListener("click", () => setMode("deep"));

    els.setModel.addEventListener("change", syncThinkingOptions);
    els.setCustomModel.addEventListener("input", syncThinkingOptions);

    els.btnToggleKey.addEventListener("click", () => {
      const isPwd = els.setKey.type === "password";
      els.setKey.type = isPwd ? "text" : "password";
      els.btnToggleKey.textContent = isPwd ? "Hide" : "Show";
    });

    els.btnTestConn.addEventListener("click", handleTestConnection);

    els.btnRun.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      const customPrompt = String(els.prompt.value || "").trim();
      await savePromptHistory(customPrompt);
      state.selectedIds.clear();
      state.expandedIds.clear();

      els.progressBox.classList.remove("hidden");
      els.progressText.textContent =
        state.mode === "deep" ? "Memulai 2-Scan (Quick -> Deep)..." : "Memulai 1-Scan...";
      els.progressFill.style.width = "12%";
      els.btnRun.classList.add("hidden");
      els.btnStop.classList.remove("hidden");
      startPolling();

      const res = await sendRuntime({
        type: "PRICE_QUICK_SCAN",
        tabId: state.tabId,
        customPrompt,
        chainDeep: state.mode === "deep",
      });
      if (res && res.state) {
        renderScanState(res.state);
      } else {
        stopPolling();
        setFeedback(`Scan gagal: ${(res && res.error) || "Error"}`, "err");
      }
    });

    els.btnDeepSelected.addEventListener("click", async () => {
      if (typeof state.tabId !== "number" || state.selectedIds.size === 0) return;
      const customPrompt = String(els.prompt.value || "").trim();
      await savePromptHistory(customPrompt);
      els.btnRun.classList.add("hidden");
      els.btnStop.classList.remove("hidden");
      startPolling();

      const res = await sendRuntime({
        type: "PRICE_DEEP_SCAN",
        tabId: state.tabId,
        selectedIds: Array.from(state.selectedIds),
        customPrompt,
      });
      if (res && res.state) {
        renderScanState(res.state);
      } else {
        stopPolling();
        setFeedback(`Deep Scan gagal: ${(res && res.error) || "Error"}`, "err");
      }
    });

    els.btnStop.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      await sendRuntime({ type: "PRICE_CANCEL_SCAN", tabId: state.tabId });
      await refreshScanState();
      setFeedback("Scan dibatalkan.", "ok");
    });

    els.btnClear.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      stopPolling();
      state.selectedIds.clear();
      state.expandedIds.clear();
      const res = await sendRuntime({ type: "PRICE_CLEAR_STATE", tabId: state.tabId });
      if (res && res.state) renderScanState(res.state);
      setFeedback("Hasil Analyzer dan badge dibersihkan.", "ok");
    });

    els.btnCopyMd.addEventListener("click", async () => {
      if (!parser || !state.scanState) return;
      const md = parser.formatMarkdownReport(state.scanState);
      try {
        await navigator.clipboard.writeText(md);
        setFeedback("Laporan Markdown disalin ke clipboard.", "ok");
      } catch (err) {
        setFeedback(`Gagal menyalin: ${err.message}`, "err");
      }
    });

    els.btnExportCsv.addEventListener("click", () => {
      if (!parser || !state.scanState) return;
      const csv = parser.formatCsvReport(state.scanState);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const q = String(state.scanState.searchQuery || "marketplace")
        .replace(/[^a-z0-9]+/gi, "_")
        .slice(0, 40);
      chrome.downloads.download({
        url,
        filename: `Vortex/Analyzer/vortex_${q}.csv`,
        conflictAction: "uniquify",
      });
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      setFeedback("Export CSV disimpan ke Downloads/Vortex/Analyzer/.", "ok");
    });
  }

  async function init() {
    if (els.btnResetDailyUsage) {
      els.btnResetDailyUsage.addEventListener("click", async () => {
        const res = await sendRuntime({ type: "VORTEX_RESET_DAILY_USAGE" });
        if (res && res.ok && els.dailyUsageText) {
          els.dailyUsageText.textContent = "Hari ini: 0 tok | $0.0000";
          setFeedback("Counter token harian direset.", "ok");
        }
      });
    }

    if (window.__vortexPopup && window.__vortexPopup.hooks) {
      window.__vortexPopup.hooks.onSettingsToggle = (open) => {
        if (open) {
          populateSettingsUi();
          refreshDailyUsage();
        }
      };
      window.__vortexPopup.hooks.onSettingsSave = saveSettingsFromUi;
      window.__vortexPopup.hooks.onSettingsReset = resetSettings;
    }

    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.tabId = activeTab && typeof activeTab.id === "number" ? activeTab.id : null;
    if (activeTab && activeTab.url && activeTab.url.startsWith("http")) {
      try {
        state.domain = new URL(activeTab.url).hostname.toLowerCase();
      } catch (_) {}
    }
    state.isMarketplace = isMarketplaceHost(state.domain);

    bindEvents();
    await loadSettings();

    if (state.isMarketplace) {
      switchTab("analyzer");
    } else {
      await refreshScanState();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
