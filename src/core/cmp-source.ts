import { buildDocPopupDom } from './doc-popup';
import { CodeCompletionItem, CodeLanguage } from './types';

export interface CmpSourceProviders {
    getLanguage: () => CodeLanguage;
    getFilePath: () => string;
    isCmpEnabled: () => boolean;
    isIntelEnabled: () => boolean;
    provideRemoteCompletions?: (
        filePath: string,
        content: string,
        offset: number,
        explicit: boolean
    ) => Promise<CodeCompletionItem[]>;
    providePathCompletions?: (filePath: string, prefix: string) => Promise<CodeCompletionItem[]>;
}

const COCOS_SNIPPETS: CodeCompletionItem[] = [
    {
        label: 'ccclass',
        kind: 'snippet',
        detail: 'Snippet: @ccclass component class',
        insertText: "@ccclass('NewComponent')\nexport class NewComponent extends Component {\n    start() {\n        \n    }\n}",
        source: 'snippet',
    },
    {
        label: 'property',
        kind: 'snippet',
        detail: 'Snippet: @property decorator field',
        insertText: '@property({ type: Node })\npublic targetNode: Node | null = null;',
        source: 'snippet',
    },
    {
        label: 'comp',
        kind: 'snippet',
        detail: 'Snippet: lifecycle hooks (onLoad/start/update)',
        insertText: 'onLoad() {\n    \n}\n\nstart() {\n    \n}\n\nupdate(dt: number) {\n    \n}',
        source: 'snippet',
    },
    {
        label: 'fn',
        kind: 'snippet',
        detail: 'Snippet: arrow helper function',
        insertText: 'const handler = () => {\n    \n};',
        source: 'snippet',
    },
    {
        label: 'iface',
        kind: 'snippet',
        detail: 'Snippet: TypeScript interface',
        insertText: 'export interface ConfigData {\n    id: string;\n}',
        source: 'snippet',
    },
    {
        label: 'try',
        kind: 'snippet',
        detail: 'Snippet: try / catch block',
        insertText: 'try {\n    \n} catch (err) {\n    console.error(err);\n}',
        source: 'snippet',
    },
    {
        label: 'log',
        kind: 'snippet',
        detail: 'Snippet: console.log',
        insertText: 'console.log();',
        source: 'snippet',
    },
];

function collectBufferWordCompletions(docText: string, cursorPos: number, currentPrefix: string): CodeCompletionItem[] {
    const tokens = new Map<string, number>();
    const rx = /\b[A-Za-z_$][\w$]{2,48}\b/g;
    let match: RegExpExecArray | null;
    while ((match = rx.exec(docText)) !== null) {
        const word = match[0];
        if (word === currentPrefix) continue;
        // Skip token literally under cursor end
        if (match.index <= cursorPos && cursorPos <= match.index + word.length) {
            continue;
        }
        const dist = Math.abs(match.index - cursorPos);
        const prev = tokens.get(word);
        if (prev === undefined || dist < prev) {
            tokens.set(word, dist);
        }
    }

    return Array.from(tokens.entries())
        .sort((a, b) => a[1] - b[1])
        .slice(0, 60)
        .map(([word]) => ({
            label: word,
            kind: 'text',
            insertText: word,
            source: 'buffer',
        }));
}

function sourceTagLabel(source?: string): string {
    switch (source) {
        case 'nvim-cmp':
            return '[CMP]';
        case 'nvim-lsp':
            return '[LSP]';
        case 'mason-lsp':
            return '[Mason]';
        case 'ts':
            return '[TS]';
        case 'path':
            return '[Path]';
        case 'snippet':
            return '[Snip]';
        case 'buffer':
        default:
            return '[Buf]';
    }
}

function sourceBoost(source?: string): number {
    switch (source) {
        case 'nvim-cmp':
            return 50;
        case 'nvim-lsp':
            return 45;
        case 'mason-lsp':
            return 40;
        case 'ts':
            return 35;
        case 'path':
            return 30;
        case 'snippet':
            return 10;
        case 'buffer':
        default:
            return 0;
    }
}

export function buildCmpCompletionSource(providers: CmpSourceProviders) {
    return async (context: any) => {
        if (!providers.isCmpEnabled()) {
            return null;
        }

        const docText = context.state.doc.toString();
        const filePath = providers.getFilePath();
        const lang = providers.getLanguage();

        // Check cmp-path trigger inside quotes like './foo' or '../bar/'
        const pathMatch = context.matchBefore(/['"](\.\.?\/[^'"\s]*)$/);
        if (pathMatch && filePath && providers.providePathCompletions) {
            const rawInside = pathMatch.text.slice(1);
            const pathFrom = pathMatch.from + 1;
            const pathItems = await providers.providePathCompletions(filePath, rawInside).catch(() => []);
            if (pathItems.length > 0) {
                return {
                    from: pathFrom,
                    validFor: /^[^'"\s]*$/,
                    options: pathItems.map((item) => ({
                        label: item.label,
                        type: item.kind === 'folder' ? 'namespace' : 'text',
                        detail: '[Path]',
                        apply: item.insertText || item.label,
                        boost: 30,
                    })),
                };
            }
        }

        const word = context.matchBefore(/[\w$]+/);
        const afterDot = context.matchBefore(/\.\s*[\w$]*$/);
        if (!word && !afterDot && !context.explicit) {
            return null;
        }
        const from = word ? word.from : context.pos;
        const prefix = word ? word.text : '';

        const merged: CodeCompletionItem[] = [];

        if (filePath && providers.provideRemoteCompletions && providers.isIntelEnabled()) {
            try {
                const remote = await providers.provideRemoteCompletions(
                    filePath,
                    docText,
                    context.pos,
                    Boolean(context.explicit)
                );
                if (Array.isArray(remote)) {
                    merged.push(...remote);
                }
            } catch {
                // Keep buffer + snippet fallback alive even if LSP request fails.
            }
        }

        if (!afterDot) {
            if (lang === 'typescript' || lang === 'javascript') {
                merged.push(...COCOS_SNIPPETS);
            }
            merged.push(...collectBufferWordCompletions(docText, context.pos, prefix));
        }

        const deduped = new Map<string, CodeCompletionItem>();
        for (const item of merged) {
            if (!item || !item.label) continue;
            const existing = deduped.get(item.label);
            if (!existing || sourceBoost(item.source) > sourceBoost(existing.source)) {
                deduped.set(item.label, item);
            }
        }

        if (deduped.size === 0) {
            return null;
        }

        return {
            from,
            validFor: /^[\w$]*$/,
            options: Array.from(deduped.values()).map((item) => ({
                label: item.label,
                type: item.kind,
                detail: item.detail ? `${sourceTagLabel(item.source)} ${item.detail}` : sourceTagLabel(item.source),
                info: item.documentation
                    ? () =>
                          buildDocPopupDom({
                              markdown: item.documentation!,
                              language: lang,
                              compact: true,
                          }).root
                    : undefined,
                apply: item.insertText || item.label,
                boost: sourceBoost(item.source),
            })),
        };
    };
}
