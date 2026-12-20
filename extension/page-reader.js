(() => {
  "use strict";

  const NOISE_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "SVG",
    "IFRAME",
    "TEMPLATE",
    "CANVAS",
    "AUDIO",
    "VIDEO",
    "NAV",
    "FOOTER",
    "ASIDE",
    "FORM",
    "BUTTON",
    "SELECT",
    "OPTION",
  ]);

  const NOISE_ROLES = new Set(["navigation", "banner", "complementary", "contentinfo", "search"]);
  const NOISE_CLASS_RE =
    /(?:^|[\s_-])(cookie|consent|gdpr|advert|adsense|ad-slot|sidebar|breadcrumb|share-bar|social-share|newsletter|popup|modal|toolbar|menu-bar|comments-ad|related-posts)(?:[\s_-]|$)/i;

  function cleanInline(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function isNoiseElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = String(el.tagName || "").toUpperCase();
    if (NOISE_TAGS.has(tag)) return true;
    const role = el.getAttribute ? String(el.getAttribute("role") || "").toLowerCase() : "";
    if (NOISE_ROLES.has(role)) return true;
    if (el.getAttribute && el.getAttribute("aria-hidden") === "true") return true;
    const cls = el.getAttribute ? String(el.getAttribute("class") || "") : "";
    const id = el.getAttribute ? String(el.getAttribute("id") || "") : "";
    if (cls && NOISE_CLASS_RE.test(cls) && tag !== "MAIN" && tag !== "ARTICLE") return true;
    if (id && NOISE_CLASS_RE.test(id) && tag !== "MAIN" && tag !== "ARTICLE") return true;
    return false;
  }

  function detectLangFromCode(el) {
    const cls = (el && el.getAttribute ? String(el.getAttribute("class") || "") : "") || "";
    const m = cls.match(/(?:language|lang)-([a-z0-9_+#-]+)/i);
    return m ? m[1].toLowerCase() : "";
  }

  function convertTableToMarkdown(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll ? tableEl.querySelectorAll("tr") : []);
    if (rows.length === 0) return "";
    const matrix = [];
    for (const tr of rows) {
      const cells = Array.from(tr.children || []).filter((c) => {
        const t = String(c.tagName || "").toUpperCase();
        return t === "TH" || t === "TD";
      });
      if (cells.length === 0) continue;
      matrix.push(cells.map((c) => cleanInline(c.textContent || "").replace(/\|/g, "\\|")));
    }
    if (matrix.length === 0) return "";
    const maxCols = Math.max(...matrix.map((r) => r.length));
    if (maxCols === 0) return "";
    const padRow = (r) => {
      const copy = [...r];
      while (copy.length < maxCols) copy.push("");
      return `| ${copy.join(" | ")} |`;
    };
    const header = padRow(matrix[0]);
    const sep = `| ${Array.from({ length: maxCols }, () => "---").join(" | ")} |`;
    const body = matrix.slice(1).map(padRow);
    return `\n\n${[header, sep, ...body].join("\n")}\n\n`;
  }

  function nodeToMarkdown(node, depth = 0) {
    if (!node) return "";
    if (node.nodeType === 3) {
      return String(node.nodeValue || "").replace(/[ \t\r\n]+/g, " ");
    }
    if (node.nodeType !== 1) return "";
    if (isNoiseElement(node)) return "";

    const tag = String(node.tagName || "").toUpperCase();

    if (tag === "BR") return "\n";
    if (tag === "HR") return "\n\n---\n\n";

    if (tag === "PRE") {
      const codeChild = node.querySelector ? node.querySelector("code") : null;
      const lang = detectLangFromCode(codeChild || node);
      const rawCode = String((codeChild || node).textContent || "").replace(/\r\n/g, "\n").trimEnd();
      if (!rawCode.trim()) return "";
      return `\n\n\`\`\`${lang}\n${rawCode}\n\`\`\`\n\n`;
    }

    if (tag === "CODE") {
      const txt = String(node.textContent || "").replace(/\r?\n/g, " ").trim();
      return txt ? `\`${txt.replace(/`/g, "\\`")}\`` : "";
    }

    if (tag === "TABLE") {
      return convertTableToMarkdown(node);
    }

    if (tag === "A") {
      const href = node.getAttribute ? node.getAttribute("href") || "" : "";
      const label = cleanInline(renderChildren(node, depth));
      if (!label) return "";
      if (href && /^https?:\/\//i.test(href) && href !== label) {
        return `[${label}](${href})`;
      }
      return label;
    }

    if (tag === "IMG") {
      const alt = cleanInline(node.getAttribute ? node.getAttribute("alt") || "" : "");
      return alt ? `[Image: ${alt}]` : "";
    }

    if (/^H[1-6]$/.test(tag)) {
      const level = Math.min(4, parseInt(tag[1], 10) || 2);
      const text = cleanInline(renderChildren(node, depth));
      return text ? `\n\n${"#".repeat(level)} ${text}\n\n` : "";
    }

    if (tag === "STRONG" || tag === "B") {
      const t = cleanInline(renderChildren(node, depth));
      return t ? `**${t}**` : "";
    }
    if (tag === "EM" || tag === "I") {
      const t = cleanInline(renderChildren(node, depth));
      return t ? `*${t}*` : "";
    }

    if (tag === "BLOCKQUOTE") {
      const inner = renderChildren(node, depth).trim();
      if (!inner) return "";
      const quoted = inner
        .split(/\n+/)
        .map((line) => `> ${line.trim()}`)
        .join("\n");
      return `\n\n${quoted}\n\n`;
    }

    if (tag === "UL" || tag === "OL") {
      const items = Array.from(node.children || []).filter(
        (c) => String(c.tagName || "").toUpperCase() === "LI"
      );
      if (items.length === 0) return "";
      const lines = items
        .map((li, idx) => {
          const prefix = tag === "OL" ? `${idx + 1}. ` : "- ";
          const content = cleanInline(renderChildren(li, depth + 1));
          return content ? `${"  ".repeat(Math.min(depth, 3))}${prefix}${content}` : "";
        })
        .filter(Boolean);
      return lines.length > 0 ? `\n\n${lines.join("\n")}\n\n` : "";
    }

    if (tag === "P") {
      const text = renderChildren(node, depth).replace(/[ \t]+/g, " ").trim();
      return text ? `\n\n${text}\n\n` : "";
    }

    if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE" || tag === "MAIN") {
      const inner = renderChildren(node, depth);
      return inner ? `\n${inner}\n` : "";
    }

    return renderChildren(node, depth);
  }

  function renderChildren(node, depth) {
    const children = node && node.childNodes ? Array.from(node.childNodes) : [];
    let out = "";
    for (const child of children) {
      out += nodeToMarkdown(child, depth);
    }
    return out;
  }

  function findBestContentRoot() {
    const explicit = document.querySelector
      ? document.querySelector('article, [role="main"], main')
      : null;
    if (explicit && cleanInline(explicit.textContent || "").length >= 120) {
      return explicit;
    }

    const candidates = document.querySelectorAll
      ? Array.from(document.querySelectorAll("article, main, section, div"))
      : [];
    let best = null;
    let bestScore = 0;

    for (const el of candidates) {
      if (isNoiseElement(el)) continue;
      const textLen = cleanInline(el.textContent || "").length;
      if (textLen < 120) continue;
      const pCount = el.querySelectorAll ? el.querySelectorAll("p, pre, li, h2, h3").length : 0;
      const aLen = el.querySelectorAll
        ? Array.from(el.querySelectorAll("a")).reduce(
            (sum, a) => sum + cleanInline(a.textContent || "").length,
            0
          )
        : 0;
      const linkDensity = textLen > 0 ? aLen / textLen : 1;
      if (linkDensity > 0.65 && pCount < 3) continue;
      const score = textLen * (1 - Math.min(0.6, linkDensity)) + pCount * 80;
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }

    return best || document.body || document.documentElement;
  }

  function readMetaContent(selector) {
    if (!document.querySelector) return "";
    const el = document.querySelector(selector);
    return el && el.getAttribute ? cleanInline(el.getAttribute("content") || "") : "";
  }

  function extractPageContent() {
    const root = findBestContentRoot();
    const rawMd = nodeToMarkdown(root, 0);
    let markdown = rawMd
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (markdown.length > 45000) {
      markdown = `${markdown.slice(0, 45000)}\n\n[...konten dipotong untuk menghemat token...]`;
    }

    const title = cleanInline(
      readMetaContent('meta[property="og:title"]') || document.title || ""
    );
    const author = cleanInline(
      readMetaContent('meta[name="author"]') || readMetaContent('meta[property="article:author"]')
    );
    let selectedText = "";
    try {
      const sel = window.getSelection ? window.getSelection() : null;
      selectedText = sel ? cleanInline(String(sel.toString() || "")) : "";
    } catch (_) {}

    const wordCount = markdown ? markdown.split(/\s+/).filter(Boolean).length : 0;
    const approxTokens = Math.round(markdown.length / 4);

    return {
      ok: true,
      title,
      url: (window.location && window.location.href) || "",
      author,
      selectedText,
      markdown,
      wordCount,
      approxTokens,
    };
  }

  window.__vortexPageReaderLoaded = true;
  window.__vortexExtractPageContent = extractPageContent;
})();
