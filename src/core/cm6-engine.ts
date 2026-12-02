import * as path from 'path';
import { buildCmpCompletionSource } from './cmp-source';
import {
    buildDocPopupDom,
    computeDocPopupScrollAction,
    shouldDismissUnfocusedDocPopup,
} from './doc-popup';
import { domKeyEventToNvimKey } from './nvim-keymap';
import { DEFAULT_SETTINGS } from './settings';
import { buildCm6ThemeExtension } from './themes';
import {
    CodeDiagnostic,
    CodeLanguage,
    EditorCursorState,
    EditorSettings,
    IEditorEngine,
    IEditorEngineHandlers,
    NvimMarkInfo,
    TreeSitterToken,
} from './types';

export function computeScrollStep(
    action: 'scroll-down-short' | 'scroll-up-short' | 'scroll-up-half' | 'scroll-down-page',
    visibleLines: number
): { deltaLines: number; moveCursor: boolean } {
    const safeVisible = Math.max(8, Math.floor(visibleLines || 20));
    switch (action) {
        case 'scroll-down-short':
            return { deltaLines: 3, moveCursor: false };
        case 'scroll-up-short':
            return { deltaLines: -3, moveCursor: false };
        case 'scroll-up-half':
            return { deltaLines: -Math.max(8, Math.floor(safeVisible / 2)), moveCursor: true };
        case 'scroll-down-page':
            return { deltaLines: Math.max(12, safeVisible - 2), moveCursor: true };
    }
}

function loadCm6Bundle(): any {
    const bundlePath = path.join(__dirname, '..', 'vendor', 'cm6-bundle.js');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require(bundlePath);
}

export interface NvimRenderState {
    enabled: boolean;
    mode: string;
    visualMode: 'char' | 'line' | 'block' | null;
    visualAnchor: { line: number; col: number } | null;
    cursorLine: number;
    cursorCol: number;
    marks: NvimMarkInfo[];
    searchPattern: string;
    blocking: boolean;
    hlSearch: boolean;
    ignoreCase: boolean;
    smartCase: boolean;
    showMarksGutter: boolean;
}

interface ProgrammaticHoverData {
    id: number;
    pos: number;
    end: number;
    markdown: string;
    language: CodeLanguage;
}

function createEffectLanguage(cm6: any): any {
    const keywords = new Set([
        'CCEffect',
        'techniques',
        'passes',
        'vert',
        'frag',
        'properties',
        'depthStencilState',
        'blendState',
        'rasterizerState',
        'CCProgram',
        'precision',
        'highp',
        'mediump',
        'lowp',
        'uniform',
        'in',
        'out',
        'inout',
        'attribute',
        'varying',
        'const',
        'struct',
        'return',
        'if',
        'else',
        'for',
        'while',
        'discard',
        'include',
        'define',
        'ifdef',
        'ifndef',
        'endif',
    ]);
    const types = new Set([
        'void',
        'bool',
        'int',
        'uint',
        'float',
        'vec2',
        'vec3',
        'vec4',
        'ivec2',
        'ivec3',
        'ivec4',
        'mat2',
        'mat3',
        'mat4',
        'sampler2D',
        'samplerCube',
    ]);

    return cm6.StreamLanguage.define({
        startState() {
            return { inComment: false };
        },
        token(stream: any, state: any) {
            if (state.inComment) {
                if (stream.skipTo('*/')) {
                    stream.match('*/');
                    state.inComment = false;
                } else {
                    stream.skipToEnd();
                }
                return 'comment';
            }
            if (stream.match('//')) {
                stream.skipToEnd();
                return 'comment';
            }
            if (stream.match('/*')) {
                state.inComment = true;
                return 'comment';
            }
            if (stream.match(/^#[a-zA-Z_]\w*/)) {
                return 'meta';
            }
            if (stream.match(/^"([^"\\]|\\.)*"/) || stream.match(/^'([^'\\]|\\.)*'/)) {
                return 'string';
            }
            if (stream.match(/^-?\d+(\.\d+)?([eE][+-]?\d+)?/)) {
                return 'number';
            }
            if (stream.match(/^[a-zA-Z_$][\w$]*/)) {
                const word = stream.current();
                if (keywords.has(word)) return 'keyword';
                if (types.has(word)) return 'typeName';
                if (word === 'true' || word === 'false') return 'bool';
                return 'variableName';
            }
            stream.next();
            return null;
        },
    });
}

function resolveLanguageExtension(cm6: any, lang: CodeLanguage): any {
    switch (lang) {
        case 'typescript':
            return cm6.javascript({ typescript: true, jsx: true });
        case 'javascript':
            return cm6.javascript({ typescript: false, jsx: true });
        case 'json':
            return cm6.json();
        case 'markdown':
            return cm6.markdown();
        case 'css':
            return cm6.css();
        case 'html':
            return cm6.html();
        case 'effect':
            return createEffectLanguage(cm6);
        default:
            return [];
    }
}

function vimPatternToRegExp(pattern: string, ignoreCase: boolean, smartCase: boolean): RegExp | null {
    if (!pattern) return null;
    try {
        let cleaned = pattern;
        let caseInsensitive = ignoreCase;
        // Handle Vim word boundary \< \> and case overrides \c \C
        if (cleaned.includes('\\C')) {
            caseInsensitive = false;
            cleaned = cleaned.replace(/\\C/g, '');
        } else if (cleaned.includes('\\c')) {
            caseInsensitive = true;
            cleaned = cleaned.replace(/\\c/g, '');
        }
        cleaned = cleaned.replace(/\\</g, '\\b').replace(/\\>/g, '\\b');
        if (!cleaned) return null;
        if (smartCase && /[A-Z]/.test(cleaned)) {
            caseInsensitive = false;
        }
        return new RegExp(cleaned, caseInsensitive ? 'gi' : 'g');
    } catch (_) {
        try {
            const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(escaped, ignoreCase ? 'gi' : 'g');
        } catch (_) {
            return null;
        }
    }
}

export class Cm6EditorEngine implements IEditorEngine {
    private _cm6: any;
    private _view: any = null;
    private _container: HTMLElement | null = null;
    private _root: ShadowRoot | Document | null = null;
    private _handlers: IEditorEngineHandlers;
    private _settings: EditorSettings = { ...DEFAULT_SETTINGS };
    private _language: CodeLanguage = 'typescript';
    private _filePath = '';
    private _readonly = false;
    private _externalAnnotation: any;
    private _tsDiagTimer: any = null;
    private _diagEpoch = 0;
    private _tsHighlightTimer: any = null;
    private _tsHighlightEpoch = 0;
    private _cmpPopupTimer: any = null;

    // Compartments for settings-only reconfiguration (never called on cursor/mode changes)
    private _compLanguage: any;
    private _compTheme: any;
    private _compLineNumbers: any;
    private _compMarksGutter: any;
    private _compWordWrap: any;
    private _compTabSize: any;
    private _compIndentUnit: any;
    private _compReadOnly: any;

    // StateFields + StateEffects for zero-teardown Neovim rendering, Tree-sitter overlay & <S-k> hover
    private _setNvimStateEffect: any;
    private _nvimStateField: any;
    private _setHoverEffect: any;
    private _hoverField: any;
    private _setTsHighlightsEffect: any;
    private _tsHighlightsField: any;
    private _currentHover: ProgrammaticHoverData | null = null;
    private _activePopupEl: HTMLElement | null = null;
    private _activePopupBodyEl: HTMLElement | null = null;
    private _activePopupStatusEl: HTMLElement | null = null;
    private _activePopupHintsEl: HTMLElement | null = null;
    private _hoverPopupFocused = false;
    private _popupPendingG = false;
    private _popupCtrlWGraceUntil = 0;
    private _mouseHoverTimer: any = null;
    private _hoverRequestEpoch = 0;
    private _hoverIdSeq = 1;

    private _keyGuardListener: ((e: KeyboardEvent) => void) | null = null;
    private _mouseFocusListener: ((e: MouseEvent) => void) | null = null;
    private _mouseMoveListener: ((e: MouseEvent) => void) | null = null;
    private _mouseLeaveListener: (() => void) | null = null;
    private _stopBubbleListener: ((e: Event) => void) | null = null;

    constructor(handlers: IEditorEngineHandlers) {
        this._handlers = handlers;
        this._cm6 = loadCm6Bundle();
        const cm6 = this._cm6;

        this._externalAnnotation = cm6.Annotation.define();
        this._compLanguage = new cm6.Compartment();
        this._compTheme = new cm6.Compartment();
        this._compLineNumbers = new cm6.Compartment();
        this._compMarksGutter = new cm6.Compartment();
        this._compWordWrap = new cm6.Compartment();
        this._compTabSize = new cm6.Compartment();
        this._compIndentUnit = new cm6.Compartment();
        this._compReadOnly = new cm6.Compartment();

        this._setNvimStateEffect = cm6.StateEffect.define();
        this._setHoverEffect = cm6.StateEffect.define();
        this._setTsHighlightsEffect = cm6.StateEffect.define();

        const initialNvimState: NvimRenderState = {
            enabled: false,
            mode: 'NORMAL',
            visualMode: null,
            visualAnchor: null,
            cursorLine: 1,
            cursorCol: 0,
            marks: [],
            searchPattern: '',
            blocking: false,
            hlSearch: true,
            ignoreCase: true,
            smartCase: true,
            showMarksGutter: true,
        };

        this._nvimStateField = cm6.StateField.define({
            create: () => initialNvimState,
            update: (value: NvimRenderState, tr: any) => {
                let next = value;
                for (const effect of tr.effects) {
                    if (effect.is(this._setNvimStateEffect)) {
                        next = { ...next, ...effect.value };
                    }
                }
                return next;
            },
        });

        this._hoverField = cm6.StateField.define({
            create: () => null as ProgrammaticHoverData | null,
            update: (value: ProgrammaticHoverData | null, tr: any) => {
                for (const effect of tr.effects) {
                    if (effect.is(this._setHoverEffect)) {
                        return effect.value;
                    }
                }
                if (tr.docChanged) {
                    return null;
                }
                return value;
            },
            provide: (field: any) =>
                cm6.showTooltip.from(field, (data: ProgrammaticHoverData | null) => {
                    if (!data) return null;
                    const self = this;
                    return {
                        pos: data.pos,
                        end: data.end,
                        above: true,
                        create() {
                            const built = buildDocPopupDom({
                                markdown: data.markdown,
                                language: data.language,
                                onFocusClick: () => self.focusHoverPopup(),
                                onCloseClick: () => self.clearHover(),
                            });
                            self._activePopupEl = built.root;
                            self._activePopupBodyEl = built.body;
                            self._activePopupStatusEl = built.statusEl || null;
                            self._activePopupHintsEl = built.hintsEl || null;
                            self._hoverPopupFocused = false;
                            self._popupPendingG = false;
                            const markTooltipHost = () => {
                                built.root.parentElement?.classList?.add('pts-has-doc-popup');
                            };
                            if (typeof requestAnimationFrame === 'function') {
                                requestAnimationFrame(() => {
                                    markTooltipHost();
                                    built.updateScrollIndicator();
                                });
                            } else {
                                markTooltipHost();
                                built.updateScrollIndicator();
                            }
                            return {
                                dom: built.root,
                                mount() {
                                    markTooltipHost();
                                },
                                destroy() {
                                    if (self._activePopupEl === built.root) {
                                        self._activePopupEl = null;
                                        self._activePopupBodyEl = null;
                                        self._activePopupStatusEl = null;
                                        self._activePopupHintsEl = null;
                                        self._hoverPopupFocused = false;
                                        self._popupPendingG = false;
                                    }
                                },
                            };
                        },
                    };
                }),
        });

        this._tsHighlightsField = cm6.StateField.define({
            create: () => cm6.Decoration.none,
            update: (value: any, tr: any) => {
                let next = value;
                if (tr.docChanged) {
                    next = next.map(tr.changes);
                }
                for (const effect of tr.effects) {
                    if (effect.is(this._setTsHighlightsEffect)) {
                        next = effect.value || cm6.Decoration.none;
                    }
                }
                return next;
            },
            provide: (field: any) => cm6.EditorView.decorations.from(field),
        });
    }

    public mount(container: HTMLElement, shadowRoot: ShadowRoot | Document): void {
        if (this._view) {
            this.destroy();
        }
        this._container = container;
        this._root = shadowRoot;

        const cm6 = this._cm6;

        const cmpCompletionSource = buildCmpCompletionSource({
            getLanguage: () => this._language,
            getFilePath: () => this._filePath,
            isCmpEnabled: () => this._settings.enableCmp !== false,
            isIntelEnabled: () => this._settings.enableTsIntelliSense || this._settings.enableLsp,
            provideRemoteCompletions: (filePath, content, offset, explicit) =>
                this._handlers.provideTsCompletions
                    ? this._handlers.provideTsCompletions(filePath, content, offset, explicit)
                    : Promise.resolve([]),
            providePathCompletions: (filePath, prefix) =>
                this._handlers.providePathCompletions
                    ? this._handlers.providePathCompletions(filePath, prefix)
                    : Promise.resolve([]),
        });

        const customKeymap = cm6.keymap.of([
            {
                key: 'Mod-s',
                preventDefault: true,
                stopPropagation: true,
                run: () => {
                    this._handlers.onSaveRequest?.();
                    return true;
                },
            },
            {
                key: 'Alt-Shift-f',
                preventDefault: true,
                stopPropagation: true,
                run: () => {
                    this._handlers.onFormatRequest?.();
                    return true;
                },
            },
            {
                key: 'Mod-f',
                preventDefault: true,
                stopPropagation: true,
                run: (view: any) => {
                    cm6.openSearchPanel(view);
                    return true;
                },
            },
            {
                key: 'Mod-/',
                preventDefault: true,
                stopPropagation: true,
                run: cm6.toggleComment,
            },
            {
                key: 'Ctrl-Space',
                preventDefault: true,
                run: (view: any) => cm6.startCompletion(view),
            },
            {
                key: 'Ctrl-j',
                run: (view: any) =>
                    cm6.completionStatus(view.state) ? cm6.moveCompletionSelection(true)(view) : false,
            },
            {
                key: 'Ctrl-k',
                run: (view: any) =>
                    cm6.completionStatus(view.state) ? cm6.moveCompletionSelection(false)(view) : false,
            },
            {
                key: 'Ctrl-y',
                run: (view: any) =>
                    cm6.completionStatus(view.state) ? cm6.acceptCompletion(view) : false,
            },
            cm6.indentWithTab,
        ]);

        const updateListener = cm6.EditorView.updateListener.of((update: any) => {
            if (update.focusChanged) {
                this._handlers.onFocusChange?.(update.view.hasFocus);
            }

            const hoverVal = update.state.field(this._hoverField, false) ?? null;
            this._currentHover = hoverVal;

            const isExternal = Boolean(update.transactions.some((tr: any) => tr.annotation(this._externalAnnotation)));

            if (update.docChanged) {
                const content = update.state.doc.toString();
                this._handlers.onDidChange?.(content, isExternal);
                if (!isExternal) {
                    this._scheduleTsDiagnostics(content);
                }
                this._scheduleTreeSitterRefresh(140);
            } else if (update.viewportChanged) {
                this._scheduleTreeSitterRefresh(100);
            }

            if (update.selectionSet || update.docChanged) {
                const cursor = this.getCursorState();
                this._handlers.onCursorChange?.(cursor);

                // If user clicked with pointer in NVIM mode, sync Neovim cursor position
                if (
                    this._settings.backendMode === 'nvim-rpc' &&
                    !isExternal &&
                    update.selectionSet &&
                    update.transactions.some((tr: any) => tr.isUserEvent('select.pointer'))
                ) {
                    this._handlers.onNvimCursorClick?.(cursor.line, Math.max(0, cursor.col - 1));
                }
            }
        });

        const state = cm6.EditorState.create({
            doc: '',
            extensions: [
                this._nvimStateField,
                this._hoverField,
                this._tsHighlightsField,
                this._compMarksGutter.of(this._buildMarksGutterExt(cm6)),
                this._compLineNumbers.of(this._buildLineNumbersExt(cm6)),
                cm6.highlightActiveLineGutter(),
                cm6.highlightSpecialChars(),
                cm6.history(),
                cm6.foldGutter(),
                cm6.drawSelection(),
                cm6.dropCursor(),
                cm6.EditorState.allowMultipleSelections.of(true),
                cm6.indentOnInput(),
                cm6.bracketMatching(),
                cm6.closeBrackets(),
                cm6.autocompletion({
                    override: [cmpCompletionSource],
                    activateOnTyping: true,
                    maxRenderedOptions: 40,
                }),
                cm6.rectangularSelection(),
                cm6.crosshairCursor(),
                cm6.highlightActiveLine(),
                cm6.highlightSelectionMatches(),
                cm6.lintGutter(),
                cm6.search({ top: true }),
                this._buildNvimAttributesExt(cm6),
                this._buildNvimDecorationPlugin(cm6),
                this._compTabSize.of(cm6.EditorState.tabSize.of(this._settings.tabSize)),
                this._compIndentUnit.of(cm6.indentUnit.of(this._buildIndentUnit())),
                this._compWordWrap.of(this._settings.wordWrap ? cm6.EditorView.lineWrapping : []),
                this._compReadOnly.of(cm6.EditorState.readOnly.of(this._readonly)),
                this._compLanguage.of(resolveLanguageExtension(cm6, this._language)),
                this._compTheme.of(buildCm6ThemeExtension(cm6, this._settings)),
                customKeymap,
                cm6.keymap.of([
                    ...cm6.closeBracketsKeymap,
                    ...cm6.defaultKeymap,
                    ...cm6.searchKeymap,
                    ...cm6.historyKeymap,
                    ...cm6.foldKeymap,
                    ...cm6.completionKeymap,
                ]),
                updateListener,
            ],
        });

        container.innerHTML = '';

        this._view = new cm6.EditorView({
            state,
            parent: container,
            root: shadowRoot as any,
        });

        this._attachContainerGuards(container);
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => this._view?.requestMeasure());
        }
    }

    public destroy(): void {
        if (this._tsDiagTimer) {
            clearTimeout(this._tsDiagTimer);
            this._tsDiagTimer = null;
        }
        if (this._tsHighlightTimer) {
            clearTimeout(this._tsHighlightTimer);
            this._tsHighlightTimer = null;
        }
        if (this._cmpPopupTimer) {
            clearTimeout(this._cmpPopupTimer);
            this._cmpPopupTimer = null;
        }
        if (this._mouseHoverTimer) {
            clearTimeout(this._mouseHoverTimer);
            this._mouseHoverTimer = null;
        }
        if (this._container) {
            if (this._keyGuardListener) {
                this._container.removeEventListener('keydown', this._keyGuardListener, true);
                this._keyGuardListener = null;
            }
            if (this._mouseFocusListener) {
                this._container.removeEventListener('mousedown', this._mouseFocusListener, false);
                this._mouseFocusListener = null;
            }
            if (this._mouseMoveListener) {
                this._container.removeEventListener('mousemove', this._mouseMoveListener, false);
                this._mouseMoveListener = null;
            }
            if (this._mouseLeaveListener) {
                this._container.removeEventListener('mouseleave', this._mouseLeaveListener, false);
                this._mouseLeaveListener = null;
            }
            if (this._stopBubbleListener) {
                this._container.removeEventListener('keyup', this._stopBubbleListener, false);
                this._container.removeEventListener('keypress', this._stopBubbleListener, false);
                this._container.removeEventListener('change', this._stopBubbleListener, false);
                this._container.removeEventListener('input', this._stopBubbleListener, false);
                this._stopBubbleListener = null;
            }
        }
        if (this._view) {
            this._view.destroy();
            this._view = null;
        }
        this._container = null;
        this._root = null;
    }

    public setDocument(params: {
        filePath: string;
        content: string;
        language: CodeLanguage;
        readonly: boolean;
        cursor?: { anchor: number; head: number; scrollTop?: number; scrollLeft?: number };
    }): void {
        this._filePath = params.filePath;
        this._language = params.language;
        this._readonly = params.readonly;

        if (!this._view) return;
        const cm6 = this._cm6;
        const docLength = params.content.length;
        const anchor = Math.max(0, Math.min(docLength, params.cursor?.anchor ?? 0));
        const head = Math.max(0, Math.min(docLength, params.cursor?.head ?? anchor));

        this._view.dispatch({
            changes: {
                from: 0,
                to: this._view.state.doc.length,
                insert: params.content,
            },
            selection: { anchor, head },
            effects: [
                this._compLanguage.reconfigure(resolveLanguageExtension(cm6, this._language)),
                this._compReadOnly.reconfigure(cm6.EditorState.readOnly.of(this._readonly)),
                this._setHoverEffect.of(null),
            ],
            annotations: this._externalAnnotation.of(true),
        });

        this._view.dispatch(cm6.setDiagnostics(this._view.state, []));

        if (typeof params.cursor?.scrollTop === 'number') {
            this._view.scrollDOM.scrollTop = params.cursor.scrollTop;
        }
        if (typeof params.cursor?.scrollLeft === 'number') {
            this._view.scrollDOM.scrollLeft = params.cursor.scrollLeft;
        }

        this._scheduleTsDiagnostics(params.content, 50);
        this._scheduleTreeSitterRefresh(60);
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => this._view?.requestMeasure());
        }
    }

    public applyExternalContent(
        content: string | undefined,
        cursor?: { line: number; col: number },
        nvimOpts?: {
            visualAnchor?: { line: number; col: number } | null;
            visualMode?: 'char' | 'line' | 'block' | null;
            mode?: string;
            marks?: NvimMarkInfo[];
            searchPattern?: string;
            blocking?: boolean;
        }
    ): void {
        if (!this._view) return;
        const current = this._view.state.doc.toString();
        const hasContentChange = typeof content === 'string' && content !== current;

        const changes = hasContentChange
            ? {
                  from: 0,
                  to: this._view.state.doc.length,
                  insert: content,
              }
            : undefined;

        const targetDoc = hasContentChange ? this._cm6.Text.of(content!.split(/\r\n|\r|\n/)) : this._view.state.doc;
        const toOffset = (pt: { line: number; col: number }) => {
            const clampedLine = Math.max(1, Math.min(targetDoc.lines, pt.line));
            const lineObj = targetDoc.line(clampedLine);
            return Math.max(lineObj.from, Math.min(lineObj.to, lineObj.from + Math.max(0, pt.col)));
        };

        let selection: { anchor: number; head: number } | undefined;
        if (cursor) {
            const clampedCursorLine = Math.max(1, Math.min(targetDoc.lines, cursor.line));
            if (nvimOpts?.visualMode === 'line' && nvimOpts.visualAnchor) {
                const startLine = Math.max(1, Math.min(targetDoc.lines, Math.min(nvimOpts.visualAnchor.line, clampedCursorLine)));
                const endLine = Math.max(1, Math.min(targetDoc.lines, Math.max(nvimOpts.visualAnchor.line, clampedCursorLine)));
                selection = {
                    anchor: targetDoc.line(startLine).from,
                    head: targetDoc.line(endLine).to,
                };
            } else if (nvimOpts?.visualMode === 'char' && nvimOpts.visualAnchor) {
                const aOff = toOffset(nvimOpts.visualAnchor);
                const hOff = toOffset(cursor);
                if (hOff >= aOff) {
                    const lineObj = targetDoc.lineAt(hOff);
                    selection = { anchor: aOff, head: Math.min(lineObj.to, hOff + 1) };
                } else {
                    const lineObj = targetDoc.lineAt(aOff);
                    selection = { anchor: Math.min(lineObj.to, aOff + 1), head: hOff };
                }
            } else {
                const pos = toOffset(cursor);
                selection = { anchor: pos, head: pos };
            }
        }

        const effects: any[] = [];
        if (nvimOpts) {
            const patch: Partial<NvimRenderState> = {
                enabled: this._settings.backendMode === 'nvim-rpc',
            };
            if (nvimOpts.mode !== undefined) patch.mode = nvimOpts.mode;
            if (nvimOpts.visualMode !== undefined) patch.visualMode = nvimOpts.visualMode;
            if (nvimOpts.visualAnchor !== undefined) patch.visualAnchor = nvimOpts.visualAnchor;
            if (cursor) {
                patch.cursorLine = Math.max(1, Math.min(targetDoc.lines, cursor.line));
                patch.cursorCol = Math.max(0, cursor.col);
            }
            if (nvimOpts.marks !== undefined) patch.marks = nvimOpts.marks;
            if (nvimOpts.searchPattern !== undefined) patch.searchPattern = nvimOpts.searchPattern;
            if (nvimOpts.blocking !== undefined) patch.blocking = nvimOpts.blocking;
            effects.push(this._setNvimStateEffect.of(patch));
        }

        this._view.dispatch({
            changes,
            selection,
            effects: effects.length ? effects : undefined,
            scrollIntoView: Boolean(cursor),
            annotations: this._externalAnnotation.of(true),
        });
    }

    public setNvimMode(mode: string): void {
        const next = mode || 'NORMAL';
        if (this._view && this._settings.backendMode === 'nvim-rpc') {
            this._view.dispatch({
                effects: this._setNvimStateEffect.of({
                    enabled: true,
                    mode: next,
                }),
            });
        }
        this._handlers.onModeChange?.(this.getActiveModeLabel());
    }

    private async _queryHoverAtOffset(pos: number): Promise<{ from: number; to: number; markdown: string } | null> {
        if (
            (!this._settings.enableTsIntelliSense && !this._settings.enableLsp) ||
            !this._handlers.provideTsHover ||
            !this._filePath ||
            !this._view
        ) {
            return null;
        }
        try {
            const text = this._view.state.doc.toString();
            const res = await this._handlers.provideTsHover(this._filePath, text, pos);
            if (res && res.contents) {
                return {
                    from: res.from,
                    to: res.to,
                    markdown: res.contents,
                };
            }
        } catch {
            // Fall through to caller fallback.
        }
        return null;
    }

    public async showHoverAtCursor(): Promise<void> {
        if (!this._view) return;
        const head = this._view.state.selection.main.head;
        const nvimState = this._view.state.field(this._nvimStateField, false) as NvimRenderState | undefined;
        let queryPos = head;
        if (nvimState?.enabled && nvimState.cursorLine) {
            const clampedLine = Math.max(1, Math.min(this._view.state.doc.lines, nvimState.cursorLine));
            const lineObj = this._view.state.doc.line(clampedLine);
            queryPos = Math.max(lineObj.from, Math.min(lineObj.to, lineObj.from + Math.max(0, nvimState.cursorCol)));
        }

        // Standard Neovim K behavior: second K on open hover focuses the doc popup; K while focused closes it.
        if (this._currentHover && this._currentHover.pos <= queryPos && queryPos <= this._currentHover.end) {
            if (!this._hoverPopupFocused) {
                this.focusHoverPopup();
            } else {
                this.clearHover();
            }
            return;
        }

        const epoch = ++this._hoverRequestEpoch;
        const resolved = await this._queryHoverAtOffset(queryPos);
        if (epoch !== this._hoverRequestEpoch || !this._view) return;

        let hoverMd = resolved?.markdown || '';
        let from = resolved?.from ?? queryPos;
        let end = resolved?.to ?? queryPos + 1;

        if (!hoverMd) {
            const wordRange = this._view.state.wordAt(queryPos);
            if (wordRange) {
                const sym = this._view.state.doc.sliceString(wordRange.from, wordRange.to);
                from = wordRange.from;
                end = wordRange.to;
                hoverMd = `\`\`\`${this._language}\n${sym}\n\`\`\`\n\n_No symbol documentation at cursor._`;
            } else {
                hoverMd = '_No symbol documentation at cursor._';
            }
        }

        this._view.dispatch({
            effects: this._setHoverEffect.of({
                id: ++this._hoverIdSeq,
                pos: from,
                end,
                markdown: hoverMd,
                language: this._language,
            }),
        });
    }

    public isHoverPopupFocused(): boolean {
        return this._hoverPopupFocused;
    }

    public focusHoverPopup(): void {
        if (!this._currentHover || !this._activePopupEl || !this._activePopupBodyEl) return;
        this._hoverPopupFocused = true;
        this._popupPendingG = false;
        this._activePopupEl.classList.add('is-focused');
        if (this._activePopupStatusEl) {
            this._activePopupStatusEl.textContent = '• FOCUSED';
        }
        if (this._activePopupHintsEl) {
            this._activePopupHintsEl.textContent = 'j/k/C-u/C-d/C-f scroll • C-w editor • q close';
        }
        this._activePopupBodyEl.focus({ preventScroll: true });
    }

    public blurHoverPopupToEditor(): void {
        this._hoverPopupFocused = false;
        this._popupPendingG = false;
        if (this._activePopupEl) {
            this._activePopupEl.classList.remove('is-focused');
        }
        if (this._activePopupStatusEl) {
            this._activePopupStatusEl.textContent = '';
        }
        if (this._activePopupHintsEl) {
            this._activePopupHintsEl.textContent = 'C-w focus';
        }
        this._view?.focus();
    }

    public clearHover(): void {
        this._hoverPopupFocused = false;
        this._popupPendingG = false;
        this._hoverRequestEpoch++;
        if (!this._view || !this._currentHover) return;
        this._view.dispatch({
            effects: this._setHoverEffect.of(null),
        });
        this._view.focus();
    }

    public getContent(): string {
        return this._view ? this._view.state.doc.toString() : '';
    }

    public getCursorState(): EditorCursorState {
        if (!this._view) {
            return {
                line: 1,
                col: 1,
                anchor: 0,
                head: 0,
                selectionCount: 1,
                scrollTop: 0,
                scrollLeft: 0,
                mode: this.getActiveModeLabel(),
            };
        }
        const state = this._view.state;
        const nvimState = state.field(this._nvimStateField, false) as NvimRenderState | undefined;
        const sel = state.selection.main;
        if (nvimState?.enabled && nvimState.cursorLine) {
            const clampedLine = Math.max(1, Math.min(state.doc.lines, nvimState.cursorLine));
            const lineObj = state.doc.line(clampedLine);
            const pos = Math.max(lineObj.from, Math.min(lineObj.to, lineObj.from + Math.max(0, nvimState.cursorCol)));
            return {
                line: clampedLine,
                col: pos - lineObj.from + 1,
                anchor: sel.anchor,
                head: pos,
                selectionCount: state.selection.ranges.length,
                scrollTop: this._view.scrollDOM.scrollTop || 0,
                scrollLeft: this._view.scrollDOM.scrollLeft || 0,
                mode: this.getActiveModeLabel(),
            };
        }
        const lineInfo = state.doc.lineAt(sel.head);
        return {
            line: lineInfo.number,
            col: sel.head - lineInfo.from + 1,
            anchor: sel.anchor,
            head: sel.head,
            selectionCount: state.selection.ranges.length,
            scrollTop: this._view.scrollDOM.scrollTop || 0,
            scrollLeft: this._view.scrollDOM.scrollLeft || 0,
            mode: this.getActiveModeLabel(),
        };
    }

    public setCursorPosition(line: number, col: number): void {
        if (!this._view) return;
        const doc = this._view.state.doc;
        const clampedLine = Math.max(1, Math.min(doc.lines, line));
        const lineInfo = doc.line(clampedLine);
        const pos = Math.max(lineInfo.from, Math.min(lineInfo.to, lineInfo.from + Math.max(0, col)));
        this._view.dispatch({
            selection: { anchor: pos, head: pos },
            scrollIntoView: true,
        });
    }

    public scrollByLines(deltaLines: number, moveCursor: boolean): void {
        if (!this._view) return;
        const scrollDom = this._view.scrollDOM as HTMLElement | undefined;
        if (!scrollDom) return;

        const doc = this._view.state.doc;
        const lineHeight = Math.max(12, Number(this._view.defaultLineHeight) || 19.5);
        const clientH = scrollDom.clientHeight || 360;
        const visibleLines = Math.max(4, Math.floor(clientH / lineHeight));
        const maxScroll = Math.max(0, scrollDom.scrollHeight - clientH);
        const nextScrollTop = Math.max(0, Math.min(maxScroll, scrollDom.scrollTop + deltaLines * lineHeight));
        scrollDom.scrollTop = nextScrollTop;

        const cur = this.getCursorState();
        let nextLine = cur.line;
        if (moveCursor) {
            nextLine = Math.max(1, Math.min(doc.lines, cur.line + deltaLines));
        } else {
            const firstVisible = Math.max(1, Math.floor(nextScrollTop / lineHeight) + 1);
            const lastVisible = Math.min(doc.lines, firstVisible + visibleLines - 1);
            if (nextLine < firstVisible) nextLine = firstVisible;
            if (nextLine > lastVisible) nextLine = lastVisible;
        }

        if (nextLine !== cur.line) {
            const lineInfo = doc.line(nextLine);
            const col0 = Math.max(0, cur.col - 1);
            const pos = Math.max(lineInfo.from, Math.min(lineInfo.to, lineInfo.from + col0));
            const effects =
                this._settings.backendMode === 'nvim-rpc'
                    ? [
                          this._setNvimStateEffect.of({
                              enabled: true,
                              cursorLine: nextLine,
                              cursorCol: Math.max(0, pos - lineInfo.from),
                          }),
                      ]
                    : undefined;
            this._view.dispatch({
                selection: { anchor: pos, head: pos },
                effects,
                scrollIntoView: false,
                annotations: this._externalAnnotation.of(true),
            });
            if (this._settings.backendMode === 'nvim-rpc') {
                this._handlers.onNvimCursorClick?.(nextLine, Math.max(0, pos - lineInfo.from));
            }
        }
    }

    public applySettings(settings: EditorSettings): void {
        this._settings = { ...settings };
        if (!this._view) return;
        const cm6 = this._cm6;

        this._view.dispatch({
            effects: [
                this._compTheme.reconfigure(buildCm6ThemeExtension(cm6, this._settings)),
                this._compLineNumbers.reconfigure(this._buildLineNumbersExt(cm6)),
                this._compMarksGutter.reconfigure(this._buildMarksGutterExt(cm6)),
                this._compWordWrap.reconfigure(this._settings.wordWrap ? cm6.EditorView.lineWrapping : []),
                this._compTabSize.reconfigure(cm6.EditorState.tabSize.of(this._settings.tabSize)),
                this._compIndentUnit.reconfigure(cm6.indentUnit.of(this._buildIndentUnit())),
                this._setNvimStateEffect.of({
                    enabled: this._settings.backendMode === 'nvim-rpc',
                    hlSearch: this._settings.hlSearch,
                    ignoreCase: this._settings.ignoreCase,
                    smartCase: this._settings.smartCase,
                    showMarksGutter: this._settings.showMarksGutter,
                }),
            ],
        });

        this._handlers.onModeChange?.(this.getActiveModeLabel());
        this._scheduleTsDiagnostics(this.getContent(), 40);
        this._scheduleTreeSitterRefresh(40);
    }

    public setDiagnostics(diagnostics: CodeDiagnostic[]): void {
        if (!this._view) return;
        const cm6 = this._cm6;
        const docLen = this._view.state.doc.length;
        const mapped = (diagnostics || []).map((d) => {
            const from = Math.max(0, Math.min(docLen, d.from));
            const to = Math.max(from, Math.min(docLen, Math.max(d.to, from + (from < docLen ? 1 : 0))));
            return {
                from,
                to,
                severity: d.severity === 'warning' ? 'warning' : d.severity === 'info' ? 'info' : 'error',
                message: d.code ? `[TS${d.code}] ${d.message}` : d.message,
                source: d.source,
            };
        });
        this._view.dispatch(cm6.setDiagnostics(this._view.state, mapped));
    }

    public runUndo(): boolean {
        if (!this._view) return false;
        return this._cm6.undo(this._view);
    }

    public runRedo(): boolean {
        if (!this._view) return false;
        return this._cm6.redo(this._view);
    }

    public openSearch(): void {
        if (!this._view) return;
        this._cm6.openSearchPanel(this._view);
    }

    public focus(): void {
        this._view?.focus();
    }

    public refreshLayout(): void {
        this._view?.requestMeasure();
    }

    private getActiveModeLabel(): string {
        if (this._settings.backendMode === 'nvim-rpc') {
            const st = this._view?.state?.field(this._nvimStateField, false) as NvimRenderState | undefined;
            return st?.mode || 'NORMAL';
        }
        return 'IDE';
    }

    private _buildIndentUnit(): string {
        return this._settings.insertSpaces ? ' '.repeat(this._settings.tabSize) : '\t';
    }

    private _buildLineNumbersExt(cm6: any): any {
        if (this._settings.lineNumbers === 'off') {
            return [];
        }
        if (this._settings.lineNumbers === 'absolute') {
            return cm6.lineNumbers();
        }

        class RelLineMarker extends cm6.GutterMarker {
            label: string;
            constructor(label: string) {
                super();
                this.label = label;
            }
            toDOM() {
                return document.createTextNode(this.label);
            }
            eq(other: any) {
                return other instanceof RelLineMarker && other.label === this.label;
            }
        }

        const nvimField = this._nvimStateField;
        const getActiveLine = (state: any) => {
            const nvim = state.field(nvimField, false) as NvimRenderState | undefined;
            if (nvim?.enabled && nvim.cursorLine) {
                return Math.max(1, Math.min(state.doc.lines, nvim.cursorLine));
            }
            return state.doc.lineAt(state.selection.main.head).number;
        };

        return cm6.gutter({
            class: 'cm-lineNumbers',
            lineMarker(view: any, line: any) {
                const state = view.state;
                const lineNo = state.doc.lineAt(line.from).number;
                const active = getActiveLine(state);
                const text = lineNo === active ? String(lineNo) : String(Math.abs(lineNo - active));
                return new RelLineMarker(text);
            },
            lineMarkerChange(update: any) {
                return (
                    update.selectionSet ||
                    update.docChanged ||
                    update.transactions.some((tr: any) => tr.effects && tr.effects.length > 0)
                );
            },
            initialSpacer(view: any) {
                const digits = Math.max(2, String(view.state.doc.lines).length);
                return new RelLineMarker('9'.repeat(digits));
            },
            updateSpacer(spacer: any, update: any) {
                const digits = Math.max(2, String(update.state.doc.lines).length);
                const label = '9'.repeat(digits);
                return spacer.label === label ? spacer : new RelLineMarker(label);
            },
        });
    }

    private _buildMarksGutterExt(cm6: any): any {
        if (!this._settings.showMarksGutter || this._settings.backendMode !== 'nvim-rpc') {
            return [];
        }

        class MarkMarker extends cm6.GutterMarker {
            text: string;
            constructor(text: string) {
                super();
                this.text = text;
            }
            toDOM() {
                const span = document.createElement('span');
                span.className = 'pts-mark-badge';
                span.textContent = this.text;
                return span;
            }
            eq(other: any) {
                return other instanceof MarkMarker && other.text === this.text;
            }
        }

        const nvimField = this._nvimStateField;
        const setEffect = this._setNvimStateEffect;

        return cm6.gutter({
            class: 'pts-mark-gutter',
            lineMarker(view: any, line: any) {
                const nvim = view.state.field(nvimField, false) as NvimRenderState | undefined;
                if (!nvim?.enabled || !nvim.marks?.length) return null;
                const lineNo = view.state.doc.lineAt(line.from).number;
                const matched = nvim.marks.filter((m) => m.line === lineNo).map((m) => m.mark);
                if (matched.length === 0) return null;
                return new MarkMarker(matched.join(''));
            },
            lineMarkerChange(update: any) {
                return update.docChanged || update.transactions.some((tr: any) => tr.effects.some((e: any) => e.is(setEffect)));
            },
        });
    }

    private _buildNvimAttributesExt(cm6: any): any {
        return cm6.EditorView.editorAttributes.from(this._nvimStateField, (s: NvimRenderState) => {
            if (!s.enabled) return null;
            const mode = s.mode || 'NORMAL';
            const cursorClass =
                mode === 'INSERT'
                    ? 'pts-nvim-insert'
                    : mode === 'REPLACE'
                    ? 'pts-nvim-replace'
                    : 'pts-nvim-block';
            return {
                class: `${cursorClass} pts-mode-${mode}`,
            };
        });
    }

    private _buildNvimDecorationPlugin(cm6: any): any {
        class NvimEolBlockWidget extends cm6.WidgetType {
            isReplace: boolean;
            constructor(isReplace: boolean) {
                super();
                this.isReplace = isReplace;
            }
            toDOM() {
                const span = document.createElement('span');
                span.className = this.isReplace ? 'pts-nvim-replace-char' : 'pts-nvim-block-eol';
                span.textContent = '\u00a0';
                return span;
            }
            eq(other: any) {
                return other instanceof NvimEolBlockWidget && other.isReplace === this.isReplace;
            }
            ignoreEvent() {
                return true;
            }
        }

        const nvimField = this._nvimStateField;
        const setEffect = this._setNvimStateEffect;

        const buildDecorations = (view: any) => {
            const state = view.state;
            const nvim = state.field(nvimField, false) as NvimRenderState | undefined;
            if (!nvim || !nvim.enabled) {
                return cm6.Decoration.none;
            }

            const decos: Array<{ from: number; to: number; deco: any }> = [];

            // 1. Visual-line full-width tint
            if (nvim.mode === 'V-LINE' && nvim.visualAnchor) {
                const startLine = Math.max(1, Math.min(state.doc.lines, Math.min(nvim.visualAnchor.line, nvim.cursorLine)));
                const endLine = Math.max(1, Math.min(state.doc.lines, Math.max(nvim.visualAnchor.line, nvim.cursorLine)));
                for (let ln = startLine; ln <= endLine; ln++) {
                    const lineObj = state.doc.line(ln);
                    decos.push({
                        from: lineObj.from,
                        to: lineObj.from,
                        deco: cm6.Decoration.line({ class: 'pts-nvim-visual-line' }),
                    });
                }
            }

            // 2. Active search highlights inside visible viewport
            if (nvim.hlSearch && nvim.searchPattern) {
                const rx = vimPatternToRegExp(nvim.searchPattern, nvim.ignoreCase, nvim.smartCase);
                if (rx) {
                    const vpFrom = Math.max(0, view.viewport?.from ?? 0);
                    const vpTo = Math.min(state.doc.length, view.viewport?.to ?? state.doc.length);
                    const text = state.doc.sliceString(vpFrom, vpTo);
                    let match: RegExpExecArray | null;
                    let guard = 0;
                    while ((match = rx.exec(text)) !== null && guard++ < 250) {
                        if (match[0].length === 0) {
                            rx.lastIndex++;
                            continue;
                        }
                        const mFrom = vpFrom + match.index;
                        const mTo = mFrom + match[0].length;
                        decos.push({
                            from: mFrom,
                            to: mTo,
                            deco: cm6.Decoration.mark({ class: 'pts-nvim-search-match' }),
                        });
                    }
                }
            }

            // 3. Bold Neovim block / replace cursor at exact (cursorLine, cursorCol)
            if (nvim.mode !== 'INSERT') {
                const isReplace = nvim.mode === 'REPLACE';
                const clampedLine = Math.max(1, Math.min(state.doc.lines, nvim.cursorLine || 1));
                const line = state.doc.line(clampedLine);
                const head = Math.max(line.from, Math.min(line.to, line.from + Math.max(0, nvim.cursorCol || 0)));
                if (head < line.to) {
                    decos.push({
                        from: head,
                        to: head + 1,
                        deco: cm6.Decoration.mark({
                            class: isReplace ? 'pts-nvim-replace-char' : 'pts-nvim-block-char',
                        }),
                    });
                } else {
                    decos.push({
                        from: head,
                        to: head,
                        deco: cm6.Decoration.widget({
                            widget: new NvimEolBlockWidget(isReplace),
                            side: 1,
                        }),
                    });
                }
            }

            decos.sort((a, b) => a.from - b.from || a.to - b.to);
            const builder = new cm6.RangeSetBuilder();
            for (const item of decos) {
                builder.add(item.from, item.to, item.deco);
            }
            return builder.finish();
        };

        return cm6.ViewPlugin.fromClass(
            class {
                decorations: any;
                constructor(view: any) {
                    this.decorations = buildDecorations(view);
                }
                update(update: any) {
                    if (
                        update.docChanged ||
                        update.selectionSet ||
                        update.focusChanged ||
                        update.viewportChanged ||
                        update.transactions.some((tr: any) => tr.effects.some((e: any) => e.is(setEffect)))
                    ) {
                        this.decorations = buildDecorations(update.view);
                    }
                }
            },
            {
                decorations: (v: any) => v.decorations,
            }
        );
    }

    private _scheduleTsDiagnostics(content: string, delayMs = 320): void {
        if (this._tsDiagTimer) {
            clearTimeout(this._tsDiagTimer);
            this._tsDiagTimer = null;
        }
        if (
            (!this._settings.enableTsIntelliSense && !this._settings.enableLsp) ||
            !this._handlers.provideTsDiagnostics ||
            !this._filePath
        ) {
            this.setDiagnostics([]);
            return;
        }
        const epoch = ++this._diagEpoch;
        const targetPath = this._filePath;
        this._tsDiagTimer = setTimeout(async () => {
            try {
                const diags = await this._handlers.provideTsDiagnostics!(targetPath, content);
                if (epoch !== this._diagEpoch || targetPath !== this._filePath) return;
                this.setDiagnostics(diags || []);
            } catch (_) {
                // Keep UI responsive on diagnostic failure.
            }
        }, delayMs);
    }

    private _scheduleTreeSitterRefresh(delayMs = 120): void {
        if (this._tsHighlightTimer) {
            clearTimeout(this._tsHighlightTimer);
            this._tsHighlightTimer = null;
        }
        if (!this._view) return;
        const cm6 = this._cm6;
        if (!this._settings.enableTreeSitter || !this._handlers.provideTreeSitterHighlights || !this._filePath) {
            this._view.dispatch({ effects: this._setTsHighlightsEffect.of(cm6.Decoration.none) });
            return;
        }

        const epoch = ++this._tsHighlightEpoch;
        const targetPath = this._filePath;
        this._tsHighlightTimer = setTimeout(async () => {
            if (!this._view || epoch !== this._tsHighlightEpoch || targetPath !== this._filePath) return;
            try {
                const doc = this._view.state.doc;
                const vp = this._view.viewport || { from: 0, to: doc.length };
                const startLine = Math.max(1, doc.lineAt(Math.max(0, vp.from)).number - 15);
                const endLine = Math.min(doc.lines, doc.lineAt(Math.min(doc.length, vp.to)).number + 15);
                const res = await this._handlers.provideTreeSitterHighlights!(targetPath, startLine, endLine);
                if (!this._view || epoch !== this._tsHighlightEpoch || targetPath !== this._filePath) return;

                if (!res || !res.active || !res.tokens || res.tokens.length === 0) {
                    this._view.dispatch({ effects: this._setTsHighlightsEffect.of(cm6.Decoration.none) });
                    return;
                }

                const curDoc = this._view.state.doc;
                const ranges: Array<{ from: number; to: number; group: string }> = [];
                for (const tok of res.tokens as TreeSitterToken[]) {
                    if (tok.line < 1 || tok.line > curDoc.lines) continue;
                    const lineObj = curDoc.line(tok.line);
                    const from = Math.max(lineObj.from, Math.min(lineObj.to, lineObj.from + tok.startCol));
                    const to = Math.max(from, Math.min(lineObj.to, lineObj.from + tok.endCol));
                    if (to > from) {
                        ranges.push({ from, to, group: tok.group });
                    }
                }
                ranges.sort((a, b) => a.from - b.from || a.to - b.to);

                const builder = new cm6.RangeSetBuilder();
                let lastEnd = -1;
                for (const r of ranges) {
                    if (r.from < lastEnd) continue;
                    lastEnd = r.to;
                    builder.add(r.from, r.to, cm6.Decoration.mark({ class: `pts-ts-${r.group}` }));
                }
                this._view.dispatch({ effects: this._setTsHighlightsEffect.of(builder.finish()) });
            } catch {
                // Keep Lezer fallback cleanly if Tree-sitter fails.
            }
        }, delayMs);
    }

    private _attachContainerGuards(container: HTMLElement): void {
        this._keyGuardListener = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const isSearchPanelInput = Boolean(target && target.closest && target.closest('.cm-panels'));

            // Always allow Ctrl+S to trigger save cleanly
            if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
                if (this._currentHover) {
                    this.clearHover();
                }
                e.preventDefault();
                e.stopPropagation();
                this._handlers.onSaveRequest?.();
                return;
            }

            // When the documentation popup buffer is focused: route Vim nav & <C-w> inside the popup
            if (this._hoverPopupFocused && this._currentHover && this._activePopupBodyEl) {
                e.preventDefault();
                e.stopPropagation();

                const lower = e.key.toLowerCase();
                if (
                    Date.now() < this._popupCtrlWGraceUntil &&
                    !e.ctrlKey &&
                    !e.altKey &&
                    !e.metaKey &&
                    ['w', 'h', 'j', 'k', 'l', 'p'].includes(lower)
                ) {
                    this._popupCtrlWGraceUntil = 0;
                    return;
                }

                const action = computeDocPopupScrollAction(e, this._popupPendingG);
                if (action.type !== 'pending-g') {
                    this._popupPendingG = false;
                }

                switch (action.type) {
                    case 'focus-editor':
                        this._popupCtrlWGraceUntil = Date.now() + 260;
                        this.blurHoverPopupToEditor();
                        break;
                    case 'close':
                        this.clearHover();
                        break;
                    case 'scroll-y':
                        this._activePopupBodyEl.scrollTop += action.delta;
                        break;
                    case 'scroll-x':
                        this._activePopupBodyEl.scrollLeft += action.delta;
                        break;
                    case 'scroll-page': {
                        const pageStep = Math.max(80, Math.round((this._activePopupBodyEl.clientHeight || 220) * action.factor));
                        this._activePopupBodyEl.scrollTop += pageStep;
                        break;
                    }
                    case 'scroll-top':
                        this._activePopupBodyEl.scrollTop = 0;
                        break;
                    case 'scroll-bottom':
                        this._activePopupBodyEl.scrollTop = this._activePopupBodyEl.scrollHeight;
                        break;
                    case 'pending-g':
                        this._popupPendingG = true;
                        break;
                    case 'consume':
                        break;
                }
                return;
            }

            // Swallow trailing key from <C-w>w chord immediately after returning focus to editor
            if (
                this._currentHover &&
                Date.now() < this._popupCtrlWGraceUntil &&
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey &&
                ['w', 'h', 'j', 'k', 'l', 'p'].includes(e.key.toLowerCase())
            ) {
                e.preventDefault();
                e.stopPropagation();
                this._popupCtrlWGraceUntil = 0;
                return;
            }

            // <C-w> while any persistent doc popup is open switches focus into the popup buffer
            if (this._currentHover && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === 'w') {
                e.preventDefault();
                e.stopPropagation();
                this._popupCtrlWGraceUntil = Date.now() + 260;
                this.focusHoverPopup();
                return;
            }

            // Any other non-modifier key while unfocused popup is open closes it instantly
            if (this._currentHover && !this._hoverPopupFocused && shouldDismissUnfocusedDocPopup(e)) {
                this.clearHover();
                const isNvimNormalToggle =
                    this._settings.backendMode === 'nvim-rpc' &&
                    !isSearchPanelInput &&
                    !this._readonly &&
                    ((this._view?.state?.field(this._nvimStateField, false) as NvimRenderState | undefined)?.mode || 'NORMAL') === 'NORMAL' &&
                    e.key === 'K' &&
                    !e.ctrlKey &&
                    !e.altKey &&
                    !e.metaKey;
                const isCm6Toggle =
                    this._settings.backendMode !== 'nvim-rpc' &&
                    !isSearchPanelInput &&
                    ((e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'k') ||
                        (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.metaKey));
                if (e.key === 'Escape' || isNvimNormalToggle || isCm6Toggle) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
            }

            if (this._settings.backendMode !== 'nvim-rpc') {
                if (
                    !isSearchPanelInput &&
                    ((e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'k') ||
                        (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.metaKey))
                ) {
                    e.preventDefault();
                    e.stopPropagation();
                    void this.showHoverAtCursor();
                    return;
                }
            }

            if (this._settings.backendMode === 'nvim-rpc' && !isSearchPanelInput && !this._readonly) {
                const nvimState = this._view?.state?.field(this._nvimStateField, false) as NvimRenderState | undefined;
                const mode = nvimState?.mode || 'NORMAL';
                const blocking = Boolean(nvimState?.blocking);

                // <S-k> in Normal mode opens unified persistent Markdown doc popup at cursor
                if (mode === 'NORMAL' && !blocking && e.key === 'K' && !e.ctrlKey && !e.altKey && !e.metaKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    void this.showHoverAtCursor();
                    return;
                }

                // nvim-cmp popup controls inside NVIM INSERT mode
                if (mode === 'INSERT' && this._settings.enableCmp !== false && this._view) {
                    const cmpActive = Boolean(this._cm6.completionStatus?.(this._view.state));
                    if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        this._cm6.startCompletion?.(this._view);
                        return;
                    }
                    if (cmpActive) {
                        const lower = e.key.toLowerCase();
                        if ((e.ctrlKey && (lower === 'j' || lower === 'n')) || e.key === 'ArrowDown') {
                            e.preventDefault();
                            e.stopPropagation();
                            this._cm6.moveCompletionSelection?.(true)(this._view);
                            return;
                        }
                        if ((e.ctrlKey && (lower === 'k' || lower === 'p')) || e.key === 'ArrowUp') {
                            e.preventDefault();
                            e.stopPropagation();
                            this._cm6.moveCompletionSelection?.(false)(this._view);
                            return;
                        }
                        if ((e.ctrlKey && lower === 'y') || e.key === 'Enter' || e.key === 'Tab') {
                            e.preventDefault();
                            e.stopPropagation();
                            if (this._cm6.acceptCompletion?.(this._view)) {
                                this._handlers.onNvimSyncContent?.(this._view.state.doc.toString());
                                return;
                            }
                        }
                        if (e.key === 'Escape' || (e.ctrlKey && lower === 'e')) {
                            this._cm6.closeCompletion?.(this._view);
                            if (e.ctrlKey && lower === 'e') {
                                e.preventDefault();
                                e.stopPropagation();
                                return;
                            }
                        }
                    } else if (!e.ctrlKey && !e.altKey && !e.metaKey && /^[\w$.]$/.test(e.key)) {
                        if (this._cmpPopupTimer) clearTimeout(this._cmpPopupTimer);
                        this._cmpPopupTimer = setTimeout(() => {
                            if (this._view && this._settings.backendMode === 'nvim-rpc' && this._settings.enableCmp !== false) {
                                this._cm6.startCompletion?.(this._view);
                            }
                        }, 45);
                    }
                }

                // Neovim Normal-mode scroller navigation (<C-e>, <C-y>, <C-u>, <C-f>)
                if (mode === 'NORMAL' && !blocking && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
                    const lower = e.key.toLowerCase();
                    const scrollDom = this._view?.scrollDOM as HTMLElement | undefined;
                    const lineHeight = Math.max(12, Number(this._view?.defaultLineHeight) || 19.5);
                    const visLines = Math.max(8, Math.floor((scrollDom?.clientHeight || 360) / lineHeight));
                    if (lower === 'e') {
                        e.preventDefault();
                        e.stopPropagation();
                        const step = computeScrollStep('scroll-down-short', visLines);
                        this.scrollByLines(step.deltaLines, step.moveCursor);
                        return;
                    }
                    if (lower === 'y') {
                        e.preventDefault();
                        e.stopPropagation();
                        const step = computeScrollStep('scroll-up-short', visLines);
                        this.scrollByLines(step.deltaLines, step.moveCursor);
                        return;
                    }
                    if (lower === 'u') {
                        e.preventDefault();
                        e.stopPropagation();
                        const step = computeScrollStep('scroll-up-half', visLines);
                        this.scrollByLines(step.deltaLines, step.moveCursor);
                        return;
                    }
                    if (lower === 'f') {
                        e.preventDefault();
                        e.stopPropagation();
                        const step = computeScrollStep('scroll-down-page', visLines);
                        this.scrollByLines(step.deltaLines, step.moveCursor);
                        return;
                    }
                }

                const nvimKey = domKeyEventToNvimKey(e);
                if (nvimKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    this._handlers.onNvimKeyInput?.(nvimKey);
                    return;
                }
            }

            e.stopPropagation();
        };

        this._mouseFocusListener = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && target.closest && target.closest('.cm-panels, .pts-doc-popup')) return;
            if (this._hoverPopupFocused) {
                this.blurHoverPopupToEditor();
            }
            if (this._view && !this._view.hasFocus) {
                setTimeout(() => this._view?.focus(), 0);
            }
        };

        this._mouseMoveListener = (e: MouseEvent) => {
            if (!this._view) return;
            if (!this._settings.enableTsIntelliSense && !this._settings.enableLsp) return;
            if (this._hoverPopupFocused) return;

            const target = e.target as HTMLElement | null;
            if (target?.closest?.('.pts-doc-popup, .cm-tooltip-autocomplete, .cm-panels')) {
                if (this._mouseHoverTimer) {
                    clearTimeout(this._mouseHoverTimer);
                    this._mouseHoverTimer = null;
                }
                return;
            }

            const cx = e.clientX;
            const cy = e.clientY;
            if (this._mouseHoverTimer) {
                clearTimeout(this._mouseHoverTimer);
            }
            this._mouseHoverTimer = setTimeout(async () => {
                this._mouseHoverTimer = null;
                if (!this._view || this._hoverPopupFocused) return;
                const pos = this._view.posAtCoords({ x: cx, y: cy });
                if (pos === null || pos === undefined) return;

                const doc = this._view.state.doc;
                const ch = pos < doc.length ? doc.sliceString(pos, pos + 1) : '';
                const prevCh = pos > 0 ? doc.sliceString(pos - 1, pos) : '';
                if (!/[\w$.]/.test(ch) && !/[\w$.]/.test(prevCh)) return;

                if (this._currentHover && this._currentHover.pos <= pos && pos <= this._currentHover.end) {
                    return;
                }

                const epoch = ++this._hoverRequestEpoch;
                const res = await this._queryHoverAtOffset(pos);
                if (epoch !== this._hoverRequestEpoch || !this._view || this._hoverPopupFocused || !res?.markdown) {
                    return;
                }

                this._view.dispatch({
                    effects: this._setHoverEffect.of({
                        id: ++this._hoverIdSeq,
                        pos: res.from,
                        end: res.to,
                        markdown: res.markdown,
                        language: this._language,
                    }),
                });
            }, 320);
        };

        this._mouseLeaveListener = () => {
            // Keep opened hover popup persistent; only cancel pending un-triggered timer.
            if (this._mouseHoverTimer) {
                clearTimeout(this._mouseHoverTimer);
                this._mouseHoverTimer = null;
            }
        };

        this._stopBubbleListener = (e: Event) => {
            e.stopPropagation();
        };

        container.addEventListener('keydown', this._keyGuardListener, true);
        container.addEventListener('mousedown', this._mouseFocusListener, false);
        container.addEventListener('mousemove', this._mouseMoveListener, false);
        container.addEventListener('mouseleave', this._mouseLeaveListener, false);
        container.addEventListener('keyup', this._stopBubbleListener, false);
        container.addEventListener('keypress', this._stopBubbleListener, false);
        container.addEventListener('change', this._stopBubbleListener, false);
        container.addEventListener('input', this._stopBubbleListener, false);
    }
}
