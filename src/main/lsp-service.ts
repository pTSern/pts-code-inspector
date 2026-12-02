import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { detectLanguageFromAsset } from '../core/settings';
import {
    CodeCompletionItem,
    CodeDiagnostic,
    CodeIntelStatus,
    CodeLanguage,
    EditorSettings,
    HoverInfoResult,
} from '../core/types';
import { NvimRpcBridge } from './nvim-rpc';
import { TsLanguageServiceManager } from './ts-service';

interface MasonServerSpec {
    id: string;
    binary: string;
    args: string[];
    languages: CodeLanguage[];
}

const MASON_SERVER_SPECS: MasonServerSpec[] = [
    {
        id: 'typescript-language-server',
        binary: 'typescript-language-server',
        args: ['--stdio'],
        languages: ['typescript', 'javascript'],
    },
    {
        id: 'vtsls',
        binary: 'vtsls',
        args: ['--stdio'],
        languages: ['typescript', 'javascript'],
    },
    {
        id: 'vscode-json-language-server',
        binary: 'vscode-json-language-server',
        args: ['--stdio'],
        languages: ['json'],
    },
    {
        id: 'vscode-css-language-server',
        binary: 'vscode-css-language-server',
        args: ['--stdio'],
        languages: ['css'],
    },
    {
        id: 'vscode-html-language-server',
        binary: 'vscode-html-language-server',
        args: ['--stdio'],
        languages: ['html'],
    },
    {
        id: 'marksman',
        binary: 'marksman',
        args: ['server'],
        languages: ['markdown'],
    },
];

export function detectMasonBinDir(customDir?: string): string {
    const candidates: string[] = [];
    if (customDir && customDir.trim()) {
        candidates.push(customDir.trim());
    }
    if (process.platform === 'win32') {
        const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        candidates.push(path.join(localApp, 'nvim-data', 'mason', 'bin'));
        if (process.env.XDG_DATA_HOME) {
            candidates.push(path.join(process.env.XDG_DATA_HOME, 'nvim', 'mason', 'bin'));
        }
    } else {
        const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
        candidates.push(
            path.join(xdg, 'nvim', 'mason', 'bin'),
            path.join(os.homedir(), '.local', 'share', 'nvim', 'mason', 'bin')
        );
    }

    for (const dir of candidates) {
        try {
            if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
                return dir;
            }
        } catch {
            // Ignore unreadable directory.
        }
    }
    return '';
}

export function listMasonBinaries(masonDir: string): string[] {
    if (!masonDir || !fs.existsSync(masonDir)) {
        return [];
    }
    try {
        return fs
            .readdirSync(masonDir)
            .filter((name) => !name.startsWith('.'))
            .sort((a, b) => a.localeCompare(b));
    } catch {
        return [];
    }
}

export function resolveMasonBinary(masonDir: string, binaryName: string): string | null {
    if (!masonDir || !fs.existsSync(masonDir)) {
        return null;
    }
    const candidates =
        process.platform === 'win32'
            ? [`${binaryName}.cmd`, `${binaryName}.exe`, `${binaryName}.bat`, binaryName]
            : [binaryName];
    for (const file of candidates) {
        const full = path.join(masonDir, file);
        if (fs.existsSync(full)) {
            return full;
        }
    }
    return null;
}

function offsetToLineChar(content: string, offset: number): { line: number; character: number } {
    const clamped = Math.max(0, Math.min(content.length, offset));
    const head = content.slice(0, clamped);
    const lines = head.split(/\r\n|\r|\n/);
    return {
        line: lines.length - 1,
        character: lines[lines.length - 1].length,
    };
}

function lineCharToOffset(content: string, line: number, character: number): number {
    const lines = content.split(/\r\n|\r|\n/);
    const lineIdx = Math.max(0, Math.min(lines.length - 1, line));
    let offset = 0;
    for (let i = 0; i < lineIdx; i++) {
        offset += lines[i].length + 1;
    }
    return Math.min(content.length, offset + Math.max(0, Math.min(lines[lineIdx].length, character)));
}

function lspKindToString(kind?: number): string {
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

function formatHoverContents(raw: any): string {
    if (!raw) return '';
    if (typeof raw === 'string') return raw.trim();
    if (Array.isArray(raw)) {
        return raw.map((item) => formatHoverContents(item)).filter(Boolean).join('\n\n').trim();
    }
    if (typeof raw === 'object') {
        if (typeof raw.language === 'string' && typeof raw.value === 'string') {
            const body = raw.value.trim();
            return body ? `\`\`\`${raw.language}\n${body}\n\`\`\`` : '';
        }
        if (typeof raw.value === 'string') {
            return raw.value.trim();
        }
    }
    return '';
}

function quoteCmdArg(arg: string): string {
    if (!arg) return '""';
    if (!/[\s"&|<>^()]/.test(arg)) return arg;
    return `"${arg.replace(/"/g, '\\"')}"`;
}

export class StdioLspClient {
    public readonly serverId: string;
    private readonly _binaryPath: string;
    private readonly _args: string[];
    private readonly _rootDir: string;

    private _proc: ChildProcess | null = null;
    private _initPromise: Promise<boolean> | null = null;
    private _nextId = 1;
    private _pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: any }>();
    private _recvBuf = Buffer.alloc(0);
    private _docs = new Map<string, { version: number; content: string; languageId: string }>();
    private _diagnostics = new Map<string, CodeDiagnostic[]>();
    private _disposed = false;
    private _failed = false;

    constructor(serverId: string, binaryPath: string, args: string[], rootDir: string) {
        this.serverId = serverId;
        this._binaryPath = binaryPath;
        this._args = args;
        this._rootDir = rootDir;
    }

    public isAlive(): boolean {
        return Boolean(this._proc && !this._proc.killed && !this._disposed && !this._failed);
    }

    public async ensureReady(): Promise<boolean> {
        if (this._disposed || this._failed) {
            return false;
        }
        if (this._initPromise) {
            return this._initPromise;
        }
        this._initPromise = this._startAndInit().catch(() => {
            this._failed = true;
            return false;
        });
        return this._initPromise;
    }

    private async _startAndInit(): Promise<boolean> {
        const env: NodeJS.ProcessEnv = { ...process.env };
        delete env.XDG_DATA_HOME;
        delete env.XDG_CACHE_HOME;
        delete env.XDG_STATE_HOME;

        const isCmdShim = process.platform === 'win32' && /\.(cmd|bat)$/i.test(this._binaryPath);
        let proc: ChildProcess;
        if (isCmdShim) {
            const cmdLine = [quoteCmdArg(this._binaryPath), ...this._args.map(quoteCmdArg)].join(' ');
            proc = spawn('cmd.exe', ['/d', '/s', '/c', `"${cmdLine}"`], {
                cwd: this._rootDir,
                env,
                stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true,
                windowsVerbatimArguments: true,
            });
        } else {
            proc = spawn(this._binaryPath, this._args, {
                cwd: this._rootDir,
                env,
                stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true,
            });
        }

        this._proc = proc;
        proc.stdout?.on('data', (chunk: Buffer) => this._onStdoutChunk(chunk));
        proc.on('error', () => {
            this._failed = true;
            this._rejectAllPending('LSP process failed to spawn');
        });
        proc.on('exit', () => {
            if (this._proc === proc) {
                this._proc = null;
            }
            this._rejectAllPending('LSP server exited');
        });

        const rootUri = pathToFileURL(path.resolve(this._rootDir)).toString();
        const initRes = await this._sendRequest('initialize', {
            processId: process.pid,
            rootUri,
            capabilities: {
                textDocument: {
                    completion: {
                        completionItem: {
                            snippetSupport: false,
                            documentationFormat: ['markdown', 'plaintext'],
                        },
                    },
                    hover: {
                        contentFormat: ['markdown', 'plaintext'],
                    },
                    publishDiagnostics: {},
                },
            },
        });
        if (!initRes || this._disposed) {
            return false;
        }
        this._sendNotification('initialized', {});
        return true;
    }

    public async syncDocument(filePath: string, languageId: string, content: string): Promise<string> {
        const uri = pathToFileURL(path.resolve(filePath)).toString();
        const existing = this._docs.get(uri);
        if (!existing) {
            this._docs.set(uri, { version: 1, content, languageId });
            this._sendNotification('textDocument/didOpen', {
                textDocument: {
                    uri,
                    languageId,
                    version: 1,
                    text: content,
                },
            });
        } else if (existing.content !== content) {
            existing.version += 1;
            existing.content = content;
            this._sendNotification('textDocument/didChange', {
                textDocument: {
                    uri,
                    version: existing.version,
                },
                contentChanges: [{ text: content }],
            });
        }
        return uri;
    }

    public getCachedDiagnostics(filePath: string): CodeDiagnostic[] {
        const uri = pathToFileURL(path.resolve(filePath)).toString();
        return this._diagnostics.get(uri) || [];
    }

    public async requestCompletions(
        filePath: string,
        languageId: string,
        content: string,
        offset: number
    ): Promise<CodeCompletionItem[]> {
        if (!(await this.ensureReady())) return [];
        const uri = await this.syncDocument(filePath, languageId, content);
        const pos = offsetToLineChar(content, offset);
        const res = await this._sendRequest('textDocument/completion', {
            textDocument: { uri },
            position: pos,
        });
        const rawList = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        return rawList.slice(0, 60).map((item: any) => ({
            label: String(item.label || ''),
            kind: lspKindToString(item.kind),
            detail: item.detail ? String(item.detail) : `mason:${this.serverId}`,
            documentation: formatHoverContents(item.documentation),
            insertText: typeof item.insertText === 'string' && item.insertText ? item.insertText : String(item.label || ''),
            sortText: item.sortText ? String(item.sortText) : undefined,
            source: 'mason-lsp',
        }));
    }

    public async requestHover(
        filePath: string,
        languageId: string,
        content: string,
        offset: number
    ): Promise<HoverInfoResult | null> {
        if (!(await this.ensureReady())) return null;
        const uri = await this.syncDocument(filePath, languageId, content);
        const pos = offsetToLineChar(content, offset);
        const res = await this._sendRequest('textDocument/hover', {
            textDocument: { uri },
            position: pos,
        });
        const text = formatHoverContents(res?.contents);
        if (!text) return null;
        let from = Math.max(0, offset);
        let to = Math.min(content.length, offset + 1);
        if (res?.range?.start && res?.range?.end) {
            from = lineCharToOffset(content, res.range.start.line, res.range.start.character);
            to = lineCharToOffset(content, res.range.end.line, res.range.end.character);
        }
        return { contents: text, from, to };
    }

    public dispose(): void {
        this._disposed = true;
        this._rejectAllPending('LSP client disposed');
        if (this._proc && !this._proc.killed) {
            try {
                this._sendNotification('exit', {});
            } catch {
                // Ignore notification write errors on close.
            }
            try {
                this._proc.kill();
            } catch {
                // Ignore kill failure.
            }
        }
        this._proc = null;
        this._docs.clear();
        this._diagnostics.clear();
    }

    private _sendRequest(method: string, params: any, timeoutMs = 2500): Promise<any> {
        if (!this._proc || !this._proc.stdin || this._disposed) {
            return Promise.resolve(null);
        }
        const id = this._nextId++;
        const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
        const body = Buffer.from(payload, 'utf-8');
        const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii');

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._pending.delete(id);
                resolve(null);
            }, timeoutMs);
            this._pending.set(id, { resolve, reject, timer });
            try {
                this._proc!.stdin!.write(Buffer.concat([header, body]));
            } catch (err: any) {
                clearTimeout(timer);
                this._pending.delete(id);
                reject(err);
            }
        });
    }

    private _sendNotification(method: string, params: any): void {
        if (!this._proc || !this._proc.stdin || this._disposed) {
            return;
        }
        const payload = JSON.stringify({ jsonrpc: '2.0', method, params });
        const body = Buffer.from(payload, 'utf-8');
        const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii');
        try {
            this._proc.stdin.write(Buffer.concat([header, body]));
        } catch {
            // Ignore write race.
        }
    }

    private _onStdoutChunk(chunk: Buffer): void {
        this._recvBuf = Buffer.concat([this._recvBuf, chunk]);
        while (this._recvBuf.length > 0) {
            const sepIdx = this._recvBuf.indexOf('\r\n\r\n');
            if (sepIdx === -1) break;
            const headerStr = this._recvBuf.slice(0, sepIdx).toString('ascii');
            const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
            if (!m) {
                this._recvBuf = this._recvBuf.slice(sepIdx + 4);
                continue;
            }
            const contentLength = Number(m[1]);
            const bodyStart = sepIdx + 4;
            if (this._recvBuf.length < bodyStart + contentLength) {
                break;
            }
            const bodySlice = this._recvBuf.slice(bodyStart, bodyStart + contentLength).toString('utf-8');
            this._recvBuf = this._recvBuf.slice(bodyStart + contentLength);
            try {
                this._handleMessage(JSON.parse(bodySlice));
            } catch {
                // Ignore malformed JSON frames.
            }
        }
    }

    private _handleMessage(msg: any): void {
        if (!msg || typeof msg !== 'object') return;
        if (typeof msg.id === 'number' && !msg.method) {
            const pending = this._pending.get(msg.id);
            if (pending) {
                clearTimeout(pending.timer);
                this._pending.delete(msg.id);
                pending.resolve(msg.error ? null : msg.result);
            }
            return;
        }

        if (msg.method === 'textDocument/publishDiagnostics' && msg.params?.uri) {
            const uri = String(msg.params.uri);
            const doc = this._docs.get(uri);
            const rawDiags = Array.isArray(msg.params.diagnostics) ? msg.params.diagnostics : [];
            const mapped: CodeDiagnostic[] = rawDiags.map((d: any) => {
                const line = Number(d.range?.start?.line ?? 0) + 1;
                const column = Number(d.range?.start?.character ?? 0) + 1;
                const endLine = Number(d.range?.end?.line ?? d.range?.start?.line ?? 0);
                const endChar = Number(d.range?.end?.character ?? d.range?.start?.character ?? 0);
                const from = doc ? lineCharToOffset(doc.content, line - 1, column - 1) : 0;
                const to = doc ? lineCharToOffset(doc.content, endLine, endChar) : from + 1;
                const sev = d.severity === 2 ? 'warning' : d.severity === 3 || d.severity === 4 ? 'info' : 'error';
                return {
                    from,
                    to: Math.max(from + 1, to),
                    line,
                    column,
                    severity: sev,
                    message: String(d.message || ''),
                    source: d.source ? String(d.source) : this.serverId,
                    code: d.code,
                };
            });
            this._diagnostics.set(uri, mapped);
            return;
        }

        // Answer server-to-client requests cleanly so servers like vtsls/tsserver do not stall
        if (typeof msg.id === 'number' && msg.method) {
            const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: null });
            const body = Buffer.from(payload, 'utf-8');
            const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii');
            try {
                this._proc?.stdin?.write(Buffer.concat([header, body]));
            } catch {
                // Ignore write error.
            }
        }
    }

    private _rejectAllPending(reason: string): void {
        for (const [id, p] of this._pending.entries()) {
            clearTimeout(p.timer);
            p.reject(new Error(reason));
            this._pending.delete(id);
        }
    }
}

export class LspServiceManager {
    private readonly _tsService: TsLanguageServiceManager;
    private readonly _clients = new Map<string, StdioLspClient>();

    constructor(tsService: TsLanguageServiceManager) {
        this._tsService = tsService;
    }

    public async getStatus(
        settings: EditorSettings,
        filePath: string | undefined,
        nvimBridge: NvimRpcBridge
    ): Promise<CodeIntelStatus> {
        const masonDir = detectMasonBinDir(settings.masonBinDir);
        const availableMasonServers = listMasonBinaries(masonDir).filter((name) =>
            MASON_SERVER_SPECS.some((spec) => name.toLowerCase().startsWith(spec.binary))
        );

        let nvimCaps = { hasLsp: false, lspNames: [] as string[], hasCmp: false, hasTreesitter: false };
        if (settings.backendMode === 'nvim-rpc' && nvimBridge.getStatus(settings.nvimPath).running) {
            try {
                nvimCaps = await nvimBridge.getIntelCapabilities();
            } catch {
                // Keep defaults.
            }
        }

        const lang: CodeLanguage = filePath ? detectLanguageFromAsset(filePath) : 'typescript';
        const masonMatch = this._findSpecForLanguage(masonDir, lang);

        let lspBackend: CodeIntelStatus['lspBackend'] = 'none';
        let lspServer = 'None';
        if (settings.enableLsp && nvimCaps.hasLsp) {
            lspBackend = 'nvim-lsp';
            lspServer = nvimCaps.lspNames.join(', ') || 'nvim-lsp';
        } else if (settings.enableLsp && masonMatch) {
            lspBackend = 'mason-lsp';
            lspServer = masonMatch.spec.id;
        } else if (settings.enableTsIntelliSense && (lang === 'typescript' || lang === 'javascript')) {
            lspBackend = 'ts-fallback';
            lspServer = 'typescript-compiler';
        }

        const cmpBackend: CodeIntelStatus['cmpBackend'] = !settings.enableCmp
            ? 'off'
            : settings.backendMode === 'nvim-rpc' && nvimCaps.hasCmp
              ? 'nvim-cmp'
              : 'cm6-cmp';

        const treesitterBackend: CodeIntelStatus['treesitterBackend'] = !settings.enableTreeSitter
            ? 'off'
            : settings.backendMode === 'nvim-rpc' && nvimCaps.hasTreesitter
              ? 'nvim-treesitter'
              : 'lezer-fallback';

        return {
            lspBackend,
            lspServer,
            cmpBackend,
            treesitterBackend,
            masonDir,
            availableMasonServers,
        };
    }

    public async getDiagnostics(
        projectRoot: string,
        filePath: string,
        content: string,
        settings: EditorSettings,
        nvimBridge?: NvimRpcBridge
    ): Promise<CodeDiagnostic[]> {
        if (!filePath) return [];
        const lang = detectLanguageFromAsset(filePath);

        if (settings.enableLsp && settings.backendMode === 'nvim-rpc' && nvimBridge?.getStatus(settings.nvimPath).running) {
            try {
                const nvimDiags = await nvimBridge.queryLspDiagnostics();
                if (Array.isArray(nvimDiags) && nvimDiags.length > 0) {
                    return nvimDiags;
                }
            } catch {
                // Fall through cleanly.
            }
        }

        if (settings.enableLsp) {
            const client = await this._getMasonClientForFile(projectRoot, filePath, settings.masonBinDir);
            if (client) {
                try {
                    await client.syncDocument(filePath, lang, content);
                    const masonDiags = client.getCachedDiagnostics(filePath);
                    if (masonDiags.length > 0) {
                        return masonDiags;
                    }
                } catch {
                    // Fall through to TS fallback.
                }
            }
        }

        if (settings.enableTsIntelliSense && (lang === 'typescript' || lang === 'javascript')) {
            return this._tsService.getDiagnostics(projectRoot, filePath, content);
        }
        return [];
    }

    public async getCompletions(
        projectRoot: string,
        filePath: string,
        content: string,
        offset: number,
        settings: EditorSettings,
        nvimBridge?: NvimRpcBridge
    ): Promise<CodeCompletionItem[]> {
        if (!filePath) return [];
        const lang = detectLanguageFromAsset(filePath);
        const lc = offsetToLineChar(content, offset);

        if (settings.enableCmp && settings.backendMode === 'nvim-rpc' && nvimBridge?.getStatus(settings.nvimPath).running) {
            try {
                const nvimRes = await nvimBridge.queryLspCompletions(lc.line + 1, lc.character);
                if (nvimRes && nvimRes.items.length > 0) {
                    return nvimRes.items;
                }
            } catch {
                // Fall through cleanly.
            }
        }

        if (settings.enableLsp) {
            const client = await this._getMasonClientForFile(projectRoot, filePath, settings.masonBinDir);
            if (client) {
                try {
                    const masonItems = await client.requestCompletions(filePath, lang, content, offset);
                    if (masonItems.length > 0) {
                        return masonItems;
                    }
                } catch {
                    // Fall through to TS fallback.
                }
            }
        }

        if (settings.enableTsIntelliSense && (lang === 'typescript' || lang === 'javascript')) {
            return this._tsService.getCompletions(projectRoot, filePath, content, offset).map((item) => ({
                ...item,
                source: 'ts',
            }));
        }
        return [];
    }

    public async getHover(
        projectRoot: string,
        filePath: string,
        content: string,
        offset: number,
        settings: EditorSettings,
        nvimBridge?: NvimRpcBridge
    ): Promise<HoverInfoResult | null> {
        if (!filePath) return null;
        const lang = detectLanguageFromAsset(filePath);
        const lc = offsetToLineChar(content, offset);

        if (settings.enableLsp && settings.backendMode === 'nvim-rpc' && nvimBridge?.getStatus(settings.nvimPath).running) {
            try {
                const nvimHover = await nvimBridge.queryLspHover(lc.line + 1, lc.character);
                if (nvimHover?.contents) {
                    return nvimHover;
                }
            } catch {
                // Fall through cleanly.
            }
        }

        if (settings.enableLsp) {
            const client = await this._getMasonClientForFile(projectRoot, filePath, settings.masonBinDir);
            if (client) {
                try {
                    const masonHover = await client.requestHover(filePath, lang, content, offset);
                    if (masonHover?.contents) {
                        return masonHover;
                    }
                } catch {
                    // Fall through to TS fallback.
                }
            }
        }

        if (settings.enableTsIntelliSense && (lang === 'typescript' || lang === 'javascript')) {
            return this._tsService.getHover(projectRoot, filePath, content, offset);
        }
        return null;
    }

    public listRelativePaths(filePath: string, prefix: string): CodeCompletionItem[] {
        if (!filePath) return [];
        try {
            const baseDir = path.dirname(path.resolve(filePath));
            const clean = String(prefix || '').replace(/\\/g, '/');
            const lastSlash = clean.lastIndexOf('/');
            const relSub = lastSlash >= 0 ? clean.slice(0, lastSlash + 1) : '';
            const searchDir = path.resolve(baseDir, relSub || '.');
            if (!fs.existsSync(searchDir) || !fs.statSync(searchDir).isDirectory()) {
                return [];
            }

            const entries = fs.readdirSync(searchDir, { withFileTypes: true });
            return entries
                .filter((ent) => !ent.name.startsWith('.') && ent.name !== 'node_modules')
                .slice(0, 40)
                .map((ent) => {
                    const isDir = ent.isDirectory();
                    const bareName = isDir ? `${ent.name}/` : ent.name.replace(/\.(ts|tsx|js|jsx|mjs)$/i, '');
                    return {
                        label: `${relSub}${ent.name}${isDir ? '/' : ''}`,
                        kind: isDir ? 'folder' : 'file',
                        detail: 'cmp-path',
                        insertText: `${relSub}${bareName}`,
                        source: 'path',
                    };
                });
        } catch {
            return [];
        }
    }

    public disposeAll(): void {
        for (const client of this._clients.values()) {
            client.dispose();
        }
        this._clients.clear();
    }

    private _findSpecForLanguage(masonDir: string, lang: CodeLanguage): { spec: MasonServerSpec; binPath: string } | null {
        if (!masonDir) return null;
        for (const spec of MASON_SERVER_SPECS) {
            if (!spec.languages.includes(lang)) continue;
            const binPath = resolveMasonBinary(masonDir, spec.binary);
            if (binPath) {
                return { spec, binPath };
            }
        }
        return null;
    }

    private async _getMasonClientForFile(
        projectRoot: string,
        filePath: string,
        customMasonDir?: string
    ): Promise<StdioLspClient | null> {
        const lang = detectLanguageFromAsset(filePath);
        const masonDir = detectMasonBinDir(customMasonDir);
        const match = this._findSpecForLanguage(masonDir, lang);
        if (!match) return null;

        const key = `${projectRoot}::${match.spec.id}`;
        let client = this._clients.get(key);
        if (client && !client.isAlive()) {
            client.dispose();
            this._clients.delete(key);
            client = undefined;
        }
        if (!client) {
            client = new StdioLspClient(match.spec.id, match.binPath, match.spec.args, projectRoot);
            this._clients.set(key, client);
        }
        const ok = await client.ensureReady();
        if (!ok) {
            client.dispose();
            this._clients.delete(key);
            return null;
        }
        return client;
    }
}
