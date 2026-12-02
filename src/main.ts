import * as fs from 'fs';
import * as path from 'path';
import {
    DEFAULT_SETTINGS,
    getSettingsFilePath,
    hasSavedSettingsFile,
    loadSettingsFromDisk,
    saveSettingsToDisk,
} from './core/settings';
import { EditorSettings, NvimConfigSyncResult } from './core/types';
import { attachKeyboardGuard2x, setInspectorEditorFocus2x } from './main/keyboard-guard-2x';
import { detectNvimConfigDir, syncSettingsFromNvimConfig } from './main/nvim-config-sync';
import { NvimBufferUpdateEvent, NvimRpcBridge } from './main/nvim-rpc';
import { LspServiceManager } from './main/lsp-service';
import { JsonSchemaService } from './main/json-schema-service';
import { TsLanguageServiceManager } from './main/ts-service';

declare const Editor: any;

const INSPECTOR_KEYS_2X = ['typescript', 'javascript', 'json', 'text', 'markdown', 'effect'] as const;

const tsService = new TsLanguageServiceManager();
const nvimBridge = new NvimRpcBridge();
const lspService = new LspServiceManager(tsService);
const jsonSchemaService = new JsonSchemaService();

let _saved2xInspectors: Record<string, string | undefined> | null = null;
let _detachKeyboardGuard: (() => void) | null = null;
let _nvimListenerBound = false;

function isCocos2x(): boolean {
    if (typeof Editor === 'undefined') return false;
    return Boolean(Editor.Ipc && Editor.inspectors && !Editor.Message);
}

function getProjectRoot(): string {
    try {
        if (typeof Editor !== 'undefined') {
            if (Editor.Project?.path) return Editor.Project.path;
            if (Editor.projectPath) return Editor.projectPath;
        }
    } catch (_) {}
    return path.resolve(__dirname, '..', '..', '..', '..');
}

function broadcastToRenderer(channel: string, payload: any): void {
    try {
        if (typeof Editor === 'undefined') return;
        if (Editor.Message?.broadcast) {
            Editor.Message.broadcast(`pts-code-inspector:${channel}`, payload);
        } else if (Editor.Ipc?.sendToWins) {
            Editor.Ipc.sendToWins(`pts-code-inspector:${channel}`, payload);
        }
    } catch (_) {}
}

function bindNvimEvents(): void {
    if (_nvimListenerBound) return;
    _nvimListenerBound = true;

    nvimBridge.on('state', (ev: NvimBufferUpdateEvent) => {
        broadcastToRenderer('nvim-state', ev);
    });
    nvimBridge.on('exit', (code: number) => {
        broadcastToRenderer('nvim-exit', { code });
    });
}

function registerInspectors2x(): void {
    if (typeof Editor === 'undefined' || !Editor.inspectors) return;
    _saved2xInspectors = {};
    for (const key of INSPECTOR_KEYS_2X) {
        _saved2xInspectors[key] = Editor.inspectors[key];
        Editor.inspectors[key] = 'packages://pts-code-inspector/dist/inspector/adapter-2x.js';
    }
}

function restoreInspectors2x(): void {
    if (typeof Editor === 'undefined' || !Editor.inspectors || !_saved2xInspectors) return;
    for (const key of INSPECTOR_KEYS_2X) {
        if (_saved2xInspectors[key]) {
            Editor.inspectors[key] = _saved2xInspectors[key];
        } else {
            delete Editor.inspectors[key];
        }
    }
    _saved2xInspectors = null;
}

function ensureInitialSettings(): EditorSettings {
    const projectRoot = getProjectRoot();
    if (!hasSavedSettingsFile(projectRoot)) {
        const synced = syncSettingsFromNvimConfig(DEFAULT_SETTINGS);
        const initial = synced.found ? synced.settings : DEFAULT_SETTINGS;
        return saveSettingsToDisk(initial, projectRoot);
    }
    return loadSettingsFromDisk(projectRoot);
}

export function load(): void {
    bindNvimEvents();
    ensureInitialSettings();
    if (isCocos2x()) {
        registerInspectors2x();
        _detachKeyboardGuard = attachKeyboardGuard2x();
    }
    console.log(`[pts-code-inspector] Loaded (${isCocos2x() ? 'Cocos 2.4.x' : 'Cocos 3.x'}).`);
}

export function unload(): void {
    restoreInspectors2x();
    _detachKeyboardGuard?.();
    _detachKeyboardGuard = null;
    nvimBridge.stop();
    lspService.disposeAll();
    tsService.disposeAll();
    console.log('[pts-code-inspector] Unloaded.');
}

export function openSettings(): void {
    if (typeof Editor === 'undefined' || !Editor.Panel) return;
    if (isCocos2x() || (Editor.Package && typeof Editor.Package.panelInfo === 'function')) {
        const candidates = ['pts-code-inspector', 'pts-code-inspector.default'];
        for (const id of candidates) {
            const info = Editor.Package?.panelInfo?.(id);
            if (info && info.main) {
                Editor.Panel.open(id);
                return;
            }
        }
        Editor.Panel.open('pts-code-inspector');
        return;
    }
    Editor.Panel.open('pts-code-inspector');
}

export function getSettings(): EditorSettings {
    return ensureInitialSettings();
}

export function saveSettings(partial: Partial<EditorSettings>): EditorSettings {
    const current = ensureInitialSettings();
    const saved = saveSettingsToDisk({ ...current, ...(partial || {}) }, getProjectRoot());
    void nvimBridge.applyRuntimeSettings(saved);
    broadcastToRenderer('settings-changed', saved);
    return saved;
}

export function resetSettings(): EditorSettings {
    nvimBridge.stop();
    const reset = saveSettingsToDisk({ ...DEFAULT_SETTINGS, syncedKeymaps: [] }, getProjectRoot());
    broadcastToRenderer('settings-changed', reset);
    console.log('[pts-code-inspector] Reset settings to defaults.');
    return reset;
}

export function syncNvimConfig(payload?: { configDir?: string }): NvimConfigSyncResult {
    const current = ensureInitialSettings();
    const res = syncSettingsFromNvimConfig(current, payload?.configDir);
    if (res.found) {
        const saved = saveSettingsToDisk(res.settings, getProjectRoot());
        res.settings = saved;
        void nvimBridge.applyRuntimeSettings(saved);
        broadcastToRenderer('settings-changed', saved);
    }
    return res;
}

export async function restartNvim() {
    const settings = getSettings();
    return nvimBridge.restart(settings, getProjectRoot());
}

export async function openNvimConfigDir(): Promise<boolean> {
    const settings = getSettings();
    const dir = detectNvimConfigDir(settings.nvimConfigDir) || settings.nvimConfigDir;
    if (!dir || !fs.existsSync(dir)) return false;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { shell } = require('electron');
        if (typeof shell.openPath === 'function') await shell.openPath(dir);
        else if (typeof shell.openItem === 'function') shell.openItem(dir);
        return true;
    } catch (_) {
        return false;
    }
}

export async function openSettingsFile(): Promise<boolean> {
    const file = getSettingsFilePath(getProjectRoot());
    ensureInitialSettings();
    if (!fs.existsSync(file)) return false;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { shell } = require('electron');
        if (typeof shell.openPath === 'function') await shell.openPath(file);
        else if (typeof shell.openItem === 'function') shell.openItem(file);
        return true;
    } catch (_) {
        return false;
    }
}

export function tsDiagnostics(payload: { filePath: string; content: string }) {
    if (!payload?.filePath) return [];
    return lspService.getDiagnostics(getProjectRoot(), payload.filePath, payload.content ?? '', getSettings(), nvimBridge);
}

export function tsCompletions(payload: { filePath: string; content: string; offset: number }) {
    if (!payload?.filePath) return [];
    return lspService.getCompletions(
        getProjectRoot(),
        payload.filePath,
        payload.content ?? '',
        payload.offset || 0,
        getSettings(),
        nvimBridge
    );
}

export function tsHover(payload: { filePath: string; content: string; offset: number }) {
    if (!payload?.filePath) return null;
    return lspService.getHover(
        getProjectRoot(),
        payload.filePath,
        payload.content ?? '',
        payload.offset || 0,
        getSettings(),
        nvimBridge
    );
}

export function lspStatus(payload?: { filePath?: string }) {
    return lspService.getStatus(getSettings(), payload?.filePath, nvimBridge);
}

export function pathCompletions(payload: { filePath: string; prefix: string }) {
    if (!payload?.filePath) return [];
    return lspService.listRelativePaths(payload.filePath, payload.prefix ?? '');
}

export function nvimTreeSitterHighlights(payload: { startLine?: number; endLine?: number; langHint?: string }) {
    const settings = getSettings();
    if (!settings.enableTreeSitter || settings.backendMode !== 'nvim-rpc') {
        return {
            active: false,
            backend: 'lezer-fallback' as const,
            lang: payload?.langHint || '',
            tokens: [],
        };
    }
    return nvimBridge.queryTreeSitterHighlights(
        Number(payload?.startLine || 1),
        Number(payload?.endLine || 200),
        payload?.langHint
    );
}

export function jsonListSchemas() {
    return jsonSchemaService.listSchemas(getProjectRoot());
}

export function jsonGetBinding(payload: { filePath: string }) {
    if (!payload?.filePath) return { binding: null, schema: null };
    return jsonSchemaService.getBindingAndSchema(getProjectRoot(), payload.filePath);
}

export function jsonSaveBinding(payload: { filePath: string; binding: any }) {
    if (!payload?.filePath) return { binding: null, schema: null };
    return jsonSchemaService.saveBinding(getProjectRoot(), payload.filePath, payload.binding ?? null);
}

export function tsFormat(payload: {
    filePath: string;
    content: string;
    tabSize?: number;
    insertSpaces?: boolean;
}): string {
    if (!payload?.filePath) return payload?.content ?? '';
    return tsService.formatDocument(
        getProjectRoot(),
        payload.filePath,
        payload.content ?? '',
        payload.tabSize || 4,
        payload.insertSpaces !== false
    );
}

export function setEditorFocus(focused: boolean): void {
    if (isCocos2x()) {
        setInspectorEditorFocus2x(focused);
    }
}

export function nvimStatus() {
    const settings = getSettings();
    return nvimBridge.getStatus(settings.nvimPath);
}

export async function nvimOpen(payload: { filePath: string; content: string; line?: number; col?: number }) {
    const settings = getSettings();
    return nvimBridge.openFile(payload.filePath, payload.content, {
        nvimPath: settings.nvimPath,
        cwd: getProjectRoot(),
        stripXdg: settings.nvimStripXdg,
        cursorLine: payload.line,
        cursorCol: payload.col,
        settings,
    });
}

export async function nvimSync(payload: { filePath: string; content: string }) {
    await nvimBridge.syncContent(payload.filePath, payload.content);
    return true;
}

export async function nvimInput(payload: { keys: string }) {
    return nvimBridge.sendInput(payload.keys);
}

export async function nvimSetCursor(payload: { line: number; col: number }) {
    return nvimBridge.setCursor(payload.line, payload.col);
}

export async function nvimCommand(payload: { command: string }) {
    return nvimBridge.runCommand(payload.command);
}

export function nvimClose(): boolean {
    nvimBridge.stop();
    return true;
}

export const methods = {
    openSettings,
    getSettings,
    saveSettings,
    resetSettings,
    syncNvimConfig,
    restartNvim,
    openNvimConfigDir,
    openSettingsFile,
    lspStatus,
    pathCompletions,
    nvimTreeSitterHighlights,
    jsonListSchemas,
    jsonGetBinding,
    jsonSaveBinding,
    tsDiagnostics,
    tsCompletions,
    tsHover,
    tsFormat,
    setEditorFocus,
    nvimStatus,
    nvimOpen,
    nvimSync,
    nvimInput,
    nvimSetCursor,
    nvimCommand,
    nvimClose,
};

function wrapIpc2x<TArgs extends any[], TResult>(fn: (...args: TArgs) => TResult | Promise<TResult>) {
    return (event: any, ...args: any[]) => {
        Promise.resolve()
            .then(() => fn(...(args as TArgs)))
            .then((res) => {
                if (event?.reply) event.reply(null, res);
            })
            .catch((err) => {
                if (event?.reply) event.reply(err?.message || String(err));
            });
    };
}

export const messages: Record<string, any> = {
    'open-settings': () => openSettings(),
    'get-settings': wrapIpc2x(getSettings),
    'save-settings': wrapIpc2x(saveSettings),
    'reset-settings': wrapIpc2x(resetSettings),
    'sync-nvim-config': wrapIpc2x(syncNvimConfig),
    'restart-nvim': wrapIpc2x(restartNvim),
    'open-nvim-config-dir': wrapIpc2x(openNvimConfigDir),
    'open-settings-file': wrapIpc2x(openSettingsFile),
    'lsp-status': wrapIpc2x(lspStatus),
    'path-completions': wrapIpc2x(pathCompletions),
    'ts-treesitter': wrapIpc2x(nvimTreeSitterHighlights),
    'json-list-schemas': wrapIpc2x(jsonListSchemas),
    'json-get-binding': wrapIpc2x(jsonGetBinding),
    'json-save-binding': wrapIpc2x(jsonSaveBinding),
    'ts-diagnostics': wrapIpc2x(tsDiagnostics),
    'ts-completions': wrapIpc2x(tsCompletions),
    'ts-hover': wrapIpc2x(tsHover),
    'ts-format': wrapIpc2x(tsFormat),
    'editor-focus': (event: any, focused: boolean) => {
        setEditorFocus(focused);
        if (event?.reply) event.reply(null, true);
    },
    'diag-log': (_event: any, payload: { level?: string; stage?: string; message?: string }) => {
        const level = payload?.level === 'error' ? 'error' : payload?.level === 'warn' ? 'warn' : 'log';
        const prefix = `[pts-code-inspector][renderer][${payload?.stage || 'unknown'}]`;
        if (level === 'error') console.error(prefix, payload?.message || '');
        else if (level === 'warn') console.warn(prefix, payload?.message || '');
        else console.log(prefix, payload?.message || '');
    },
    'nvim-status': wrapIpc2x(nvimStatus),
    'nvim-open': wrapIpc2x(nvimOpen),
    'nvim-sync': wrapIpc2x(nvimSync),
    'nvim-input': wrapIpc2x(nvimInput),
    'nvim-cursor': wrapIpc2x(nvimSetCursor),
    'nvim-command': wrapIpc2x(nvimCommand),
    'nvim-close': wrapIpc2x(nvimClose),
};

// Re-export for explicit CommonJS compatibility on both 2.4.x and 3.x
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        load,
        unload,
        methods,
        messages,
        openSettings,
        getSettings,
        saveSettings,
        resetSettings,
        syncNvimConfig,
        restartNvim,
        openNvimConfigDir,
        openSettingsFile,
        lspStatus,
        pathCompletions,
        nvimTreeSitterHighlights,
        jsonListSchemas,
        jsonGetBinding,
        jsonSaveBinding,
        tsDiagnostics,
        tsCompletions,
        tsHover,
        tsFormat,
        setEditorFocus,
        nvimStatus,
        nvimOpen,
        nvimSync,
        nvimInput,
        nvimSetCursor,
        nvimCommand,
        nvimClose,
    };
}
