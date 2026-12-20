(() => {
  "use strict";

  function isSafeHttpUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return false;
    try {
      const u = new URL(s);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch (_) {
      return false;
    }
  }

  function unescapeMarkdownText(str) {
    return String(str || "").replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, "$1");
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  function appendInlineMarkdown(parent, rawLine) {
    const text = String(rawLine || "");
    // Consume backslash-escaped chars FIRST so `\*` inside `*a\*\*\*\*n*` stays literal
    const tokenRe =
      /(\\[\\`*_{}\[\]()#+\-.!|>~])|(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(\*\*((?:\\.|[^*\n]|(?:\*(?!\*)))+?)\*\*)|(~~([^~\n]+)~~)|((?<!\*)\*((?:\\.|[^*\n])+?)\*(?!\*))/g;

    let lastIdx = 0;
    let m;
    while ((m = tokenRe.exec(text)) !== null) {
      if (m.index > lastIdx) {
        parent.appendChild(document.createTextNode(unescapeMarkdownText(text.slice(lastIdx, m.index))));
      }

      if (m[1]) {
        parent.appendChild(document.createTextNode(m[1].slice(1)));
      } else if (m[2]) {
        // Inline `code`
        parent.appendChild(createEl("code", "md-inline-code", m[2].slice(1, -1)));
      } else if (m[3]) {
        // [label](url)
        const label = unescapeMarkdownText(m[4]);
        const href = m[5];
        if (isSafeHttpUrl(href)) {
          const a = createEl("a", "md-link", label);
          a.setAttribute("href", href);
          a.setAttribute("target", "_blank");
          a.setAttribute("rel", "noopener noreferrer");
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(label));
        }
      } else if (m[6]) {
        // **bold**
        const strong = createEl("strong", "md-bold");
        appendInlineMarkdown(strong, m[7]);
        parent.appendChild(strong);
      } else if (m[8]) {
        // ~~strike~~
        const del = createEl("del", "md-del");
        appendInlineMarkdown(del, m[9]);
        parent.appendChild(del);
      } else if (m[10]) {
        // *italic*
        const em = createEl("em", "md-em");
        appendInlineMarkdown(em, m[11]);
        parent.appendChild(em);
      }

      lastIdx = tokenRe.lastIndex;
    }

    if (lastIdx < text.length) {
      parent.appendChild(document.createTextNode(unescapeMarkdownText(text.slice(lastIdx))));
    }
  }

  function isTableSeparatorLine(line) {
    const s = String(line || "").trim();
    if (!s.includes("|") && !s.includes("-")) return false;
    return /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(s);
  }

  function splitTableRow(line) {
    let s = String(line || "").trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  }

  function renderCodeBlock(lang, codeText) {
    const wrap = createEl("div", "md-code-block");
    const head = createEl("div", "md-code-head");
    head.appendChild(createEl("span", "md-code-lang mono", lang || "code"));

    const copyBtn = createEl("button", "md-copy-mini", "Copy");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", async () => {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard) {
          await navigator.clipboard.writeText(codeText);
        }
        copyBtn.textContent = "Copied";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1200);
      } catch (_) {}
    });
    head.appendChild(copyBtn);

    const pre = createEl("pre", "md-pre");
    pre.appendChild(createEl("code", "mono", codeText));
    wrap.append(head, pre);
    return wrap;
  }

  function renderTable(headerCells, bodyRows) {
    const wrap = createEl("div", "md-table-wrap");
    const table = createEl("table", "md-table");
    const thead = createEl("thead");
    const hTr = createEl("tr");
    for (const h of headerCells) {
      const th = createEl("th");
      appendInlineMarkdown(th, h);
      hTr.appendChild(th);
    }
    thead.appendChild(hTr);

    const tbody = createEl("tbody");
    for (const row of bodyRows) {
      const tr = createEl("tr");
      for (let i = 0; i < headerCells.length; i += 1) {
        const td = createEl("td");
        appendInlineMarkdown(td, row[i] != null ? row[i] : "");
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function renderMarkdownToEl(container, rawMarkdown) {
    if (!container) return;
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    const root = createEl("div", "md-view");
    const lines = String(rawMarkdown || "").replace(/\r\n/g, "\n").split("\n");

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block
      const fenceMatch = trimmed.match(/^```([a-z0-9_+#-]*)\s*$/i);
      if (fenceMatch) {
        const lang = fenceMatch[1] || "";
        const codeLines = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1; // skip closing fence
        root.appendChild(renderCodeBlock(lang, codeLines.join("\n")));
        continue;
      }

      // Markdown pipe table
      if (
        trimmed.includes("|") &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      ) {
        const headers = splitTableRow(trimmed);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        root.appendChild(renderTable(headers, rows));
        continue;
      }

      // Horizontal rule
      if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
        root.appendChild(createEl("hr", "md-hr"));
        i += 1;
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const hEl = createEl(`h${level}`, `md-h md-h${level}`);
        appendInlineMarkdown(hEl, hMatch[2].trim());
        root.appendChild(hEl);
        i += 1;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i += 1;
        }
        const bq = createEl("blockquote", "md-quote");
        qLines.forEach((ql, idx) => {
          if (idx > 0) bq.appendChild(createEl("br"));
          appendInlineMarkdown(bq, ql);
        });
        root.appendChild(bq);
        continue;
      }

      // Unordered list (*, -, +)
      if (/^[-*+]\s+/.test(trimmed)) {
        const ul = createEl("ul", "md-list");
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const itemText = lines[i].replace(/^\s*[-*+]\s+/, "").trim();
          const li = createEl("li");
          appendInlineMarkdown(li, itemText);
          ul.appendChild(li);
          i += 1;
        }
        root.appendChild(ul);
        continue;
      }

      // Ordered list (1. )
      if (/^\d+[.)]\s+/.test(trimmed)) {
        const ol = createEl("ol", "md-list md-ol");
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          const itemText = lines[i].replace(/^\s*\d+[.)]\s+/, "").trim();
          const li = createEl("li");
          appendInlineMarkdown(li, itemText);
          ol.appendChild(li);
          i += 1;
        }
        root.appendChild(ol);
        continue;
      }

      // Regular paragraph (consume consecutive non-special lines)
      const pLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (
          !curTrim ||
          curTrim.startsWith("```") ||
          curTrim.startsWith(">") ||
          /^(#{1,4})\s+/.test(curTrim) ||
          /^[-*+]\s+/.test(curTrim) ||
          /^\d+[.)]\s+/.test(curTrim) ||
          /^(?:---|\*\*\*|___)\s*$/.test(curTrim) ||
          (curTrim.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
        ) {
          break;
        }
        pLines.push(curTrim);
        i += 1;
      }
      const p = createEl("p", "md-p");
      pLines.forEach((pl, idx) => {
        if (idx > 0) p.appendChild(createEl("br"));
        appendInlineMarkdown(p, pl);
      });
      root.appendChild(p);
    }

    container.appendChild(root);
    return root;
  }

  const api = {
    renderMarkdownToEl,
    appendInlineMarkdown,
    unescapeMarkdownText,
    isSafeHttpUrl,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.__vortexMdRenderer = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
