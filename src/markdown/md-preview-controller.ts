import * as path from 'path';
import { escapeHtml, SimpleMarkdown } from './md-renderer';

let _cachedMermaid: any = null;
let _mermaidInitialized = false;

function getMermaid(): any {
    if (_cachedMermaid) return _cachedMermaid;
    try {
        const mermaidPath = path.join(__dirname, '..', 'vendor', 'mermaid.min.js');
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const mod = require(mermaidPath);
        const m = mod?.default || mod?.mermaid || mod || (globalThis as any).mermaid;
        if (m && typeof m.render === 'function') {
            _cachedMermaid = m;
            if (!_mermaidInitialized && typeof m.initialize === 'function') {
                _mermaidInitialized = true;
                m.initialize({
                    startOnLoad: false,
                    securityLevel: 'loose',
                    theme: 'dark',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                    flowchart: {
                        htmlLabels: true,
                        padding: 22,
                        curve: 'basis',
                    },
                    themeVariables: {
                        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                        fontSize: '13px',
                    },
                });
            }
            return _cachedMermaid;
        }
    } catch (err) {
        console.warn('[pts-code-inspector] Failed to load offline mermaid.min.js:', err);
    }
    return null;
}

function fixMermaidSvgClamping(container: HTMLElement | null): void {
    if (!container) return;
    const svg = container.querySelector('svg');
    if (!svg) return;
    const role = svg.getAttribute('aria-roledescription') || '';
    const isFlowchart =
        role.startsWith('flowchart') || svg.classList.contains('flowchart') || Boolean(svg.querySelector('.flowchart-link'));
    if (!isFlowchart) return;

    const nodes = container.querySelectorAll('.node.flowchart-label, g.node');
    nodes.forEach((node) => {
        if (node.getAttribute('data-clamping-fixed')) return;
        node.setAttribute('data-clamping-fixed', 'true');
        if (node.classList.contains('flowchart-label')) {
            const rect = node.querySelector('rect.basic, rect.label-container');
            if (rect) {
                const h = parseFloat(rect.getAttribute('height') || '0');
                const y = parseFloat(rect.getAttribute('y') || '0');
                if (h > 0 && h < 32) {
                    const extra = 8;
                    rect.setAttribute('height', String(h + extra));
                    rect.setAttribute('y', String(y - extra / 2));
                }
            }
        }
        const fo = node.querySelector('foreignObject') as SVGForeignObjectElement | null;
        if (fo) {
            fo.style.overflow = 'visible';
        }
    });
}

interface DiagramInstance {
    cardId: string;
    card: HTMLElement;
    body: HTMLElement;
    canvas: HTMLElement;
    panX: number;
    panY: number;
    scale: number;
    isDragging: boolean;
    startX: number;
    startY: number;
    svgWidth: number;
    svgHeight: number;
    cleanup: () => void;
}

export class MarkdownPreviewController {
    private _container: HTMLElement;
    private _diagrams = new Map<string, DiagramInstance>();
    private _renderEpoch = 0;
    private _activeFilePath = '';
    private _delegatedClick: ((e: MouseEvent) => void) | null = null;

    constructor(container: HTMLElement) {
        this._container = container;
        this._delegatedClick = (e: MouseEvent) => this._onContainerClick(e);
        this._container.addEventListener('click', this._delegatedClick);
    }

    public async render(markdownText: string, filePath: string): Promise<void> {
        const epoch = ++this._renderEpoch;
        this._activeFilePath = filePath || '';
        this._cleanupDiagrams();

        const baseDir = filePath ? path.dirname(filePath) : undefined;
        const html = SimpleMarkdown.render(markdownText, { baseDir });
        this._container.innerHTML = `<article class="markdown-body">${html}</article>`;

        // Render visible Mermaid blocks first (skip inactive carousel slides until activated)
        const visibleMermaid = Array.from(this._container.querySelectorAll('.mermaid')).filter(
            (el) => !el.closest('.md-carousel-slide:not(.active)')
        ) as HTMLElement[];

        await this._renderMermaidNodes(visibleMermaid, epoch);
        if (epoch !== this._renderEpoch) return;

        this._initAllDiagrams(this._container);
    }

    public destroy(): void {
        this._renderEpoch++;
        this._cleanupDiagrams();
        if (this._delegatedClick) {
            this._container.removeEventListener('click', this._delegatedClick);
            this._delegatedClick = null;
        }
        this._container.innerHTML = '';
    }

    private async _renderMermaidNodes(nodes: HTMLElement[], epoch: number): Promise<void> {
        if (nodes.length === 0) return;
        const mermaid = getMermaid();
        if (!mermaid) {
            for (const el of nodes) {
                const raw = el.getAttribute('data-mermaid-raw') || el.textContent || '';
                el.innerHTML = `<div class="pts-mermaid-error">Offline Mermaid engine unavailable.\n\n${escapeHtml(raw)}</div>`;
            }
            return;
        }

        for (const el of nodes) {
            if (epoch !== this._renderEpoch) return;
            if (el.getAttribute('data-mermaid-rendered') === 'true') continue;
            const raw = el.getAttribute('data-mermaid-raw') || el.textContent || '';
            const renderId = `pts-mmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
            try {
                const res = await mermaid.render(renderId, raw);
                if (epoch !== this._renderEpoch) return;
                el.innerHTML = res?.svg || '';
                el.setAttribute('data-mermaid-rendered', 'true');
                fixMermaidSvgClamping(el);
            } catch (err: any) {
                const errMsg = err?.message || String(err);
                el.innerHTML = `<div class="pts-mermaid-error">Mermaid render error: ${escapeHtml(errMsg)}\n\n${escapeHtml(raw)}</div>`;
                el.setAttribute('data-mermaid-rendered', 'error');
            }
        }
    }

    private _initAllDiagrams(scope: HTMLElement): void {
        const cards = Array.from(scope.querySelectorAll('.diagram-card')) as HTMLElement[];
        for (const card of cards) {
            if (!card.id) continue;
            this._initDiagramCard(card);
        }
    }

    private _initDiagramCard(card: HTMLElement): void {
        const cardId = card.id;
        const body = card.querySelector(`[data-diagram-body="${cardId}"]`) as HTMLElement | null;
        const canvas = card.querySelector(`[data-diagram-canvas="${cardId}"]`) as HTMLElement | null;
        if (!body || !canvas) return;

        const existing = this._diagrams.get(cardId);
        if (existing) {
            existing.cleanup();
            this._diagrams.delete(cardId);
        }

        const state: DiagramInstance = {
            cardId,
            card,
            body,
            canvas,
            panX: 0,
            panY: 0,
            scale: 1,
            isDragging: false,
            startX: 0,
            startY: 0,
            svgWidth: 400,
            svgHeight: 250,
            cleanup: () => {},
        };

        const onMouseDown = (e: MouseEvent) => {
            if (e.button !== 0 && e.button !== 1) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('.diagram-controls, button, .diagram-resize-handle')) return;
            e.preventDefault();
            e.stopPropagation();
            state.isDragging = true;
            state.startX = e.clientX - state.panX;
            state.startY = e.clientY - state.panY;
            body.classList.add('is-panning');
        };

        const onMouseMove = (e: MouseEvent) => {
            if (!state.isDragging) return;
            e.preventDefault();
            state.panX = Math.round(e.clientX - state.startX);
            state.panY = Math.round(e.clientY - state.startY);
            this._applyTransform(state);
        };

        const onMouseUp = () => {
            if (!state.isDragging) return;
            state.isDragging = false;
            body.classList.remove('is-panning');
        };

        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const rect = body.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const mouseY = e.clientY - rect.top;
            const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
            const newScale = Math.min(Math.max(Math.round(state.scale * zoomFactor * 100) / 100, 0.15), 5.0);
            state.panX = Math.round(mouseX - (mouseX - state.panX) * (newScale / state.scale));
            state.panY = Math.round(mouseY - (mouseY - state.panY) * (newScale / state.scale));
            state.scale = newScale;
            this._applyTransform(state);
        };

        const onDblClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('.diagram-controls, button')) return;
            e.preventDefault();
            this._fitDiagram(state);
        };

        const resizeHandle = card.querySelector('.diagram-resize-handle') as HTMLElement | null;
        let isResizing = false;
        let resizeStartY = 0;
        let resizeStartH = 0;

        const onHandleDown = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            isResizing = true;
            resizeStartY = e.clientY;
            resizeStartH = card.getBoundingClientRect().height;
        };
        const onResizeMove = (e: MouseEvent) => {
            if (!isResizing) return;
            e.preventDefault();
            const nextH = Math.max(160, Math.min(900, Math.round(resizeStartH + (e.clientY - resizeStartY))));
            card.style.height = `${nextH}px`;
        };
        const onResizeUp = () => {
            isResizing = false;
        };

        body.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        body.addEventListener('wheel', onWheel, { passive: false });
        body.addEventListener('dblclick', onDblClick);

        if (resizeHandle) {
            resizeHandle.addEventListener('mousedown', onHandleDown);
            window.addEventListener('mousemove', onResizeMove);
            window.addEventListener('mouseup', onResizeUp);
        }

        let ro: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(() => {
                if (!state.isDragging) {
                    this._applyTransform(state);
                }
            });
            ro.observe(card);
        }

        state.cleanup = () => {
            body.removeEventListener('mousedown', onMouseDown);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
            body.removeEventListener('wheel', onWheel);
            body.removeEventListener('dblclick', onDblClick);
            if (resizeHandle) {
                resizeHandle.removeEventListener('mousedown', onHandleDown);
                window.removeEventListener('mousemove', onResizeMove);
                window.removeEventListener('mouseup', onResizeUp);
            }
            ro?.disconnect();
        };

        this._diagrams.set(cardId, state);
        setTimeout(() => this._centerDiagram(state), 25);
    }

    private _normalizeSvg(svg: SVGSVGElement): { width: number; height: number } {
        let w = 0;
        let h = 0;
        if (svg.viewBox?.baseVal?.width > 0) {
            w = svg.viewBox.baseVal.width;
            h = svg.viewBox.baseVal.height;
        }
        if (!w || !h) {
            const vb = svg.getAttribute('viewBox');
            if (vb) {
                const parts = vb.trim().split(/[\s,]+/).map(parseFloat);
                if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
                    w = parts[2];
                    h = parts[3];
                }
            }
        }
        if (!w || !h) {
            try {
                const bbox = svg.getBBox();
                if (bbox?.width > 0) {
                    w = bbox.width;
                    h = bbox.height;
                }
            } catch (_) {}
        }
        if (!w || !h) {
            const rect = svg.getBoundingClientRect();
            if (rect.width > 0) {
                w = rect.width;
                h = rect.height;
            }
        }
        if (!w || Number.isNaN(w)) w = 520;
        if (!h || Number.isNaN(h)) h = 300;

        svg.style.width = `${w}px`;
        svg.style.height = `${h}px`;
        svg.style.maxWidth = 'none';
        svg.style.maxHeight = 'none';
        svg.style.display = 'block';
        return { width: w, height: h };
    }

    private _centerDiagram(state: DiagramInstance): void {
        const svg = state.canvas.querySelector('svg') as SVGSVGElement | null;
        if (!svg) return;
        const dims = this._normalizeSvg(svg);
        state.svgWidth = dims.width;
        state.svgHeight = dims.height;

        const rect = state.body.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const availW = Math.max(rect.width - 28, 80);
        const availH = Math.max(rect.height - 28, 80);
        let initialScale = 1.0;
        if (state.svgWidth > availW || state.svgHeight > availH) {
            initialScale = Math.max(Math.min(availW / state.svgWidth, availH / state.svgHeight, 1.0), 0.25);
        }
        state.scale = Math.round(initialScale * 100) / 100;
        state.panX = Math.round((rect.width - state.svgWidth * state.scale) / 2);
        state.panY = Math.round((rect.height - state.svgHeight * state.scale) / 2);
        this._applyTransform(state);
    }

    private _fitDiagram(state: DiagramInstance): void {
        const svg = state.canvas.querySelector('svg') as SVGSVGElement | null;
        if (!svg) return;
        const dims = this._normalizeSvg(svg);
        state.svgWidth = dims.width;
        state.svgHeight = dims.height;

        const rect = state.body.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const availW = Math.max(rect.width - 28, 60);
        const availH = Math.max(rect.height - 28, 60);
        const fitScale = Math.min(availW / state.svgWidth, availH / state.svgHeight);
        state.scale = Math.round(Math.min(Math.max(fitScale, 0.15), 4.0) * 100) / 100;
        state.panX = Math.round((rect.width - state.svgWidth * state.scale) / 2);
        state.panY = Math.round((rect.height - state.svgHeight * state.scale) / 2);
        this._applyTransform(state);
    }

    private _resetDiagram(state: DiagramInstance): void {
        const rect = state.body.getBoundingClientRect();
        state.scale = 1.0;
        state.panX = Math.round((rect.width - state.svgWidth) / 2);
        state.panY = Math.round((rect.height - state.svgHeight) / 2);
        this._applyTransform(state);
    }

    private _zoomDiagram(state: DiagramInstance, delta: number): void {
        const rect = state.body.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const newScale = Math.min(Math.max(Math.round((state.scale + delta) * 100) / 100, 0.15), 5.0);
        state.panX = Math.round(cx - (cx - state.panX) * (newScale / state.scale));
        state.panY = Math.round(cy - (cy - state.panY) * (newScale / state.scale));
        state.scale = newScale;
        this._applyTransform(state);
    }

    private _applyTransform(state: DiagramInstance): void {
        state.canvas.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.scale})`;
        state.body.style.backgroundPosition = `${state.panX}px ${state.panY}px`;
        const valEl = state.card.querySelector(`[data-zoom-val="${state.cardId}"]`) as HTMLElement | null;
        if (valEl) {
            valEl.textContent = `${Math.round(state.scale * 100)}%`;
        }
    }

    private _onContainerClick(e: MouseEvent): void {
        const target = e.target as HTMLElement | null;
        if (!target) return;

        // 1. Copy Code button
        const copyBtn = target.closest('[data-copy-code]') as HTMLElement | null;
        if (copyBtn) {
            e.preventDefault();
            const codeBox = copyBtn.closest('.code-box');
            const codeText = codeBox?.querySelector('.code-body')?.textContent || '';
            this._copyText(codeText);
            const orig = copyBtn.textContent || 'Copy';
            copyBtn.textContent = 'Copied!';
            setTimeout(() => {
                copyBtn.textContent = orig;
            }, 1300);
            return;
        }

        // 2. Diagram pan/zoom buttons
        const diagBtn = target.closest('[data-diag-action]') as HTMLElement | null;
        if (diagBtn) {
            e.preventDefault();
            const cardId = diagBtn.getAttribute('data-card-id') || '';
            const action = diagBtn.getAttribute('data-diag-action') || '';
            const state = this._diagrams.get(cardId);
            if (!state) return;
            if (action === 'zoom-in') this._zoomDiagram(state, 0.15);
            else if (action === 'zoom-out') this._zoomDiagram(state, -0.15);
            else if (action === 'fit') this._fitDiagram(state);
            else if (action === 'reset') this._resetDiagram(state);
            return;
        }

        // 3. Carousel Prev / Next / Dot navigation
        const carBtn = target.closest('[data-carousel-action]') as HTMLElement | null;
        if (carBtn) {
            e.preventDefault();
            const carouselId = carBtn.getAttribute('data-carousel-id') || '';
            const action = carBtn.getAttribute('data-carousel-action') || '';
            const root = this._container.querySelector(`[id="${carouselId}"]`) as HTMLElement | null;
            if (!root) return;
            const cur = parseInt(root.getAttribute('data-active-slide') || '0', 10) || 0;
            if (action === 'prev') void this._goToCarouselSlide(root, cur - 1);
            else if (action === 'next') void this._goToCarouselSlide(root, cur + 1);
            else if (action === 'goto') {
                const idx = parseInt(carBtn.getAttribute('data-slide-idx') || '0', 10) || 0;
                void this._goToCarouselSlide(root, idx);
            }
            return;
        }

        // 4. Safe link handling (never navigate Electron window)
        const link = target.closest('a[href]') as HTMLAnchorElement | null;
        if (link) {
            e.preventDefault();
            const href = link.getAttribute('href') || '';
            if (href.startsWith('#')) {
                const targetId = href.slice(1);
                const heading = this._container.querySelector(`[id="${CSS.escape ? CSS.escape(targetId) : targetId}"]`);
                heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            this._openHrefExternal(href);
        }
    }

    private async _goToCarouselSlide(root: HTMLElement, index: number): Promise<void> {
        const slides = Array.from(root.querySelectorAll(':scope > .md-carousel-viewport > .md-carousel-slides > .md-carousel-slide')) as HTMLElement[];
        if (slides.length === 0) return;

        const targetIdx = ((index % slides.length) + slides.length) % slides.length;
        root.setAttribute('data-active-slide', String(targetIdx));
        slides.forEach((el, idx) => el.classList.toggle('active', idx === targetIdx));

        const carouselId = root.id;
        const dots = root.querySelectorAll(`[data-carousel-dots="${carouselId}"] .md-carousel-dot`);
        dots.forEach((dot, idx) => dot.classList.toggle('active', idx === targetIdx));

        const counter = root.querySelector(`[data-carousel-counter="${carouselId}"]`);
        if (counter) counter.textContent = `${targetIdx + 1} / ${slides.length}`;

        const activeSlide = slides[targetIdx];
        const pendingMermaid = Array.from(activeSlide.querySelectorAll('.mermaid')).filter(
            (el) => !el.getAttribute('data-mermaid-rendered')
        ) as HTMLElement[];
        if (pendingMermaid.length > 0) {
            await this._renderMermaidNodes(pendingMermaid, this._renderEpoch);
        }

        setTimeout(() => {
            const cards = Array.from(activeSlide.querySelectorAll('.diagram-card')) as HTMLElement[];
            for (const card of cards) {
                const state = this._diagrams.get(card.id);
                if (state) this._centerDiagram(state);
                else this._initDiagramCard(card);
            }
        }, 30);
    }

    private _copyText(text: string): void {
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const { clipboard } = require('electron');
            if (clipboard?.writeText) {
                clipboard.writeText(text);
                return;
            }
        } catch (_) {}
        if (navigator?.clipboard?.writeText) {
            void navigator.clipboard.writeText(text);
        }
    }

    private _openHrefExternal(href: string): void {
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const { shell } = require('electron');
            if (/^https?:/i.test(href)) {
                void shell.openExternal(href);
                return;
            }
            let targetPath = href;
            if (href.startsWith('file:///')) {
                targetPath = decodeURIComponent(href.replace(/^file:\/+/, ''));
            } else if (!path.isAbsolute(href) && this._activeFilePath) {
                targetPath = path.resolve(path.dirname(this._activeFilePath), href);
            }
            if (typeof shell.openPath === 'function') {
                void shell.openPath(targetPath);
            } else if (typeof shell.openItem === 'function') {
                shell.openItem(targetPath);
            }
        } catch (_) {}
    }

    private _cleanupDiagrams(): void {
        for (const inst of this._diagrams.values()) {
            inst.cleanup();
        }
        this._diagrams.clear();
    }
}
