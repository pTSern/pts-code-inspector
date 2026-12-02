import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CodeLanguage, EditorSettings, SyncedKeymapRule } from './types';

export function getDefaultNvimConfigDir(): string {
    if (process.platform === 'win32') {
        const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        return path.join(localApp, 'nvim');
    }
    return path.join(os.homedir(), '.config', 'nvim');
}

export const DEFAULT_SETTINGS: EditorSettings = {
    theme: 'catppuccin-macchiato',
    backendMode: 'cm6',
    fontFamily: "'Hack Nerd Font', 'Hack', 'JetBrains Mono', 'Fira Code', Consolas, monospace",
    fontSize: 13,
    tabSize: 4,
    insertSpaces: true,
    lineNumbers: 'relative',
    wordWrap: false,
    minHeight: 380,
    enableTsIntelliSense: true,
    enableLsp: true,
    enableCmp: true,
    enableTreeSitter: true,
    masonBinDir: '',
    nvimPath: 'nvim',
    nvimStripXdg: true,
    nvimConfigDir: getDefaultNvimConfigDir(),
    loadUserInitLua: false,
    scrolloff: 10,
    ignoreCase: true,
    smartCase: true,
    hlSearch: true,
    incSearch: true,
    showMarksGutter: true,
    clipboardUnnamedPlus: true,
    cursorLineColor: '#353940',
    leaderKey: ' ',
    syncedKeymaps: [],
};

function sanitizeKeymaps(raw: unknown): SyncedKeymapRule[] {
    if (!Array.isArray(raw)) return [];
    const out: SyncedKeymapRule[] = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const mode = String((item as any).mode || '').trim();
        const lhs = String((item as any).lhs || '').trim();
        const rhs = String((item as any).rhs || '').trim();
        if (!mode || !lhs || !rhs) continue;
        if (mode !== 'n' && mode !== 'v' && mode !== 'i') continue;
        out.push({ mode, lhs, rhs });
    }
    return out.slice(0, 80);
}

export function sanitizeSettings(raw: Partial<EditorSettings> | null | undefined): EditorSettings {
    const merged: EditorSettings = {
        ...DEFAULT_SETTINGS,
        ...(raw || {}),
    };
    if (
        merged.theme !== 'catppuccin-macchiato' &&
        merged.theme !== 'cocos-dark' &&
        merged.theme !== 'cocos'
    ) {
        merged.theme = DEFAULT_SETTINGS.theme;
    }
    if (merged.backendMode !== 'cm6' && merged.backendMode !== 'nvim-rpc') {
        merged.backendMode = DEFAULT_SETTINGS.backendMode;
    }
    if (
        merged.lineNumbers !== 'relative' &&
        merged.lineNumbers !== 'absolute' &&
        merged.lineNumbers !== 'off'
    ) {
        merged.lineNumbers = DEFAULT_SETTINGS.lineNumbers;
    }
    merged.fontSize = Math.max(10, Math.min(24, Number(merged.fontSize) || DEFAULT_SETTINGS.fontSize));
    merged.tabSize = Math.max(2, Math.min(8, Number(merged.tabSize) || DEFAULT_SETTINGS.tabSize));
    merged.minHeight = Math.max(220, Math.min(1200, Number(merged.minHeight) || DEFAULT_SETTINGS.minHeight));
    merged.scrolloff = Math.max(0, Math.min(30, Number(merged.scrolloff ?? DEFAULT_SETTINGS.scrolloff)));
    merged.insertSpaces = Boolean(merged.insertSpaces);
    merged.wordWrap = Boolean(merged.wordWrap);
    merged.enableTsIntelliSense = Boolean(merged.enableTsIntelliSense);
    merged.enableLsp = merged.enableLsp !== false;
    merged.enableCmp = merged.enableCmp !== false;
    merged.enableTreeSitter = merged.enableTreeSitter !== false;
    merged.masonBinDir = typeof merged.masonBinDir === 'string' ? merged.masonBinDir.trim() : '';
    merged.nvimStripXdg = merged.nvimStripXdg !== false;
    merged.loadUserInitLua = Boolean(merged.loadUserInitLua);
    merged.ignoreCase = merged.ignoreCase !== false;
    merged.smartCase = merged.smartCase !== false;
    merged.hlSearch = merged.hlSearch !== false;
    merged.incSearch = merged.incSearch !== false;
    merged.showMarksGutter = merged.showMarksGutter !== false;
    merged.clipboardUnnamedPlus = merged.clipboardUnnamedPlus !== false;
    merged.nvimPath = typeof merged.nvimPath === 'string' && merged.nvimPath.trim() ? merged.nvimPath.trim() : 'nvim';
    merged.nvimConfigDir =
        typeof merged.nvimConfigDir === 'string' && merged.nvimConfigDir.trim()
            ? merged.nvimConfigDir.trim()
            : getDefaultNvimConfigDir();
    merged.fontFamily =
        typeof merged.fontFamily === 'string' && merged.fontFamily.trim()
            ? merged.fontFamily.trim()
            : DEFAULT_SETTINGS.fontFamily;
    merged.cursorLineColor =
        typeof merged.cursorLineColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(merged.cursorLineColor.trim())
            ? merged.cursorLineColor.trim()
            : DEFAULT_SETTINGS.cursorLineColor;
    merged.leaderKey =
        typeof merged.leaderKey === 'string' && merged.leaderKey.length > 0 ? merged.leaderKey : DEFAULT_SETTINGS.leaderKey;
    merged.syncedKeymaps = sanitizeKeymaps(merged.syncedKeymaps);
    if (typeof merged.lastNvimSyncAt !== 'string' || !merged.lastNvimSyncAt) {
        delete merged.lastNvimSyncAt;
    }
    return merged;
}

export function getSettingsFilePath(projectRoot?: string): string {
    if (projectRoot && fs.existsSync(projectRoot)) {
        const settingsDir = path.join(projectRoot, 'settings');
        if (fs.existsSync(settingsDir)) {
            return path.join(settingsDir, 'pts-code-inspector.json');
        }
    }
    const homeDir = path.join(os.homedir(), '.pts-code-inspector');
    return path.join(homeDir, 'settings.json');
}

export function hasSavedSettingsFile(projectRoot?: string): boolean {
    return fs.existsSync(getSettingsFilePath(projectRoot));
}

export function loadSettingsFromDisk(projectRoot?: string): EditorSettings {
    const target = getSettingsFilePath(projectRoot);
    try {
        if (fs.existsSync(target)) {
            const raw = JSON.parse(fs.readFileSync(target, 'utf-8'));
            return sanitizeSettings(raw);
        }
    } catch (_) {
        // Ignore malformed settings file and fall back to defaults.
    }
    return sanitizeSettings(DEFAULT_SETTINGS);
}

export function saveSettingsToDisk(settings: Partial<EditorSettings>, projectRoot?: string): EditorSettings {
    const next = sanitizeSettings(settings);
    const target = getSettingsFilePath(projectRoot);
    try {
        const dir = path.dirname(target);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(target, JSON.stringify(next, null, 2), 'utf-8');
    } catch (err) {
        console.warn('[pts-code-inspector] Failed to save settings:', err);
    }
    return next;
}

export function detectLanguageFromAsset(filePath: string, importer?: string): CodeLanguage {
    const ext = path.extname(filePath || '').toLowerCase();
    if (ext === '.ts' || ext === '.tsx' || importer === 'typescript') return 'typescript';
    if (ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs' || importer === 'javascript') {
        return 'javascript';
    }
    if (ext === '.json' || importer === 'json') return 'json';
    if (ext === '.md' || ext === '.markdown' || importer === 'markdown') return 'markdown';
    if (ext === '.effect' || ext === '.chunk' || ext === '.glsl' || ext === '.vert' || ext === '.frag' || importer === 'effect') {
        return 'effect';
    }
    if (ext === '.css' || ext === '.scss' || ext === '.less') return 'css';
    if (ext === '.html' || ext === '.htm' || ext === '.xml') return 'html';
    return 'text';
}
