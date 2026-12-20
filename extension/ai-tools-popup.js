(() => {
  "use strict";

  const READER_SESSION_KEY = "vortex_reader_state_v1";
  const VISUAL_SESSION_KEY = "vortex_visual_state_v1";
  const ACTIVE_TAB_VIEW_KEY = "vortex_pending_view_v1";

  const state = {
    isSidePanel: false,
    tabId: null,
    windowId: null,
    readerState: null,
    visualState: null,
  };

  const els = {
    btnOpenSidePanel: document.getElementById("btn-open-sidepanel"),
    tabReader: document.getElementById("tab-reader"),
    tabVisual: document.getElementById("tab-visual"),
    // Reader
    btnRdExtract: document.getElementById("btn-rd-extract"),
    btnRdCopyMd: document.getElementById("btn-rd-copy-md"),
    btnRdClear: document.getElementById("btn-rd-clear"),
    rdMetaBar: document.getElementById("rd-meta-bar"),
    rdMetaTitle: document.getElementById("rd-meta-title"),
    rdMetaStats: document.getElementById("rd-meta-stats"),
    rdMessages: document.getElementById("rd-messages"),
    rdInput: document.getElementById("rd-input"),
    btnRdSend: document.getElementById("btn-rd-send"),
    rdUsage: document.getElementById("rd-usage-text"),
    rdStatus: document.getElementById("rd-status-text"),
    // Visual
    btnVsSnip: document.getElementById("btn-vs-snip"),
    btnVsFull: document.getElementById("btn-vs-full"),
    btnVsDownload: document.getElementById("btn-vs-download"),
    btnVsClear: document.getElementById("btn-vs-clear"),
    vsPreviewBox: document.getElementById("vs-preview-box"),
    vsPreviewImg: document.getElementById("vs-preview-img"),
    vsPreviewDims: document.getElementById("vs-preview-dims"),
    vsInput: document.getElementById("vs-input"),
    btnVsSend: document.getElementById("btn-vs-send"),
    vsOutputWrap: document.getElementById("vs-output-wrap"),
    vsOutput: document.getElementById("vs-output"),
    btnVsCopy: document.getElementById("btn-vs-copy"),
    vsUsage: document.getElementById("vs-usage-text"),
    vsStatus: document.getElementById("vs-status-text"),
  };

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

  function switchView(view) {
    if (window.__vortexPopup && typeof window.__vortexPopup.setActiveView === "function") {
      window.__vortexPopup.setActiveView(view);
    }
    if (view === "reader") refreshReaderState();
    if (view === "visual") refreshVisualState();
  }

  // Render text safely with inline `code` spans (zero innerHTML risk)
  function appendSafeFormattedText(container, rawText) {
    const text = String(rawText || "");
    const parts = text.split(/(`[^`\n]+`)/g);
    for (const part of parts) {
      if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
        const code = document.createElement("code");
        code.textContent = part.slice(1, -1);
        container.appendChild(code);
      } else {
        container.appendChild(document.createTextNode(part));
      }
    }
  }

  function renderReaderState(st) {
    state.readerState = st || null;
    const status = (st && st.status) || "idle";
    const busy = status === "extracting" || status === "thinking";

    els.btnRdExtract.disabled = busy;
    els.btnRdSend.disabled = busy;
    document.querySelectorAll("[data-rd-preset]").forEach((b) => {
      b.disabled = busy;
    });

    if (st && st.title) {
      els.rdMetaBar.classList.remove("hidden");
      els.rdMetaTitle.textContent = st.title;
      els.rdMetaStats.textContent = `${st.wordCount || 0} kata (~${st.approxTokens || 0} tok)`;
    } else {
      els.rdMetaBar.classList.add("hidden");
    }

    const statusLabels = {
      idle: "Siap",
      extracting: "Mengekstrak...",
      thinking: "Berpikir...",
      ready: st && st.usedModel ? st.usedModel : "Siap",
      error: "Error",
    };
    els.rdStatus.textContent = statusLabels[status] || "Siap";

    const msgs = Array.isArray(st && st.messages) ? st.messages : [];
    els.rdMessages.innerHTML = "";

    if (status === "error" && st && st.error) {
      const errDiv = document.createElement("div");
      errDiv.className = "ai-msg model";
      errDiv.style.borderColor = "rgba(244,63,94,0.55)";
      errDiv.style.color = "#fda4af";
      errDiv.textContent = `Gagal: ${st.error}`;
      els.rdMessages.appendChild(errDiv);
    }

    if (msgs.length === 0 && status !== "error") {
      const empty = document.createElement("div");
      empty.className = "empty-box";
      empty.textContent =
        st && st.markdown
          ? "Konten halaman siap. Pilih preset (TL;DR / Outline) atau tulis pertanyaan di bawah."
          : "Klik Extract Halaman atau pilih preset (TL;DR / Outline) untuk mulai tanya jawab isi halaman ini.";
      els.rdMessages.appendChild(empty);
    } else {
      for (const m of msgs) {
        const bubble = document.createElement("div");
        bubble.className = `ai-msg ${m.role === "user" ? "user" : "model"}`;
        if (m.role === "model" && window.__vortexMdRenderer) {
          window.__vortexMdRenderer.renderMarkdownToEl(bubble, m.text || "");
          const actRow = document.createElement("div");
          actRow.className = "ai-msg-actions";
          const copyBtn = document.createElement("button");
          copyBtn.type = "button";
          copyBtn.className = "md-copy-mini";
          copyBtn.textContent = "Copy";
          copyBtn.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(String(m.text || ""));
              copyBtn.textContent = "Copied";
              setTimeout(() => {
                copyBtn.textContent = "Copy";
              }, 1200);
            } catch (_) {}
          });
          actRow.appendChild(copyBtn);
          bubble.appendChild(actRow);
        } else {
          appendSafeFormattedText(bubble, m.text || "");
        }
        els.rdMessages.appendChild(bubble);
      }
      els.rdMessages.scrollTop = els.rdMessages.scrollHeight;
    }

    const u = (st && st.usage) || {};
    const cost = Number((st && st.estimatedCostUsd) || 0);
    els.rdUsage.textContent = `In: ${u.promptTokenCount || 0} | Thk: ${u.thoughtsTokenCount || 0} | Out: ${u.candidatesTokenCount || 0} | $${cost.toFixed(4)}`;
  }

  function renderVisualState(st) {
    state.visualState = st || null;
    const status = (st && st.status) || "idle";
    const busy = status === "thinking";
    const snipping = status === "snipping";

    els.btnVsSnip.disabled = busy;
    els.btnVsSnip.textContent = snipping ? "Batal Snip" : "Snip Area";
    els.btnVsSnip.classList.toggle("btn-danger", snipping);
    els.btnVsSnip.classList.toggle("btn-emerald", !snipping);
    els.btnVsFull.disabled = busy;
    els.btnVsSend.disabled = busy;
    document.querySelectorAll("[data-vs-preset]").forEach((b) => {
      b.disabled = busy;
    });

    const hasImg = Boolean(st && st.imageDataUrl);
    els.vsPreviewBox.classList.toggle("hidden", !hasImg);
    els.btnVsDownload.disabled = !hasImg;
    if (hasImg) {
      els.vsPreviewImg.src = st.imageDataUrl;
      els.vsPreviewDims.textContent =
        st.width && st.height ? `${st.width} x ${st.height} px` : st.sourceUrl ? "Gambar dari halaman" : "Viewport Capture";
    } else {
      els.vsPreviewImg.removeAttribute("src");
    }

    const statusLabels = {
      idle: "Siap",
      snipping: "Drag area di tab...",
      thinking: "Menganalisis...",
      ready: st && st.fromCache ? "Cache (0 tok)" : st && st.usedModel ? st.usedModel : "Siap",
      error: "Error",
    };
    els.vsStatus.textContent = statusLabels[status] || "Siap";

    if (status === "error" && st && st.error) {
      els.vsOutputWrap.classList.remove("hidden");
      els.vsOutput.style.borderColor = "rgba(244,63,94,0.55)";
      els.vsOutput.style.color = "#fda4af";
      els.vsOutput.textContent = `Gagal: ${st.error}`;
    } else if (st && st.resultText) {
      els.vsOutputWrap.classList.remove("hidden");
      els.vsOutput.style.borderColor = "";
      els.vsOutput.style.color = "";
      if (window.__vortexMdRenderer) {
        window.__vortexMdRenderer.renderMarkdownToEl(els.vsOutput, st.resultText);
      } else {
        els.vsOutput.textContent = st.resultText;
      }
    } else {
      els.vsOutputWrap.classList.add("hidden");
      els.vsOutput.textContent = "";
    }

    const u = (st && st.usage) || {};
    const cost = Number((st && st.estimatedCostUsd) || 0);
    els.vsUsage.textContent = `In: ${u.promptTokenCount || 0} | Thk: ${u.thoughtsTokenCount || 0} | Out: ${u.candidatesTokenCount || 0} | $${cost.toFixed(4)}`;
  }

  async function refreshReaderState() {
    if (typeof state.tabId !== "number") return;
    const res = await sendRuntime({ type: "READER_GET_STATE", tabId: state.tabId });
    if (res && res.ok) renderReaderState(res.state);
  }

  async function refreshVisualState() {
    if (typeof state.tabId !== "number") return;
    const res = await sendRuntime({ type: "VISUAL_GET_STATE", tabId: state.tabId });
    if (res && res.ok) renderVisualState(res.state);
  }

  function bindEvents() {
    els.tabReader.addEventListener("click", () => switchView("reader"));
    els.tabVisual.addEventListener("click", () => switchView("visual"));

    if (els.btnOpenSidePanel) {
      els.btnOpenSidePanel.addEventListener("click", async () => {
        const res = await sendRuntime({
          type: "VORTEX_OPEN_SIDEPANEL",
          tabId: state.tabId,
          windowId: state.windowId,
        });
        if (res && res.ok) {
          window.close();
        } else {
          setFeedback(`Side Panel gagal dibuka: ${(res && res.error) || "Error"}`, "err");
        }
      });
    }

    // Reader actions
    els.btnRdExtract.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      els.rdStatus.textContent = "Mengekstrak...";
      els.btnRdExtract.disabled = true;
      const res = await sendRuntime({ type: "READER_EXTRACT_PAGE", tabId: state.tabId });
      if (res && res.state) renderReaderState(res.state);
      else setFeedback(`Extract gagal: ${(res && res.error) || "Error"}`, "err");
    });

    els.btnRdCopyMd.addEventListener("click", async () => {
      const md = state.readerState && state.readerState.markdown;
      if (!md) {
        setFeedback("Belum ada Markdown. Klik Extract Halaman dulu.", "err");
        return;
      }
      try {
        await navigator.clipboard.writeText(md);
        setFeedback("Markdown bersih disalin ke clipboard.", "ok");
      } catch (err) {
        setFeedback(`Gagal menyalin: ${err.message}`, "err");
      }
    });

    els.btnRdClear.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      const res = await sendRuntime({ type: "READER_CLEAR_STATE", tabId: state.tabId });
      if (res && res.state) renderReaderState(res.state);
      setFeedback("Riwayat Reader dibersihkan.", "ok");
    });

    document.querySelectorAll("[data-rd-preset]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        const preset = btn.getAttribute("data-rd-preset");
        els.rdStatus.textContent = "Berpikir...";
        const res = await sendRuntime({ type: "READER_ASK_AI", tabId: state.tabId, preset });
        if (res && res.state) renderReaderState(res.state);
      });
    });

    const sendReaderQuestion = async () => {
      if (typeof state.tabId !== "number") return;
      const q = String(els.rdInput.value || "").trim();
      if (!q) return;
      els.rdInput.value = "";
      els.rdStatus.textContent = "Berpikir...";
      const res = await sendRuntime({
        type: "READER_ASK_AI",
        tabId: state.tabId,
        preset: "custom",
        question: q,
      });
      if (res && res.state) renderReaderState(res.state);
    };
    els.btnRdSend.addEventListener("click", sendReaderQuestion);
    els.rdInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendReaderQuestion();
      }
    });

    // Visual actions
    els.btnVsSnip.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      if (state.visualState && state.visualState.status === "snipping") {
        const cancelRes = await sendRuntime({ type: "VISUAL_CANCEL_SNIP", tabId: state.tabId });
        if (cancelRes && cancelRes.state) renderVisualState(cancelRes.state);
        setFeedback("Snip area dibatalkan.", "ok");
        return;
      }
      const res = await sendRuntime({ type: "VISUAL_START_SNIP", tabId: state.tabId });
      if (res && res.ok) {
        if (!state.isSidePanel) {
          window.close();
        } else {
          await refreshVisualState();
          setFeedback("Drag area pada tab (Esc / Klik kanan / Batal Snip untuk batal).", "ok");
        }
      } else {
        setFeedback(`Snip gagal dimulai: ${(res && res.error) || "Error"}`, "err");
      }
    });

    window.addEventListener("keydown", async (e) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      if (state.visualState && state.visualState.status === "snipping" && typeof state.tabId === "number") {
        e.preventDefault();
        const cancelRes = await sendRuntime({ type: "VISUAL_CANCEL_SNIP", tabId: state.tabId });
        if (cancelRes && cancelRes.state) renderVisualState(cancelRes.state);
        setFeedback("Snip area dibatalkan.", "ok");
      }
    });

    els.btnVsFull.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      els.vsStatus.textContent = "Capturing...";
      const res = await sendRuntime({
        type: "VISUAL_CAPTURE_FULL",
        tabId: state.tabId,
        windowId: state.windowId,
      });
      if (res && res.state) {
        renderVisualState(res.state);
        setFeedback("Tangkapan layar penuh siap dianalisis.", "ok");
      } else {
        setFeedback(`Capture gagal: ${(res && res.error) || "Error"}`, "err");
      }
    });

    els.btnVsDownload.addEventListener("click", () => {
      const dataUrl = state.visualState && state.visualState.imageDataUrl;
      if (!dataUrl) return;
      const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
      chrome.downloads.download({
        url: dataUrl,
        filename: `Vortex/Visual/vortex_snip_${ts}.png`,
        conflictAction: "uniquify",
      });
      setFeedback("Gambar disimpan ke Downloads/Vortex/Visual/.", "ok");
    });

    els.btnVsClear.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      const res = await sendRuntime({ type: "VISUAL_CLEAR_STATE", tabId: state.tabId });
      if (res && res.state) renderVisualState(res.state);
      setFeedback("Preview Visual dibersihkan.", "ok");
    });

    document.querySelectorAll("[data-vs-preset]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (typeof state.tabId !== "number") return;
        const preset = btn.getAttribute("data-vs-preset");
        els.vsStatus.textContent = "Menganalisis...";
        const res = await sendRuntime({
          type: "VISUAL_ASK_AI",
          tabId: state.tabId,
          preset,
          prompt: String(els.vsInput.value || "").trim(),
        });
        if (res && res.state) renderVisualState(res.state);
      });
    });

    els.btnVsSend.addEventListener("click", async () => {
      if (typeof state.tabId !== "number") return;
      const prompt = String(els.vsInput.value || "").trim();
      els.vsStatus.textContent = "Menganalisis...";
      const res = await sendRuntime({
        type: "VISUAL_ASK_AI",
        tabId: state.tabId,
        preset: prompt ? "custom" : "explain",
        prompt,
      });
      if (res && res.state) renderVisualState(res.state);
    });

    els.btnVsCopy.addEventListener("click", async () => {
      const txt = state.visualState && state.visualState.resultText;
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        setFeedback("Hasil Visual AI disalin ke clipboard.", "ok");
      } catch (err) {
        setFeedback(`Gagal menyalin: ${err.message}`, "err");
      }
    });
  }

  async function syncActiveTab(refreshViews = false) {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.tabId = activeTab && typeof activeTab.id === "number" ? activeTab.id : null;
    state.windowId = activeTab && typeof activeTab.windowId === "number" ? activeTab.windowId : null;
    if (refreshViews) {
      await Promise.all([refreshReaderState(), refreshVisualState()]);
    }
  }

  async function init() {
    const params = new URLSearchParams(window.location.search || "");
    state.isSidePanel = params.get("mode") === "sidepanel";
    if (state.isSidePanel) {
      document.body.classList.add("is-sidepanel");
      if (els.btnOpenSidePanel) els.btnOpenSidePanel.classList.add("hidden");
    }

    bindEvents();
    await syncActiveTab(true);

    // Check if context menu requested opening Reader/Visual view
    if (chrome.storage && chrome.storage.session) {
      try {
        const pRes = await chrome.storage.session.get(ACTIVE_TAB_VIEW_KEY);
        const pending = pRes && pRes[ACTIVE_TAB_VIEW_KEY];
        if (pending && Date.now() - (pending.ts || 0) < 10000 && pending.view) {
          switchView(pending.view);
          await chrome.storage.session.remove(ACTIVE_TAB_VIEW_KEY);
        }
      } catch (_) {}
    }

    // Live updates from background (Snip Area completion, Context Menu actions)
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "session") return;
        if (changes[READER_SESSION_KEY] && typeof state.tabId === "number") {
          const mapObj = changes[READER_SESSION_KEY].newValue || {};
          if (mapObj[String(state.tabId)]) {
            renderReaderState(mapObj[String(state.tabId)]);
          }
        }
        if (changes[VISUAL_SESSION_KEY] && typeof state.tabId === "number") {
          const mapObj = changes[VISUAL_SESSION_KEY].newValue || {};
          if (mapObj[String(state.tabId)]) {
            renderVisualState(mapObj[String(state.tabId)]);
          }
        }
        if (changes[ACTIVE_TAB_VIEW_KEY]) {
          const pending = changes[ACTIVE_TAB_VIEW_KEY].newValue;
          if (pending && pending.view && Date.now() - (pending.ts || 0) < 10000) {
            if (typeof pending.tabId === "number") state.tabId = pending.tabId;
            switchView(pending.view);
          }
        }
      });
    }

    if (state.isSidePanel && chrome.tabs && chrome.tabs.onActivated) {
      chrome.tabs.onActivated.addListener(() => {
        syncActiveTab(true);
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
