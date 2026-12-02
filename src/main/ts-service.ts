import * as fs from 'fs';
import * as path from 'path';
import { CodeCompletionItem, CodeDiagnostic, HoverInfoResult } from '../core/types';

export function resolveTypeScriptModule(projectRoot: string): any | null {
    const extRoot = path.resolve(__dirname, '..', '..');
    const candidates = [
        path.join(extRoot, 'node_modules', 'typescript'),
        path.join(extRoot, 'dist', 'vendor', 'typescript.js'),
        path.join(projectRoot, 'extensions', 'pts-core', 'node_modules', 'typescript'),
        path.join(projectRoot, 'extensions', 'pts-asset', 'node_modules', 'typescript'),
        path.join(projectRoot, 'node_modules', 'typescript'),
    ];

    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) {
                // eslint-disable-next-line @typescript-eslint/no-var-requires
                return require(candidate);
            }
        } catch (_) {
            // Try next candidate.
        }
    }

    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require('typescript');
    } catch (_) {
        return null;
    }
}

function normalizePath(p: string): string {
    return path.resolve(p).replace(/\\/g, '/');
}

interface ProjectServiceEntry {
    ts: any;
    service: any;
    files: Map<string, { version: number; content: string }>;
    rootFiles: string[];
    options: any;
    lastConfigRead: number;
}

export class TsLanguageServiceManager {
    private _projects = new Map<string, ProjectServiceEntry>();

    public isAvailable(projectRoot: string): boolean {
        return Boolean(resolveTypeScriptModule(projectRoot));
    }

    public updateDocument(projectRoot: string, filePath: string, content: string): void {
        const entry = this._getOrCreateProject(projectRoot, filePath);
        if (!entry) return;
        const norm = normalizePath(filePath);
        const existing = entry.files.get(norm);
        if (existing) {
            if (existing.content !== content) {
                existing.content = content;
                existing.version++;
            }
        } else {
            entry.files.set(norm, { version: 1, content });
            if (!entry.rootFiles.includes(norm)) {
                entry.rootFiles.push(norm);
            }
        }
    }

    public getDiagnostics(projectRoot: string, filePath: string, content: string): CodeDiagnostic[] {
        const entry = this._getOrCreateProject(projectRoot, filePath);
        if (!entry) return [];

        this.updateDocument(projectRoot, filePath, content);
        const norm = normalizePath(filePath);
        const { ts, service } = entry;

        const program = service.getProgram();
        const sourceFile = program?.getSourceFile(norm);
        if (!sourceFile) return [];

        const rawDiags = [
            ...service.getSyntacticDiagnostics(norm),
            ...service.getSemanticDiagnostics(norm),
        ];

        const results: CodeDiagnostic[] = [];
        for (const diag of rawDiags) {
            if (typeof diag.start !== 'number') continue;
            const from = diag.start;
            const to = from + (typeof diag.length === 'number' ? diag.length : 1);
            const lc = ts.getLineAndCharacterOfPosition(sourceFile, from);
            const message = ts.flattenDiagnosticMessageText(diag.messageText, '\n');

            let severity: CodeDiagnostic['severity'] = 'error';
            if (diag.category === ts.DiagnosticCategory.Warning) severity = 'warning';
            else if (diag.category === ts.DiagnosticCategory.Suggestion || diag.category === ts.DiagnosticCategory.Message) {
                severity = 'info';
            }

            results.push({
                from,
                to,
                line: lc.line + 1,
                column: lc.character + 1,
                severity,
                message,
                source: 'ts',
                code: diag.code,
            });
        }
        return results;
    }

    public getCompletions(
        projectRoot: string,
        filePath: string,
        content: string,
        offset: number
    ): CodeCompletionItem[] {
        const entry = this._getOrCreateProject(projectRoot, filePath);
        if (!entry) return [];

        this.updateDocument(projectRoot, filePath, content);
        const norm = normalizePath(filePath);
        const { service } = entry;

        const info = service.getCompletionsAtPosition(norm, offset, {
            includeCompletionsForModuleExports: true,
            includeCompletionsWithInsertText: true,
        });
        if (!info || !Array.isArray(info.entries)) return [];

        return info.entries.slice(0, 60).map((e: any) => ({
            label: e.name,
            kind: mapTsKindToCmType(e.kind),
            detail: e.kindModifiers ? `${e.kind} (${e.kindModifiers})` : e.kind,
            insertText: e.insertText || e.name,
            sortText: e.sortText,
        }));
    }

    public getHover(
        projectRoot: string,
        filePath: string,
        content: string,
        offset: number
    ): HoverInfoResult | null {
        const entry = this._getOrCreateProject(projectRoot, filePath);
        if (!entry) return null;

        this.updateDocument(projectRoot, filePath, content);
        const norm = normalizePath(filePath);
        const { ts, service } = entry;

        const quick = service.getQuickInfoAtPosition(norm, offset);
        if (!quick) return null;

        const parts: string[] = [];
        const langTag = /\.(jsx?|mjs|cjs)$/i.test(filePath) ? 'javascript' : 'typescript';
        if (quick.displayParts) {
            const sig = ts.displayPartsToString(quick.displayParts).trim();
            if (sig) {
                parts.push(`\`\`\`${langTag}\n${sig}\n\`\`\``);
            }
        }
        if (quick.documentation && quick.documentation.length > 0) {
            const docText = ts.displayPartsToString(quick.documentation).trim();
            if (docText) {
                parts.push(docText);
            }
        }
        if (Array.isArray(quick.tags) && quick.tags.length > 0) {
            for (const tag of quick.tags) {
                const tagName = String(tag?.name || '').trim();
                const tagText = Array.isArray(tag?.text) ? ts.displayPartsToString(tag.text).trim() : String(tag?.text || '').trim();
                if (!tagName) continue;
                if (tagName === 'en' || tagName === 'zh') {
                    parts.push(tagText ? `*@${tagName}*\n${tagText}` : `*@${tagName}*`);
                } else if (tagName === 'example') {
                    if (tagText) {
                        parts.push(tagText.includes('```') ? `**@example**\n\n${tagText}` : `**@example**\n\`\`\`${langTag}\n${tagText}\n\`\`\``);
                    }
                } else if (tagName === 'param' && tagText) {
                    const paramMatch = tagText.match(/^(\S+)\s*[-—]?\s*([\s\S]*)$/);
                    if (paramMatch) {
                        const rest = paramMatch[2] ? ` — ${paramMatch[2]}` : '';
                        parts.push(`**@param** \`${paramMatch[1]}\`${rest}`);
                    } else {
                        parts.push(`**@param** ${tagText}`);
                    }
                } else {
                    parts.push(tagText ? `**@${tagName}** ${tagText}` : `**@${tagName}**`);
                }
            }
        }
        const contents = parts.join('\n\n').trim();
        if (!contents) return null;

        const span = quick.textSpan || { start: offset, length: 1 };
        return {
            contents,
            from: span.start,
            to: span.start + Math.max(1, span.length),
        };
    }

    public formatDocument(
        projectRoot: string,
        filePath: string,
        content: string,
        tabSize = 4,
        insertSpaces = true
    ): string {
        const entry = this._getOrCreateProject(projectRoot, filePath);
        if (!entry) return content;

        this.updateDocument(projectRoot, filePath, content);
        const norm = normalizePath(filePath);
        const { service } = entry;

        const edits = service.getFormattingEditsForDocument(norm, {
            indentSize: tabSize,
            tabSize,
            convertTabsToSpaces: insertSpaces,
            newLineCharacter: '\n',
            insertSpaceAfterCommaDelimiter: true,
            insertSpaceAfterSemicolonInForStatements: true,
            insertSpaceBeforeAndAfterBinaryOperators: true,
            insertSpaceAfterKeywordsInControlFlowStatements: true,
            insertSpaceAfterFunctionKeywordForAnonymousFunctions: true,
            placeOpenBraceOnNewLineForFunctions: false,
            placeOpenBraceOnNewLineForControlBlocks: false,
        });
        if (!edits || edits.length === 0) return content;

        // Apply edits from end to start to preserve offsets
        const sorted = [...edits].sort((a: any, b: any) => b.span.start - a.span.start);
        let result = content;
        for (const edit of sorted) {
            result =
                result.slice(0, edit.span.start) +
                edit.newText +
                result.slice(edit.span.start + edit.span.length);
        }
        return result;
    }

    public disposeProject(projectRoot: string): void {
        const key = normalizePath(projectRoot);
        const entry = this._projects.get(key);
        if (entry) {
            try {
                entry.service.dispose();
            } catch (_) {}
            this._projects.delete(key);
        }
    }

    public disposeAll(): void {
        for (const key of this._projects.keys()) {
            this.disposeProject(key);
        }
    }

    private _getOrCreateProject(projectRoot: string, targetFile: string): ProjectServiceEntry | null {
        const ts = resolveTypeScriptModule(projectRoot);
        if (!ts) return null;

        const key = normalizePath(projectRoot || path.dirname(targetFile));
        const existing = this._projects.get(key);
        if (existing) {
            return existing;
        }

        const config = this._loadCompilerConfig(ts, projectRoot);
        const files = new Map<string, { version: number; content: string }>();
        const rootFiles = new Set<string>(config.fileNames.map(normalizePath));

        // Add Cocos Creator 2.4.x / 3.8.x declarations if present
        const dtsCandidates = [
            path.join(projectRoot, 'creator.d.ts'),
            path.join(projectRoot, 'temp', 'declarations', 'cc.d.ts'),
            path.join(projectRoot, 'temp', 'declarations', 'cc.custom-macro.d.ts'),
            path.join(projectRoot, 'temp', 'declarations', 'cc.env.d.ts'),
            path.join(projectRoot, 'temp', 'declarations', 'jsb.d.ts'),
        ];
        for (const dts of dtsCandidates) {
            if (fs.existsSync(dts)) {
                rootFiles.add(normalizePath(dts));
            }
        }
        rootFiles.add(normalizePath(targetFile));

        const entry: ProjectServiceEntry = {
            ts,
            service: null,
            files,
            rootFiles: Array.from(rootFiles),
            options: config.options,
            lastConfigRead: Date.now(),
        };

        const host = {
            getScriptFileNames: () => entry.rootFiles,
            getScriptVersion: (fileName: string) => {
                const norm = normalizePath(fileName);
                const cached = entry.files.get(norm);
                if (cached) return String(cached.version);
                try {
                    const stat = fs.statSync(fileName);
                    return String(stat.mtimeMs);
                } catch (_) {
                    return '0';
                }
            },
            getScriptSnapshot: (fileName: string) => {
                const norm = normalizePath(fileName);
                const cached = entry.files.get(norm);
                if (cached) {
                    return ts.ScriptSnapshot.fromString(cached.content);
                }
                if (fs.existsSync(fileName)) {
                    return ts.ScriptSnapshot.fromString(fs.readFileSync(fileName, 'utf-8'));
                }
                return undefined;
            },
            getCurrentDirectory: () => projectRoot || path.dirname(targetFile),
            getCompilationSettings: () => entry.options,
            getDefaultLibFileName: (options: any) => ts.getDefaultLibFilePath(options),
            fileExists: ts.sys.fileExists,
            readFile: ts.sys.readFile,
            readDirectory: ts.sys.readDirectory,
            directoryExists: ts.sys.directoryExists,
            getDirectories: ts.sys.getDirectories,
        };

        entry.service = ts.createLanguageService(host, ts.createDocumentRegistry());
        this._projects.set(key, entry);
        return entry;
    }

    private _loadCompilerConfig(ts: any, projectRoot: string): { options: any; fileNames: string[] } {
        const defaultOptions = {
            target: ts.ScriptTarget.ES2019,
            module: ts.ModuleKind.CommonJS,
            allowJs: true,
            checkJs: false,
            experimentalDecorators: true,
            useDefineForClassFields: false,
            moduleResolution: ts.ModuleResolutionKind.NodeJs,
            esModuleInterop: true,
            skipLibCheck: true,
            strict: false,
            noEmit: true,
        };

        if (!projectRoot) {
            return { options: defaultOptions, fileNames: [] };
        }

        const tsconfigPaths = [
            path.join(projectRoot, 'tsconfig.json'),
            path.join(projectRoot, 'temp', 'tsconfig.cocos.json'),
        ];

        let mergedOptions = { ...defaultOptions };
        const fileNames: string[] = [];

        // Load temp/tsconfig.cocos.json first (base paths & cc types in 3.8.x), then project tsconfig.json
        for (const cfgPath of [tsconfigPaths[1], tsconfigPaths[0]]) {
            if (!fs.existsSync(cfgPath)) continue;
            try {
                const raw = ts.readConfigFile(cfgPath, ts.sys.readFile);
                if (raw.error) continue;
                const parsed = ts.parseJsonConfigFileContent(raw.config, ts.sys, path.dirname(cfgPath));
                mergedOptions = { ...mergedOptions, ...parsed.options, noEmit: true, skipLibCheck: true };
                for (const fn of parsed.fileNames || []) {
                    if (!fileNames.includes(fn)) {
                        fileNames.push(fn);
                    }
                }
            } catch (_) {
                // Ignore malformed config and keep defaults.
            }
        }

        return { options: mergedOptions, fileNames: fileNames.slice(0, 400) };
    }
}

function mapTsKindToCmType(kind: string): string {
    switch (kind) {
        case 'function':
        case 'method':
        case 'local function':
            return 'method';
        case 'class':
        case 'interface':
        case 'type':
        case 'enum':
            return 'class';
        case 'property':
        case 'getter':
        case 'setter':
            return 'property';
        case 'keyword':
            return 'keyword';
        case 'module':
        case 'namespace':
            return 'namespace';
        case 'const':
        case 'enum member':
            return 'constant';
        default:
            return 'variable';
    }
}
