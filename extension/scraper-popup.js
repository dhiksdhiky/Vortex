(() => {
  "use strict";

  const SCRAPER_SESSION_KEY = "vortex_scraper_state_v1";

  const state = {
    tabId: null,
    isSidePanel: false,
    scraperState: null,
    pickingMode: "", // "" | "list" | "next"
    previewLimit: 25,
  };

  const els = {
    tabScrape: document.getElementById("tab-scrape"),
    btnDetect: document.getElementById("btn-sc-detect"),
    btnPick: document.getElementById("btn-sc-pick"),
    btnAppend: document.getElementById("btn-sc-append"),
    btnScroll: document.getElementById("btn-sc-scroll"),
    btnClear: document.getElementById("btn-sc-clear"),
    btnPickNext: document.getElementById("btn-sc-pick-next"),
    inputMaxPages: document.getElementById("sc-max-pages"),
    btnAutoNext: document.getElementById("btn-sc-auto-next"),
    btnStopNext: document.getElementById("btn-sc-stop-next"),
    btnHlToggle: document.getElementById("btn-sc-hl-toggle"),
    btnAiToggle: document.getElementById("btn-sc-ai-toggle"),
    metaRow: document.getElementById("sc-meta-row"),
    datasetSelect: document.getElementById("sc-dataset-select"),
    btnAiClean: document.getElementById("btn-sc-ai-clean"),
    btnAiHeaders: document.getElementById("btn-sc-ai-headers"),
    aiBar: document.getElementById("sc-ai-bar"),
    btnAiValidate: document.getElementById("btn-sc-ai-validate"),
    btnAiInsight: document.getElementById("btn-sc-ai-insight"),
    aiFilterInput: document.getElementById("sc-ai-filter-input"),
    btnAiFilter: document.getElementById("btn-sc-ai-filter"),
    btnResetFilter: document.getElementById("btn-sc-reset-filter"),
    validationBox: document.getElementById("sc-validation-box"),
    insightBox: document.getElementById("sc-insight-box"),
    insightBody: document.getElementById("sc-insight-body"),
    btnCloseInsight: document.getElementById("btn-sc-close-insight"),
    colsBox: document.getElementById("sc-cols"),
    previewWrap: document.getElementById("sc-preview-wrap"),
    exportRow: document.getElementById("sc-export-row"),
    statsText: document.getElementById("sc-stats-text"),
    btnCopyTsv: document.getElementById("btn-sc-copy-tsv"),
    btnCsv: document.getElementById("btn-sc-csv"),
    btnJson: document.getElementById("btn-sc-json"),
    btnCopyMd: document.getElementById("btn-sc-copy-md"),
    usageText: document.getElementById("sc-usage-text"),
    statusText: document.getElementById("sc-status-text"),
  };

  const scraper = globalThis.__vortexTableScraper;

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

  function getActiveDataset() {
    const st = state.scraperState;
    if (!st || !Array.isArray(st.datasets) || st.datasets.length === 0) return null;
    const idx = Math.max(0, Math.min(st.datasets.length - 1, Number(st.activeIndex) || 0));
    return st.datasets[idx] || null;
  }

  async function persistPatch(patch) {
    if (typeof state.tabId !== "number") return;
    const res = await sendRuntime({ type: "SCRAPER_UPDATE_STATE", tabId: state.tabId, patch });
    if (res && res.ok && res.state) {
      state.scraperState = res.state;
    }
  }

  function renderPreviewTable(ds) {
    els.previewWrap.innerHTML = "";
    if (!ds || !scraper) {
      const box = document.createElement("div");
      box.className = "empty-box";
      box.style.border = "0";
      box.textContent = "Klik Detect untuk mendeteksi tabel & list berulang, atau Pick List untuk memilih elemen langsung.";
      els.previewWrap.appendChild(box);
      return;
    }

    const { headers, rows } = scraper.getActiveProjection(ds);
    if (headers.length === 0 || rows.length === 0) {
      const box = document.createElement("div");
      box.className = "empty-box";
      box.style.border = "0";
      box.textContent = "Aktifkan minimal 1 kolom untuk melihat preview.";
      els.previewWrap.appendChild(box);
      return;
    }

    const table = document.createElement("table");
    table.className = "md-table";
    const thead = document.createElement("thead");
    const hTr = document.createElement("tr");
    const numTh = document.createElement("th");
    numTh.textContent = "#";
    numTh.className = "mono";
    hTr.appendChild(numTh);
    for (const h of headers) {
      const th = document.createElement("th");
      th.textContent = h;
      hTr.appendChild(th);
    }
    thead.appendChild(hTr);

    const tbody = document.createElement("tbody");
    const limit = Math.max(25, Math.min(500, Number(state.previewLimit) || 25));
    rows.slice(0, limit).forEach((r, rIdx) => {
      const tr = document.createElement("tr");
      const idxTd = document.createElement("td");
      idxTd.className = "mono";
      idxTd.style.color = "#64748b";
      idxTd.textContent = String(rIdx + 1);
      tr.appendChild(idxTd);
      for (const val of r) {
        const td = document.createElement("td");
        const s = String(val || "");
        td.textContent = s.length > 48 ? `${s.slice(0, 48)}...` : s;
        if (s.length > 48) td.title = s;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    table.append(thead, tbody);
    els.previewWrap.appendChild(table);

    if (rows.length > limit) {
      const bar = document.createElement("div");
      bar.className = "sc-preview-more";
      const note = document.createElement("span");
      note.className = "mono";
      note.textContent = `Tampil ${limit}/${rows.length} baris (Export = semua)`;
      const btns = document.createElement("div");
      btns.style.cssText = "display:flex;gap:4px;flex-shrink:0;";
      const btnMore = document.createElement("button");
      btnMore.type = "button";
      btnMore.className = "md-copy-mini";
      btnMore.textContent = "+50 Baris";
      btnMore.addEventListener("click", () => {
        state.previewLimit = Math.min(500, limit + 50);
        renderPreviewTable(ds);
      });
      btns.appendChild(btnMore);
      if (limit < 500) {
        const btnAll = document.createElement("button");
        btnAll.type = "button";
        btnAll.className = "md-copy-mini";
        btnAll.textContent = rows.length > 500 ? "Max 500" : "Semua";
        btnAll.addEventListener("click", () => {
          state.previewLimit = Math.min(rows.length, 500);
          renderPreviewTable(ds);
        });
        btns.appendChild(btnAll);
      }
      bar.append(note, btns);
      els.previewWrap.appendChild(bar);
    } else if (rows.length > 500) {
      const noteBar = document.createElement("div");
      noteBar.className = "sc-preview-more mono";
      noteBar.textContent = `Preview dibatasi 500 baris agar ringan; export tetap ${rows.length} baris penuh.`;
      els.previewWrap.appendChild(noteBar);
    }
  }

  function renderColumnsStrip(ds, activeIdx) {
    els.colsBox.innerHTML = "";
    if (!ds || !Array.isArray(ds.headers) || ds.headers.length === 0) {
      els.colsBox.classList.add("hidden");
      return;
    }
    els.colsBox.classList.remove("hidden");
    const enabled = Array.isArray(ds.enabledCols)
      ? ds.enabledCols
      : ds.headers.map(() => true);

    ds.headers.forEach((colName, cIdx) => {
      const chip = document.createElement("div");
      chip.className = "sc-col-chip";

      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = enabled[cIdx] !== false;
      chk.setAttribute("aria-label", `Toggle kolom ${colName}`);
      chk.addEventListener("change", () => {
        const datasets = [...state.scraperState.datasets];
        const nextEnabled = [...(datasets[activeIdx].enabledCols || ds.headers.map(() => true))];
        nextEnabled[cIdx] = chk.checked;
        datasets[activeIdx] = { ...datasets[activeIdx], enabledCols: nextEnabled };
        state.scraperState = { ...state.scraperState, datasets };
        renderPreviewTable(datasets[activeIdx]);
        updateStats(datasets[activeIdx]);
        persistPatch({ datasets });
      });

      const inp = document.createElement("input");
      inp.type = "text";
      inp.value = colName;
      inp.setAttribute("aria-label", `Nama kolom ${cIdx + 1}`);
      inp.addEventListener("change", () => {
        const datasets = [...state.scraperState.datasets];
        const nextHeaders = [...datasets[activeIdx].headers];
        nextHeaders[cIdx] = String(inp.value || "").trim() || `Col ${cIdx + 1}`;
        datasets[activeIdx] = { ...datasets[activeIdx], headers: nextHeaders };
        state.scraperState = { ...state.scraperState, datasets };
        renderPreviewTable(datasets[activeIdx]);
        persistPatch({ datasets });
      });

      chip.append(chk, inp);
      els.colsBox.appendChild(chip);
    });
  }

  function updateStats(ds) {
    if (!ds || !scraper) {
      els.statsText.textContent = "0 baris";
      return;
    }
    const { headers, rows } = scraper.getActiveProjection(ds);
    els.statsText.textContent = `${rows.length} baris x ${headers.length} kolom`;
  }

  function renderScraperState(st) {
    state.scraperState = st || null;
    const status = (st && st.status) || "idle";
    const paginating = status === "paginating";
    const picking = status === "picking";
    if (!picking) state.pickingMode = "";
    const busy = status === "working" || paginating;
    const datasets = Array.isArray(st && st.datasets) ? st.datasets : [];
    const hasDs = datasets.length > 0;

    els.btnDetect.disabled = busy;
    els.btnPick.disabled = busy;
    if (picking && state.pickingMode === "list") {
      els.btnPick.textContent = "Batal Pick";
      els.btnPick.classList.add("btn-danger");
      els.btnPick.classList.remove("btn-secondary");
    } else {
      els.btnPick.textContent = "Pick List";
      els.btnPick.classList.remove("btn-danger");
      els.btnPick.classList.add("btn-secondary");
    }
    els.btnAppend.disabled = busy || !hasDs;
    els.btnScroll.disabled = busy || !hasDs;
    if (els.btnAiClean) els.btnAiClean.disabled = busy || !hasDs;
    if (els.btnAiHeaders) els.btnAiHeaders.disabled = busy || !hasDs;
    if (els.btnAiValidate) els.btnAiValidate.disabled = busy || !hasDs;
    if (els.btnAiInsight) els.btnAiInsight.disabled = busy || !hasDs;
    if (els.btnAiFilter) els.btnAiFilter.disabled = busy || !hasDs;
    els.btnClear.disabled = paginating;

    const aiEnabled = Boolean(st && st.aiEnabled);
    if (els.btnAiToggle) {
      els.btnAiToggle.classList.toggle("is-on", aiEnabled);
      els.btnAiToggle.setAttribute("aria-pressed", aiEnabled ? "true" : "false");
      els.btnAiToggle.textContent = aiEnabled ? "AI: ON" : "AI: OFF";
    }
    const hlEnabled = !st || st.highlightEnabled !== false;
    if (els.btnHlToggle) {
      els.btnHlToggle.classList.toggle("is-on", hlEnabled);
      els.btnHlToggle.setAttribute("aria-pressed", hlEnabled ? "true" : "false");
    }
    if (els.aiBar) {
      els.aiBar.classList.toggle("hidden", !aiEnabled || !hasDs);
    }
    if (els.btnResetFilter) {
      const hasFilter = Boolean(st && Array.isArray(st.unfilteredRows));
      els.btnResetFilter.classList.toggle("hidden", !hasFilter);
    }
    if (els.btnPickNext) {
      els.btnPickNext.disabled = busy;
      const hasNextSel = Boolean(st && st.nextSelector);
      const isPickingNext = picking && state.pickingMode !== "list";
      els.btnPickNext.classList.toggle("btn-danger", isPickingNext);
      els.btnPickNext.classList.toggle("btn-secondary", !isPickingNext);
      els.btnPickNext.classList.toggle("btn-picked-active", hasNextSel && !isPickingNext);
      els.btnPickNext.textContent = isPickingNext ? "Batal Pick" : hasNextSel ? "Next Set" : "Pick Next";
      els.btnPickNext.title = isPickingNext
        ? "Klik untuk membatalkan mode pilih tombol Next"
        : hasNextSel
        ? `Selector tersimpan: ${st.nextLabel || st.nextSelector}`
        : "Pilih tombol Next secara manual jika auto-detect gagal";
    }
    if (els.btnAutoNext) {
      els.btnAutoNext.classList.toggle("hidden", paginating);
      els.btnAutoNext.disabled = busy || !hasDs;
    }
    if (els.btnStopNext) {
      els.btnStopNext.classList.toggle("hidden", !paginating);
    }

    els.statusText.textContent =
      status === "error"
        ? "Error"
        : paginating
        ? (st && st.statusMessage) || `Hal ${st.paginatePage || 1}/${st.paginateMax || 5}...`
        : status === "working"
        ? "Proses..."
        : status === "picking"
        ? "Pilih di tab..."
        : (st && st.statusMessage) || "Siap";

    const u = (st && st.usage) || {};
    const cost = Number((st && st.estimatedCostUsd) || 0);
    els.usageText.textContent = `In: ${u.promptTokenCount || 0} | Thk: ${u.thoughtsTokenCount || 0} | Out: ${u.candidatesTokenCount || 0} | $${cost.toFixed(4)}`;

    if (status === "error" && st && st.error) {
      els.metaRow.classList.add("hidden");
      if (els.aiBar) els.aiBar.classList.add("hidden");
      if (els.validationBox) els.validationBox.classList.add("hidden");
      if (els.insightBox) els.insightBox.classList.add("hidden");
      els.colsBox.classList.add("hidden");
      els.exportRow.classList.add("hidden");
      els.previewWrap.innerHTML = "";
      const errBox = document.createElement("div");
      errBox.className = "empty-box";
      errBox.style.border = "0";
      errBox.style.color = "#fda4af";
      errBox.textContent = `Gagal: ${st.error}`;
      els.previewWrap.appendChild(errBox);
      return;
    }

    if (!hasDs) {
      els.metaRow.classList.add("hidden");
      if (els.aiBar) els.aiBar.classList.add("hidden");
      if (els.validationBox) els.validationBox.classList.add("hidden");
      if (els.insightBox) els.insightBox.classList.add("hidden");
      els.colsBox.classList.add("hidden");
      els.exportRow.classList.add("hidden");
      renderPreviewTable(null);
      return;
    }

    // Validation panel
    if (els.validationBox) {
      const val = st && st.validation;
      if (val && typeof val === "object") {
        els.validationBox.classList.remove("hidden");
        const badCount = Array.isArray(val.invalidRowIndices) ? val.invalidRowIndices.length : 0;
        els.validationBox.classList.toggle("is-clean", badCount === 0 && (val.qualityScore || 0) >= 85);
        els.validationBox.innerHTML = "";
        const head = document.createElement("div");
        head.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;";
        const title = document.createElement("strong");
        title.className = "mono";
        title.textContent = `Skor Data: ${val.qualityScore || 0}/100`;
        head.appendChild(title);
        if (badCount > 0) {
          const dropBtn = document.createElement("button");
          dropBtn.type = "button";
          dropBtn.className = "btn btn-danger btn-sm";
          dropBtn.style.cssText = "height:21px;padding:0 7px;font-size:9.5px;";
          dropBtn.textContent = `Hapus Baris Invalid (${badCount})`;
          dropBtn.addEventListener("click", async () => {
            const res = await sendRuntime({ type: "SCRAPER_DROP_INVALID_ROWS", tabId: state.tabId });
            if (res && res.state) renderScraperState(res.state);
          });
          head.appendChild(dropBtn);
        }
        els.validationBox.appendChild(head);
        if (val.summary) {
          const p = document.createElement("div");
          p.textContent = val.summary;
          els.validationBox.appendChild(p);
        }
        if (Array.isArray(val.issues) && val.issues.length > 0) {
          const ul = document.createElement("ul");
          val.issues.forEach((it) => {
            const li = document.createElement("li");
            li.textContent = String(it);
            ul.appendChild(li);
          });
          els.validationBox.appendChild(ul);
        }
      } else {
        els.validationBox.classList.add("hidden");
      }
    }

    // Insight panel (Markdown viewer)
    if (els.insightBox && els.insightBody) {
      const md = st && st.insightMarkdown ? String(st.insightMarkdown).trim() : "";
      if (md) {
        els.insightBox.classList.remove("hidden");
        if (window.__vortexMdRenderer) {
          window.__vortexMdRenderer.renderMarkdownToEl(els.insightBody, md);
        } else {
          els.insightBody.textContent = md;
        }
      } else {
        els.insightBox.classList.add("hidden");
      }
    }

    const activeIdx = Math.max(0, Math.min(datasets.length - 1, Number(st.activeIndex) || 0));
    const ds = datasets[activeIdx];

    els.metaRow.classList.remove("hidden");
    els.exportRow.classList.remove("hidden");
    els.datasetSelect.innerHTML = "";
    datasets.forEach((d, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = d.label || `Dataset #${idx + 1}`;
      els.datasetSelect.appendChild(opt);
    });
    els.datasetSelect.value = String(activeIdx);

    renderColumnsStrip(ds, activeIdx);
    renderPreviewTable(ds);
    updateStats(ds);
  }

  async function refreshState() {
    if (typeof state.tabId !== "number") return;
    const res = await sendRuntime({ type: "SCRAPER_GET_STATE", tabId: state.tabId });
    if (res && res.ok) renderScraperState(res.state);
  }

  function downloadTextFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({
      url,
      filename: `Vortex/Scrape/${filename}`,
      conflictAction: "uniquify",
    });
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function getSlug() {
    return String((state.scraperState && state.scraperState.pageTitle) || "dataset")
      .replace(/[^a-z0-9]+/gi, "_")
      .slice(0, 36)
      .replace(/^_|_$/g, "") || "dataset";
  }

  function bindEvents() {
    els.tabScrape.addEventListener("click", () => {
      if (window.__vortexPopup && typeof window.__vortexPopup.setActiveView === "function") {
        window.__vortexPopup.setActiveView("scraper");
      }
      refreshState();
    });

    els.btnDetect.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      state.previewLimit = 25;
      els.statusText.textContent = "Mendeteksi...";
      els.btnDetect.disabled = true;
      const res = await sendRuntime({ type: "SCRAPER_DETECT", tabId: state.tabId });
      if (res && res.state) renderScraperState(res.state);
    });

    els.btnPick.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      if (state.scraperState && state.scraperState.status === "picking") {
        const cancelRes = await sendRuntime({ type: "SCRAPER_CANCEL_PICKER", tabId: state.tabId });
        state.pickingMode = "";
        if (cancelRes && cancelRes.state) renderScraperState(cancelRes.state);
        setFeedback("Pemilihan dibatalkan.", "ok");
        return;
      }
      state.pickingMode = "list";
      const res = await sendRuntime({ type: "SCRAPER_START_PICKER", tabId: state.tabId });
      if (res && res.ok) {
        if (!state.isSidePanel) {
          window.close();
        } else {
          await refreshState();
          setFeedback("Klik item list/tabel di tab (Esc / Klik kanan / Batal Pick untuk batal).", "ok");
        }
      } else {
        state.pickingMode = "";
        setFeedback(`Picker gagal: ${(res && res.error) || "Error"}`, "err");
      }
    });

    els.btnAppend.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      els.statusText.textContent = "Menambah...";
      const res = await sendRuntime({ type: "SCRAPER_APPEND_PAGE", tabId: state.tabId });
      if (res && res.state) renderScraperState(res.state);
    });

    els.btnScroll.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      els.statusText.textContent = "Scrolling...";
      const res = await sendRuntime({ type: "SCRAPER_AUTOSCROLL_APPEND", tabId: state.tabId });
      if (res && res.state) renderScraperState(res.state);
    });

    els.btnClear.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      state.previewLimit = 25;
      const res = await sendRuntime({ type: "SCRAPER_CLEAR_STATE", tabId: state.tabId });
      if (res && res.state) renderScraperState(res.state);
      setFeedback("Hasil Scrape dibersihkan.", "ok");
    });

    if (els.btnPickNext) {
      els.btnPickNext.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        if (state.scraperState && state.scraperState.status === "picking") {
          const cancelRes = await sendRuntime({ type: "SCRAPER_CANCEL_PICKER", tabId: state.tabId });
          state.pickingMode = "";
          if (cancelRes && cancelRes.state) renderScraperState(cancelRes.state);
          setFeedback("Pemilihan tombol Next dibatalkan.", "ok");
          return;
        }
        state.pickingMode = "next";
        const res = await sendRuntime({ type: "SCRAPER_START_NEXT_PICKER", tabId: state.tabId });
        if (res && res.ok) {
          if (!state.isSidePanel) {
            window.close();
          } else {
            await refreshState();
            setFeedback("Klik tombol Next di tab (Esc / Klik kanan / Batal Pick untuk batal).", "ok");
          }
        } else {
          state.pickingMode = "";
          setFeedback(`Pick Next gagal: ${(res && res.error) || "Error"}`, "err");
        }
      });
    }

    window.addEventListener("keydown", async (e) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      if (state.scraperState && state.scraperState.status === "picking" && typeof state.tabId === "number") {
        e.preventDefault();
        const cancelRes = await sendRuntime({ type: "SCRAPER_CANCEL_PICKER", tabId: state.tabId });
        state.pickingMode = "";
        if (cancelRes && cancelRes.state) renderScraperState(cancelRes.state);
        setFeedback("Pemilihan dibatalkan.", "ok");
      }
    });

    if (els.btnAutoNext) {
      els.btnAutoNext.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        const maxPages = Math.max(
          2,
          Math.min(20, parseInt(els.inputMaxPages ? els.inputMaxPages.value : "5", 10) || 5)
        );
        if (els.inputMaxPages) els.inputMaxPages.value = String(maxPages);
        els.statusText.textContent = `Auto Next (max ${maxPages})...`;
        els.btnAutoNext.classList.add("hidden");
        if (els.btnStopNext) els.btnStopNext.classList.remove("hidden");
        const res = await sendRuntime({
          type: "SCRAPER_AUTO_PAGINATE",
          tabId: state.tabId,
          maxPages,
        });
        if (res && res.state) renderScraperState(res.state);
      });
    }

    if (els.btnStopNext) {
      els.btnStopNext.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        await sendRuntime({ type: "SCRAPER_STOP_PAGINATE", tabId: state.tabId });
        await refreshState();
        setFeedback("Auto-pagination dihentikan.", "ok");
      });
    }

    els.datasetSelect.addEventListener("change", async () => {
      state.previewLimit = 25;
      const idx = parseInt(els.datasetSelect.value, 10) || 0;
      await persistPatch({
        activeIndex: idx,
        validation: null,
        insightMarkdown: "",
        activeFilterSummary: "",
        unfilteredRows: null,
      });
      await sendRuntime({
        type: "SCRAPER_HIGHLIGHT_DATASET",
        tabId: state.tabId,
        enabled: !state.scraperState || state.scraperState.highlightEnabled !== false,
      });
      renderScraperState(state.scraperState);
    });

    if (els.btnHlToggle) {
      els.btnHlToggle.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        const nextEnabled = state.scraperState ? state.scraperState.highlightEnabled === false : false;
        const res = await sendRuntime({
          type: "SCRAPER_HIGHLIGHT_DATASET",
          tabId: state.tabId,
          enabled: nextEnabled,
        });
        if (res && res.state) renderScraperState(res.state);
      });
    }

    if (els.btnAiToggle) {
      els.btnAiToggle.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        const nextAi = !(state.scraperState && state.scraperState.aiEnabled);
        await persistPatch({ aiEnabled: nextAi });
        renderScraperState(state.scraperState);
        setFeedback(
          nextAi
            ? "AI Scrape ON: AI Next Fallback & Pro Toolkit aktif (on-demand)."
            : "AI Scrape OFF: 100% lokal (0 token).",
          "ok"
        );
      });
    }

    if (els.btnAiClean) {
      els.btnAiClean.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        els.statusText.textContent = "Merapihkan...";
        const res = await sendRuntime({ type: "SCRAPER_AI_CLEAN", tabId: state.tabId });
        if (res && res.state) renderScraperState(res.state);
      });
    }

    if (els.btnAiHeaders) {
      els.btnAiHeaders.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        els.statusText.textContent = "Gemini...";
        const res = await sendRuntime({ type: "SCRAPER_AI_HEADERS", tabId: state.tabId });
        if (res && res.state) renderScraperState(res.state);
      });
    }

    if (els.btnAiValidate) {
      els.btnAiValidate.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        els.statusText.textContent = "Validasi...";
        const res = await sendRuntime({ type: "SCRAPER_AI_VALIDATE", tabId: state.tabId });
        if (res && res.state) renderScraperState(res.state);
      });
    }

    if (els.btnAiInsight) {
      els.btnAiInsight.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        els.statusText.textContent = "Insight...";
        const res = await sendRuntime({ type: "SCRAPER_AI_INSIGHT", tabId: state.tabId });
        if (res && res.state) renderScraperState(res.state);
      });
    }

    if (els.btnCloseInsight) {
      els.btnCloseInsight.addEventListener("click", async () => {
        await persistPatch({ insightMarkdown: "" });
        renderScraperState(state.scraperState);
      });
    }

    const triggerFilter = async () => {
      if (typeof state.tabId !== "number" || !els.aiFilterInput) return;
      const q = String(els.aiFilterInput.value || "").trim();
      if (!q) return;
      els.statusText.textContent = "Filtering...";
      const res = await sendRuntime({ type: "SCRAPER_AI_FILTER", tabId: state.tabId, query: q });
      if (res && res.state) renderScraperState(res.state);
    };

    if (els.btnAiFilter) {
      els.btnAiFilter.addEventListener("click", triggerFilter);
    }
    if (els.aiFilterInput) {
      els.aiFilterInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          triggerFilter();
        }
      });
    }
    if (els.btnResetFilter) {
      els.btnResetFilter.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        const res = await sendRuntime({ type: "SCRAPER_RESET_FILTER", tabId: state.tabId });
        if (els.aiFilterInput) els.aiFilterInput.value = "";
        if (res && res.state) renderScraperState(res.state);
      });
    }

    els.btnCopyTsv.addEventListener("click", async () => {
      const ds = getActiveDataset();
      if (!ds || !scraper) return;
      try {
        await navigator.clipboard.writeText(scraper.toTsv(ds));
        setFeedback("TSV disalin (siap paste ke Excel / Google Sheets).", "ok");
      } catch (err) {
        setFeedback(`Gagal menyalin: ${err.message}`, "err");
      }
    });

    els.btnCopyMd.addEventListener("click", async () => {
      const ds = getActiveDataset();
      if (!ds || !scraper) return;
      try {
        await navigator.clipboard.writeText(scraper.toMarkdownTable(ds));
        setFeedback("Markdown Table disalin ke clipboard.", "ok");
      } catch (err) {
        setFeedback(`Gagal menyalin: ${err.message}`, "err");
      }
    });

    els.btnCsv.addEventListener("click", () => {
      const ds = getActiveDataset();
      if (!ds || !scraper) return;
      downloadTextFile(
        scraper.toCsv(ds, { formulaGuard: true }),
        `vortex_${getSlug()}.csv`,
        "text/csv;charset=utf-8"
      );
      setFeedback("CSV disimpan ke Downloads/Vortex/Scrape/.", "ok");
    });

    els.btnJson.addEventListener("click", () => {
      const ds = getActiveDataset();
      if (!ds || !scraper) return;
      downloadTextFile(
        scraper.toJson(ds),
        `vortex_${getSlug()}.json`,
        "application/json;charset=utf-8"
      );
      setFeedback("JSON disimpan ke Downloads/Vortex/Scrape/.", "ok");
    });
  }

  async function syncTab() {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.tabId = activeTab && typeof activeTab.id === "number" ? activeTab.id : null;
    await refreshState();
  }

  async function init() {
    const params = new URLSearchParams(window.location.search || "");
    state.isSidePanel = params.get("mode") === "sidepanel";
    bindEvents();
    await syncTab();

    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "session" || !changes[SCRAPER_SESSION_KEY]) return;
        const mapObj = changes[SCRAPER_SESSION_KEY].newValue || {};
        if (typeof state.tabId === "number" && mapObj[String(state.tabId)]) {
          renderScraperState(mapObj[String(state.tabId)]);
        }
      });
    }

    if (state.isSidePanel && chrome.tabs && chrome.tabs.onActivated) {
      chrome.tabs.onActivated.addListener(() => {
        syncTab();
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
