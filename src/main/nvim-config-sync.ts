import * as fs from 'fs';
import * as path from 'path';
import { getDefaultNvimConfigDir, sanitizeSettings } from '../core/settings';
import { EditorSettings, NvimConfigSyncResult, SyncedKeymapRule } from '../core/types';

const MAX_CONFIG_FILES = 120;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'pack', 'plugged', 'lazy', 'undodir', 'backup', 'swap']);

const UNSAFE_RHS_PATTERNS = [
    /termopen/i,
    /Telescope/i,
    /Screenkey/i,
    /InterestingWords/i,
    /WordNavigation/i,
    /diagnostic/i,
    /<C-w>/i,
    /:vs\b/i,
    /:ls\b/i,
    /:enew\b/i,
    /:terminal\b/i,
    /\bleaf\b/i,
    /expand\(['"]%:p/i,
    /<cmd>\s*lua\b/i,
    /:lua\b/i,
    /:call\b/i,
    /<cmd>\s*[A-Z]/,
    /:[A-Z][a-zA-Z0-9_]+/,
    /_G\./,
    /require\s*\(/,
];

export function detectNvimConfigDir(overrideDir?: string): string | null {
    const candidates: string[] = [];
    if (overrideDir && overrideDir.trim()) {
        candidates.push(overrideDir.trim());
    } else {
        candidates.push(getDefaultNvimConfigDir());
    }

    for (const dir of candidates) {
        try {
            if (!fs.existsSync(dir)) continue;
            if (fs.existsSync(path.join(dir, 'init.lua')) || fs.existsSync(path.join(dir, 'init.vim'))) {
                return dir;
            }
        } catch (_) {
            // Try next candidate
        }
    }
    return null;
}

function collectConfigFiles(rootDir: string): string[] {
    const result: string[] = [];
    const visit = (dir: string, depth: number) => {
        if (depth > 3 || result.length >= MAX_CONFIG_FILES) return;
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_) {
            return;
        }
        for (const ent of entries) {
            if (result.length >= MAX_CONFIG_FILES) break;
            if (ent.isDirectory()) {
                if (!SKIP_DIRS.has(ent.name)) {
                    visit(path.join(dir, ent.name), depth + 1);
                }
            } else if (ent.isFile() && /\.(lua|vim)$/i.test(ent.name)) {
                result.push(path.join(dir, ent.name));
            }
        }
    };
    visit(rootDir, 0);
    return result;
}

function stripCommentsForLua(line: string): string {
    const trimmed = line.trim();
    if (trimmed.startsWith('--') || trimmed.startsWith('"')) return '';
    return line;
}

function parseBoolOption(text: string, names: string[]): boolean | undefined {
    for (const name of names) {
        const luaRe = new RegExp(`(?:^|[^\\w])${name}\\s*=\\s*(true|false)`, 'm');
        const m = luaRe.exec(text);
        if (m) return m[1] === 'true';

        const noRe = new RegExp(`^\\s*set\\s+no${name}\\b`, 'm');
        if (noRe.test(text)) return false;

        const yesRe = new RegExp(`^\\s*set\\s+${name}\\b`, 'm');
        if (yesRe.test(text)) return true;
    }
    return undefined;
}

function parseNumberOption(text: string, names: string[]): number | undefined {
    for (const name of names) {
        const re = new RegExp(`(?:^|[^\\w])${name}\\s*=\\s*(\\d+)`, 'm');
        const m = re.exec(text);
        if (m) return Number(m[1]);
    }
    return undefined;
}

function parseKeymaps(text: string): SyncedKeymapRule[] {
    const rules: SyncedKeymapRule[] = [];
    const seen = new Set<string>();
    const lines = text.split(/\r?\n/);

    // Matches GKeymap.set("n", "<Leader>w", ":w<CR>", ...) or vim.keymap.set('n', 'df', 'lbde')
    const re = /(?:GKeymap|vim\.keymap)\.set\(\s*(['"])([nvi])\1\s*,\s*(['"])((?:\\.|(?!\3).)+)\3\s*,\s*(['"])((?:\\.|(?!\5).)+)\5/;

    for (const rawLine of lines) {
        const line = stripCommentsForLua(rawLine);
        if (!line) continue;
        const m = re.exec(line);
        if (!m) continue;
        const mode = m[2];
        const lhs = m[4];
        const rhs = m[6];

        if (!lhs || !rhs) continue;
        if (UNSAFE_RHS_PATTERNS.some((pat) => pat.test(rhs))) continue;
        // Skip <F3> or window-management / terminal-only mappings
        if (/<F\d+>/i.test(lhs)) continue;

        const key = `${mode}:${lhs}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rules.push({ mode, lhs, rhs });
    }
    return rules;
}

export function syncSettingsFromNvimConfig(
    currentSettings: EditorSettings,
    overrideDir?: string
): NvimConfigSyncResult {
    const detected = detectNvimConfigDir(overrideDir);
    if (!detected) {
        return {
            found: false,
            configDir: overrideDir || getDefaultNvimConfigDir(),
            syncedFields: [],
            keymapCount: 0,
            settings: sanitizeSettings(currentSettings),
            message: 'No local Neovim config found (init.lua / init.vim missing); using current/default settings.',
        };
    }

    const files = collectConfigFiles(detected);
    const mergedText = files
        .map((f) => {
            try {
                return fs
                    .readFileSync(f, 'utf-8')
                    .split(/\r?\n/)
                    .map(stripCommentsForLua)
                    .join('\n');
            } catch (_) {
                return '';
            }
        })
        .join('\n');

    const draft: EditorSettings = { ...currentSettings, nvimConfigDir: detected };
    const syncedFields: string[] = [];

    const tabSize = parseNumberOption(mergedText, ['shiftwidth', 'tabstop', 'softtabstop']);
    if (typeof tabSize === 'number' && tabSize >= 2 && tabSize <= 8) {
        draft.tabSize = tabSize;
        syncedFields.push(`tabSize=${tabSize}`);
    }

    const expandtab = parseBoolOption(mergedText, ['expandtab']);
    if (typeof expandtab === 'boolean') {
        draft.insertSpaces = expandtab;
        syncedFields.push(`insertSpaces=${expandtab}`);
    }

    const relNum = parseBoolOption(mergedText, ['relativenumber']);
    const absNum = parseBoolOption(mergedText, ['number']);
    if (relNum === true) {
        draft.lineNumbers = 'relative';
        syncedFields.push('lineNumbers=relative');
    } else if (absNum === true) {
        draft.lineNumbers = 'absolute';
        syncedFields.push('lineNumbers=absolute');
    } else if (relNum === false && absNum === false) {
        draft.lineNumbers = 'off';
        syncedFields.push('lineNumbers=off');
    }

    const wrap = parseBoolOption(mergedText, ['wrap']);
    if (typeof wrap === 'boolean') {
        draft.wordWrap = wrap;
        syncedFields.push(`wordWrap=${wrap}`);
    }

    const scrolloff = parseNumberOption(mergedText, ['scrolloff']);
    if (typeof scrolloff === 'number') {
        draft.scrolloff = scrolloff;
        syncedFields.push(`scrolloff=${scrolloff}`);
    }

    const ignoreCase = parseBoolOption(mergedText, ['ignorecase']);
    if (typeof ignoreCase === 'boolean') {
        draft.ignoreCase = ignoreCase;
        syncedFields.push(`ignoreCase=${ignoreCase}`);
    }

    const smartCase = parseBoolOption(mergedText, ['smartcase']);
    if (typeof smartCase === 'boolean') {
        draft.smartCase = smartCase;
        syncedFields.push(`smartCase=${smartCase}`);
    }

    const hlSearch = parseBoolOption(mergedText, ['hlsearch']);
    if (typeof hlSearch === 'boolean') {
        draft.hlSearch = hlSearch;
        syncedFields.push(`hlSearch=${hlSearch}`);
    }

    const incSearch = parseBoolOption(mergedText, ['incsearch']);
    if (typeof incSearch === 'boolean') {
        draft.incSearch = incSearch;
        syncedFields.push(`incSearch=${incSearch}`);
    }

    if (/clipboard\s*=\s*['"][^'"]*unnamedplus/.test(mergedText)) {
        draft.clipboardUnnamedPlus = true;
        syncedFields.push('clipboard=unnamedplus');
    }

    const leaderMatch = /(?:vim\.g\.)?mapleader\s*=\s*(['"])(.*?)\1/.exec(mergedText);
    if (leaderMatch) {
        draft.leaderKey = leaderMatch[2] || ' ';
        syncedFields.push(`leader="${draft.leaderKey}"`);
    }

    if (/catppuccin/i.test(mergedText)) {
        draft.theme = 'catppuccin-macchiato';
        syncedFields.push('theme=catppuccin-macchiato');
    }

    // Font from _G.font = { name = "...", size = 13 } or guifont=...:h13
    const fontNameMatch = /_G\.font\s*=\s*\{[\s\S]*?name\s*=\s*(['"])([^'"]+)\1/m.exec(mergedText);
    const fontSizeMatch = /_G\.font\s*=\s*\{[\s\S]*?size\s*=\s*(\d+)/m.exec(mergedText);
    const guiFontMatch = /guifont\s*=\s*(['"]?)([^:'"\n]+):h(\d+)/m.exec(mergedText);

    const fontName = fontNameMatch?.[2] || guiFontMatch?.[2];
    const fontSizeRaw = fontSizeMatch?.[1] || guiFontMatch?.[3];
    if (fontName) {
        const quoted = `'${fontName}'`;
        if (!draft.fontFamily.includes(fontName)) {
            draft.fontFamily = `${quoted}, 'Hack', 'JetBrains Mono', Consolas, monospace`;
        }
        syncedFields.push(`font=${fontName}`);
    }
    if (fontSizeRaw) {
        draft.fontSize = Number(fontSizeRaw);
        syncedFields.push(`fontSize=${draft.fontSize}`);
    }

    const cursorLineMatch = /highlight\s+CursorLine\s+guibg=(#[0-9a-fA-F]{6})/i.exec(mergedText);
    if (cursorLineMatch) {
        draft.cursorLineColor = cursorLineMatch[1];
        syncedFields.push(`cursorLine=${draft.cursorLineColor}`);
    }

    const keymaps = parseKeymaps(mergedText);
    draft.syncedKeymaps = keymaps;
    if (keymaps.length > 0) {
        syncedFields.push(`keymaps=${keymaps.length}`);
    }

    draft.lastNvimSyncAt = new Date().toISOString();
    const sanitized = sanitizeSettings(draft);

    return {
        found: true,
        configDir: detected,
        syncedFields,
        keymapCount: keymaps.length,
        settings: sanitized,
        message: `Synced ${syncedFields.length} option(s) & ${keymaps.length} safe keymap(s) from ${detected}`,
    };
}
