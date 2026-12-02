import * as fs from 'fs';
import { Cm6EditorEngine } from '../core/cm6-engine';
import { sessionStore } from '../core/session-store';
import { DEFAULT_SETTINGS } from '../core/settings';
import { getThemePalette } from '../core/themes';
import { JsonBoxEditorController } from '../json/json-editor-controller';
import { JSON_EDITOR_STYLE } from '../json/json-style';
import { MarkdownPreviewController } from '../markdown/md-preview-controller';
import { MD_PREVIEW_STYLE } from '../markdown/md-style';
import {
    AssetTargetInfo,
    CodeDiagnostic,
    EditorBackendMode,
    EditorCursorState,
    EditorSettings,
    IdeThemeId,
    NvimMarkInfo,
} from '../core/types';
import {
    fetchSettings,
    openAssetExternal,
    openSettingsPanel,
    persistSettings,
    reportEditorFocus,
    requestLspStatus,
    requestNvimInput,
    requestNvimOpen,
    requestNvimSetCursor,
    requestNvimStatus,
    requestNvimSync,
    requestPathCompletions,
    requestResetSettings,
    requestTreeSitterHighlights,
    saveAssetContent,
    requestTsCompletions,
    requestTsDiagnostics,
    requestTsFormat,
    requestTsHover,
} from './host-bridge';

export interface IdeHostCallbacks {
    onDirtyChanged?: (dirty: boolean, target: AssetTargetInfo | null) => void;
    onFocusChanged?: (focused: boolean) => void;
    onSaved?: (target: AssetTargetInfo) => void;
    onError?: (message: string) => void;
}

export const IDE_SHARED_STYLE = `
.pts-ide-root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 280px;
    border: 1px solid var(--pts-border, #363a4f);
    border-radius: 4px;
    overflow: hidden;
    background: var(--pts-bg, #24273a);
    color: var(--pts-text, #cad3f5);
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.pts-ide-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 4px 8px;
    background: var(--pts-bg-surface, #1e2030);
    border-bottom: 1px solid var(--pts-border, #363a4f);
    flex-wrap: wrap;
    user-select: none;
}
.pts-ide-group {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}
.pts-lang-badge {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(138, 173, 244, 0.16);
    color: var(--pts-accent, #8aadf4);
    border: 1px solid rgba(138, 173, 244, 0.35);
    text-transform: uppercase;
    letter-spacing: 0.4px;
}
.pts-filename {
    font-size: 11px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 150px;
}
.pts-dirty-dot {
    display: none;
    color: #eed49f;
    font-size: 12px;
    line-height: 1;
}
.pts-dirty-dot.visible {
    display: inline-block;
}
.pts-ro-badge {
    display: none;
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 3px;
    background: rgba(237, 135, 150, 0.18);
    color: #ed8796;
}
.pts-ro-badge.visible {
    display: inline-block;
}
.pts-seg {
    display: inline-flex;
    border: 1px solid var(--pts-border, #363a4f);
    border-radius: 3px;
    overflow: hidden;
}
.pts-seg-btn {
    border: none;
    background: transparent;
    color: var(--pts-muted, #8087a2);
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    cursor: pointer;
    line-height: 1.4;
}
.pts-seg-btn:hover {
    color: var(--pts-text, #cad3f5);
    background: rgba(255, 255, 255, 0.05);
}
.pts-seg-btn.active {
    background: var(--pts-accent, #8aadf4);
    color: #181926;
}
.pts-btn {
    border: 1px solid var(--pts-border, #363a4f);
    background: rgba(255, 255, 255, 0.04);
    color: var(--pts-text, #cad3f5);
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 3px;
    cursor: pointer;
    line-height: 1.4;
}
.pts-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.1);
}
.pts-btn:disabled {
    opacity: 0.4;
    cursor: default;
}
.pts-btn.primary {
    border-color: rgba(166, 218, 149, 0.5);
    color: #a6da95;
}
.pts-btn.primary.dirty {
    background: #a6da95;
    color: #181926;
    font-weight: 600;
}
.pts-banner {
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px;
    font-size: 11px;
    background: rgba(238, 212, 159, 0.14);
    border-bottom: 1px solid rgba(238, 212, 159, 0.35);
    color: #eed49f;
}
.pts-banner.visible {
    display: flex;
}
.pts-banner.error {
    background: rgba(237, 135, 150, 0.14);
    border-bottom-color: rgba(237, 135, 150, 0.35);
    color: #ed8796;
}
.pts-editor-host {
    flex: 1 1 auto;
    min-height: 220px;
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
}
.pts-editor-host > .cm-editor {
    flex: 1 1 auto;
    height: 100%;
    min-height: 0;
}
.pts-resize-bar {
    height: 5px;
    cursor: ns-resize;
    background: var(--pts-bg-surface, #1e2030);
    border-top: 1px solid var(--pts-border, #363a4f);
}
.pts-resize-bar:hover {
    background: var(--pts-accent, #8aadf4);
}
.pts-statusbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 8px;
    background: var(--pts-bg-crust, #181926);
    border-top: 1px solid var(--pts-border, #363a4f);
    font-size: 10px;
    font-family: Consolas, monospace;
    color: var(--pts-muted, #8087a2);
    user-select: none;
}
.pts-mode-pill {
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 2px;
    background: var(--pts-accent, #8aadf4);
    color: #181926;
    text-transform: uppercase;
}
.pts-mode-pill[data-mode="NORMAL"] { background: #8aadf4; color: #181926; }
.pts-mode-pill[data-mode="INSERT"] { background: #a6da95; color: #181926; }
.pts-mode-pill[data-mode="VISUAL"],
.pts-mode-pill[data-mode="V-LINE"],
.pts-mode-pill[data-mode="V-BLOCK"] { background: #c6a0f6; color: #181926; }
.pts-mode-pill[data-mode="REPLACE"] { background: #ed8796; color: #181926; }
.pts-mode-pill[data-mode="COMMAND"] { background: #f5a97f; color: #181926; }
.pts-mode-pill[data-mode="NVIM"] { background: #8bd5ca; color: #181926; }
.pts-mode-pill[data-mode="PREVIEW"] { background: #89dceb; color: #181926; }
.pts-cmdline-bar {
    display: none;
    padding: 3px 8px;
    background: var(--pts-bg-crust, #181926);
    border-top: 1px solid var(--pts-border, #363a4f);
    color: #cad3f5;
    font-family: Consolas, monospace;
    font-size: 12px;
}
.pts-cmdline-bar.visible {
    display: flex;
    align-items: center;
    gap: 2px;
}
.pts-cmdline-cursor {
    display: inline-block;
    width: 7px;
    height: 13px;
    background: #f4dbd6;
    vertical-align: middle;
}
.pts-diag-err { color: #ed8796; }
.pts-diag-warn { color: #eed49f; }
.pts-theme-chip {
    cursor: pointer;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    padding: 0 4px;
}
.pts-theme-chip:hover {
    color: var(--pts-text, #cad3f5);
}
.pts-md-mode-seg,
.pts-json-mode-seg {
    display: none;
}
.pts-md-mode-seg.visible,
.pts-json-mode-seg.visible {
    display: inline-flex;
}
.pts-mode-pill[data-mode="JSON"] { background: #4e8d29; color: #ffffff; }
${MD_PREVIEW_STYLE}
${JSON_EDITOR_STYLE}
`;

export const IDE_SHARED_TEMPLATE = `
<div class="pts-ide-root" data-ide-root>
    <div class="pts-ide-toolbar">
        <div class="pts-ide-group">
            <span class="pts-lang-badge" data-lang-badge>TS</span>
            <span class="pts-filename" data-filename>Script.ts</span>
            <span class="pts-dirty-dot" data-dirty-dot title="Unsaved changes">●</span>
            <span class="pts-ro-badge" data-ro-badge>READONLY</span>
        </div>
        <div class="pts-ide-group">
            <div class="pts-seg pts-md-mode-seg" data-md-view-seg title="Markdown View Mode">
                <button class="pts-seg-btn" data-md-view-btn="edit">Edit</button>
                <button class="pts-seg-btn" data-md-view-btn="preview">Preview</button>
            </div>
            <div class="pts-seg pts-json-mode-seg" data-json-view-seg title="JSON View Mode">
                <button class="pts-seg-btn" data-json-view-btn="code">Code</button>
                <button class="pts-seg-btn" data-json-view-btn="box">Box</button>
            </div>
            <div class="pts-seg" data-editor-mode-seg title="Editor Backend Mode">
                <button class="pts-seg-btn" data-mode-btn="cm6">IDE</button>
                <button class="pts-seg-btn" data-mode-btn="nvim-rpc">NVIM</button>
            </div>
            <button class="pts-btn" data-action="search" title="Find / Replace (Ctrl+F)">Find</button>
            <button class="pts-btn" data-action="format" title="Format Document (Alt+Shift+F)">Fmt</button>
            <button class="pts-btn primary" data-action="save" title="Save Script (Ctrl+S)">Save</button>
            <button class="pts-btn" data-action="revert" title="Discard unsaved changes">Revert</button>
            <button class="pts-btn" data-action="external" title="Open in External IDE">Ext</button>
            <button class="pts-btn" data-action="settings" title="Code Inspector Settings & Neovim">⚙</button>
        </div>
    </div>
    <div class="pts-banner" data-banner>
        <span data-banner-text></span>
        <div class="pts-ide-group">
            <button class="pts-btn" data-banner-reset style="display:none;">Reset Default</button>
            <button class="pts-btn" data-banner-reload>Reload Disk</button>
            <button class="pts-btn" data-banner-dismiss>Dismiss</button>
        </div>
    </div>
    <div class="pts-editor-host" data-editor-host></div>
    <div class="pts-md-preview" data-md-preview></div>
    <div class="pts-json-editor" data-json-editor></div>
    <div class="pts-resize-bar" data-resize-bar title="Drag to resize editor height"></div>
    <div class="pts-cmdline-bar" data-nvim-cmdline></div>
    <div class="pts-statusbar">
        <div class="pts-ide-group">
            <span class="pts-mode-pill" data-mode-pill data-mode="IDE">IDE</span>
            <span data-diag-summary></span>
            <span data-status-msg></span>
        </div>
        <div class="pts-ide-group">
            <span data-intel-badge title="Active LSP / CMP / Tree-sitter backends"></span>
            <span data-cursor-pos>Ln 1, Col 1</span>
            <span>•</span>
            <span data-indent-info>4sp</span>
            <span>•</span>
            <button class="pts-theme-chip" data-action="toggle-theme" title="Toggle Theme">Macchiato</button>
        </div>
    </div>
</div>
`;

export class ScriptIdeController {
    private _rootEl: HTMLElement;
    private _shadowRoot: ShadowRoot | Document;
    private _callbacks: IdeHostCallbacks;
    private _engine: Cm6EditorEngine;
    private _settings: EditorSettings = { ...DEFAULT_SETTINGS };
    private _target: AssetTargetInfo | null = null;
    private _loadEpoch = 0;
    private _lastDiagnostics: CodeDiagnostic[] = [];
    private _isSaving = false;
    private _statusMessage = '';
    private _resizeCleanup: (() => void) | null = null;
    private _nvimSyncTimer: any = null;
    private _nvimKeyQueue: Promise<void> = Promise.resolve();
    private _lastNotifiedDirty: boolean | null = null;
    private _hasAppliedInitialSettings = false;
    private _mdPreview: MarkdownPreviewController | null = null;
    private _mdViewMode: 'edit' | 'preview' = 'preview';
    private _jsonEditor: JsonBoxEditorController | null = null;
    private _jsonViewMode: 'code' | 'box' = 'box';

    constructor(rootEl: HTMLElement, shadowRoot: ShadowRoot | Document, callbacks: IdeHostCallbacks = {}) {
        this._rootEl = rootEl;
        this._shadowRoot = shadowRoot;
        this._callbacks = callbacks;

        this._engine = new Cm6EditorEngine({
            onDidChange: (content, isExternalSync) => {
                if (!this._target) return;
                if (!isExternalSync) {
                    sessionStore.updateDraft(this._target.uuid, content);
                    this._refreshDirtyUi();
                    this._notifyDirtyIfChanged();
                }
            },
            onCursorChange: (cursor) => {
                if (this._target) {
                    sessionStore.updateCursor(
                        this._target.uuid,
                        cursor.anchor,
                        cursor.head,
                        cursor.scrollTop,
                        cursor.scrollLeft
                    );
                }
                this._renderCursorStatus(cursor);
            },
            onModeChange: (mode) => {
                this._renderModePill(mode);
            },
            onFocusChange: (focused) => {
                reportEditorFocus(focused);
                this._callbacks.onFocusChanged?.(focused);
            },
            onSaveRequest: () => {
                void this.save();
            },
            onFormatRequest: () => {
                void this.format();
            },
            onNvimKeyInput: (nvimKey) => {
                void this._handleNvimKeyInput(nvimKey);
            },
            onNvimCursorClick: (line, col) => {
                void this._handleNvimCursorClick(line, col);
            },
            onNvimSyncContent: (content) => {
                if (this._target) {
                    sessionStore.updateDraft(this._target.uuid, content);
                    this._refreshDirtyUi();
                    this._notifyDirtyIfChanged();
                    void requestNvimSync(this._target.filePath, content).catch(() => {});
                }
            },
            onQuitRequest: () => {
                this.revert();
            },
            provideTsDiagnostics: async (filePath, content) => {
                const diags = await requestTsDiagnostics(filePath, content);
                this._lastDiagnostics = diags || [];
                this._renderDiagnosticSummary();
                return this._lastDiagnostics;
            },
            provideTsCompletions: async (filePath, content, offset) => {
                return requestTsCompletions(filePath, content, offset);
            },
            providePathCompletions: async (filePath, prefix) => {
                return requestPathCompletions(filePath, prefix);
            },
            provideTreeSitterHighlights: async (_filePath, startLine, endLine) => {
                return requestTreeSitterHighlights(startLine, endLine, this._target?.language);
            },
            provideTsHover: async (filePath, content, offset) => {
                return requestTsHover(filePath, content, offset);
            },
        });
    }

    public async init(): Promise<void> {
        const host = this._q<HTMLElement>('[data-editor-host]');
        if (!host) return;
        this._engine.mount(host, this._shadowRoot);
        const mdEl = this._q<HTMLElement>('[data-md-preview]');
        if (mdEl) {
            this._mdPreview = new MarkdownPreviewController(mdEl);
        }
        const jsonEl = this._q<HTMLElement>('[data-json-editor]');
        if (jsonEl) {
            this._jsonEditor = new JsonBoxEditorController(jsonEl, {
                onChange: (formattedJson) => {
                    if (!this._target) return;
                    this._engine.applyExternalContent(formattedJson);
                    sessionStore.updateDraft(this._target.uuid, formattedJson);
                    this._refreshDirtyUi();
                    this._notifyDirtyIfChanged();
                },
                onAutoPersistCleanedDisk: async (formattedJson) => {
                    if (!this._target || this._target.readonly) return;
                    this._engine.applyExternalContent(formattedJson);
                    try {
                        await saveAssetContent(this._target, formattedJson);
                        let mtimeMs = Date.now();
                        try {
                            mtimeMs = fs.statSync(this._target.filePath).mtimeMs;
                        } catch (_) {}
                        sessionStore.markSaved(this._target.uuid, formattedJson, mtimeMs);
                        this._refreshDirtyUi();
                        this._notifyDirtyIfChanged();
                    } catch (_) {}
                },
                onStatus: (msg) => this._setStatus(msg),
            });
        }
        this._bindUiEvents();
        this._bindResizeBar();

        try {
            const loaded = await fetchSettings();
            if (loaded) {
                this.applySettings(loaded);
            } else {
                this.applySettings(this._settings);
            }
        } catch (_) {
            this.applySettings(this._settings);
        }
    }

    public destroy(): void {
        if (this._nvimSyncTimer) {
            clearTimeout(this._nvimSyncTimer);
            this._nvimSyncTimer = null;
        }
        this._resizeCleanup?.();
        this._resizeCleanup = null;
        reportEditorFocus(false);
        this._mdPreview?.destroy();
        this._mdPreview = null;
        this._jsonEditor?.destroy();
        this._jsonEditor = null;
        this._engine.destroy();
    }

    public applySettings(settings: EditorSettings): void {
        const prevMode = this._settings.backendMode;
        const firstApply = !this._hasAppliedInitialSettings;
        this._hasAppliedInitialSettings = true;
        this._settings = { ...settings };
        this._engine.applySettings(this._settings);
        this._applyThemeCssVars();
        this._applyHeightSetting();
        this._renderToolbarState();
        this._renderModePill(this._engine.getCursorState().mode);
        void this._refreshIntelBadge();

        if (this._settings.backendMode === 'nvim-rpc' && this._target && (firstApply || prevMode !== 'nvim-rpc')) {
            void this._attachNvimToTarget();
        }
    }

    public async loadTarget(target: AssetTargetInfo, forceReloadFromDisk = false): Promise<void> {
        const epoch = ++this._loadEpoch;
        this._target = target;
        this._lastDiagnostics = [];
        this._renderTargetHeader();
        this._renderDiagnosticSummary();
        this._hideBanner();

        if (!target.filePath || !fs.existsSync(target.filePath)) {
            this._setStatus('File missing on disk');
            return;
        }

        let diskContent = '';
        let mtimeMs = 0;
        try {
            const stat = fs.statSync(target.filePath);
            mtimeMs = stat.mtimeMs;
            diskContent = fs.readFileSync(target.filePath, 'utf-8');
        } catch (err: any) {
            this._setStatus(`Read failed: ${err?.message || err}`);
            return;
        }

        if (epoch !== this._loadEpoch) return;

        const existing = sessionStore.get(target.uuid);
        const recentSelfSave = sessionStore.isRecentSelfSave(target.uuid);

        if (existing && !forceReloadFromDisk) {
            // Preserve cursor, scroll, and draft across self-saves & 2.4.x VM rebuilds
            if (recentSelfSave || existing.dirty) {
                if (existing.dirty && !recentSelfSave && diskContent !== existing.savedContent) {
                    existing.externalConflict = true;
                    this._showBanner('File changed externally while you have unsaved edits.', false);
                }
                this._engine.setDocument({
                    filePath: target.filePath,
                    content: existing.content,
                    language: target.language,
                    readonly: target.readonly,
                    cursor: {
                        anchor: existing.anchor,
                        head: existing.head,
                        scrollTop: existing.scrollTop,
                        scrollLeft: existing.scrollLeft,
                    },
                });
                this._refreshDirtyUi();
                this._applyAssetViewMode();
                const inTextMode =
                    (target.language !== 'markdown' || this._mdViewMode === 'edit') &&
                    (target.language !== 'json' || this._jsonViewMode === 'code');
                if (this._settings.backendMode === 'nvim-rpc' && inTextMode) {
                    void this._attachNvimToTarget();
                }
                return;
            }
        }

        sessionStore.set({
            uuid: target.uuid,
            filePath: target.filePath,
            url: target.url,
            content: diskContent,
            savedContent: diskContent,
            dirty: false,
            mtimeMs,
            anchor: existing?.anchor ?? 0,
            head: existing?.head ?? 0,
            scrollTop: existing?.scrollTop ?? 0,
            scrollLeft: existing?.scrollLeft ?? 0,
            externalConflict: false,
            lastSelfSaveAt: existing?.lastSelfSaveAt ?? 0,
        });

        this._engine.setDocument({
            filePath: target.filePath,
            content: diskContent,
            language: target.language,
            readonly: target.readonly,
            cursor: existing
                ? {
                      anchor: existing.anchor,
                      head: existing.head,
                      scrollTop: existing.scrollTop,
                      scrollLeft: existing.scrollLeft,
                  }
                : undefined,
        });

        this._refreshDirtyUi();
        this._setStatus('');
        this._applyAssetViewMode();

        const inTextMode =
            (target.language !== 'markdown' || this._mdViewMode === 'edit') &&
            (target.language !== 'json' || this._jsonViewMode === 'code');
        if (this._settings.backendMode === 'nvim-rpc' && inTextMode) {
            void this._attachNvimToTarget();
        }
    }

    public isDirty(): boolean {
        if (!this._target) return false;
        const session = sessionStore.get(this._target.uuid);
        return Boolean(session?.dirty);
    }

    public async save(): Promise<boolean> {
        if (!this._target || this._target.readonly || this._isSaving) {
            return false;
        }
        const target = this._target;
        const content = this._engine.getContent();

        this._isSaving = true;
        sessionStore.markSelfSaving(target.uuid);
        this._setStatus('Saving...');

        try {
            await saveAssetContent(target, content);
            let mtimeMs = Date.now();
            try {
                mtimeMs = fs.statSync(target.filePath).mtimeMs;
            } catch (_) {}

            sessionStore.markSaved(target.uuid, content, mtimeMs);
            this._hideBanner();
            this._refreshDirtyUi();
            this._setStatus('Saved');
            this._callbacks.onDirtyChanged?.(false, target);
            this._callbacks.onSaved?.(target);
            return true;
        } catch (err: any) {
            const msg = err?.message || String(err);
            this._showBanner(`Save failed: ${msg}`, true);
            this._setStatus('Save failed');
            this._callbacks.onError?.(msg);
            return false;
        } finally {
            this._isSaving = false;
        }
    }

    public revert(): void {
        if (!this._target) return;
        sessionStore.delete(this._target.uuid);
        void this.loadTarget(this._target, true);
        this._callbacks.onDirtyChanged?.(false, this._target);
        this._setStatus('Reverted');
    }

    public async format(): Promise<void> {
        if (!this._target || this._target.readonly) return;
        const current = this._engine.getContent();
        let next = current;

        if (this._target.language === 'json') {
            try {
                const parsed = JSON.parse(current);
                const indent = this._settings.insertSpaces ? this._settings.tabSize : '\t';
                next = JSON.stringify(parsed, null, indent) + '\n';
            } catch (err: any) {
                this._setStatus(`JSON invalid: ${err?.message || err}`);
                return;
            }
        } else if (this._target.language === 'typescript' || this._target.language === 'javascript') {
            try {
                next = await requestTsFormat(
                    this._target.filePath,
                    current,
                    this._settings.tabSize,
                    this._settings.insertSpaces
                );
            } catch (_) {
                return;
            }
        }

        if (next !== current) {
            const cur = this._engine.getCursorState();
            this._engine.applyExternalContent(next, { line: cur.line, col: Math.max(0, cur.col - 1) });
            sessionStore.updateDraft(this._target.uuid, next);
            this._refreshDirtyUi();
            this._callbacks.onDirtyChanged?.(this.isDirty(), this._target);
            this._setStatus('Formatted');
        }
    }

    public undo(): void {
        this._engine.runUndo();
    }

    public redo(): void {
        this._engine.runRedo();
    }

    public handleCtrlY(): void {
        if (this._settings.backendMode === 'nvim-rpc' && this._engine.getCursorState().mode === 'NORMAL') {
            this._engine.scrollByLines(-3, false);
        } else {
            this._engine.runRedo();
        }
    }

    private async _refreshIntelBadge(): Promise<void> {
        const el = this._q('[data-intel-badge]');
        if (!el) return;
        try {
            const st = await requestLspStatus(this._target?.filePath);
            const parts: string[] = [];
            if (st.lspBackend !== 'none') parts.push(`LSP:${st.lspBackend === 'nvim-lsp' ? 'nvim' : st.lspBackend === 'mason-lsp' ? 'mason' : 'ts'}`);
            if (st.cmpBackend !== 'off') parts.push(st.cmpBackend === 'nvim-cmp' ? 'CMP:nvim' : 'CMP');
            if (st.treesitterBackend !== 'off') parts.push(st.treesitterBackend === 'nvim-treesitter' ? 'TSit:nvim' : 'TSit:lz');
            el.textContent = parts.join('·');
            el.setAttribute(
                'title',
                `LSP: ${st.lspBackend} (${st.lspServer}) | CMP: ${st.cmpBackend} | Tree-sitter: ${st.treesitterBackend}`
            );
        } catch {
            el.textContent = '';
        }
    }

    public refreshLayout(): void {
        this._engine.refreshLayout();
    }

    public handleNvimStateEvent(ev: {
        filePath: string;
        content?: string;
        cursor: { line: number; col: number };
        visualAnchor?: { line: number; col: number } | null;
        visualMode?: 'char' | 'line' | 'block' | null;
        mode: string;
        cmdline?: string;
        cmdlinePos?: number;
        searchPattern?: string;
        marks?: NvimMarkInfo[];
        statusMessage?: string;
        blocking?: boolean;
        saveRequested?: boolean;
    }): void {
        if (this._settings.backendMode !== 'nvim-rpc' || !this._target) return;
        if (ev.filePath && ev.filePath !== this._target.filePath) return;

        const mode = ev.mode || 'NORMAL';
        this._engine.applyExternalContent(ev.content, ev.cursor, {
            visualAnchor: ev.visualAnchor ?? null,
            visualMode: ev.visualMode ?? null,
            mode,
            marks: ev.marks,
            searchPattern: ev.searchPattern,
            blocking: ev.blocking,
        });

        if (typeof ev.content === 'string') {
            sessionStore.updateDraft(this._target.uuid, ev.content);
            this._refreshDirtyUi();
            this._notifyDirtyIfChanged();
        }

        this._renderModePill(mode);
        this._renderCmdline(ev.cmdline, ev.cmdlinePos);
        if (ev.statusMessage) {
            this._setStatus(ev.statusMessage);
        }

        if (ev.saveRequested) {
            void this.save();
        }
    }

    private async _attachNvimToTarget(): Promise<void> {
        if (!this._target) return;
        try {
            const status = await requestNvimStatus();
            if (!status?.available) {
                this._showBanner(status?.error || 'Neovim binary not found; falling back to IDE mode.', true);
                const next = await persistSettings({ backendMode: 'cm6' });
                this.applySettings(next);
                return;
            }
            const cur = this._engine.getCursorState();
            const res = await requestNvimOpen(
                this._target.filePath,
                this._engine.getContent(),
                cur.line,
                Math.max(0, cur.col - 1)
            );
            if (res) {
                this.handleNvimStateEvent(res);
                this._setStatus(`nvim ${status.version || 'connected'}`);
            }
        } catch (err: any) {
            this._showBanner(`Neovim RPC error: ${err?.message || err}`, true);
        }
    }

    private _handleNvimKeyInput(nvimKey: string): Promise<void> {
        if (!this._target) return Promise.resolve();
        const next = this._nvimKeyQueue.then(async () => {
            try {
                const snap = await requestNvimInput(nvimKey);
                if (snap) {
                    this.handleNvimStateEvent(snap);
                }
            } catch (err: any) {
                const msg = err?.message || String(err);
                this._setStatus(`nvim error: ${msg}`);
                this._showBanner(`Neovim RPC error: ${msg}`, true);
            }
        });
        this._nvimKeyQueue = next.catch(() => {});
        return next;
    }

    private async _handleNvimCursorClick(line: number, col: number): Promise<void> {
        if (!this._target) return;
        try {
            const snap = await requestNvimSetCursor(line, col);
            if (snap) {
                this.handleNvimStateEvent(snap);
            }
        } catch (_) {}
    }

    private _renderCmdline(cmdline?: string, cmdlinePos?: number): void {
        const bar = this._q('[data-nvim-cmdline]');
        if (!bar) return;
        if (cmdline && this._settings.backendMode === 'nvim-rpc') {
            const pos = typeof cmdlinePos === 'number' ? Math.max(0, Math.min(cmdline.length, cmdlinePos)) : cmdline.length;
            const before = cmdline.slice(0, pos);
            const at = cmdline.slice(pos, pos + 1);
            const after = cmdline.slice(pos + 1);
            bar.innerHTML = '';
            const preSpan = document.createElement('span');
            preSpan.textContent = before;
            bar.appendChild(preSpan);
            const curSpan = document.createElement('span');
            curSpan.className = 'pts-cmdline-cursor';
            if (at) {
                curSpan.style.width = 'auto';
                curSpan.style.color = '#181926';
                curSpan.style.padding = '0 1px';
                curSpan.textContent = at;
            }
            bar.appendChild(curSpan);
            if (after) {
                const postSpan = document.createElement('span');
                postSpan.textContent = after;
                bar.appendChild(postSpan);
            }
            bar.classList.add('visible');
        } else {
            bar.textContent = '';
            bar.classList.remove('visible');
        }
    }

    private _notifyDirtyIfChanged(): void {
        const dirty = this.isDirty();
        if (dirty !== this._lastNotifiedDirty) {
            this._lastNotifiedDirty = dirty;
            this._callbacks.onDirtyChanged?.(dirty, this._target);
        }
    }

    private _bindUiEvents(): void {
        this._rootEl.querySelectorAll('[data-md-view-btn]').forEach((el) => {
            el.addEventListener('click', () => {
                const mode = el.getAttribute('data-md-view-btn') as 'edit' | 'preview';
                if (!mode || this._target?.language !== 'markdown') return;
                this._mdViewMode = mode;
                this._applyAssetViewMode();
                if (mode === 'edit') {
                    if (this._settings.backendMode === 'nvim-rpc') {
                        void this._attachNvimToTarget();
                    }
                    setTimeout(() => this._engine.focus(), 0);
                }
            });
        });

        this._rootEl.querySelectorAll('[data-json-view-btn]').forEach((el) => {
            el.addEventListener('click', () => {
                const mode = el.getAttribute('data-json-view-btn') as 'code' | 'box';
                if (!mode || this._target?.language !== 'json') return;
                this._jsonViewMode = mode;
                this._applyAssetViewMode();
                if (mode === 'code') {
                    if (this._settings.backendMode === 'nvim-rpc') {
                        void this._attachNvimToTarget();
                    }
                    setTimeout(() => this._engine.focus(), 0);
                }
            });
        });

        this._rootEl.querySelectorAll('[data-mode-btn]').forEach((el) => {
            el.addEventListener('click', async () => {
                const mode = el.getAttribute('data-mode-btn') as EditorBackendMode;
                if (!mode) return;
                const updated = await persistSettings({ backendMode: mode }).catch(() => ({
                    ...this._settings,
                    backendMode: mode,
                }));
                this.applySettings(updated);
                setTimeout(() => this._engine.focus(), 0);
            });
        });

        this._q('[data-action="search"]')?.addEventListener('click', () => {
            this._engine.openSearch();
        });
        this._q('[data-action="format"]')?.addEventListener('click', () => {
            void this.format();
            setTimeout(() => this._engine.focus(), 0);
        });
        this._q('[data-action="save"]')?.addEventListener('click', () => {
            void this.save();
            setTimeout(() => this._engine.focus(), 0);
        });
        this._q('[data-action="revert"]')?.addEventListener('click', () => {
            this.revert();
            setTimeout(() => this._engine.focus(), 0);
        });
        this._q('[data-action="external"]')?.addEventListener('click', () => {
            if (this._target) void openAssetExternal(this._target);
        });
        this._q('[data-action="settings"]')?.addEventListener('click', () => {
            void openSettingsPanel();
        });
        this._q('[data-action="toggle-theme"]')?.addEventListener('click', async () => {
            const themeCycle: IdeThemeId[] = ['catppuccin-macchiato', 'cocos-dark', 'cocos'];
            const idx = themeCycle.indexOf(this._settings.theme);
            const nextTheme: IdeThemeId = themeCycle[(idx + 1) % themeCycle.length];
            const updated = await persistSettings({ theme: nextTheme }).catch(() => ({
                ...this._settings,
                theme: nextTheme,
            }));
            this.applySettings(updated);
        });

        this._q('[data-banner-reset]')?.addEventListener('click', async () => {
            try {
                const reset = await requestResetSettings();
                this._hideBanner();
                this.applySettings(reset);
                this._setStatus('Settings reset to defaults');
            } catch (_) {}
        });
        this._q('[data-banner-reload]')?.addEventListener('click', () => {
            if (this._target) {
                void this.loadTarget(this._target, true);
            }
        });
        this._q('[data-banner-dismiss]')?.addEventListener('click', () => {
            this._hideBanner();
        });
    }

    private _bindResizeBar(): void {
        const bar = this._q<HTMLElement>('[data-resize-bar]');
        const host = this._q<HTMLElement>('[data-editor-host]');
        const mdEl = this._q<HTMLElement>('[data-md-preview]');
        const jsonEl = this._q<HTMLElement>('[data-json-editor]');
        if (!bar || !host) return;

        const onMouseDown = (ev: MouseEvent) => {
            ev.preventDefault();
            const isPreview = Boolean(mdEl && mdEl.classList.contains('visible'));
            const isJsonBox = Boolean(jsonEl && jsonEl.classList.contains('visible'));
            const activePane = isPreview ? mdEl! : isJsonBox ? jsonEl! : host;
            const startY = ev.clientY;
            const startHeight = activePane.getBoundingClientRect().height || this._settings.minHeight;

            const onMove = (moveEv: MouseEvent) => {
                const nextH = Math.max(220, Math.min(1200, Math.round(startHeight + (moveEv.clientY - startY))));
                host.style.minHeight = `${nextH}px`;
                host.style.height = `${nextH}px`;
                if (mdEl) {
                    mdEl.style.minHeight = `${nextH}px`;
                    mdEl.style.height = `${nextH}px`;
                }
                if (jsonEl) {
                    jsonEl.style.minHeight = `${nextH}px`;
                    jsonEl.style.height = `${nextH}px`;
                }
                if (!isPreview && !isJsonBox) {
                    this._engine.refreshLayout();
                }
            };

            const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                const finalH = Math.round(activePane.getBoundingClientRect().height || this._settings.minHeight);
                void persistSettings({ minHeight: finalH }).catch(() => {});
            };

            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        };

        bar.addEventListener('mousedown', onMouseDown);
        this._resizeCleanup = () => bar.removeEventListener('mousedown', onMouseDown);
    }

    private _applyAssetViewMode(): void {
        const isMd = this._target?.language === 'markdown';
        const isJson = this._target?.language === 'json';

        const mdSeg = this._q<HTMLElement>('[data-md-view-seg]');
        const jsonSeg = this._q<HTMLElement>('[data-json-view-seg]');
        const editorHost = this._q<HTMLElement>('[data-editor-host]');
        const mdPreview = this._q<HTMLElement>('[data-md-preview]');
        const jsonEditor = this._q<HTMLElement>('[data-json-editor]');
        const editorModeSeg = this._q<HTMLElement>('[data-editor-mode-seg]');
        const searchBtn = this._q<HTMLElement>('[data-action="search"]');
        const fmtBtn = this._q<HTMLElement>('[data-action="format"]');
        const cmdline = this._q<HTMLElement>('[data-nvim-cmdline]');

        mdSeg?.classList.toggle('visible', isMd);
        jsonSeg?.classList.toggle('visible', isJson);

        const showPreview = isMd && this._mdViewMode === 'preview';
        const showJsonBox = isJson && this._jsonViewMode === 'box';
        const hideCodeHost = showPreview || showJsonBox;

        this._rootEl.querySelectorAll('[data-md-view-btn]').forEach((el) => {
            el.classList.toggle('active', el.getAttribute('data-md-view-btn') === (showPreview ? 'preview' : 'edit'));
        });
        this._rootEl.querySelectorAll('[data-json-view-btn]').forEach((el) => {
            el.classList.toggle('active', el.getAttribute('data-json-view-btn') === (showJsonBox ? 'box' : 'code'));
        });

        if (editorHost) editorHost.style.display = hideCodeHost ? 'none' : 'flex';
        if (mdPreview) mdPreview.classList.toggle('visible', showPreview);
        if (jsonEditor) jsonEditor.classList.toggle('visible', showJsonBox);
        if (editorModeSeg) editorModeSeg.style.display = hideCodeHost ? 'none' : 'inline-flex';
        if (searchBtn) searchBtn.style.display = hideCodeHost ? 'none' : 'inline-block';
        if (fmtBtn) fmtBtn.style.display = hideCodeHost ? 'none' : 'inline-block';
        if (hideCodeHost && cmdline) cmdline.classList.remove('visible');

        if (showPreview && this._mdPreview && this._target) {
            void this._mdPreview.render(this._engine.getContent(), this._target.filePath);
            this._renderModePill('PREVIEW');
        } else if (showJsonBox && this._jsonEditor && this._target) {
            void this._jsonEditor.load(this._engine.getContent(), this._target.filePath, this._target.readonly);
            this._renderModePill('JSON');
        } else {
            this._renderModePill(this._engine.getCursorState().mode);
            this._engine.refreshLayout();
        }
    }

    private _applyThemeCssVars(): void {
        const p = getThemePalette(this._settings.theme);
        const root = this._q<HTMLElement>('[data-ide-root]') || this._rootEl;
        root.setAttribute('data-theme', this._settings.theme);
        root.style.setProperty('--pts-bg', p.bg);
        root.style.setProperty('--pts-bg-surface', p.bgSurface);
        root.style.setProperty('--pts-bg-crust', p.bgCrust);
        root.style.setProperty('--pts-border', p.border);
        root.style.setProperty('--pts-text', p.text);
        root.style.setProperty('--pts-muted', p.muted);
        root.style.setProperty('--pts-accent', p.accent);
    }

    private _applyHeightSetting(): void {
        const host = this._q<HTMLElement>('[data-editor-host]');
        if (host) {
            host.style.minHeight = `${this._settings.minHeight}px`;
        }
        const mdEl = this._q<HTMLElement>('[data-md-preview]');
        if (mdEl) {
            mdEl.style.minHeight = `${this._settings.minHeight}px`;
        }
        const jsonEl = this._q<HTMLElement>('[data-json-editor]');
        if (jsonEl) {
            jsonEl.style.minHeight = `${this._settings.minHeight}px`;
        }
    }

    private _renderToolbarState(): void {
        this._rootEl.querySelectorAll('[data-mode-btn]').forEach((el) => {
            const mode = el.getAttribute('data-mode-btn');
            el.classList.toggle('active', mode === this._settings.backendMode);
        });
        const indentEl = this._q('[data-indent-info]');
        if (indentEl) {
            indentEl.textContent = this._settings.insertSpaces ? `${this._settings.tabSize}sp` : `tab:${this._settings.tabSize}`;
        }
        const themeBtn = this._q('[data-action="toggle-theme"]');
        if (themeBtn) {
            themeBtn.textContent =
                this._settings.theme === 'cocos'
                    ? 'Cocos'
                    : this._settings.theme === 'cocos-dark'
                        ? 'CocosDark'
                        : 'Macchiato';
        }
    }

    private _renderTargetHeader(): void {
        if (!this._target) return;
        const langEl = this._q('[data-lang-badge]');
        const nameEl = this._q('[data-filename]');
        const roEl = this._q('[data-ro-badge]');
        if (langEl) langEl.textContent = this._target.language.toUpperCase();
        if (nameEl) {
            nameEl.textContent = this._target.name;
            nameEl.setAttribute('title', this._target.filePath);
        }
        if (roEl) roEl.classList.toggle('visible', this._target.readonly);
        this._refreshDirtyUi();
    }

    private _refreshDirtyUi(): void {
        const dirty = this.isDirty();
        const ro = Boolean(this._target?.readonly);
        this._q('[data-dirty-dot]')?.classList.toggle('visible', dirty);
        const saveBtn = this._q<HTMLButtonElement>('[data-action="save"]');
        if (saveBtn) {
            saveBtn.disabled = ro || !dirty;
            saveBtn.classList.toggle('dirty', dirty && !ro);
        }
        const revertBtn = this._q<HTMLButtonElement>('[data-action="revert"]');
        if (revertBtn) {
            revertBtn.disabled = ro || !dirty;
        }
    }

    private _renderCursorStatus(cursor: EditorCursorState): void {
        const posEl = this._q('[data-cursor-pos]');
        if (posEl) {
            const multi = cursor.selectionCount > 1 ? ` (${cursor.selectionCount})` : '';
            posEl.textContent = `Ln ${cursor.line}, Col ${cursor.col}${multi}`;
        }
        this._renderModePill(cursor.mode);
    }

    private _renderModePill(mode: string): void {
        const pill = this._q('[data-mode-pill]');
        if (!pill) return;
        const label = mode || 'IDE';
        pill.textContent = label;
        pill.setAttribute('data-mode', label);
    }

    private _renderDiagnosticSummary(): void {
        const el = this._q('[data-diag-summary]');
        if (!el) return;
        const errors = this._lastDiagnostics.filter((d) => d.severity === 'error').length;
        const warns = this._lastDiagnostics.filter((d) => d.severity === 'warning').length;
        if (errors === 0 && warns === 0) {
            el.innerHTML = '';
            return;
        }
        const parts: string[] = [];
        if (errors > 0) parts.push(`<span class="pts-diag-err">✖ ${errors}</span>`);
        if (warns > 0) parts.push(`<span class="pts-diag-warn">⚠ ${warns}</span>`);
        el.innerHTML = parts.join(' ');
    }

    public showFatalError(message: string): void {
        this._showBanner(message, true);
        this._setStatus('Error');
    }

    private _setStatus(msg: string): void {
        this._statusMessage = msg;
        const el = this._q('[data-status-msg]');
        if (el) el.textContent = msg;
    }

    private _showBanner(text: string, isError: boolean): void {
        const banner = this._q('[data-banner]');
        const textEl = this._q('[data-banner-text]');
        const resetBtn = this._q<HTMLElement>('[data-banner-reset]');
        const reloadBtn = this._q<HTMLElement>('[data-banner-reload]');
        if (!banner || !textEl) return;
        textEl.textContent = text;
        if (resetBtn) resetBtn.style.display = isError ? 'inline-block' : 'none';
        if (reloadBtn) reloadBtn.style.display = isError ? 'none' : 'inline-block';
        banner.classList.toggle('error', isError);
        banner.classList.add('visible');
    }

    private _hideBanner(): void {
        this._q('[data-banner]')?.classList.remove('visible');
    }

    private _q<T extends Element = HTMLElement>(selector: string): T | null {
        return this._rootEl.querySelector(selector) as T | null;
    }
}
