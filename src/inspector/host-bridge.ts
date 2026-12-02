import * as fs from 'fs';
import {
    AssetTargetInfo,
    CodeCompletionItem,
    CodeDiagnostic,
    CodeIntelStatus,
    EditorSettings,
    HoverInfoResult,
    JsonBindingPayload,
    JsonFileFormBinding,
    JsonFormSchema,
    NvimConfigSyncResult,
    NvimStatusInfo,
    TreeSitterHighlightsResult,
} from '../core/types';

declare const Editor: any;

export function isRenderer2x(): boolean {
    if (typeof Editor === 'undefined') return false;
    return Boolean(Editor.Ipc && Editor.assetdb && !Editor.Message);
}

export async function requestMain<T = any>(action: string, payload?: any): Promise<T> {
    if (typeof Editor === 'undefined') {
        throw new Error('Editor API unavailable');
    }
    if (!isRenderer2x() && Editor.Message?.request) {
        return Editor.Message.request('pts-code-inspector', action, payload);
    }
    return new Promise<T>((resolve, reject) => {
        const channel = `pts-code-inspector:${action}`;
        const cb = (err: any, result: T) => {
            if (err) reject(new Error(typeof err === 'string' ? err : err?.message || String(err)));
            else resolve(result);
        };
        if (payload === undefined) {
            Editor.Ipc.sendToMain(channel, cb);
        } else {
            Editor.Ipc.sendToMain(channel, payload, cb);
        }
    });
}

export async function saveAssetContent(target: AssetTargetInfo, content: string): Promise<void> {
    if (target.readonly) {
        throw new Error('Asset is read-only');
    }
    if (typeof Editor === 'undefined') {
        fs.writeFileSync(target.filePath, content, 'utf-8');
        return;
    }
    if (!isRenderer2x() && Editor.Message?.request) {
        await Editor.Message.request('asset-db', 'save-asset', target.uuid, content);
        return;
    }
    if (Editor.assetdb?.saveExists) {
        await new Promise<void>((resolve, reject) => {
            Editor.assetdb.saveExists(target.url, content, (err: any) => {
                if (err) reject(err);
                else resolve();
            });
        });
        return;
    }
    fs.writeFileSync(target.filePath, content, 'utf-8');
}

export async function openAssetExternal(target: AssetTargetInfo): Promise<void> {
    if (typeof Editor !== 'undefined' && !isRenderer2x() && Editor.Message?.request) {
        await Editor.Message.request('asset-db', 'open-asset', target.uuid);
        return;
    }
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { shell } = require('electron');
        if (typeof shell.openPath === 'function') {
            await shell.openPath(target.filePath);
        } else if (typeof shell.openItem === 'function') {
            shell.openItem(target.filePath);
        }
    } catch (_) {}
}

export async function openSettingsPanel(): Promise<void> {
    if (typeof Editor === 'undefined') return;
    if (!isRenderer2x() && Editor.Message?.send) {
        Editor.Message.send('pts-code-inspector', 'open-settings');
    } else if (Editor.Ipc?.sendToMain) {
        Editor.Ipc.sendToMain('pts-code-inspector:open-settings');
    }
}

export function fetchSettings(): Promise<EditorSettings> {
    return requestMain<EditorSettings>('get-settings');
}

export function persistSettings(partial: Partial<EditorSettings>): Promise<EditorSettings> {
    return requestMain<EditorSettings>('save-settings', partial);
}

export function requestResetSettings(): Promise<EditorSettings> {
    return requestMain<EditorSettings>('reset-settings');
}

export function requestSyncNvimConfig(configDir?: string): Promise<NvimConfigSyncResult> {
    return requestMain<NvimConfigSyncResult>('sync-nvim-config', configDir ? { configDir } : undefined);
}

export function requestRestartNvim(): Promise<NvimStatusInfo> {
    return requestMain<NvimStatusInfo>('restart-nvim');
}

export function requestOpenNvimConfigDir(): Promise<boolean> {
    return requestMain<boolean>('open-nvim-config-dir');
}

export function requestOpenSettingsFile(): Promise<boolean> {
    return requestMain<boolean>('open-settings-file');
}

export function requestTsDiagnostics(filePath: string, content: string): Promise<CodeDiagnostic[]> {
    return requestMain<CodeDiagnostic[]>('ts-diagnostics', { filePath, content });
}

export function requestTsCompletions(filePath: string, content: string, offset: number): Promise<CodeCompletionItem[]> {
    return requestMain<CodeCompletionItem[]>('ts-completions', { filePath, content, offset });
}

export function requestTsHover(filePath: string, content: string, offset: number): Promise<HoverInfoResult | null> {
    return requestMain<HoverInfoResult | null>('ts-hover', { filePath, content, offset });
}

export function requestTsFormat(
    filePath: string,
    content: string,
    tabSize: number,
    insertSpaces: boolean
): Promise<string> {
    return requestMain<string>('ts-format', { filePath, content, tabSize, insertSpaces });
}

export function reportEditorFocus(focused: boolean): void {
    if (!isRenderer2x()) return;
    try {
        Editor.Ipc?.sendToMain?.('pts-code-inspector:editor-focus', focused);
    } catch (_) {}
}

export function reportDiagLog(
    stage: string,
    message: string,
    level: 'log' | 'warn' | 'error' = 'error'
): void {
    if (typeof console !== 'undefined') {
        const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
        fn?.(`[pts-code-inspector][${stage}] ${message}`);
    }
    if (!isRenderer2x()) return;
    try {
        Editor.Ipc?.sendToMain?.('pts-code-inspector:diag-log', { level, stage, message });
    } catch (_) {}
}

export function requestNvimStatus(): Promise<NvimStatusInfo> {
    return requestMain<NvimStatusInfo>('nvim-status');
}

export function requestNvimOpen(filePath: string, content: string, line?: number, col?: number): Promise<any> {
    return requestMain('nvim-open', { filePath, content, line, col });
}

export function requestNvimSync(filePath: string, content: string): Promise<any> {
    return requestMain('nvim-sync', { filePath, content });
}

export function requestNvimInput(keys: string): Promise<any> {
    return requestMain('nvim-input', { keys });
}

export function requestNvimSetCursor(line: number, col: number): Promise<any> {
    return requestMain('nvim-cursor', { line, col });
}

export function requestLspStatus(filePath?: string): Promise<CodeIntelStatus> {
    return requestMain<CodeIntelStatus>('lsp-status', filePath ? { filePath } : undefined);
}

export function requestPathCompletions(filePath: string, prefix: string): Promise<CodeCompletionItem[]> {
    return requestMain<CodeCompletionItem[]>('path-completions', { filePath, prefix });
}

export function requestTreeSitterHighlights(
    startLine: number,
    endLine: number,
    langHint?: string
): Promise<TreeSitterHighlightsResult | null> {
    return requestMain<TreeSitterHighlightsResult | null>('ts-treesitter', { startLine, endLine, langHint });
}

export function requestJsonSchemas(): Promise<JsonFormSchema[]> {
    return requestMain<JsonFormSchema[]>('json-list-schemas');
}

export function requestJsonBinding(filePath: string): Promise<JsonBindingPayload> {
    return requestMain<JsonBindingPayload>('json-get-binding', { filePath });
}

export function requestSaveJsonBinding(
    filePath: string,
    binding: JsonFileFormBinding | null
): Promise<JsonBindingPayload> {
    return requestMain<JsonBindingPayload>('json-save-binding', { filePath, binding });
}

export function requestNvimCommand(command: string): Promise<any> {
    return requestMain('nvim-command', { command });
}
