import { DEFAULT_SETTINGS } from '../core/settings';
import { EditorSettings } from '../core/types';
import {
    fetchSettings,
    persistSettings,
    requestLspStatus,
    requestMain,
    requestNvimStatus,
    requestOpenNvimConfigDir,
    requestOpenSettingsFile,
    requestResetSettings,
    requestRestartNvim,
    requestSyncNvimConfig,
} from '../inspector/host-bridge';

export const SETTINGS_PANEL_STYLE = /* css */ `
.pts-settings-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    height: 100%;
    overflow-y: auto;
    box-sizing: border-box;
    background: #1e2030;
    color: #cad3f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
}
.pts-card {
    background: #24273a;
    border: 1px solid #363a4f;
    border-radius: 6px;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.pts-card-title {
    font-size: 13px;
    font-weight: 700;
    color: #8aadf4;
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.pts-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}
.pts-row label {
    color: #b8c0e0;
    font-size: 12px;
}
.pts-row input[type="text"],
.pts-row input[type="number"],
.pts-row select {
    background: #181926;
    color: #cad3f5;
    border: 1px solid #363a4f;
    border-radius: 4px;
    padding: 4px 8px;
    font-size: 12px;
    min-width: 195px;
    box-sizing: border-box;
}
.pts-row input[type="color"] {
    background: #181926;
    border: 1px solid #363a4f;
    border-radius: 4px;
    width: 44px;
    height: 24px;
    padding: 1px;
    cursor: pointer;
}
.pts-pill-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
.pts-toggle-pill {
    border: 1px solid #363a4f;
    background: #181926;
    color: #8087a2;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    user-select: none;
}
.pts-toggle-pill.active {
    background: rgba(138, 173, 244, 0.2);
    color: #8aadf4;
    border-color: #8aadf4;
}
.pts-btn-row {
    display: flex;
    gap: 7px;
    align-items: center;
    flex-wrap: wrap;
}
.pts-sbtn {
    border: 1px solid #363a4f;
    background: #363a4f;
    color: #cad3f5;
    border-radius: 4px;
    padding: 5px 11px;
    cursor: pointer;
    font-size: 11px;
    font-weight: 600;
}
.pts-sbtn:hover {
    filter: brightness(1.1);
}
.pts-sbtn.primary {
    background: #8aadf4;
    color: #181926;
    border-color: #8aadf4;
}
.pts-sbtn.accent {
    background: #a6da95;
    color: #181926;
    border-color: #a6da95;
}
.pts-sbtn.danger {
    background: rgba(237, 135, 150, 0.2);
    color: #ed8796;
    border-color: rgba(237, 135, 150, 0.45);
}
.pts-nvim-box {
    font-family: Consolas, monospace;
    font-size: 11px;
    background: #181926;
    border: 1px solid #363a4f;
    border-radius: 4px;
    padding: 7px 9px;
    white-space: pre-wrap;
    color: #a5adcb;
    line-height: 1.45;
}
`;

export const SETTINGS_PANEL_TEMPLATE = /* html */ `
<div id="panel-root" class="pts-settings-panel">
    <div class="pts-card">
        <div class="pts-card-title">
            <span>Neovim Config Sync</span>
            <span style="font-size:10px;color:#8087a2;" data-sync-time></span>
        </div>
        <div class="pts-row">
            <label>Config Folder</label>
            <input type="text" data-field="nvimConfigDir" placeholder="%LOCALAPPDATA%\\nvim" />
        </div>
        <div class="pts-btn-row">
            <button class="pts-sbtn accent" data-btn="sync-nvim">Sync from Neovim Config</button>
            <button class="pts-sbtn danger" data-btn="reset-sync">Reset to Default</button>
            <button class="pts-sbtn" data-btn="open-nvim-dir">Open Config Folder</button>
            <button class="pts-sbtn" data-btn="open-settings-file">Open Settings JSON</button>
        </div>
        <div class="pts-nvim-box" data-sync-report>Ready to sync from local Neovim config.</div>
    </div>

    <div class="pts-card">
        <div class="pts-card-title">Quick Options</div>
        <div class="pts-pill-grid">
            <button class="pts-toggle-pill" data-toggle="relativeNumbers">Relative #</button>
            <button class="pts-toggle-pill" data-toggle="wordWrap">Word Wrap</button>
            <button class="pts-toggle-pill" data-toggle="insertSpaces">Expand Tab</button>
            <button class="pts-toggle-pill" data-toggle="enableTsIntelliSense">TS IntelliSense</button>
            <button class="pts-toggle-pill" data-toggle="enableLsp">LSP Server</button>
            <button class="pts-toggle-pill" data-toggle="enableCmp">CMP Complete</button>
            <button class="pts-toggle-pill" data-toggle="enableTreeSitter">TreeSitter</button>
            <button class="pts-toggle-pill" data-toggle="ignoreCase">Ignore Case</button>
            <button class="pts-toggle-pill" data-toggle="smartCase">Smart Case</button>
            <button class="pts-toggle-pill" data-toggle="hlSearch">HL Search</button>
            <button class="pts-toggle-pill" data-toggle="incSearch">Inc Search</button>
            <button class="pts-toggle-pill" data-toggle="showMarksGutter">Marks Gutter</button>
            <button class="pts-toggle-pill" data-toggle="clipboardUnnamedPlus">Clipboard+</button>
            <button class="pts-toggle-pill" data-toggle="loadUserInitLua">Load Full init.lua</button>
        </div>
    </div>

    <div class="pts-card">
        <div class="pts-card-title">Editor &amp; Appearance</div>
        <div class="pts-row">
            <label>Backend Mode</label>
            <select data-field="backendMode">
                <option value="cm6">IDE (CodeMirror 6)</option>
                <option value="nvim-rpc">NVIM (Neovim Embedded RPC)</option>
            </select>
        </div>
        <div class="pts-row">
            <label>Theme</label>
            <select data-field="theme">
                <option value="catppuccin-macchiato">Catppuccin Macchiato</option>
                <option value="cocos-dark">Cocos Dark</option>
                <option value="cocos">Cocos (Editor Gray)</option>
            </select>
        </div>
        <div class="pts-row">
            <label>Font Family</label>
            <input type="text" data-field="fontFamily" />
        </div>
        <div class="pts-row">
            <label>Font Size (px)</label>
            <input type="number" min="10" max="24" data-field="fontSize" />
        </div>
        <div class="pts-row">
            <label>Tab Size</label>
            <input type="number" min="2" max="8" data-field="tabSize" />
        </div>
        <div class="pts-row">
            <label>Line Numbers</label>
            <select data-field="lineNumbers">
                <option value="relative">Relative (Neovim style)</option>
                <option value="absolute">Absolute</option>
                <option value="off">Off</option>
            </select>
        </div>
        <div class="pts-row">
            <label>Scrolloff</label>
            <input type="number" min="0" max="30" data-field="scrolloff" />
        </div>
        <div class="pts-row">
            <label>Leader Key</label>
            <input type="text" data-field="leaderKey" maxlength="4" />
        </div>
        <div class="pts-row">
            <label>CursorLine Color</label>
            <div class="pts-btn-row">
                <input type="color" data-field="cursorLineColorPicker" />
                <input type="text" data-field="cursorLineColor" style="min-width:110px;width:110px;" />
            </div>
        </div>
        <div class="pts-row">
            <label>Min Editor Height (px)</label>
            <input type="number" min="220" max="1200" data-field="minHeight" />
        </div>
    </div>

    <div class="pts-card">
        <div class="pts-card-title">Neovim RPC Bridge (nvim --embed)</div>
        <div class="pts-row">
            <label>Neovim Executable</label>
            <input type="text" data-field="nvimPath" placeholder="nvim" />
        </div>
        <div class="pts-row">
            <label>Mason Bin Folder (Fallback LSPs)</label>
            <input type="text" data-field="masonBinDir" placeholder="Auto (%LOCALAPPDATA%\\nvim-data\\mason\\bin)" />
        </div>
        <div class="pts-row">
            <label>Strip XDG_* Env Vars (Windows LocalAppData fix)</label>
            <input type="checkbox" data-field="nvimStripXdg" />
        </div>
        <div class="pts-nvim-box" data-nvim-status>Checking Neovim status...</div>
        <div class="pts-nvim-box" data-intel-status>Checking LSP / CMP / Tree-sitter backends...</div>
        <div class="pts-btn-row">
            <button class="pts-sbtn" data-btn="refresh-nvim">Check Neovim &amp; LSP</button>
            <button class="pts-sbtn" data-btn="restart-nvim">Restart Neovim</button>
            <button class="pts-sbtn danger" data-btn="stop-nvim">Stop Neovim</button>
        </div>
    </div>

    <div class="pts-btn-row">
        <button class="pts-sbtn primary" data-btn="save">Save &amp; Apply</button>
        <button class="pts-sbtn" data-btn="reset">Reset Defaults</button>
        <span data-save-status style="color:#a6da95;"></span>
    </div>
</div>
`;

export function bindSettingsPanel(rootEl: HTMLElement): () => void {
    const q = <T extends Element = HTMLElement>(sel: string) => rootEl.querySelector(sel) as T | null;
    let currentSettings: EditorSettings = { ...DEFAULT_SETTINGS };

    const toggleState = (key: string): boolean => {
        if (key === 'relativeNumbers') return currentSettings.lineNumbers === 'relative';
        return Boolean((currentSettings as any)[key]);
    };

    const refreshTogglePills = () => {
        rootEl.querySelectorAll('[data-toggle]').forEach((btn) => {
            const key = btn.getAttribute('data-toggle') || '';
            btn.classList.toggle('active', toggleState(key));
        });
    };

    const writeForm = (s: EditorSettings) => {
        currentSettings = { ...s };
        (q<HTMLSelectElement>('[data-field="backendMode"]')!).value = s.backendMode;
        (q<HTMLSelectElement>('[data-field="theme"]')!).value = s.theme;
        (q<HTMLInputElement>('[data-field="fontFamily"]')!).value = s.fontFamily;
        (q<HTMLInputElement>('[data-field="fontSize"]')!).value = String(s.fontSize);
        (q<HTMLInputElement>('[data-field="tabSize"]')!).value = String(s.tabSize);
        (q<HTMLSelectElement>('[data-field="lineNumbers"]')!).value = s.lineNumbers;
        (q<HTMLInputElement>('[data-field="scrolloff"]')!).value = String(s.scrolloff);
        (q<HTMLInputElement>('[data-field="leaderKey"]')!).value = s.leaderKey;
        (q<HTMLInputElement>('[data-field="cursorLineColor"]')!).value = s.cursorLineColor;
        (q<HTMLInputElement>('[data-field="cursorLineColorPicker"]')!).value = s.cursorLineColor;
        (q<HTMLInputElement>('[data-field="minHeight"]')!).value = String(s.minHeight);
        (q<HTMLInputElement>('[data-field="nvimPath"]')!).value = s.nvimPath;
        (q<HTMLInputElement>('[data-field="masonBinDir"]')!).value = s.masonBinDir || '';
        (q<HTMLInputElement>('[data-field="nvimStripXdg"]')!).checked = Boolean(s.nvimStripXdg);
        (q<HTMLInputElement>('[data-field="nvimConfigDir"]')!).value = s.nvimConfigDir;

        const syncTime = q('[data-sync-time]');
        if (syncTime) {
            syncTime.textContent = s.lastNvimSyncAt ? `Synced: ${s.lastNvimSyncAt.slice(0, 19).replace('T', ' ')}` : '';
        }
        const syncReport = q('[data-sync-report]');
        if (syncReport && s.syncedKeymaps) {
            syncReport.textContent =
                `Config: ${s.nvimConfigDir}\n` +
                `Synced Keymaps: ${s.syncedKeymaps.length} | Leader: ${JSON.stringify(s.leaderKey)} | Scrolloff: ${s.scrolloff}`;
        }
        refreshTogglePills();
    };

    const readForm = (): Partial<EditorSettings> => ({
        ...currentSettings,
        backendMode: q<HTMLSelectElement>('[data-field="backendMode"]')?.value as any,
        theme: q<HTMLSelectElement>('[data-field="theme"]')?.value as any,
        fontFamily: q<HTMLInputElement>('[data-field="fontFamily"]')?.value,
        fontSize: Number(q<HTMLInputElement>('[data-field="fontSize"]')?.value || 13),
        tabSize: Number(q<HTMLInputElement>('[data-field="tabSize"]')?.value || 4),
        lineNumbers: q<HTMLSelectElement>('[data-field="lineNumbers"]')?.value as any,
        scrolloff: Number(q<HTMLInputElement>('[data-field="scrolloff"]')?.value ?? 10),
        leaderKey: q<HTMLInputElement>('[data-field="leaderKey"]')?.value || ' ',
        cursorLineColor: q<HTMLInputElement>('[data-field="cursorLineColor"]')?.value || '#353940',
        minHeight: Number(q<HTMLInputElement>('[data-field="minHeight"]')?.value || 380),
        nvimPath: q<HTMLInputElement>('[data-field="nvimPath"]')?.value || 'nvim',
        masonBinDir: q<HTMLInputElement>('[data-field="masonBinDir"]')?.value || '',
        nvimStripXdg: Boolean(q<HTMLInputElement>('[data-field="nvimStripXdg"]')?.checked),
        nvimConfigDir: q<HTMLInputElement>('[data-field="nvimConfigDir"]')?.value || '',
    });

    const refreshNvimStatus = async () => {
        const box = q('[data-nvim-status]');
        const intelBox = q('[data-intel-status]');
        if (!box) return;
        try {
            const st = await requestNvimStatus();
            box.textContent = [
                `Available : ${st.available}`,
                `Running   : ${st.running}`,
                `Binary    : ${st.binaryPath || '(not found)'}`,
                `Version   : ${st.version || '(unknown until started)'}`,
                `Mode      : ${st.mode}`,
                `File      : ${st.activeFile || '(none)'}`,
                st.error ? `Error     : ${st.error}` : '',
            ]
                .filter(Boolean)
                .join('\n');
        } catch (err: any) {
            box.textContent = `Status error: ${err?.message || err}`;
        }
        if (intelBox) {
            try {
                const ist = await requestLspStatus();
                intelBox.textContent = [
                    `LSP Backend : ${ist.lspBackend} (${ist.lspServer})`,
                    `CMP Backend : ${ist.cmpBackend}`,
                    `TreeSitter  : ${ist.treesitterBackend}`,
                    `Mason Dir   : ${ist.masonDir || '(not found)'}`,
                    `Mason Bins  : ${ist.availableMasonServers.join(', ') || '(none)'}`,
                ].join('\n');
            } catch (err: any) {
                intelBox.textContent = `Intel status error: ${err?.message || err}`;
            }
        }
    };

    const syncReportEl = q('[data-sync-report]');
    const statusLabel = q('[data-save-status]');

    const colorPicker = q<HTMLInputElement>('[data-field="cursorLineColorPicker"]');
    const colorText = q<HTMLInputElement>('[data-field="cursorLineColor"]');
    const onColorPick = () => {
        if (colorPicker && colorText) colorText.value = colorPicker.value;
    };
    const onColorText = () => {
        if (colorPicker && colorText && /^#[0-9a-fA-F]{6}$/.test(colorText.value)) {
            colorPicker.value = colorText.value;
        }
    };
    colorPicker?.addEventListener('input', onColorPick);
    colorText?.addEventListener('input', onColorText);

    const pillCleanups: Array<() => void> = [];
    rootEl.querySelectorAll('[data-toggle]').forEach((btn) => {
        const handler = () => {
            const key = btn.getAttribute('data-toggle') || '';
            if (key === 'relativeNumbers') {
                currentSettings.lineNumbers = currentSettings.lineNumbers === 'relative' ? 'absolute' : 'relative';
                const sel = q<HTMLSelectElement>('[data-field="lineNumbers"]');
                if (sel) sel.value = currentSettings.lineNumbers;
            } else {
                (currentSettings as any)[key] = !(currentSettings as any)[key];
            }
            refreshTogglePills();
        };
        btn.addEventListener('click', handler);
        pillCleanups.push(() => btn.removeEventListener('click', handler));
    });

    const onSyncNvim = async () => {
        const dir = q<HTMLInputElement>('[data-field="nvimConfigDir"]')?.value || '';
        const res = await requestSyncNvimConfig(dir);
        if (res.found) {
            writeForm(res.settings);
            if (syncReportEl) {
                syncReportEl.textContent = `${res.message}\nFields: ${res.syncedFields.join(', ')}`;
            }
            if (statusLabel) statusLabel.textContent = 'Synced from Neovim config!';
        } else {
            if (syncReportEl) syncReportEl.textContent = res.message;
            if (statusLabel) statusLabel.textContent = 'No local Neovim config found.';
        }
        await refreshNvimStatus();
    };

    const onOpenNvimDir = async () => {
        const ok = await requestOpenNvimConfigDir();
        if (!ok && statusLabel) statusLabel.textContent = 'Config folder not found on disk.';
    };

    const onOpenSettingsFile = async () => {
        await requestOpenSettingsFile();
    };

    const onSave = async () => {
        const saved = await persistSettings(readForm());
        writeForm(saved);
        if (statusLabel) statusLabel.textContent = 'Saved & applied to Inspectors!';
        await refreshNvimStatus();
    };

    const onReset = async () => {
        const saved = await requestResetSettings().catch(() => persistSettings(DEFAULT_SETTINGS));
        writeForm(saved);
        if (syncReportEl) {
            syncReportEl.textContent = 'Reset to defaults (Neovim stopped, synced keymaps cleared).';
        }
        if (statusLabel) statusLabel.textContent = 'Reset to defaults & stopped Neovim.';
        await refreshNvimStatus();
    };

    const onRestartNvim = async () => {
        await requestRestartNvim();
        await refreshNvimStatus();
    };

    const onStopNvim = async () => {
        await requestMain('nvim-close');
        await refreshNvimStatus();
    };

    const bindings: Array<[string, () => any]> = [
        ['[data-btn="sync-nvim"]', onSyncNvim],
        ['[data-btn="reset-sync"]', onReset],
        ['[data-btn="open-nvim-dir"]', onOpenNvimDir],
        ['[data-btn="open-settings-file"]', onOpenSettingsFile],
        ['[data-btn="save"]', onSave],
        ['[data-btn="reset"]', onReset],
        ['[data-btn="refresh-nvim"]', refreshNvimStatus],
        ['[data-btn="restart-nvim"]', onRestartNvim],
        ['[data-btn="stop-nvim"]', onStopNvim],
    ];
    for (const [sel, fn] of bindings) {
        q(sel)?.addEventListener('click', fn);
    }

    void fetchSettings()
        .then(writeForm)
        .catch(() => writeForm(DEFAULT_SETTINGS));
    void refreshNvimStatus();

    return () => {
        colorPicker?.removeEventListener('input', onColorPick);
        colorText?.removeEventListener('input', onColorText);
        for (const cleanup of pillCleanups) cleanup();
        for (const [sel, fn] of bindings) {
            q(sel)?.removeEventListener('click', fn);
        }
    };
}
