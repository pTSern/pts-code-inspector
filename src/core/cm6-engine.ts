import * as path from 'path';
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
} from './types';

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
    pos: number;
    end: number;
    text: string;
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

    // Compartments for settings-only reconfiguration (never called on cursor/mode changes)
    private _compLanguage: any;
    private _compTheme: any;
    private _compLineNumbers: any;
    private _compMarksGutter: any;
    private _compWordWrap: any;
    private _compTabSize: any;
    private _compIndentUnit: any;
    private _compReadOnly: any;

    // StateFields + StateEffects for zero-teardown Neovim rendering & <S-k> hover
    private _setNvimStateEffect: any;
    private _nvimStateField: any;
    private _setHoverEffect: any;
    private _hoverField: any;
    private _currentHover: ProgrammaticHoverData | null = null;

    private _keyGuardListener: ((e: KeyboardEvent) => void) | null = null;
    private _mouseFocusListener: ((e: MouseEvent) => void) | null = null;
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
                if (tr.docChanged || tr.selection) {
                    return null;
                }
                return value;
            },
            provide: (field: any) =>
                cm6.showTooltip.from(field, (data: ProgrammaticHoverData | null) => {
                    if (!data) return null;
                    return {
                        pos: data.pos,
                        end: data.end,
                        above: true,
                        create() {
                            const dom = document.createElement('div');
                            dom.className = 'pts-hover-card';
                            dom.textContent = data.text;
                            return { dom };
                        },
                    };
                }),
        });
    }

    public mount(container: HTMLElement, shadowRoot: ShadowRoot | Document): void {
        if (this._view) {
            this.destroy();
        }
        this._container = container;
        this._root = shadowRoot;

        const cm6 = this._cm6;

        const tsCompletionSource = async (context: any) => {
            if (
                !this._settings.enableTsIntelliSense ||
                (this._language !== 'typescript' && this._language !== 'javascript') ||
                !this._handlers.provideTsCompletions ||
                !this._filePath
            ) {
                return null;
            }
            const word = context.matchBefore(/[\w$]+/);
            const afterDot = context.matchBefore(/\.\s*[\w$]*$/);
            if (!word && !afterDot && !context.explicit) {
                return null;
            }
            const from = word ? word.from : context.pos;
            const docText = context.state.doc.toString();
            const items = await this._handlers.provideTsCompletions(
                this._filePath,
                docText,
                context.pos,
                Boolean(context.explicit)
            );
            if (!items || items.length === 0) return null;
            return {
                from,
                validFor: /^[\w$]*$/,
                options: items.map((item) => ({
                    label: item.label,
                    type: item.kind,
                    detail: item.detail,
                    info: item.documentation,
                    apply: item.insertText || item.label,
                })),
            };
        };

        const tsHover = cm6.hoverTooltip(async (view: any, pos: number) => {
            if (
                !this._settings.enableTsIntelliSense ||
                (this._language !== 'typescript' && this._language !== 'javascript') ||
                !this._handlers.provideTsHover ||
                !this._filePath
            ) {
                return null;
            }
            const text = view.state.doc.toString();
            const hover = await this._handlers.provideTsHover(this._filePath, text, pos);
            if (!hover || !hover.contents) return null;
            return {
                pos: hover.from,
                end: hover.to,
                above: true,
                create() {
                    const dom = document.createElement('div');
                    dom.className = 'pts-hover-card';
                    dom.textContent = hover.contents;
                    return { dom };
                },
            };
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
                    override: [tsCompletionSource],
                    activateOnTyping: true,
                    maxRenderedOptions: 30,
                }),
                cm6.rectangularSelection(),
                cm6.crosshairCursor(),
                cm6.highlightActiveLine(),
                cm6.highlightSelectionMatches(),
                cm6.lintGutter(),
                cm6.search({ top: true }),
                tsHover,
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

        this._view = new cm6.EditorView({
            state,
            parent: container,
            root: shadowRoot as any,
        });

        this._attachContainerGuards(container);
    }

    public destroy(): void {
        if (this._tsDiagTimer) {
            clearTimeout(this._tsDiagTimer);
            this._tsDiagTimer = null;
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

        // Toggle off if already showing at same position
        if (this._currentHover && this._currentHover.pos <= queryPos && queryPos <= this._currentHover.end) {
            this.clearHover();
            return;
        }

        let hoverText = '';
        let from = queryPos;
        let end = queryPos + 1;

        if (
            this._settings.enableTsIntelliSense &&
            (this._language === 'typescript' || this._language === 'javascript') &&
            this._handlers.provideTsHover &&
            this._filePath
        ) {
            try {
                const text = this._view.state.doc.toString();
                const res = await this._handlers.provideTsHover(this._filePath, text, queryPos);
                if (res && res.contents) {
                    hoverText = res.contents;
                    from = res.from;
                    end = res.to;
                }
            } catch (_) {}
        }

        if (!hoverText) {
            const wordRange = this._view.state.wordAt(queryPos);
            if (wordRange) {
                const sym = this._view.state.doc.sliceString(wordRange.from, wordRange.to);
                from = wordRange.from;
                end = wordRange.to;
                hoverText = `${sym} (${this._language}) — no TS quick info at cursor`;
            } else {
                hoverText = 'No symbol documentation at cursor';
            }
        }

        this._view.dispatch({
            effects: this._setHoverEffect.of({ pos: from, end, text: hoverText }),
        });
    }

    public clearHover(): void {
        if (!this._view || !this._currentHover) return;
        this._view.dispatch({
            effects: this._setHoverEffect.of(null),
        });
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
            !this._settings.enableTsIntelliSense ||
            (this._language !== 'typescript' && this._language !== 'javascript') ||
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

    private _attachContainerGuards(container: HTMLElement): void {
        this._keyGuardListener = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const isSearchPanelInput = Boolean(target && target.closest && target.closest('.cm-panels'));

            // Always allow Ctrl+S to trigger save cleanly
            if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
                e.preventDefault();
                e.stopPropagation();
                this._handlers.onSaveRequest?.();
                return;
            }

            if (this._settings.backendMode === 'nvim-rpc' && !isSearchPanelInput && !this._readonly) {
                const nvimState = this._view?.state?.field(this._nvimStateField, false) as NvimRenderState | undefined;
                const mode = nvimState?.mode || 'NORMAL';
                const blocking = Boolean(nvimState?.blocking);

                if (this._currentHover && mode === 'NORMAL' && e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.clearHover();
                    return;
                }

                // <S-k> in Normal mode opens programmatic TS quick-info hover at cursor
                if (mode === 'NORMAL' && !blocking && e.key === 'K' && !e.ctrlKey && !e.altKey && !e.metaKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    void this.showHoverAtCursor();
                    return;
                }

                if (this._currentHover) {
                    this.clearHover();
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
            if (target && target.closest && target.closest('.cm-panels')) return;
            if (this._view && !this._view.hasFocus) {
                setTimeout(() => this._view?.focus(), 0);
            }
        };

        this._stopBubbleListener = (e: Event) => {
            e.stopPropagation();
        };

        container.addEventListener('keydown', this._keyGuardListener, true);
        container.addEventListener('mousedown', this._mouseFocusListener, false);
        container.addEventListener('keyup', this._stopBubbleListener, false);
        container.addEventListener('keypress', this._stopBubbleListener, false);
        container.addEventListener('change', this._stopBubbleListener, false);
        container.addEventListener('input', this._stopBubbleListener, false);
    }
}
