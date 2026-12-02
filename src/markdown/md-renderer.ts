import * as path from 'path';

export function escapeHtml(str: string): string {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function resolveLocalImageUrl(rawSrc: string, baseDir?: string): string {
    const src = (rawSrc || '').trim();
    if (!src) return '';
    if (/^(https?:|data:|file:)/i.test(src)) {
        return src;
    }
    let resolved = src;
    if (!path.isAbsolute(src) && baseDir) {
        resolved = path.resolve(baseDir, src);
    }
    const normalized = resolved.replace(/\\/g, '/');
    return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

/* =========================================================================
   1. PACKET & UDP DIAGRAM RENDERER (NATIVE SVG ENGINE)
   ========================================================================= */
export const PacketRenderer = {
    parseRfcAscii(text: string): Array<Array<{ label: string; bits: number }>> | null {
        const lines = text.trim().split('\n').map((l) => l.replace(/\s+$/, ''));
        const rowLines: string[][] = [];
        let currentRow: string[] = [];
        for (const line of lines) {
            const trimmed = line.trim();
            if (/^\+[-+=| ]+\+$/.test(trimmed)) {
                if (currentRow.length > 0) {
                    rowLines.push(currentRow);
                    currentRow = [];
                }
            } else if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
                currentRow.push(line);
            }
        }
        if (currentRow.length > 0) rowLines.push(currentRow);
        if (rowLines.length === 0) return null;

        const rows: Array<Array<{ label: string; bits: number }>> = [];
        for (const row of rowLines) {
            const ref = row[0];
            const barPositions: number[] = [];
            for (let i = 0; i < ref.length; i++) {
                if (ref[i] === '|') barPositions.push(i);
            }
            if (barPositions.length < 2) continue;

            const totalWidth = barPositions[barPositions.length - 1] - barPositions[0];
            const fields: Array<{ label: string; bits: number }> = [];

            for (let i = 0; i < barPositions.length - 1; i++) {
                const start = barPositions[i];
                const end = barPositions[i + 1];
                const colWidth = end - start;
                const cellLines = row
                    .map((r) => (r.length > start && r.length >= end ? r.substring(start + 1, end).trim() : ''))
                    .filter(Boolean);

                const label = cellLines.join(' ');
                const bitRatio = colWidth / totalWidth;
                const bits = Math.round(bitRatio * 32);
                fields.push({ label, bits });
            }
            rows.push(fields);
        }
        return rows;
    },

    parseDsl(text: string): { title: string; width: number; rows: Array<Array<{ label: string; bits: number }>> } {
        const lines = text.trim().split('\n');
        let title = 'Protocol Packet Header';
        let width = 32;
        const fields: Array<{ start: number; end: number; bits: number; label: string; color: string | null }> = [];

        for (let line of lines) {
            line = line.trim();
            if (!line || line.startsWith('#')) continue;
            if (line.toLowerCase().startsWith('title:')) {
                title = line.substring(6).trim();
                continue;
            }
            if (line.toLowerCase().startsWith('width:')) {
                width = parseInt(line.substring(6).trim(), 10) || 32;
                continue;
            }
            const match = line.match(/^(\d+)\s*[-:]\s*(\d+)\s*:\s*(.+)$/);
            if (match) {
                const start = parseInt(match[1], 10);
                const end = parseInt(match[2], 10);
                let rest = match[3].trim();
                let color: string | null = null;
                const colorMatch = rest.match(/\[(.*?)\]/);
                if (colorMatch) {
                    const meta = colorMatch[1];
                    const cMatch = meta.match(/color=([#\w]+)/);
                    if (cMatch) color = cMatch[1];
                    rest = rest.replace(/\[(.*?)\]/, '').trim();
                }
                const bits = end - start + 1;
                fields.push({ start, end, bits, label: rest, color });
            }
        }

        const rows: Array<Array<{ label: string; bits: number }>> = [];
        let currentRow: Array<{ label: string; bits: number }> = [];
        let currentBitsInRow = 0;

        for (const f of fields) {
            currentRow.push(f);
            currentBitsInRow += f.bits;
            if (currentBitsInRow >= width) {
                rows.push(currentRow);
                currentRow = [];
                currentBitsInRow = 0;
            }
        }
        if (currentRow.length > 0) rows.push(currentRow);
        return { title, width, rows };
    },

    renderToSvg(
        parsed: Array<Array<{ label: string; bits: number }>> | { title?: string; rows?: Array<Array<{ label: string; bits: number }>> },
        customTitle?: string
    ): string | null {
        const rowHeight = 44;
        const bitHeaderHeight = 26;
        const titleHeight = 36;
        const width = 800;
        const marginX = 20;
        const innerWidth = width - marginX * 2;

        let rows: Array<Array<{ label: string; bits: number }>> = [];
        let diagramTitle = customTitle || 'Packet Specification Diagram';

        if (Array.isArray(parsed)) rows = parsed;
        else if (parsed && parsed.rows) {
            rows = parsed.rows;
            if (parsed.title) diagramTitle = parsed.title;
        }
        if (!rows || rows.length === 0) return null;

        const totalHeight = titleHeight + bitHeaderHeight + rows.length * rowHeight + 16;
        const colors = [
            { fill: '#1e3a8a', border: '#3b82f6', text: '#93c5fd' },
            { fill: '#4c1d95', border: '#8b5cf6', text: '#c4b5fd' },
            { fill: '#064e3b', border: '#10b981', text: '#6ee7b7' },
            { fill: '#78350f', border: '#f59e0b', text: '#fcd34d' },
            { fill: '#701a75', border: '#d946ef', text: '#f0abfc' },
            { fill: '#134e4a', border: '#14b8a6', text: '#5eead4' },
            { fill: '#831843', border: '#f43f5e', text: '#fda4af' },
        ];

        let svg = `<svg class="packet-diagram" viewBox="0 0 ${width} ${totalHeight}" xmlns="http://www.w3.org/2000/svg">
          <style>
            .pkt-title { font-size: 14px; font-weight: 700; fill: #89b4fa; font-family: monospace; }
            .pkt-bit { font-size: 10px; fill: #6c7086; font-family: monospace; text-anchor: middle; }
            .pkt-byte { font-size: 10px; fill: #a6adc8; font-family: monospace; font-weight: bold; }
            .pkt-label { font-size: 12px; font-family: -apple-system, sans-serif; font-weight: 600; text-anchor: middle; dominant-baseline: middle; }
            .pkt-sub { font-size: 10px; font-family: monospace; opacity: 0.85; text-anchor: middle; dominant-baseline: middle; }
            .pkt-grid { stroke: #313244; stroke-width: 1; stroke-dasharray: 2 2; }
          </style>
          <rect width="100%" height="100%" rx="6" fill="#181825" stroke="#313244" stroke-width="1.2" />
          <text x="${marginX}" y="24" class="pkt-title">⚡ ${escapeHtml(diagramTitle)}</text>
        `;

        const headerY = titleHeight + 14;
        const colW = innerWidth / 32;

        for (let b = 0; b < 4; b++) {
            const bx = marginX + b * 8 * colW + 4 * colW;
            svg += `<text x="${bx}" y="${headerY - 12}" class="pkt-byte" text-anchor="middle">Octet ${b}</text>`;
        }
        for (let i = 0; i < 32; i++) {
            const bx = marginX + i * colW + colW / 2;
            svg += `<text x="${bx}" y="${headerY}" class="pkt-bit">${i % 10}</text>`;
            if (i % 8 === 0) {
                svg += `<line x1="${marginX + i * colW}" y1="${headerY + 4}" x2="${marginX + i * colW}" y2="${totalHeight - 10}" class="pkt-grid" />`;
            }
        }

        let colorIdx = 0;
        const startY = titleHeight + bitHeaderHeight;

        rows.forEach((row, rIdx) => {
            const curY = startY + rIdx * rowHeight;
            let curX = marginX;
            const byteOffset = rIdx * 4;

            svg += `<text x="${marginX - 6}" y="${curY + rowHeight / 2 + 4}" class="pkt-byte" text-anchor="end">+${byteOffset}</text>`;

            row.forEach((field) => {
                const bits = field.bits || 16;
                const fieldW = (bits / 32) * innerWidth;
                const color = colors[colorIdx % colors.length];
                colorIdx++;

                const fieldX = curX;
                const textX = fieldX + fieldW / 2;
                const textY = curY + rowHeight / 2;

                svg += `
              <g class="pkt-cell">
                <rect x="${fieldX + 1}" y="${curY + 1}" width="${fieldW - 2}" height="${rowHeight - 2}" rx="4"
                      fill="${color.fill}" stroke="${color.border}" stroke-width="1.2" />
                <text x="${textX}" y="${textY - 4}" class="pkt-label" fill="${color.text}">${escapeHtml(field.label || 'Field')}</text>
                <text x="${textX}" y="${textY + 11}" class="pkt-sub" fill="${color.text}">(${bits} bits)</text>
              </g>
            `;
                curX += fieldW;
            });
        });

        svg += `</svg>`;
        return svg;
    },
};

/* =========================================================================
   2. SYNTAX HIGHLIGHTER ENGINE
   ========================================================================= */
export const CodeHighlighter = {
    keywords: {
        rust: /\b(fn|let|mut|struct|enum|impl|trait|pub|mod|use|as|const|static|match|if|else|for|while|loop|return|break|continue|async|await|unsafe|type|ref|self|Self|where|move|dyn)\b/g,
        python: /\b(def|return|if|elif|else|for|while|break|continue|import|from|as|class|try|except|finally|raise|with|lambda|pass|global|nonlocal|yield|async|await|assert)\b/g,
        javascript: /\b(function|return|if|else|for|while|switch|case|break|const|let|var|import|export|from|default|class|extends|new|try|catch|finally|throw|async|await|yield|typeof|instanceof|void|delete|in|of)\b/g,
        typescript: /\b(function|return|if|else|for|while|switch|case|break|const|let|var|import|export|from|default|class|extends|new|try|catch|finally|throw|async|await|yield|typeof|instanceof|interface|type|enum|implements|declare|readonly|abstract|namespace|public|private|protected)\b/g,
        c: /\b(int|char|void|float|double|long|short|unsigned|signed|struct|union|enum|typedef|sizeof|if|else|for|while|do|switch|case|default|break|continue|return|goto|const|static|volatile|extern|inline)\b/g,
        cpp: /\b(int|char|void|float|double|long|short|unsigned|signed|struct|union|enum|typedef|sizeof|if|else|for|while|do|switch|case|default|break|continue|return|goto|const|static|volatile|extern|inline|class|public|private|protected|virtual|override|template|typename|namespace|using|new|delete|try|catch|throw|auto|constexpr|nullptr)\b/g,
        go: /\b(func|package|import|var|const|type|struct|interface|return|if|else|for|range|switch|case|default|select|defer|go|break|continue|fallthrough|chan|map)\b/g,
        sql: /\b(SELECT|FROM|WHERE|INSERT|INTO|UPDATE|DELETE|CREATE|TABLE|DROP|ALTER|JOIN|LEFT|RIGHT|INNER|OUTER|GROUP|BY|ORDER|HAVING|LIMIT|AND|OR|NOT|IN|AS|DISTINCT|SET|VALUES|INDEX|KEY|PRIMARY|FOREIGN|REFERENCES)\b/gi,
        bash: /\b(echo|if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|select|time|exit|return|source|alias|export|unset|read)\b/g,
        lua: /\b(local|function|return|if|then|else|elseif|end|for|in|do|while|repeat|until|break|and|or|not)\b/g,
    } as Record<string, RegExp>,
    types: /\b(u8|u16|u32|u64|u128|i8|i16|i32|i64|i128|usize|isize|f32|f64|bool|char|str|String|Vec|Option|Result|Box|Rc|Arc|Mutex|Cell|RefCell|int|float|str|dict|list|set|tuple|bytes|number|string|boolean|any|unknown|never|void|Promise|Array|Map|Set|Object|Node|Component|Vec2|Vec3|Color)\b/g,
    constants: /\b(true|false|True|False|null|None|nil|undefined|NaN|Infinity|Ok|Err|Some|NULL)\b/g,

    highlight(code: string, lang: string): string {
        let safeLang = (lang || 'code').toLowerCase().trim();
        if (safeLang === 'ts' || safeLang === 'tsx') safeLang = 'typescript';
        if (safeLang === 'js' || safeLang === 'jsx') safeLang = 'javascript';
        if (safeLang === 'py') safeLang = 'python';
        if (safeLang === 'rs') safeLang = 'rust';
        if (safeLang === 'sh' || safeLang === 'zsh' || safeLang === 'powershell' || safeLang === 'ps1') safeLang = 'bash';

        let escaped = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const tokens: string[] = [];
        const save = (html: string) => {
            const id = `___TOK${tokens.length}___`;
            tokens.push(html);
            return id;
        };

        escaped = escaped.replace(/(\/\/[^\n]*|#[^\n]*|--[^\n]*)/g, (m) => save(`<span class="tok-comment">${m}</span>`));
        escaped = escaped.replace(/(\/\*[\s\S]*?\*\/)/g, (m) => save(`<span class="tok-comment">${m}</span>`));
        escaped = escaped.replace(/("(\\"|[^"])*")/g, (m) => save(`<span class="tok-str">${m}</span>`));
        escaped = escaped.replace(/('(\\'|[^'])*')/g, (m) => save(`<span class="tok-str">${m}</span>`));
        escaped = escaped.replace(/(`(\\`|[^`])*`)/g, (m) => save(`<span class="tok-str">${m}</span>`));
        escaped = escaped.replace(
            /\b(0x[0-9a-fA-F]+|0b[01]+|\d+(\.\d+)?([eE][+-]?\d+)?)\b/g,
            (m) => save(`<span class="tok-num">${m}</span>`)
        );
        escaped = escaped.replace(/\b([a-zA-Z_]\w*!)|(@[a-zA-Z_]\w*)/g, (m) => save(`<span class="tok-macro">${m}</span>`));

        const kwRegex = this.keywords[safeLang] || this.keywords.typescript;
        escaped = escaped.replace(kwRegex, (m) => save(`<span class="tok-kw">${m}</span>`));
        escaped = escaped.replace(this.types, (m) => save(`<span class="tok-type">${m}</span>`));
        escaped = escaped.replace(this.constants, (m) => save(`<span class="tok-const">${m}</span>`));
        escaped = escaped.replace(/\b([A-Z][a-zA-Z0-9_]*[a-z][A-Za-z0-9_]*)\b/g, (m) => save(`<span class="tok-type">${m}</span>`));
        escaped = escaped.replace(/\b([a-zA-Z_]\w*)\s*(?=\()/g, (m) => save(`<span class="tok-fn">${m}</span>`));
        escaped = escaped.replace(/(=&gt;|-&gt;|::|==|!=|&lt;=|&gt;=)/g, (m) => save(`<span class="tok-op">${m}</span>`));

        for (let i = tokens.length - 1; i >= 0; i--) {
            escaped = escaped.replace(`___TOK${i}___`, tokens[i]);
        }
        return escaped;
    },
};

/* =========================================================================
   3. CAROUSEL SLIDE SPLITTER
   ========================================================================= */
export function splitCarouselSlides(rawCode: string): string[] {
    const lines = rawCode.split(/\r?\n/);
    const slides: string[] = [];
    let buf: string[] = [];
    let innerFenceChar = '';
    let innerFenceLen = 0;

    for (const line of lines) {
        const trimmed = line.trim();
        if (!innerFenceChar) {
            if (/^<!--\s*slide\s*-->$/i.test(trimmed)) {
                slides.push(buf.join('\n').trim());
                buf = [];
                continue;
            }
            const openM = trimmed.match(/^([`~]{3,})\s*(.*)$/);
            if (openM && !(openM[1][0] === '`' && openM[2].includes('`'))) {
                innerFenceChar = openM[1][0];
                innerFenceLen = openM[1].length;
            }
        } else {
            const closeM = trimmed.match(/^([`~]{3,})\s*$/);
            if (closeM && closeM[1][0] === innerFenceChar && closeM[1].length >= innerFenceLen) {
                innerFenceChar = '';
                innerFenceLen = 0;
            }
        }
        buf.push(line);
    }
    slides.push(buf.join('\n').trim());

    const nonEmpty = slides.filter((s) => s.length > 0);
    return nonEmpty.length > 0 ? nonEmpty : [''];
}

let _uidCounter = 1;
function nextUid(prefix: string): string {
    return `${prefix}-${(_uidCounter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/* =========================================================================
   4. MARKDOWN PARSER
   ========================================================================= */
export interface MarkdownRenderOptions {
    baseDir?: string;
    suppressLineAttr?: boolean;
    compactCodeBlocks?: boolean;
}

export const SimpleMarkdown = {
    render(md: string, options: MarkdownRenderOptions = {}): string {
        if (!md) return '';
        const suppressLineAttr = Boolean(options.suppressLineAttr);
        const lineAttrFor = (n: number) => (suppressLineAttr ? '' : ` data-line="${n}"`);

        let out = '';
        const lines = md.split(/\r?\n/);
        let inCode = false;
        let fenceChar = '';
        let fenceLen = 0;
        let codeLang = '';
        let codeBuffer: string[] = [];
        let codeStartLine = 1;
        let inList = false;
        let listType = '';
        let inTable = false;
        let tableRows: string[][] = [];
        let tableStartLine = 1;
        let activeCallout: { type: string; line: number; body: string[] } | null = null;

        const flushList = () => {
            if (inList) {
                out += listType === 'ul' ? '</ul>\n' : '</ol>\n';
                inList = false;
            }
        };

        const flushTable = () => {
            if (inTable && tableRows.length > 0) {
                out += `<table${lineAttrFor(tableStartLine)}>\n`;
                tableRows.forEach((row, idx) => {
                    const tag = idx === 0 ? 'th' : 'td';
                    out += `  <tr>${row.map((c) => `<${tag}>${SimpleMarkdown.inline(c.trim(), options)}</${tag}>`).join('')}</tr>\n`;
                });
                out += '</table>\n';
                inTable = false;
                tableRows = [];
            }
        };

        const flushCallout = () => {
            if (!activeCallout) return;
            const inner = activeCallout.body
                .map((b) => (b.trim() ? `<p>${SimpleMarkdown.inline(b, options)}</p>` : ''))
                .join('');
            out += `<div class="callout ${activeCallout.type}"${lineAttrFor(activeCallout.line)}><div class="callout-title">${activeCallout.type}</div>${inner}</div>\n`;
            activeCallout = null;
        };

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const lineNum = i + 1;
            const trimmed = line.trim();

            if (!inCode) {
                const openMatch = trimmed.match(/^([`~]{3,})\s*(.*)$/);
                if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
                    flushCallout();
                    flushList();
                    flushTable();
                    inCode = true;
                    fenceChar = openMatch[1][0];
                    fenceLen = openMatch[1].length;
                    codeLang = (openMatch[2].trim().split(/\s+/)[0] || '').toLowerCase();
                    codeStartLine = lineNum;
                    codeBuffer = [];
                    continue;
                }
            } else {
                const closeMatch = trimmed.match(/^([`~]{3,})\s*$/);
                if (closeMatch && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceLen) {
                    inCode = false;
                    fenceChar = '';
                    fenceLen = 0;
                    const rawCode = codeBuffer.join('\n');
                    out += SimpleMarkdown.renderCodeBlock(codeLang, rawCode, codeStartLine, options);
                    codeBuffer = [];
                    continue;
                }
                codeBuffer.push(line);
                continue;
            }

            if (/^<!--[\s\S]*-->$/.test(trimmed)) {
                continue;
            }

            // Multi-line GitHub Callout grouping
            const alertMatch = line.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
            if (alertMatch) {
                flushCallout();
                flushList();
                flushTable();
                activeCallout = {
                    type: alertMatch[1].toLowerCase(),
                    line: lineNum,
                    body: alertMatch[2] ? [alertMatch[2]] : [],
                };
                continue;
            }
            if (activeCallout) {
                if (line.startsWith('>')) {
                    activeCallout.body.push(line.replace(/^>\s*/, ''));
                    continue;
                }
                flushCallout();
            }

            if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
                flushList();
                const cells = trimmed.slice(1, -1).split('|');
                if (!cells.every((c) => /^[\s-:]+$/.test(c))) {
                    if (!inTable) tableStartLine = lineNum;
                    inTable = true;
                    tableRows.push(cells);
                }
                continue;
            } else {
                flushTable();
            }

            if (!trimmed) {
                flushList();
                out += '\n';
                continue;
            }

            const hMatch = line.match(/^(#{1,6})\s+(.*)$/);
            if (hMatch) {
                flushList();
                const level = hMatch[1].length;
                const text = SimpleMarkdown.inline(hMatch[2], options);
                const id = hMatch[2].toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
                out += `<h${level} id="${id}"${lineAttrFor(lineNum)}>${text}</h${level}>\n`;
                continue;
            }

            if (line.startsWith('>')) {
                flushList();
                out += `<blockquote${lineAttrFor(lineNum)}>${SimpleMarkdown.inline(line.replace(/^>\s*/, ''), options)}</blockquote>\n`;
                continue;
            }

            if (/^(\*\*\*|---|___)$/.test(trimmed)) {
                flushList();
                out += `<hr${lineAttrFor(lineNum)}>\n`;
                continue;
            }

            const taskMatch = line.match(/^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/);
            if (taskMatch) {
                if (!inList || listType !== 'ul') {
                    flushList();
                    inList = true;
                    listType = 'ul';
                    out += '<ul class="task-list" style="list-style:none; padding-left:4px;">\n';
                }
                const checked = taskMatch[2].toLowerCase() === 'x' ? 'checked' : '';
                out += `<li${lineAttrFor(lineNum)}><input type="checkbox" ${checked} disabled> ${SimpleMarkdown.inline(taskMatch[3], options)}</li>\n`;
                continue;
            }

            const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
            if (ulMatch) {
                if (!inList || listType !== 'ul') {
                    flushList();
                    inList = true;
                    listType = 'ul';
                    out += '<ul>\n';
                }
                out += `<li${lineAttrFor(lineNum)}>${SimpleMarkdown.inline(ulMatch[2], options)}</li>\n`;
                continue;
            }

            const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
            if (olMatch) {
                if (!inList || listType !== 'ol') {
                    flushList();
                    inList = true;
                    listType = 'ol';
                    out += '<ol>\n';
                }
                out += `<li${lineAttrFor(lineNum)}>${SimpleMarkdown.inline(olMatch[2], options)}</li>\n`;
                continue;
            }

            flushList();
            out += `<p${lineAttrFor(lineNum)}>${SimpleMarkdown.inline(line, options)}</p>\n`;
        }

        if (inCode) {
            out += SimpleMarkdown.renderCodeBlock(codeLang, codeBuffer.join('\n'), codeStartLine, options);
        }

        flushCallout();
        flushList();
        flushTable();
        return out;
    },

    inline(text: string, options: MarkdownRenderOptions = {}): string {
        if (!text) return '';
        let s = String(text);

        const codeSpans: string[] = [];
        s = s.replace(/`([^`]+)`/g, (_, code) => {
            const id = codeSpans.length;
            const escapedCode = String(code).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            codeSpans.push(`<code>${escapedCode}</code>`);
            return `\x1aCODE${id}\x1a`;
        });

        s = s.replace(/<br\s*\/?>/gi, '\x1aBR\x1a');
        s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

        const links: string[] = [];
        s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
            const id = links.length;
            let rawSrc = (src || '').trim();
            const titleMatch = rawSrc.match(/\s+["']([^"']*)["']$/);
            let titleAttr = '';
            if (titleMatch) {
                titleAttr = ` title="${escapeHtml(titleMatch[1])}"`;
                rawSrc = rawSrc.substring(0, titleMatch.index).trim();
            }
            if (rawSrc.startsWith('<') && rawSrc.endsWith('>')) {
                rawSrc = rawSrc.slice(1, -1).trim();
            }
            const resolvedUrl = resolveLocalImageUrl(rawSrc, options.baseDir);
            links.push(`<img src="${escapeHtml(resolvedUrl)}" alt="${escapeHtml(alt || '')}"${titleAttr} class="markdown-img">`);
            return `\x1aLINK${id}\x1a`;
        });

        s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, txt, url) => {
            const id = links.length;
            links.push(`<a href="${escapeHtml(url)}">${txt}</a>`);
            return `\x1aLINK${id}\x1a`;
        });

        s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
        s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
        s = s.replace(/___([^_]+)___/g, '<strong><em>$1</em></strong>');
        s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
        s = s.replace(/(^|[^\w])_([^_]+)_(?!\w)/g, '$1<em>$2</em>');
        s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');

        s = s.replace(/\x1aLINK(\d+)\x1a/g, (_, id) => links[Number(id)]);
        s = s.replace(/\x1aCODE(\d+)\x1a/g, (_, id) => codeSpans[Number(id)]);
        s = s.replace(/\x1aBR\x1a/g, '<br>');
        return s;
    },

    renderCodeBlock(lang: string, code: string, lineNum = 1, options: MarkdownRenderOptions = {}): string {
        const blockId = nextUid('diag');
        const lineAttr = !options.suppressLineAttr && lineNum ? ` data-line="${lineNum}"` : '';

        // 0. Interactive Carousel Block (````carousel + <!-- slide -->)
        if (lang === 'carousel') {
            const carouselId = nextUid('carousel');
            const slides = splitCarouselSlides(code);
            const slidesHtml = slides
                .map((slideMd, idx) => {
                    const innerHtml = SimpleMarkdown.render(slideMd, { ...options, suppressLineAttr: true });
                    return `<div class="md-carousel-slide${idx === 0 ? ' active' : ''}" data-slide-index="${idx}">${innerHtml}</div>`;
                })
                .join('\n');
            const dotsHtml = slides
                .map(
                    (_, idx) =>
                        `<button class="md-carousel-dot${idx === 0 ? ' active' : ''}" type="button" data-carousel-action="goto" data-carousel-id="${carouselId}" data-slide-idx="${idx}" aria-label="Slide ${idx + 1}"></button>`
                )
                .join('');
            const navDisabled = slides.length <= 1 ? ' style="display:none;"' : '';

            return `
            <div class="md-carousel" id="${carouselId}" data-slide-count="${slides.length}" data-active-slide="0"${lineAttr}>
              <div class="md-carousel-header">
                <div class="md-carousel-title">
                  <span class="md-carousel-badge">CAROUSEL</span>
                  <span class="md-carousel-counter" data-carousel-counter="${carouselId}">1 / ${slides.length}</span>
                </div>
                <div class="md-carousel-controls"${navDisabled}>
                  <button class="md-carousel-btn" type="button" data-carousel-action="prev" data-carousel-id="${carouselId}">‹ Prev</button>
                  <button class="md-carousel-btn" type="button" data-carousel-action="next" data-carousel-id="${carouselId}">Next ›</button>
                </div>
              </div>
              <div class="md-carousel-viewport">
                <div class="md-carousel-slides">${slidesHtml}</div>
              </div>
              <div class="md-carousel-footer"${navDisabled}>
                <div class="md-carousel-dots" data-carousel-dots="${carouselId}">${dotsHtml}</div>
              </div>
            </div>`;
        }

        // 1. Packet / UDP diagram
        if (lang === 'udp' || lang === 'packet' || lang === 'bytefield' || lang === 'rfc') {
            let parsed: any = PacketRenderer.parseRfcAscii(code);
            let title = lang === 'udp' ? 'UDP Datagram Header (RFC 768)' : 'Protocol Packet Header';
            if (!parsed) {
                parsed = PacketRenderer.parseDsl(code);
                if (parsed && parsed.title) title = parsed.title;
            }
            if (parsed) {
                const svg = PacketRenderer.renderToSvg(parsed, title);
                if (svg) {
                    return `
                    <div class="diagram-card" id="${blockId}"${lineAttr}>
                      <div class="diagram-header">
                        <div class="diagram-title-group">
                          <span>${escapeHtml(title)}</span>
                          <span class="diagram-hint">Drag to pan • Wheel to zoom</span>
                        </div>
                        <div class="diagram-controls">
                          <button class="diagram-zoom-btn" type="button" data-diag-action="zoom-out" data-card-id="${blockId}">−</button>
                          <span class="diagram-zoom-val" data-diag-action="reset" data-card-id="${blockId}" data-zoom-val="${blockId}">100%</span>
                          <button class="diagram-zoom-btn" type="button" data-diag-action="zoom-in" data-card-id="${blockId}">+</button>
                          <button class="diagram-zoom-btn" type="button" data-diag-action="fit" data-card-id="${blockId}">Fit</button>
                          <button class="diagram-zoom-btn" type="button" data-diag-action="reset" data-card-id="${blockId}">Reset</button>
                          <span class="diagram-badge">PACKET</span>
                        </div>
                      </div>
                      <div class="diagram-body" data-diagram-body="${blockId}">
                        <div class="diagram-canvas" data-diagram-canvas="${blockId}">${svg}</div>
                      </div>
                      <div class="diagram-resize-handle" data-resize-card="${blockId}" title="Drag corner to resize box"></div>
                    </div>`;
                }
            }
        }

        // 2. Mermaid diagram inside interactive Diagram Card
        if (lang === 'mermaid') {
            const mermaidId = nextUid('mermaid');
            return `
            <div class="diagram-card" id="${blockId}"${lineAttr}>
              <div class="diagram-header">
                <div class="diagram-title-group">
                  <span>Mermaid Diagram</span>
                  <span class="diagram-hint">Drag to pan • Wheel to zoom</span>
                </div>
                <div class="diagram-controls">
                  <button class="diagram-zoom-btn" type="button" data-diag-action="zoom-out" data-card-id="${blockId}">−</button>
                  <span class="diagram-zoom-val" data-diag-action="reset" data-card-id="${blockId}" data-zoom-val="${blockId}">100%</span>
                  <button class="diagram-zoom-btn" type="button" data-diag-action="zoom-in" data-card-id="${blockId}">+</button>
                  <button class="diagram-zoom-btn" type="button" data-diag-action="fit" data-card-id="${blockId}">Fit</button>
                  <button class="diagram-zoom-btn" type="button" data-diag-action="reset" data-card-id="${blockId}">Reset</button>
                  <span class="diagram-badge">MERMAID</span>
                </div>
              </div>
              <div class="diagram-body" data-diagram-body="${blockId}">
                <div class="diagram-canvas" data-diagram-canvas="${blockId}">
                  <pre class="mermaid" id="${mermaidId}" data-mermaid-raw="${escapeHtml(code)}">${escapeHtml(code)}</pre>
                </div>
              </div>
              <div class="diagram-resize-handle" data-resize-card="${blockId}" title="Drag corner to resize box"></div>
            </div>`;
        }

        // 3. Compact Code Block (for inline Doc Popups) or Mac-Dot Code View Box
        const displayLang = (lang || 'TEXT').toUpperCase();
        const highlighted = CodeHighlighter.highlight(code, lang);
        if (options.compactCodeBlocks) {
            return `
        <div class="pts-doc-code">
          <div class="pts-doc-code-bar">
            <span class="pts-doc-code-lang">${escapeHtml(displayLang)}</span>
            <button class="pts-doc-copy-btn" type="button" data-copy-code>Copy</button>
          </div>
          <pre class="pts-doc-pre"><code>${highlighted}</code></pre>
        </div>`;
        }

        const lineCount = code.split('\n').length;
        const lineNumbersHtml = Array.from({ length: lineCount }, (_, idx) => idx + 1).join('<br>');

        return `
        <div class="code-box"${lineAttr}>
          <div class="code-box-header">
            <div class="code-box-left">
              <div class="code-box-mac-dots">
                <span class="mac-dot red"></span>
                <span class="mac-dot yellow"></span>
                <span class="mac-dot green"></span>
              </div>
              <span class="code-box-lang">${escapeHtml(displayLang)}</span>
            </div>
            <button class="code-copy-btn" type="button" data-copy-code>Copy</button>
          </div>
          <div class="code-content-wrapper">
            <div class="code-line-numbers">${lineNumbersHtml}</div>
            <pre class="code-body"><code>${highlighted}</code></pre>
          </div>
        </div>`;
    },
};
