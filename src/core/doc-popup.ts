import { SimpleMarkdown } from '../markdown/md-renderer';

export type DocPopupKeyAction =
    | { type: 'focus-editor' }
    | { type: 'close' }
    | { type: 'scroll-y'; delta: number }
    | { type: 'scroll-x'; delta: number }
    | { type: 'scroll-page'; factor: number }
    | { type: 'scroll-top' }
    | { type: 'scroll-bottom' }
    | { type: 'pending-g' }
    | { type: 'consume' };

export interface DocPopupBuildOptions {
    markdown: string;
    language?: string;
    compact?: boolean;
    onFocusClick?: () => void;
    onCloseClick?: () => void;
}

export interface DocPopupDomHandles {
    root: HTMLElement;
    body: HTMLElement;
    statusEl?: HTMLElement;
    hintsEl?: HTMLElement;
    scrollBadgeEl?: HTMLElement;
    updateScrollIndicator: () => void;
}

const ADMONITION_RE = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION|DEPRECATED)\s*:\s*(.*)$/i;
const SIGNATURE_HEAD_RE =
    /^(?:\((?:alias|method|property|parameter|type parameter|enum member|getter|setter|loading)\)\s+|(?:export\s+)?(?:abstract\s+)?(?:class|interface|function|const|let|var|type|enum|namespace|declare)\s+|\w+\([^)]*\)\s*:)/;

function mapAdmonitionKind(rawTag: string): string {
    const upper = rawTag.toUpperCase();
    if (upper === 'DEPRECATED') return 'WARNING';
    return upper;
}

/**
 * Normalizes LSP / TS QuickInfo / Cocos JSDoc text into clean Markdown
 * before rendering through SimpleMarkdown.
 */
export function normalizeDocMarkdown(raw: string, defaultLang = 'typescript'): string {
    let text = String(raw || '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';

    // Convert JSDoc inline links {@link Symbol} or {@link Symbol | Label}
    text = text.replace(/\{@(?:linkplain|linkcode|link)\s+([^}\s|]+)(?:\s*[|\s]\s*([^}]+))?\}/g, (_m, target, label) => {
        const display = (label || target || '').trim();
        return display ? `\`${display}\`` : '';
    });

    const lines = text.split('\n');
    const out: string[] = [];
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    let hasFence = false;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        if (!inFence) {
            const openM = trimmed.match(/^([`~]{3,})\s*(.*)$/);
            if (openM && !(openM[1][0] === '`' && openM[2].includes('`'))) {
                inFence = true;
                hasFence = true;
                fenceChar = openM[1][0];
                fenceLen = openM[1].length;
                out.push(line);
                continue;
            }
        } else {
            const closeM = trimmed.match(/^([`~]{3,})\s*$/);
            if (closeM && closeM[1][0] === fenceChar && closeM[1].length >= fenceLen) {
                inFence = false;
                fenceChar = '';
                fenceLen = 0;
            }
            out.push(line);
            continue;
        }

        // Collapse standalone <br/> or <br> spacer lines into clean paragraph breaks
        if (/^(?:<br\s*\/?>\s*)+$/i.test(trimmed)) {
            if (out.length > 0 && out[out.length - 1] !== '') {
                out.push('');
            }
            continue;
        }

        // Strip redundant separator <hr> or bare markdown rules next to JSDoc tags cleanly
        const admMatch = trimmed.match(ADMONITION_RE);
        if (admMatch) {
            if (out.length > 0 && out[out.length - 1] !== '') {
                out.push('');
            }
            const kind = mapAdmonitionKind(admMatch[1]);
            const rest = admMatch[2] ? ` ${admMatch[2].trim()}` : '';
            out.push(`> [!${kind}]${rest}`);
            continue;
        }

        out.push(line);
    }

    let normalized = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();

    // Auto-fence plain-text signature headers (e.g. LSP/fallback signatures without code fences)
    if (!hasFence && SIGNATURE_HEAD_RE.test(normalized)) {
        const splitIdx = normalized.indexOf('\n\n');
        const lang = (defaultLang || 'typescript').toLowerCase();
        if (splitIdx > 0) {
            const sigBlock = normalized.slice(0, splitIdx).trim();
            const docBlock = normalized.slice(splitIdx + 2).trim();
            normalized = docBlock
                ? `\`\`\`${lang}\n${sigBlock}\n\`\`\`\n\n${docBlock}`
                : `\`\`\`${lang}\n${sigBlock}\n\`\`\``;
        } else {
            normalized = `\`\`\`${lang}\n${normalized}\n\`\`\``;
        }
    }

    return normalized;
}

export function renderDocMarkdownHtml(raw: string, defaultLang = 'typescript'): string {
    const md = normalizeDocMarkdown(raw, defaultLang);
    if (!md) return '';
    return SimpleMarkdown.render(md, {
        suppressLineAttr: true,
        compactCodeBlocks: true,
    });
}

export function wireDocPopupCodeCopy(root: HTMLElement): void {
    root.addEventListener('click', (e: MouseEvent) => {
        const target = e.target as HTMLElement | null;
        const btn = target?.closest?.('[data-copy-code]') as HTMLButtonElement | null;
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();

        const codeBox = btn.closest('.pts-doc-code, .code-box');
        const codeEl = codeBox?.querySelector('pre code, pre');
        const text = codeEl?.textContent || '';
        if (!text) return;

        const markCopied = () => {
            const prev = btn.textContent || 'Copy';
            btn.textContent = 'Copied';
            btn.classList.add('copied');
            setTimeout(() => {
                btn.textContent = prev;
                btn.classList.remove('copied');
            }, 1200);
        };

        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(text).then(markCopied).catch(() => {});
                return;
            }
        } catch {
            // Fall through to execCommand fallback.
        }

        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            markCopied();
        } catch {
            // Ignore copy error if clipboard is unavailable.
        }
    });
}

export function computeDocPopupScrollAction(
    e: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
    lastKeyWasG: boolean
): DocPopupKeyAction {
    const key = String(e.key || '');
    const lower = key.toLowerCase();
    const ctrl = Boolean(e.ctrlKey);
    const alt = Boolean(e.altKey);
    const meta = Boolean(e.metaKey);

    if (ctrl && !alt && !meta && lower === 'w') {
        return { type: 'focus-editor' };
    }
    if (key === 'Escape' || (!ctrl && !alt && !meta && key === 'q')) {
        return { type: 'close' };
    }

    if (!ctrl && !alt && !meta) {
        if (key === 'j' || key === 'ArrowDown') return { type: 'scroll-y', delta: 36 };
        if (key === 'k' || key === 'ArrowUp') return { type: 'scroll-y', delta: -36 };
        if (key === 'h' || key === 'ArrowLeft') return { type: 'scroll-x', delta: -48 };
        if (key === 'l' || key === 'ArrowRight') return { type: 'scroll-x', delta: 48 };
        if (key === 'PageDown' || key === ' ') return { type: 'scroll-page', factor: 0.9 };
        if (key === 'PageUp') return { type: 'scroll-page', factor: -0.9 };
        if (key === 'G' || key === 'End') return { type: 'scroll-bottom' };
        if (key === 'Home') return { type: 'scroll-top' };
        if (key === 'g') {
            return lastKeyWasG ? { type: 'scroll-top' } : { type: 'pending-g' };
        }
    }

    if (ctrl && !alt && !meta) {
        if (lower === 'e') return { type: 'scroll-y', delta: 64 };
        if (lower === 'y') return { type: 'scroll-y', delta: -64 };
        if (lower === 'd') return { type: 'scroll-page', factor: 0.5 };
        if (lower === 'u') return { type: 'scroll-page', factor: -0.5 };
        if (lower === 'f') return { type: 'scroll-page', factor: 0.9 };
        if (lower === 'b') return { type: 'scroll-page', factor: -0.9 };
    }

    return { type: 'consume' };
}

const BARE_MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Process']);

/**
 * Returns true when a keydown should immediately dismiss an unfocused documentation popup.
 * Allows bare modifier keydowns and `<C-w>` (which switches focus into the popup buffer).
 */
export function shouldDismissUnfocusedDocPopup(e: {
    key: string;
    ctrlKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
}): boolean {
    const key = String(e.key || '');
    if (BARE_MODIFIER_KEYS.has(key)) {
        return false;
    }
    if (Boolean(e.ctrlKey) && !e.altKey && !e.metaKey && !e.shiftKey && key.toLowerCase() === 'w') {
        return false;
    }
    return true;
}

export function buildDocPopupDom(options: DocPopupBuildOptions): DocPopupDomHandles {
    const root = document.createElement('div');
    root.className = options.compact ? 'pts-doc-popup is-compact' : 'pts-doc-popup';

    let statusEl: HTMLElement | undefined;
    let hintsEl: HTMLElement | undefined;
    let scrollBadgeEl: HTMLElement | undefined;

    if (!options.compact) {
        const header = document.createElement('div');
        header.className = 'pts-doc-popup-header';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'pts-doc-popup-title';

        const badge = document.createElement('span');
        badge.className = 'pts-doc-popup-badge';
        badge.textContent = 'DOC';

        statusEl = document.createElement('span');
        statusEl.className = 'pts-doc-popup-status';
        statusEl.textContent = '';

        titleWrap.appendChild(badge);
        titleWrap.appendChild(statusEl);

        const rightWrap = document.createElement('div');
        rightWrap.className = 'pts-doc-popup-right';

        hintsEl = document.createElement('span');
        hintsEl.className = 'pts-doc-popup-hints';
        hintsEl.textContent = 'C-w focus';

        scrollBadgeEl = document.createElement('span');
        scrollBadgeEl.className = 'pts-doc-popup-scroll';
        scrollBadgeEl.textContent = 'ALL';

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'pts-doc-popup-close';
        closeBtn.title = 'Close (Esc / q)';
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            options.onCloseClick?.();
        });

        rightWrap.appendChild(hintsEl);
        rightWrap.appendChild(scrollBadgeEl);
        rightWrap.appendChild(closeBtn);

        header.appendChild(titleWrap);
        header.appendChild(rightWrap);
        root.appendChild(header);
    }

    const body = document.createElement('div');
    body.className = 'pts-doc-popup-body';
    body.tabIndex = -1;

    const mdWrap = document.createElement('div');
    mdWrap.className = 'pts-doc-md';
    mdWrap.innerHTML = renderDocMarkdownHtml(options.markdown, options.language || 'typescript');
    body.appendChild(mdWrap);
    root.appendChild(body);

    const updateScrollIndicator = () => {
        if (!scrollBadgeEl) return;
        const maxScroll = body.scrollHeight - body.clientHeight;
        if (maxScroll <= 2) {
            scrollBadgeEl.textContent = 'ALL';
            return;
        }
        if (body.scrollTop <= 2) {
            scrollBadgeEl.textContent = 'TOP';
            return;
        }
        if (body.scrollTop >= maxScroll - 2) {
            scrollBadgeEl.textContent = 'BOT';
            return;
        }
        const pct = Math.max(1, Math.min(99, Math.round((body.scrollTop / maxScroll) * 100)));
        scrollBadgeEl.textContent = `${pct}%`;
    };

    body.addEventListener('scroll', updateScrollIndicator);

    if (!options.compact && options.onFocusClick) {
        root.addEventListener('mousedown', (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest?.('.pts-doc-popup-close, [data-copy-code]')) return;
            options.onFocusClick?.();
        });
    }

    wireDocPopupCodeCopy(root);

    return {
        root,
        body,
        statusEl,
        hintsEl,
        scrollBadgeEl,
        updateScrollIndicator,
    };
}
