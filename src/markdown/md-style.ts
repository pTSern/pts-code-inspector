// Markdown preview CSS ported from mdviewer (assets/app.html), scoped cleanly to .pts-md-preview for ShadowRoot isolation.

export const MD_PREVIEW_STYLE = /* css */ `
.pts-md-preview {
    --bg-primary: #1e1e2e;
    --bg-secondary: #181825;
    --bg-tertiary: #313244;
    --bg-card: #252538;
    --text-primary: #cdd6f4;
    --text-secondary: #a6adc8;
    --text-muted: #6c7086;
    --accent: #89b4fa;
    --accent-hover: #b4befe;
    --accent-glow: rgba(137, 180, 250, 0.25);
    --border: #45475a;
    --border-light: #313244;
    --code-bg: #11111b;
    --danger: #f38ba8;
    --success: #a6e3a1;
    --warning: #f9e2af;
    --info: #89dceb;
    --font-ui: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Microsoft YaHei", "PingFang SC", sans-serif;
    --font-mono: "Hack Nerd Font", "Fira Code", "JetBrains Mono", Consolas, monospace;
    --preview-font-size: 13.5px;

    --md-heading: #58a6ff;
    --md-bold: #f0883e;
    --md-italic: #d29922;
    --md-inline-code: #ff7b72;
    --md-inline-code-bg: #21262d;
    --md-link: #58a6ff;
    --md-blockquote: #8b949e;
    --md-text: #cdd6f4;
    --md-table-border: #45475a;
    --md-hr: #45475a;

    display: none;
    flex: 1 1 auto;
    min-height: 220px;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 14px 16px;
    background: var(--bg-primary);
    color: var(--text-primary);
    user-select: text;
    -webkit-user-select: text;
    box-sizing: border-box;
}
.pts-md-preview.visible {
    display: block;
}

.pts-md-preview .markdown-body {
    font-family: var(--font-ui);
    font-size: var(--preview-font-size);
    line-height: 1.65;
    color: var(--md-text, var(--text-primary));
    word-wrap: break-word;
}
.pts-md-preview .markdown-body > :first-child {
    margin-top: 0 !important;
}
.pts-md-preview .markdown-body h1,
.pts-md-preview .markdown-body h2,
.pts-md-preview .markdown-body h3,
.pts-md-preview .markdown-body h4,
.pts-md-preview .markdown-body h5,
.pts-md-preview .markdown-body h6 {
    margin-top: 20px;
    margin-bottom: 10px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--md-heading, var(--text-primary));
}
.pts-md-preview .markdown-body strong {
    color: var(--md-bold, #f0883e);
}
.pts-md-preview .markdown-body em {
    color: var(--md-italic, #d29922);
}
.pts-md-preview .markdown-body h1 {
    font-size: 1.65rem;
    border-bottom: 1px solid var(--border);
    padding-bottom: 6px;
}
.pts-md-preview .markdown-body h2 {
    font-size: 1.35rem;
    border-bottom: 1px solid var(--border-light);
    padding-bottom: 5px;
}
.pts-md-preview .markdown-body h3 { font-size: 1.15rem; }
.pts-md-preview .markdown-body h4 { font-size: 1.02rem; }
.pts-md-preview .markdown-body p,
.pts-md-preview .markdown-body ul,
.pts-md-preview .markdown-body ol,
.pts-md-preview .markdown-body blockquote {
    margin: 0 0 12px 0;
}
.pts-md-preview .markdown-body ul,
.pts-md-preview .markdown-body ol {
    padding-left: 22px;
}
.pts-md-preview .markdown-body li {
    margin-bottom: 3px;
}
.pts-md-preview .markdown-body a {
    color: var(--md-link, var(--accent));
    text-decoration: none;
    cursor: pointer;
}
.pts-md-preview .markdown-body a:hover {
    text-decoration: underline;
}
.pts-md-preview .markdown-body code:not(.code-body *) {
    font-family: var(--font-mono);
    background-color: var(--md-inline-code-bg, var(--code-bg)) !important;
    color: var(--md-inline-code, var(--accent-hover)) !important;
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 88%;
    border: 1px solid var(--border-light);
}
.pts-md-preview .markdown-body blockquote {
    border-left: 4px solid var(--md-blockquote, var(--accent));
    padding: 8px 14px;
    color: var(--md-blockquote, var(--text-secondary));
    background: var(--bg-tertiary);
    border-radius: 0 5px 5px 0;
}
.pts-md-preview .markdown-body blockquote > :last-child {
    margin-bottom: 0;
}
.pts-md-preview .markdown-body table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
    border: 1px solid var(--md-table-border, var(--border));
    border-radius: 6px;
    overflow: hidden;
    font-size: 12.5px;
}
.pts-md-preview .markdown-body th,
.pts-md-preview .markdown-body td {
    border: 1px solid var(--md-table-border, var(--border));
    padding: 7px 11px;
    text-align: left;
}
.pts-md-preview .markdown-body th {
    background-color: var(--bg-secondary);
    font-weight: 600;
}
.pts-md-preview .markdown-body tr:nth-child(even) {
    background-color: var(--bg-tertiary);
}
.pts-md-preview .markdown-body hr {
    border: 0;
    height: 1px;
    background: var(--md-hr, var(--border));
    margin: 20px 0;
}
.pts-md-preview .markdown-img {
    max-width: 100%;
    height: auto;
    border-radius: 6px;
    margin: 10px 0;
    display: block;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}

/* GitHub Callout Alerts */
.pts-md-preview .callout {
    border-left: 4px solid var(--accent);
    background: var(--bg-card);
    border-radius: 6px;
    padding: 10px 14px;
    margin-bottom: 14px;
    border: 1px solid var(--border-light);
    border-left-width: 4px;
}
.pts-md-preview .callout > :last-child {
    margin-bottom: 0;
}
.pts-md-preview .callout.note { border-left-color: var(--accent); }
.pts-md-preview .callout.tip { border-left-color: var(--success); }
.pts-md-preview .callout.important { border-left-color: var(--info); }
.pts-md-preview .callout.warning { border-left-color: var(--warning); }
.pts-md-preview .callout.caution { border-left-color: var(--danger); }
.pts-md-preview .callout-title {
    font-weight: 700;
    font-size: 11px;
    margin-bottom: 4px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--accent);
}
.pts-md-preview .callout.tip .callout-title { color: var(--success); }
.pts-md-preview .callout.important .callout-title { color: var(--info); }
.pts-md-preview .callout.warning .callout-title { color: var(--warning); }
.pts-md-preview .callout.caution .callout-title { color: var(--danger); }

/* Mac-Dot Code View Box */
.pts-md-preview .code-box {
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 7px;
    margin: 14px 0;
    overflow: hidden;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    font-family: var(--font-mono);
}
.pts-md-preview .code-box-header {
    background: #181825;
    border-bottom: 1px solid var(--border-light);
    padding: 5px 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
}
.pts-md-preview .code-box-left {
    display: flex;
    align-items: center;
    gap: 8px;
}
.pts-md-preview .code-box-mac-dots {
    display: flex;
    align-items: center;
    gap: 5px;
}
.pts-md-preview .mac-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
}
.pts-md-preview .mac-dot.red { background: #f38ba8; }
.pts-md-preview .mac-dot.yellow { background: #f9e2af; }
.pts-md-preview .mac-dot.green { background: #a6e3a1; }
.pts-md-preview .code-box-lang {
    background: var(--bg-tertiary);
    color: var(--accent);
    border: 1px solid var(--border-light);
    padding: 1px 6px;
    border-radius: 3px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.5px;
    text-transform: uppercase;
}
.pts-md-preview .code-copy-btn {
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    font-size: 10px;
    padding: 2px 7px;
    border-radius: 3px;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 4px;
}
.pts-md-preview .code-copy-btn:hover {
    background: var(--border);
    color: var(--text-primary);
}
.pts-md-preview .code-content-wrapper {
    display: flex;
    overflow-x: auto;
    padding: 10px 0;
    background: #11111b;
}
.pts-md-preview .code-line-numbers {
    padding: 0 9px 0 12px;
    text-align: right;
    color: #585b70;
    user-select: none;
    font-size: 12px;
    line-height: 1.6;
    border-right: 1px solid #313244;
    min-width: 34px;
}
.pts-md-preview .code-body {
    flex: 1;
    padding: 0 12px;
    margin: 0;
    font-size: 12.5px;
    line-height: 1.6;
    white-space: pre;
    color: #cdd6f4;
    overflow-x: visible;
    user-select: text;
    font-family: var(--font-mono);
}
.pts-md-preview .tok-kw { color: #cba6f7; font-weight: 600; }
.pts-md-preview .tok-type { color: #89dceb; font-weight: 600; }
.pts-md-preview .tok-str { color: #a6e3a1; }
.pts-md-preview .tok-num { color: #fab387; }
.pts-md-preview .tok-comment { color: #6c7086; font-style: italic; }
.pts-md-preview .tok-fn { color: #89b4fa; font-weight: 600; }
.pts-md-preview .tok-macro { color: #f9e2af; font-weight: 600; }
.pts-md-preview .tok-const { color: #f38ba8; font-weight: 600; }
.pts-md-preview .tok-op { color: #94e2d5; }
.pts-md-preview .tok-prop { color: #f2cdcd; }

/* Interactive Carousel */
.pts-md-preview .md-carousel {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 10px;
    margin: 16px 0;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    position: relative;
}
.pts-md-preview .md-carousel-header {
    background: var(--bg-secondary);
    padding: 6px 10px;
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    user-select: none;
}
.pts-md-preview .md-carousel-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
}
.pts-md-preview .md-carousel-badge {
    background: var(--accent-glow);
    color: var(--accent);
    padding: 2px 7px;
    border-radius: 10px;
    font-size: 10px;
    font-family: var(--font-mono);
    font-weight: 700;
}
.pts-md-preview .md-carousel-counter {
    font-size: 11px;
    font-family: var(--font-mono);
    color: var(--text-muted);
}
.pts-md-preview .md-carousel-controls {
    display: flex;
    align-items: center;
    gap: 5px;
}
.pts-md-preview .md-carousel-btn {
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    color: var(--text-primary);
    padding: 2px 9px;
    font-size: 11px;
    font-weight: 600;
    border-radius: 5px;
    cursor: pointer;
}
.pts-md-preview .md-carousel-btn:hover {
    background: var(--border);
    color: var(--accent);
    border-color: var(--accent);
}
.pts-md-preview .md-carousel-viewport {
    position: relative;
    padding: 12px 14px;
    background: var(--bg-primary);
    min-height: 70px;
}
.pts-md-preview .md-carousel-slide {
    display: none;
}
.pts-md-preview .md-carousel-slide.active {
    display: block;
}
.pts-md-preview .md-carousel-slide > :first-child { margin-top: 0 !important; }
.pts-md-preview .md-carousel-slide > :last-child { margin-bottom: 0 !important; }
.pts-md-preview .md-carousel-footer {
    background: var(--bg-secondary);
    border-top: 1px solid var(--border);
    padding: 7px 10px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.pts-md-preview .md-carousel-dots {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    flex-wrap: wrap;
}
.pts-md-preview .md-carousel-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    border: 1.5px solid var(--text-muted);
    background: transparent;
    padding: 0;
    cursor: pointer;
}
.pts-md-preview .md-carousel-dot.active {
    width: 20px;
    border-radius: 5px;
    background: var(--accent);
    border-color: var(--accent);
}

/* Interactive Resizable & Pannable Diagram Card (Mermaid / Packet) */
.pts-md-preview .diagram-card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 8px;
    margin: 16px 0;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
    width: 100%;
    height: 320px;
    min-width: 220px;
    min-height: 140px;
    max-width: 100%;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    position: relative;
}
.pts-md-preview .diagram-resize-handle {
    position: absolute;
    bottom: 2px;
    right: 2px;
    width: 16px;
    height: 16px;
    cursor: nwse-resize;
    background: linear-gradient(135deg, transparent 50%, var(--accent) 50%);
    border-bottom-right-radius: 4px;
    opacity: 0.78;
    z-index: 15;
}
.pts-md-preview .diagram-header {
    background: var(--bg-secondary);
    padding: 5px 10px;
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
    flex-shrink: 0;
    user-select: none;
    gap: 6px;
    flex-wrap: wrap;
}
.pts-md-preview .diagram-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.pts-md-preview .diagram-hint {
    font-size: 10px;
    color: var(--text-muted);
    font-weight: 400;
}
.pts-md-preview .diagram-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}
.pts-md-preview .diagram-zoom-btn {
    background: var(--bg-tertiary);
    border: 1px solid var(--border);
    color: var(--text-primary);
    padding: 1px 6px;
    font-size: 10px;
    border-radius: 3px;
    cursor: pointer;
}
.pts-md-preview .diagram-zoom-btn:hover {
    background: var(--border);
    color: var(--accent);
}
.pts-md-preview .diagram-zoom-val {
    font-size: 10px;
    font-family: var(--font-mono);
    min-width: 34px;
    text-align: center;
    color: var(--text-secondary);
    cursor: pointer;
}
.pts-md-preview .diagram-badge {
    background: var(--accent-glow);
    color: var(--accent);
    padding: 1px 6px;
    border-radius: 10px;
    font-size: 9.5px;
    font-family: var(--font-mono);
    font-weight: 600;
}
.pts-md-preview .diagram-body {
    flex: 1;
    width: 100%;
    height: 100%;
    position: relative;
    overflow: hidden;
    background-color: var(--bg-secondary);
    background-image: radial-gradient(rgba(205, 214, 244, 0.16) 1.2px, transparent 1.2px);
    background-size: 24px 24px;
    cursor: grab;
    user-select: none;
}
.pts-md-preview .diagram-body.is-panning {
    cursor: grabbing !important;
}
.pts-md-preview .diagram-canvas {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    will-change: transform;
    overflow: visible;
}
.pts-md-preview .mermaid {
    display: inline-block;
    margin: 0;
    padding: 0;
    background: transparent;
    border: none;
}
.pts-md-preview .mermaid svg,
.pts-md-preview .packet-diagram {
    display: block;
    overflow: visible !important;
    pointer-events: none;
    user-select: none;
}
.pts-md-preview .mermaid svg foreignObject {
    overflow: visible !important;
}
.pts-md-preview .pts-mermaid-error {
    padding: 10px 12px;
    color: var(--danger);
    font-family: var(--font-mono);
    font-size: 11px;
    white-space: pre-wrap;
    background: rgba(243, 139, 168, 0.08);
    border: 1px solid rgba(243, 139, 168, 0.35);
    border-radius: 4px;
    margin: 8px;
    max-width: 480px;
}
.pts-ide-root[data-theme="cocos"] .pts-md-preview {
    --bg-primary: #2b2b2b;
    --bg-secondary: #242424;
    --bg-tertiary: #3d3d3d;
    --bg-card: #333333;
    --text-primary: #cccccc;
    --text-secondary: #a3a3a3;
    --text-muted: #8f8f8f;
    --accent: #40aaca;
    --accent-hover: #65bdd7;
    --border: #424242;
    --border-light: #3d3d3d;
    --code-bg: #1f1f1f;
    --md-inline-code-bg: #333333;
    --md-text: #cccccc;
    --md-table-border: #424242;
    --md-hr: #424242;
}
`;
