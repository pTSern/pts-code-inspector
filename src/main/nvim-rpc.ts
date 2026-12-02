import { ChildProcess, spawn, spawnSync } from 'child_process';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_SETTINGS } from '../core/settings';
import {
    CodeCompletionItem,
    CodeDiagnostic,
    EditorSettings,
    HoverInfoResult,
    NvimMarkInfo,
    NvimStatusInfo,
    TreeSitterHighlightsResult,
    TreeSitterToken,
} from '../core/types';

function loadMsgpack(): any {
    const bundlePath = path.join(__dirname, '..', 'vendor', 'msgpack-bundle.js');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require(bundlePath);
}

export function resolveNvimBinary(configuredPath = 'nvim'): string | null {
    const candidates: string[] = [];
    if (configuredPath && configuredPath.trim()) {
        candidates.push(configuredPath.trim());
    }
    if (process.platform === 'win32') {
        candidates.push(
            'C:\\tools\\neovim\\nvim-win64\\bin\\nvim.exe',
            'C:\\Program Files\\Neovim\\bin\\nvim.exe',
            'nvim.exe'
        );
    } else {
        candidates.push('nvim', '/usr/local/bin/nvim', '/usr/bin/nvim');
    }

    for (const cmd of candidates) {
        try {
            if (path.isAbsolute(cmd) && !fs.existsSync(cmd)) {
                continue;
            }
            const res = spawnSync(cmd, ['--version'], { stdio: 'pipe', windowsHide: true });
            if (res.status === 0) {
                return cmd;
            }
        } catch (_) {
            // Try next candidate.
        }
    }
    return null;
}

export interface NvimBufferUpdateEvent {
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
}

interface PendingRequest {
    resolve: (val: any) => void;
    reject: (err: Error) => void;
}

/**
 * High-speed non-blocking Neovim MessagePack-RPC bridge (`nvim --embed`).
 * Uses `nvim_ui_attach({ ext_cmdline: true, ext_messages: true })` and atomic Lua snapshots
 * gated on `blocking === false` so `/` search, `m` marks, `g` prefixes, and `hjkl` never deadlock.
 */
export class NvimRpcBridge extends EventEmitter {
    private _msgpack: any;
    private _proc: ChildProcess | null = null;
    private _startPromise: Promise<NvimStatusInfo> | null = null;
    private _nextMsgId = 1;
    private _pending = new Map<number, PendingRequest>();
    private _inputChain: Promise<any> = Promise.resolve();

    private _binaryPath = '';
    private _version = '';
    private _mode = 'NORMAL';
    private _activeFile = '';
    private _activeBufHandle: any = null;
    private _lastChangedTick = -1;
    private _lastCursor = { line: 1, col: 0 };
    private _lastVisualAnchor: { line: number; col: number } | null = null;
    private _lastVisualMode: 'char' | 'line' | 'block' | null = null;
    private _marks: NvimMarkInfo[] = [];
    private _searchPattern = '';
    private _cmdline = '';
    private _cmdlinePrefixLen = 0;
    private _cmdlinePos = 0;
    private _statusMessage = '';
    private _lastError = '';
    private _lines: string[] = [];
    private _attachedBuffers = new Set<string>();
    private _syncLock = false;
    private _pendingSaveRequested = false;
    private _settings: EditorSettings = { ...DEFAULT_SETTINGS };

    constructor() {
        super();
        this._msgpack = loadMsgpack();
    }

    public getStatus(configuredPath = 'nvim'): NvimStatusInfo {
        const resolved = this._binaryPath || resolveNvimBinary(configuredPath) || '';
        return {
            available: Boolean(resolved),
            running: Boolean(this._proc && !this._proc.killed),
            binaryPath: resolved,
            version: this._version,
            mode: this._mode,
            activeFile: this._activeFile,
            error: this._lastError || undefined,
            cmdline: this._cmdline || undefined,
            statusMessage: this._statusMessage || undefined,
        };
    }

    public async start(options?: {
        nvimPath?: string;
        cwd?: string;
        stripXdg?: boolean;
        settings?: EditorSettings;
    }): Promise<NvimStatusInfo> {
        if (options?.settings) {
            this._settings = { ...options.settings };
        }
        if (this._proc && !this._proc.killed) {
            return this.getStatus(options?.nvimPath || this._settings.nvimPath);
        }
        if (this._startPromise) {
            return this._startPromise;
        }

        this._startPromise = this._doStart(options).finally(() => {
            this._startPromise = null;
        });
        return this._startPromise;
    }

    public async restart(settings: EditorSettings, cwd?: string): Promise<NvimStatusInfo> {
        const prevFile = this._activeFile;
        const prevContent = this._lines.join('\n');
        const prevCursor = { ...this._lastCursor };
        this.stop();
        const status = await this.start({
            nvimPath: settings.nvimPath,
            cwd,
            stripXdg: settings.nvimStripXdg,
            settings,
        });
        if (prevFile && status.running) {
            try {
                const reopened = await this.openFile(prevFile, prevContent, {
                    nvimPath: settings.nvimPath,
                    cwd,
                    stripXdg: settings.nvimStripXdg,
                    cursorLine: prevCursor.line,
                    cursorCol: prevCursor.col,
                    settings,
                });
                if (reopened) {
                    this.emit('state', reopened);
                }
            } catch (err: any) {
                this._lastError = err?.message || String(err);
            }
        }
        return this.getStatus(settings.nvimPath);
    }

    public async applyRuntimeSettings(settings: EditorSettings): Promise<void> {
        const prev = this._settings;
        const needsRestart =
            prev.loadUserInitLua !== settings.loadUserInitLua ||
            prev.nvimPath !== settings.nvimPath ||
            prev.leaderKey !== settings.leaderKey ||
            JSON.stringify(prev.syncedKeymaps || []) !== JSON.stringify(settings.syncedKeymaps || []);
        this._settings = { ...settings };
        if (!this._proc || this._proc.killed) return;
        if (needsRestart) {
            await this.restart(settings);
            return;
        }
        await this._applyLuaOptionsAndKeymaps();
    }

    private async _doStart(options?: {
        nvimPath?: string;
        cwd?: string;
        stripXdg?: boolean;
        settings?: EditorSettings;
    }): Promise<NvimStatusInfo> {
        const nvimPath = options?.nvimPath || this._settings.nvimPath || 'nvim';
        const resolved = resolveNvimBinary(nvimPath);
        if (!resolved) {
            this._lastError = 'Neovim executable not found on PATH or standard Windows install path.';
            return this.getStatus(nvimPath);
        }
        this._binaryPath = resolved;
        this._lastError = '';
        this._lastChangedTick = -1;
        this._cmdline = '';
        this._cmdlinePos = 0;
        this._statusMessage = '';

        const env: NodeJS.ProcessEnv = { ...process.env };
        if (options?.stripXdg !== false && this._settings.nvimStripXdg !== false) {
            delete env.XDG_DATA_HOME;
            delete env.XDG_CACHE_HOME;
            delete env.XDG_STATE_HOME;
        }

        const args = ['--embed', '--headless', '-n'];
        if (!this._settings.loadUserInitLua) {
            args.push('-u', 'NONE');
        }
        args.push('--cmd', 'let g:pts_embedded = 1');

        const proc = spawn(resolved, args, {
            cwd: options?.cwd || process.cwd(),
            env,
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
        });
        this._proc = proc;

        proc.on('exit', (code) => {
            if (this._proc === proc) {
                this._proc = null;
                this._activeBufHandle = null;
                this._attachedBuffers.clear();
                this._lastChangedTick = -1;
            }
            for (const [id, req] of this._pending.entries()) {
                req.reject(new Error(`Neovim process exited (${code})`));
                this._pending.delete(id);
            }
            this.emit('exit', code);
        });

        proc.stderr?.on('data', (chunk: Buffer) => {
            const text = chunk.toString('utf-8').trim();
            if (text) {
                this._lastError = text;
            }
        });

        this._pumpStdout(proc);

        try {
            const apiInfo = await this.request('nvim_get_api_info', []);
            const verObj = apiInfo?.[1]?.version;
            if (verObj) {
                this._version = `${verObj.major}.${verObj.minor}.${verObj.patch}`;
            }
        } catch (err: any) {
            this._lastError = err?.message || String(err);
        }

        try {
            await this.request('nvim_ui_attach', [
                120,
                40,
                {
                    ext_cmdline: true,
                    ext_messages: true,
                },
            ]);
        } catch (err: any) {
            this._lastError = err?.message || String(err);
        }

        try {
            await this._injectLuaBootstrap();
        } catch (err: any) {
            this._lastError = err?.message || String(err);
        }

        try {
            await this._applyLuaOptionsAndKeymaps();
        } catch (err: any) {
            this._lastError = err?.message || String(err);
        }

        return this.getStatus(nvimPath);
    }

    private async _injectLuaBootstrap(): Promise<void> {
        const luaHook = [
            'local grp = vim.api.nvim_create_augroup("PtsCodeInspectorRpc", { clear = true })',
            'vim.api.nvim_create_autocmd("BufWriteCmd", {',
            '  group = grp,',
            '  callback = function()',
            '    vim.bo.modified = false',
            '    vim.rpcnotify(0, "pts_state", { saveRequested = true })',
            '  end',
            '})',
            'function _G.pts_snapshot(buf, last_tick)',
            '  local b = (buf and vim.api.nvim_buf_is_valid(buf)) and buf or vim.api.nvim_get_current_buf()',
            '  local tick = vim.api.nvim_buf_get_changedtick(b)',
            '  local mi = vim.api.nvim_get_mode()',
            '  local m = mi.mode or "n"',
            '  local pos = vim.api.nvim_win_get_cursor(0)',
            '  local vpos = nil',
            '  local m1 = string.sub(m, 1, 1)',
            '  if m1 == "v" or m1 == "V" or m1 == "\\22" then',
            '    local vp = vim.fn.getpos("v")',
            '    vpos = { line = vp[2], col = math.max(0, vp[3] - 1) }',
            '  end',
            '  local marks = {}',
            '  local raw_marks = vim.fn.getmarklist(b)',
            '  for _, item in ipairs(raw_marks) do',
            '    local name = string.sub(item.mark or "", 2)',
            '    if #name == 1 and name:match("%l") and item.pos then',
            '      table.insert(marks, { mark = name, line = item.pos[2], col = math.max(0, item.pos[3] - 1) })',
            '    end',
            '  end',
            '  local search = ""',
            '  if vim.v.hlsearch == 1 then',
            '    search = vim.fn.getreg("/") or ""',
            '  end',
            '  local lines = nil',
            '  if tick ~= last_tick then',
            '    lines = vim.api.nvim_buf_get_lines(b, 0, -1, false)',
            '  end',
            '  return {',
            '    tick = tick,',
            '    mode = m,',
            '    blocking = mi.blocking == true,',
            '    line = pos[1],',
            '    col = pos[2],',
            '    vpos = vpos,',
            '    marks = marks,',
            '    search = search,',
            '    lines = lines,',
            '  }',
            'end',
            'do',
            '  local ts_dir = vim.fn.stdpath("data") .. "/lazy/nvim-treesitter"',
            '  if vim.fn.isdirectory(ts_dir) == 1 then',
            '    pcall(function() vim.opt.rtp:append(ts_dir) end)',
            '  end',
            'end',
            'local function pts_get_clients(b)',
            '  if vim.lsp.get_clients then return vim.lsp.get_clients({ bufnr = b }) end',
            '  if vim.lsp.get_active_clients then return vim.lsp.get_active_clients({ bufnr = b }) end',
            '  return {}',
            'end',
            'function _G.pts_intel_caps(buf)',
            '  local b = (buf and vim.api.nvim_buf_is_valid(buf)) and buf or vim.api.nvim_get_current_buf()',
            '  local clients = pts_get_clients(b)',
            '  local names = {}',
            '  for _, c in ipairs(clients) do table.insert(names, c.name or "lsp") end',
            '  local has_cmp = pcall(require, "cmp")',
            '  local ft = vim.bo[b].filetype or ""',
            '  local has_ts = false',
            '  if ft ~= "" then',
            '    local lang = ft',
            '    pcall(function()',
            '      if vim.treesitter.language and vim.treesitter.language.get_lang then',
            '        lang = vim.treesitter.language.get_lang(ft) or ft',
            '      end',
            '      local ok = pcall(vim.treesitter.get_parser, b, lang)',
            '      has_ts = ok',
            '    end)',
            '  end',
            '  return { hasLsp = #names > 0, lspNames = names, hasCmp = has_cmp, hasTreesitter = has_ts }',
            'end',
            'function _G.pts_lsp_diagnostics(buf)',
            '  local b = (buf and vim.api.nvim_buf_is_valid(buf)) and buf or vim.api.nvim_get_current_buf()',
            '  local ok, raw = pcall(vim.diagnostic.get, b)',
            '  if not ok or type(raw) ~= "table" then return {} end',
            '  local out = {}',
            '  for _, d in ipairs(raw) do',
            '    table.insert(out, {',
            '      line = (d.lnum or 0) + 1,',
            '      col = (d.col or 0) + 1,',
            '      endLine = (d.end_lnum or d.lnum or 0) + 1,',
            '      endCol = (d.end_col or ((d.col or 0) + 1)) + 1,',
            '      severity = d.severity or 1,',
            '      message = d.message or "",',
            '      source = d.source or "nvim-lsp",',
            '      code = d.code,',
            '    })',
            '  end',
            '  return out',
            'end',
            'function _G.pts_lsp_hover(buf, line, col)',
            '  local b = (buf and vim.api.nvim_buf_is_valid(buf)) and buf or vim.api.nvim_get_current_buf()',
            '  local clients = pts_get_clients(b)',
            '  if #clients == 0 then return nil end',
            '  local params = { textDocument = vim.lsp.util.make_text_document_params(b), position = { line = math.max(0, (line or 1) - 1), character = math.max(0, col or 0) } }',
            '  local res = vim.lsp.buf_request_sync(b, "textDocument/hover", params, 900)',
            '  if type(res) ~= "table" then return nil end',
            '  for _, item in pairs(res) do',
            '    if item and item.result and item.result.contents then',
            '      local lines = vim.lsp.util.convert_input_to_markdown_lines(item.result.contents)',
            '      local text = table.concat(lines or {}, "\\n")',
            '      if text ~= "" then return text end',
            '    end',
            '  end',
            '  return nil',
            'end',
            'function _G.pts_lsp_completions(buf, line, col)',
            '  local b = (buf and vim.api.nvim_buf_is_valid(buf)) and buf or vim.api.nvim_get_current_buf()',
            '  local has_cmp = pcall(require, "cmp")',
            '  local clients = pts_get_clients(b)',
            '  if #clients == 0 then return { source = has_cmp and "nvim-cmp" or "nvim-lsp", items = {} } end',
            '  local params = { textDocument = vim.lsp.util.make_text_document_params(b), position = { line = math.max(0, (line or 1) - 1), character = math.max(0, col or 0) } }',
            '  local res = vim.lsp.buf_request_sync(b, "textDocument/completion", params, 900)',
            '  local items = {}',
            '  if type(res) == "table" then',
            '    for _, item in pairs(res) do',
            '      local result = item and item.result',
            '      local list = (result and result.items) or (type(result) == "table" and result) or {}',
            '      for _, ci in ipairs(list) do',
            '        if type(ci) == "table" and ci.label then',
            '          local doc = type(ci.documentation) == "string" and ci.documentation or (type(ci.documentation) == "table" and ci.documentation.value or "")',
            '          table.insert(items, {',
            '            label = tostring(ci.label),',
            '            kind = ci.kind or 6,',
            '            detail = ci.detail and tostring(ci.detail) or "",',
            '            documentation = tostring(doc or ""),',
            '            insertText = (type(ci.insertText) == "string" and ci.insertText ~= "") and ci.insertText or tostring(ci.label),',
            '            source = has_cmp and "nvim-cmp" or "nvim-lsp",',
            '          })',
            '          if #items >= 60 then break end',
            '        end',
            '      end',
            '      if #items >= 60 then break end',
            '    end',
            '  end',
            '  return { source = has_cmp and "nvim-cmp" or "nvim-lsp", items = items }',
            'end',
            'local function pts_norm_capture(name)',
            '  local n = tostring(name or ""):lower()',
            '  if n:match("^comment") then return "comment" end',
            '  if n:match("^keyword") or n:match("^conditional") or n:match("^repeat") or n:match("^include") or n:match("^exception") then return "keyword" end',
            '  if n:match("^string") or n:match("^character") then return "string" end',
            '  if n:match("^number") or n:match("^float") or n:match("^boolean") then return "number" end',
            '  if n:match("^function") or n:match("^method") or n:match("^constructor") then return "function" end',
            '  if n:match("^type") or n:match("^namespace") or n:match("^module") then return "type" end',
            '  if n:match("^property") or n:match("^field") or n:match("^attribute") or n:match("^variable%.member") then return "property" end',
            '  if n:match("^constant") then return "constant" end',
            '  if n:match("^operator") then return "operator" end',
            '  if n:match("^variable") then return "variable" end',
            '  return nil',
            'end',
            'function _G.pts_treesitter_highlights(buf, start_line, end_line, lang_hint)',
            '  local b = (buf and vim.api.nvim_buf_is_valid(buf)) and buf or vim.api.nvim_get_current_buf()',
            '  local lang = lang_hint',
            '  if not lang or lang == "" then lang = vim.bo[b].filetype or "" end',
            '  pcall(function()',
            '    if vim.treesitter.language and vim.treesitter.language.get_lang then',
            '      lang = vim.treesitter.language.get_lang(lang) or lang',
            '    end',
            '  end)',
            '  if not lang or lang == "" then return { active = false, lang = "", tokens = {} } end',
            '  local ok_p, parser = pcall(vim.treesitter.get_parser, b, lang)',
            '  if not ok_p or not parser then return { active = false, lang = lang, tokens = {} } end',
            '  local trees = parser:parse()',
            '  if not trees or not trees[1] then return { active = false, lang = lang, tokens = {} } end',
            '  local root = trees[1]:root()',
            '  local ok_q, query = pcall(vim.treesitter.query.get, lang, "highlights")',
            '  if not ok_q or not query then return { active = false, lang = lang, tokens = {} } end',
            '  local s0 = math.max(0, (start_line or 1) - 1)',
            '  local e0 = math.max(s0 + 1, end_line or 200)',
            '  local tokens = {}',
            '  for id, node in query:iter_captures(root, b, s0, e0) do',
            '    local grp = pts_norm_capture(query.captures[id])',
            '    if grp then',
            '      local sr, sc, er, ec = node:range()',
            '      if sr == er and ec > sc and sr >= s0 and sr < e0 then',
            '        table.insert(tokens, { line = sr + 1, startCol = sc, endCol = ec, group = grp })',
            '        if #tokens >= 1500 then break end',
            '      end',
            '    end',
            '  end',
            '  return { active = #tokens > 0, lang = lang, tokens = tokens }',
            'end',
        ].join('\n');

        await this.request('nvim_exec_lua', [luaHook, []]);
    }

    private async _applyLuaOptionsAndKeymaps(): Promise<void> {
        if (!this._proc || this._proc.killed) return;
        const s = this._settings;
        const luaApply = [
            'local opts = ...',
            'vim.opt.swapfile = false',
            'vim.opt.hidden = true',
            'vim.opt.timeout = true',
            'vim.opt.timeoutlen = 450',
            'vim.opt.ttimeoutlen = 10',
            'vim.opt.tabstop = opts.tabSize',
            'vim.opt.softtabstop = opts.tabSize',
            'vim.opt.shiftwidth = opts.tabSize',
            'vim.opt.expandtab = opts.insertSpaces',
            'vim.opt.ignorecase = opts.ignoreCase',
            'vim.opt.smartcase = opts.smartCase',
            'vim.opt.hlsearch = opts.hlSearch',
            'vim.opt.incsearch = opts.incSearch',
            'vim.opt.scrolloff = opts.scrolloff',
            'if opts.clipboardUnnamedPlus then vim.opt.clipboard = "unnamedplus" else vim.opt.clipboard = "" end',
            'vim.g.mapleader = opts.leaderKey',
            'for _, km in ipairs(opts.syncedKeymaps or {}) do',
            '  pcall(vim.keymap.set, km.mode, km.lhs, km.rhs, { silent = true, remap = false })',
            'end',
        ].join('\n');

        await this.request('nvim_exec_lua', [
            luaApply,
            [
                {
                    tabSize: s.tabSize,
                    insertSpaces: s.insertSpaces,
                    ignoreCase: s.ignoreCase,
                    smartCase: s.smartCase,
                    hlSearch: s.hlSearch,
                    incSearch: s.incSearch,
                    scrolloff: s.scrolloff,
                    clipboardUnnamedPlus: s.clipboardUnnamedPlus,
                    leaderKey: s.leaderKey || ' ',
                    syncedKeymaps: s.syncedKeymaps || [],
                },
            ],
        ]);
    }

    public async openFile(
        filePath: string,
        content: string,
        options?: {
            nvimPath?: string;
            cwd?: string;
            stripXdg?: boolean;
            cursorLine?: number;
            cursorCol?: number;
            settings?: EditorSettings;
        }
    ): Promise<NvimBufferUpdateEvent | null> {
        await this.start(options);
        if (!this._proc) return null;

        this._syncLock = true;
        try {
            const norm = filePath.replace(/\\/g, '/');
            await this.request('nvim_command', [`silent! edit ${escapeVimPath(norm)}`]);
            const buf = await this.request('nvim_get_current_buf', []);
            const bufKey = extractBufKey(buf);
            this._activeBufHandle = buf;
            this._activeFile = filePath;
            this._lastChangedTick = -1;
            this._cmdline = '';
            this._cmdlinePos = 0;

            const splitLines = content.split(/\r\n|\r|\n/);
            this._lines = splitLines;
            await this.request('nvim_buf_set_lines', [buf, 0, -1, false, splitLines]);
            await this.request('nvim_buf_set_option', [buf, 'buftype', 'acwrite']);
            await this.request('nvim_buf_set_option', [buf, 'modified', false]);

            if (!this._attachedBuffers.has(bufKey)) {
                await this.request('nvim_buf_attach', [buf, false, {}]);
                this._attachedBuffers.add(bufKey);
            }

            if (options?.cursorLine) {
                const line = Math.max(1, Math.min(splitLines.length, options.cursorLine));
                const col = Math.max(0, options.cursorCol || 0);
                await this.request('nvim_win_set_cursor', [0, [line, col]]);
            }

            return await this._fetchSnapshot(true);
        } finally {
            this._syncLock = false;
        }
    }

    public async syncContent(filePath: string, content: string): Promise<void> {
        if (!this._proc || this._activeBufHandle === null || this._activeFile !== filePath) {
            return;
        }
        const splitLines = content.split(/\r\n|\r|\n/);
        if (splitLines.join('\n') === this._lines.join('\n')) {
            return;
        }
        this._syncLock = true;
        try {
            this._lines = splitLines;
            await this.request('nvim_buf_set_lines', [this._activeBufHandle, 0, -1, false, splitLines]);
            this._lastChangedTick = -1;
        } finally {
            this._syncLock = false;
        }
    }

    public sendInput(keys: string): Promise<NvimBufferUpdateEvent | null> {
        const task = this._inputChain.then(() => this._sendInputInternal(keys));
        this._inputChain = task.catch(() => null);
        return task;
    }

    private async _sendInputInternal(keys: string): Promise<NvimBufferUpdateEvent | null> {
        if (!this._proc || this._activeBufHandle === null) return null;

        await this.request('nvim_input', [keys]);
        const modeInfo = await this.request('nvim_get_mode', []);
        const rawMode = String(modeInfo?.mode || 'n');
        const blocking = Boolean(modeInfo?.blocking);

        if (blocking || rawMode.startsWith('c')) {
            // Give Neovim 1 short tick to flush ext_cmdline redraw notifications over stdout
            await new Promise((r) => setTimeout(r, 4));
            const mode = rawMode.startsWith('c') ? 'COMMAND' : formatNvimMode(rawMode);
            this._mode = mode;
            return {
                filePath: this._activeFile,
                cursor: { ...this._lastCursor },
                visualAnchor: this._lastVisualAnchor,
                visualMode: this._lastVisualMode,
                mode,
                cmdline: this._cmdline,
                cmdlinePos: this._cmdlinePos,
                searchPattern: this._activeCmdlineSearchPattern() ?? this._searchPattern,
                marks: this._marks,
                statusMessage: this._statusMessage,
                blocking,
            };
        }

        return this._fetchSnapshot(false);
    }

    public async setCursor(line: number, col: number): Promise<NvimBufferUpdateEvent | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        const clampedLine = Math.max(1, Math.min(Math.max(1, this._lines.length), line));
        const clampedCol = Math.max(0, col);
        await this.request('nvim_win_set_cursor', [0, [clampedLine, clampedCol]]);
        return this._fetchSnapshot(false);
    }

    public async runCommand(cmd: string): Promise<NvimBufferUpdateEvent | null> {
        if (!this._proc) return null;
        await this.request('nvim_command', [cmd]);
        return this._fetchSnapshot(false);
    }

    public async getIntelCapabilities(): Promise<{
        hasLsp: boolean;
        lspNames: string[];
        hasCmp: boolean;
        hasTreesitter: boolean;
    }> {
        if (!this._proc || this._activeBufHandle === null) {
            return { hasLsp: false, lspNames: [], hasCmp: false, hasTreesitter: false };
        }
        try {
            const res = await this.request('nvim_exec_lua', [
                'return _G.pts_intel_caps(...)',
                [this._activeBufHandle],
            ]);
            return {
                hasLsp: Boolean(res?.hasLsp),
                lspNames: Array.isArray(res?.lspNames) ? res.lspNames.map(String) : [],
                hasCmp: Boolean(res?.hasCmp),
                hasTreesitter: Boolean(res?.hasTreesitter),
            };
        } catch {
            return { hasLsp: false, lspNames: [], hasCmp: false, hasTreesitter: false };
        }
    }

    public async queryLspDiagnostics(): Promise<CodeDiagnostic[] | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        try {
            const raw = await this.request('nvim_exec_lua', [
                'return _G.pts_lsp_diagnostics(...)',
                [this._activeBufHandle],
            ]);
            if (!Array.isArray(raw)) return [];
            return raw.map((d: any) => {
                const line = Number(d.line || 1);
                const col = Number(d.col || 1);
                const endLine = Number(d.endLine || line);
                const endCol = Number(d.endCol || col + 1);
                const from = this._lineColToOffset(line, col - 1);
                const to = Math.max(from + 1, this._lineColToOffset(endLine, endCol - 1));
                const severity: CodeDiagnostic['severity'] =
                    d.severity === 2 ? 'warning' : d.severity === 3 || d.severity === 4 ? 'info' : 'error';
                return {
                    from,
                    to,
                    line,
                    column: col,
                    severity,
                    message: String(d.message || ''),
                    source: String(d.source || 'nvim-lsp'),
                    code: d.code,
                };
            });
        } catch {
            return null;
        }
    }

    public async queryLspHover(line: number, col: number): Promise<HoverInfoResult | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        try {
            const text = await this.request('nvim_exec_lua', [
                'return _G.pts_lsp_hover(...)',
                [this._activeBufHandle, Math.max(1, line), Math.max(0, col)],
            ]);
            if (typeof text !== 'string' || !text.trim()) return null;
            const offset = this._lineColToOffset(line, col);
            return {
                contents: text.trim(),
                from: offset,
                to: offset + 1,
            };
        } catch {
            return null;
        }
    }

    public async queryLspCompletions(
        line: number,
        col: number
    ): Promise<{ source: 'nvim-cmp' | 'nvim-lsp'; items: CodeCompletionItem[] } | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        try {
            const res = await this.request('nvim_exec_lua', [
                'return _G.pts_lsp_completions(...)',
                [this._activeBufHandle, Math.max(1, line), Math.max(0, col)],
            ]);
            const rawItems = Array.isArray(res?.items) ? res.items : [];
            if (rawItems.length === 0) return null;
            const src: 'nvim-cmp' | 'nvim-lsp' = res?.source === 'nvim-cmp' ? 'nvim-cmp' : 'nvim-lsp';
            return {
                source: src,
                items: rawItems.map((ci: any) => ({
                    label: String(ci.label || ''),
                    kind: lspNumericKindToString(Number(ci.kind || 6)),
                    detail: String(ci.detail || src),
                    documentation: String(ci.documentation || ''),
                    insertText: String(ci.insertText || ci.label || ''),
                    source: src,
                })),
            };
        } catch {
            return null;
        }
    }

    public async queryTreeSitterHighlights(
        startLine: number,
        endLine: number,
        langHint?: string
    ): Promise<TreeSitterHighlightsResult | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        try {
            const res = await this.request('nvim_exec_lua', [
                'return _G.pts_treesitter_highlights(...)',
                [this._activeBufHandle, Math.max(1, startLine), Math.max(startLine, endLine), langHint || ''],
            ]);
            if (!res || !res.active || !Array.isArray(res.tokens)) {
                return {
                    active: false,
                    backend: 'lezer-fallback',
                    lang: String(res?.lang || langHint || ''),
                    tokens: [],
                };
            }
            const tokens: TreeSitterToken[] = res.tokens.map((t: any) => ({
                line: Number(t.line || 1),
                startCol: Math.max(0, Number(t.startCol || 0)),
                endCol: Math.max(0, Number(t.endCol || 0)),
                group: String(t.group || 'variable'),
            }));
            return {
                active: tokens.length > 0,
                backend: tokens.length > 0 ? 'nvim-treesitter' : 'lezer-fallback',
                lang: String(res.lang || langHint || ''),
                tokens,
            };
        } catch {
            return null;
        }
    }

    private _lineColToOffset(line: number, col: number): number {
        const idx = Math.max(0, Math.min(this._lines.length - 1, line - 1));
        let off = 0;
        for (let i = 0; i < idx; i++) {
            off += this._lines[i].length + 1;
        }
        return off + Math.max(0, Math.min((this._lines[idx] || '').length, col));
    }

    public async getBufferSnapshot(): Promise<NvimBufferUpdateEvent | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        const modeInfo = await this.request('nvim_get_mode', []);
        if (modeInfo?.blocking || String(modeInfo?.mode || '').startsWith('c')) {
            return {
                filePath: this._activeFile,
                content: this._lines.join('\n'),
                cursor: { ...this._lastCursor },
                visualAnchor: this._lastVisualAnchor,
                visualMode: this._lastVisualMode,
                mode: String(modeInfo?.mode || '').startsWith('c') ? 'COMMAND' : this._mode,
                cmdline: this._cmdline,
                cmdlinePos: this._cmdlinePos,
                searchPattern: this._activeCmdlineSearchPattern() ?? this._searchPattern,
                marks: this._marks,
                statusMessage: this._statusMessage,
                blocking: Boolean(modeInfo?.blocking),
            };
        }
        return this._fetchSnapshot(true);
    }

    private async _fetchSnapshot(forceContent: boolean): Promise<NvimBufferUpdateEvent | null> {
        if (!this._proc || this._activeBufHandle === null) return null;
        const tickArg = forceContent ? -1 : this._lastChangedTick;
        let snap: any;
        try {
            snap = await this.request('nvim_exec_lua', [
                'return _G.pts_snapshot(...)',
                [this._activeBufHandle, tickArg],
            ]);
        } catch (err: any) {
            const msg = String(err?.message || err || '');
            if (msg.includes('pts_snapshot') || msg.includes('nil value')) {
                await this._injectLuaBootstrap();
                snap = await this.request('nvim_exec_lua', [
                    'return _G.pts_snapshot(...)',
                    [this._activeBufHandle, -1],
                ]);
            } else {
                throw err;
            }
        }
        if (!snap || typeof snap !== 'object') return null;

        const rawMode = String(snap.mode || 'n');
        this._mode = formatNvimMode(rawMode);
        this._lastCursor = { line: snap.line || 1, col: snap.col || 0 };
        this._lastVisualMode = extractVisualMode(rawMode);
        this._lastVisualAnchor = snap.vpos ? { line: snap.vpos.line || 1, col: snap.vpos.col || 0 } : null;
        this._marks = Array.isArray(snap.marks) ? snap.marks : [];
        this._searchPattern = typeof snap.search === 'string' ? snap.search : '';

        let contentOut: string | undefined;
        if (Array.isArray(snap.lines)) {
            this._lines = snap.lines;
            contentOut = this._lines.join('\n');
        } else if (forceContent) {
            contentOut = this._lines.join('\n');
        }
        if (typeof snap.tick === 'number') {
            this._lastChangedTick = snap.tick;
        }

        const saveReq = this._pendingSaveRequested;
        this._pendingSaveRequested = false;

        return {
            filePath: this._activeFile,
            content: contentOut,
            cursor: { ...this._lastCursor },
            visualAnchor: this._lastVisualAnchor,
            visualMode: this._lastVisualMode,
            mode: this._mode,
            cmdline: this._cmdline,
            cmdlinePos: this._cmdlinePos,
            searchPattern: this._searchPattern,
            marks: this._marks,
            statusMessage: this._statusMessage,
            blocking: Boolean(snap.blocking),
            saveRequested: saveReq || undefined,
        };
    }

    public stop(): void {
        if (this._proc && !this._proc.killed) {
            try {
                this._proc.kill();
            } catch (_) {}
        }
        this._proc = null;
        this._activeBufHandle = null;
        this._attachedBuffers.clear();
        this._lastChangedTick = -1;
        this._cmdline = '';
        this._cmdlinePos = 0;
    }

    public request(method: string, params: any[]): Promise<any> {
        if (!this._proc || !this._proc.stdin) {
            return Promise.reject(new Error('Neovim RPC is not running'));
        }
        const msgid = this._nextMsgId++;
        const frame = this._msgpack.encode([0, msgid, method, params]);

        return new Promise((resolve, reject) => {
            this._pending.set(msgid, { resolve, reject });
            try {
                this._proc!.stdin!.write(Buffer.from(frame));
            } catch (err: any) {
                this._pending.delete(msgid);
                reject(err);
            }
        });
    }

    private async _pumpStdout(proc: ChildProcess): Promise<void> {
        if (!proc.stdout) return;
        try {
            for await (const msg of this._msgpack.decodeMultiStream(proc.stdout)) {
                this._handleIncomingFrame(msg);
            }
        } catch (err: any) {
            if (this._proc === proc) {
                this._lastError = err?.message || String(err);
            }
        }
    }

    private _handleIncomingFrame(msg: any): void {
        if (!Array.isArray(msg) || msg.length < 3) return;
        const type = msg[0];

        if (type === 1) {
            const msgid = msg[1];
            const error = msg[2];
            const result = msg[3];
            const pending = this._pending.get(msgid);
            if (pending) {
                this._pending.delete(msgid);
                if (error) {
                    const errText = Array.isArray(error) ? String(error[1] || error[0]) : String(error);
                    pending.reject(new Error(errText));
                } else {
                    pending.resolve(result);
                }
            }
            return;
        }

        if (type === 0) {
            const msgid = msg[1];
            const reply = this._msgpack.encode([1, msgid, null, null]);
            this._proc?.stdin?.write(Buffer.from(reply));
            return;
        }

        if (type === 2) {
            const method = msg[1];
            const params = msg[2] || [];
            this._handleNotification(method, params);
        }
    }

    private _handleNotification(method: string, params: any[]): void {
        if (method === 'nvim_buf_lines_event') {
            if (this._syncLock) return;
            const [_buf, changedtick, firstline, lastline, linedata] = params;
            const start = Math.max(0, Number(firstline) || 0);
            const end = Number(lastline);
            const replacement = Array.isArray(linedata) ? linedata : [];
            if (end < 0) {
                this._lines = [...replacement];
            } else {
                const deleteCount = Math.max(0, end - start);
                this._lines.splice(start, deleteCount, ...replacement);
            }
            return;
        }

        if (method === 'redraw') {
            this._handleRedrawBatches(params);
            return;
        }

        if (method === 'pts_state') {
            const payload = params[0] || {};
            if (payload.saveRequested) {
                this._pendingSaveRequested = true;
                this.emit('state', {
                    filePath: this._activeFile,
                    cursor: { ...this._lastCursor },
                    visualAnchor: this._lastVisualAnchor,
                    visualMode: this._lastVisualMode,
                    mode: this._mode,
                    cmdline: this._cmdline,
                    cmdlinePos: this._cmdlinePos,
                    searchPattern: this._searchPattern,
                    marks: this._marks,
                    saveRequested: true,
                } as NvimBufferUpdateEvent);
            }
        }
    }

    private _handleRedrawBatches(batches: any[]): void {
        if (!Array.isArray(batches)) return;
        let changed = false;

        for (const batch of batches) {
            if (!Array.isArray(batch) || batch.length === 0) continue;
            const evName = batch[0];
            const calls = batch.slice(1);

            if (evName === 'cmdline_show') {
                const last = calls[calls.length - 1];
                if (Array.isArray(last)) {
                    const [contentChunks, pos, firstc, prompt] = last;
                    const text = Array.isArray(contentChunks)
                        ? contentChunks.map((c: any) => (Array.isArray(c) ? String(c[1] || '') : '')).join('')
                        : '';
                    const prefix = `${firstc || ''}${prompt || ''}`;
                    this._cmdlinePrefixLen = prefix.length;
                    this._cmdline = `${prefix}${text}`;
                    this._cmdlinePos = prefix.length + (Number(pos) || 0);
                    this._mode = 'COMMAND';
                    changed = true;
                }
            } else if (evName === 'cmdline_pos') {
                const last = calls[calls.length - 1];
                if (Array.isArray(last)) {
                    this._cmdlinePos = this._cmdlinePrefixLen + (Number(last[0]) || 0);
                    changed = true;
                }
            } else if (evName === 'cmdline_hide') {
                this._cmdline = '';
                this._cmdlinePrefixLen = 0;
                this._cmdlinePos = 0;
                changed = true;
            } else if (evName === 'mode_change') {
                const last = calls[calls.length - 1];
                if (Array.isArray(last) && typeof last[0] === 'string') {
                    this._mode = formatUiModeName(last[0]);
                    changed = true;
                }
            } else if (evName === 'msg_show') {
                const last = calls[calls.length - 1];
                if (Array.isArray(last)) {
                    const [_kind, contentChunks] = last;
                    const msgText = Array.isArray(contentChunks)
                        ? contentChunks.map((c: any) => (Array.isArray(c) ? String(c[1] || '') : '')).join('').trim()
                        : '';
                    if (msgText) {
                        this._statusMessage = msgText.split(/\r?\n/)[0].slice(0, 120);
                        changed = true;
                    }
                }
            } else if (evName === 'msg_clear') {
                if (this._statusMessage) {
                    this._statusMessage = '';
                    changed = true;
                }
            }
        }

        if (changed) {
            this.emit('state', {
                filePath: this._activeFile,
                cursor: { ...this._lastCursor },
                visualAnchor: this._lastVisualAnchor,
                visualMode: this._lastVisualMode,
                mode: this._mode,
                cmdline: this._cmdline,
                cmdlinePos: this._cmdlinePos,
                searchPattern: this._activeCmdlineSearchPattern() ?? this._searchPattern,
                marks: this._marks,
                statusMessage: this._statusMessage,
            } as NvimBufferUpdateEvent);
        }
    }

    private _activeCmdlineSearchPattern(): string | undefined {
        if (!this._settings.incSearch || !this._cmdline) return undefined;
        if (this._cmdline.startsWith('/') || this._cmdline.startsWith('?')) {
            return this._cmdline.slice(1);
        }
        return undefined;
    }
}

function escapeVimPath(filePath: string): string {
    return filePath.replace(/([ \\%#])/g, '\\$1');
}

function extractBufKey(buf: any): string {
    if (typeof buf === 'number' || typeof buf === 'string') return String(buf);
    if (buf && buf.data) {
        return Array.from(buf.data as Uint8Array).join(',');
    }
    return String(buf);
}

function extractVisualMode(raw: string): 'char' | 'line' | 'block' | null {
    if (!raw) return null;
    const ch = raw[0];
    if (ch === 'v') return 'char';
    if (ch === 'V') return 'line';
    if (ch === '\x16') return 'block';
    return null;
}

function formatNvimMode(raw: string): string {
    if (!raw) return 'NORMAL';
    const ch = raw[0];
    if (ch === 'i') return 'INSERT';
    if (ch === 'v') return 'VISUAL';
    if (ch === 'V') return 'V-LINE';
    if (ch === '\x16') return 'V-BLOCK';
    if (ch === 'R') return 'REPLACE';
    if (ch === 'c') return 'COMMAND';
    return 'NORMAL';
}

function formatUiModeName(uiMode: string): string {
    const m = uiMode.toLowerCase();
    if (m.includes('insert')) return 'INSERT';
    if (m.includes('visual')) return 'VISUAL';
    if (m.includes('replace')) return 'REPLACE';
    if (m.includes('cmdline')) return 'COMMAND';
    return 'NORMAL';
}

function lspNumericKindToString(kind: number): string {
    switch (kind) {
        case 2:
        case 3:
            return 'function';
        case 5:
        case 6:
        case 10:
            return 'property';
        case 7:
        case 8:
        case 22:
            return 'class';
        case 14:
            return 'keyword';
        case 15:
            return 'snippet';
        case 21:
            return 'constant';
        case 9:
            return 'namespace';
        default:
            return 'variable';
    }
}
