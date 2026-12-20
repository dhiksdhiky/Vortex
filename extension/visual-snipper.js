(() => {
  "use strict";

  const OVERLAY_ID = "vortex-visual-snip-overlay";

  function cleanupExisting() {
    const prev = document.getElementById(OVERLAY_ID);
    if (prev && typeof prev.remove === "function") prev.remove();
    if (typeof window.__vortexSnipCleanup === "function") {
      try {
        window.__vortexSnipCleanup();
      } catch (_) {}
      window.__vortexSnipCleanup = null;
    }
  }

  function startSnipOverlay() {
    cleanupExisting();

    const overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483647",
      "background:rgba(2,6,23,0.42)",
      "cursor:crosshair",
      "user-select:none",
      "-webkit-user-select:none",
      "touch-action:none",
    ].join(";");

    const hint = document.createElement("div");
    hint.style.cssText = [
      "position:fixed",
      "top:14px",
      "left:50%",
      "transform:translateX(-50%)",
      "padding:5px 10px 5px 12px",
      "border-radius:999px",
      "background:rgba(2,6,23,0.94)",
      "border:1px solid rgba(16,185,129,0.65)",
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
    const hintText = document.createElement("span");
    hintText.textContent = "Drag untuk pilih area | Esc / Klik kanan batal";
    const cancelChip = document.createElement("span");
    cancelChip.id = "vortex-snip-cancel-btn";
    cancelChip.textContent = "Batal";
    cancelChip.style.cssText = [
      "cursor:pointer",
      "background:rgba(244,63,94,0.22)",
      "border:1px solid rgba(244,63,94,0.65)",
      "color:#fda4af",
      "border-radius:999px",
      "padding:1px 8px",
      "font-size:11px",
      "font-weight:700",
    ].join(";");
    hint.appendChild(hintText);
    hint.appendChild(cancelChip);

    const box = document.createElement("div");
    box.style.cssText = [
      "position:fixed",
      "display:none",
      "border:2px dashed #10b981",
      "background:rgba(16,185,129,0.12)",
      "box-shadow:0 0 0 9999px rgba(2,6,23,0.28)",
      "pointer-events:none",
      "box-sizing:border-box",
    ].join(";");

    const dimLabel = document.createElement("span");
    dimLabel.style.cssText = [
      "position:absolute",
      "bottom:-22px",
      "right:0",
      "padding:2px 6px",
      "border-radius:4px",
      "background:rgba(2,6,23,0.92)",
      "color:#6ee7b7",
      "font-family:ui-monospace,SFMono-Regular,Consolas,monospace",
      "font-size:10px",
      "font-weight:700",
      "white-space:nowrap",
    ].join(";");
    box.appendChild(dimLabel);
    overlay.appendChild(hint);
    overlay.appendChild(box);

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let curX = 0;
    let curY = 0;
    let finished = false;

    const removeAll = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener("keydown", onKeyDown, true);
      if (document.removeEventListener) {
        document.removeEventListener("keydown", onKeyDown, true);
      }
      overlay.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      if (overlay.remove) overlay.remove();
      window.__vortexSnipCleanup = null;
    };

    const emitCancel = () => {
      removeAll();
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "VISUAL_SNIP_CANCELLED" });
      }
    };

    const updateBox = () => {
      const left = Math.min(startX, curX);
      const top = Math.min(startY, curY);
      const w = Math.abs(curX - startX);
      const h = Math.abs(curY - startY);
      box.style.display = "block";
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      dimLabel.textContent = `${Math.round(w)} x ${Math.round(h)} px`;
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape" || e.key === "Esc" || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        emitCancel();
      }
    };

    const onMouseDown = (e) => {
      if (e.button !== 0 || (e.target && e.target.id === "vortex-snip-cancel-btn")) {
        e.preventDefault();
        e.stopPropagation();
        emitCancel();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      curX = e.clientX;
      curY = e.clientY;
      updateBox();
    };

    const onMouseMove = (e) => {
      if (!dragging) return;
      e.preventDefault();
      curX = e.clientX;
      curY = e.clientY;
      updateBox();
    };

    const onMouseUp = (e) => {
      if (!dragging) return;
      e.preventDefault();
      dragging = false;
      curX = e.clientX;
      curY = e.clientY;

      const rect = {
        x: Math.round(Math.min(startX, curX)),
        y: Math.round(Math.min(startY, curY)),
        width: Math.round(Math.abs(curX - startX)),
        height: Math.round(Math.abs(curY - startY)),
        dpr: Number(window.devicePixelRatio) || 1,
        viewportWidth: Number(window.innerWidth) || 0,
        viewportHeight: Number(window.innerHeight) || 0,
      };

      if (rect.width < 12 || rect.height < 12) {
        emitCancel();
        return;
      }

      removeAll();

      const notifyComplete = () => {
        if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
          chrome.runtime.sendMessage({ type: "VISUAL_SNIP_COMPLETE", rect });
        }
      };

      if (typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(notifyComplete);
        });
      } else {
        setTimeout(notifyComplete, 60);
      }
    };

    window.__vortexSnipCleanup = removeAll;
    window.addEventListener("keydown", onKeyDown, true);
    if (document.addEventListener) {
      document.addEventListener("keydown", onKeyDown, true);
    }
    overlay.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("mouseup", onMouseUp, true);

    const mountTarget = document.body || document.documentElement;
    if (mountTarget && mountTarget.appendChild) {
      mountTarget.appendChild(overlay);
    }
    return true;
  }

  window.__vortexVisualSnipperLoaded = true;
  window.__vortexStartSnipOverlay = startSnipOverlay;
})();
