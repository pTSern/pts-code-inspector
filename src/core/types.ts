export type IdeThemeId = 'catppuccin-macchiato' | 'cocos-dark' | 'cocos';

export type EditorBackendMode = 'cm6' | 'nvim-rpc';

export type LineNumberMode = 'relative' | 'absolute' | 'off';

export type CodeLanguage =
    | 'typescript'
    | 'javascript'
    | 'json'
    | 'markdown'
    | 'effect'
    | 'css'
    | 'html'
    | 'text';

export interface SyncedKeymapRule {
    mode: string;
    lhs: string;
    rhs: string;
}

export interface NvimMarkInfo {
    mark: string;
    line: number;
    col: number;
}

export interface EditorSettings {
    theme: IdeThemeId;
    backendMode: EditorBackendMode;
    fontFamily: string;
    fontSize: number;
    tabSize: number;
    insertSpaces: boolean;
    lineNumbers: LineNumberMode;
    wordWrap: boolean;
    minHeight: number;
    enableTsIntelliSense: boolean;
    enableLsp: boolean;
    enableCmp: boolean;
    enableTreeSitter: boolean;
    masonBinDir: string;
    nvimPath: string;
    nvimStripXdg: boolean;
    nvimConfigDir: string;
    loadUserInitLua: boolean;
    scrolloff: number;
    ignoreCase: boolean;
    smartCase: boolean;
    hlSearch: boolean;
    incSearch: boolean;
    showMarksGutter: boolean;
    clipboardUnnamedPlus: boolean;
    cursorLineColor: string;
    leaderKey: string;
    syncedKeymaps: SyncedKeymapRule[];
    lastNvimSyncAt?: string;
}

export interface NvimConfigSyncResult {
    found: boolean;
    configDir: string;
    syncedFields: string[];
    keymapCount: number;
    settings: EditorSettings;
    message: string;
}

export interface AssetTargetInfo {
    uuid: string;
    name: string;
    filePath: string;
    url: string;
    importer: string;
    readonly: boolean;
    language: CodeLanguage;
}

export interface CodeDiagnostic {
    from: number;
    to: number;
    line: number;
    column: number;
    severity: 'error' | 'warning' | 'info' | 'hint';
    message: string;
    source: string;
    code?: number | string;
}

export interface CodeCompletionItem {
    label: string;
    kind: string;
    detail?: string;
    documentation?: string;
    insertText?: string;
    sortText?: string;
    source?: string;
}

export interface TreeSitterToken {
    line: number;
    startCol: number;
    endCol: number;
    group: string;
}

export interface TreeSitterHighlightsResult {
    active: boolean;
    backend: 'nvim-treesitter' | 'lezer-fallback';
    lang: string;
    tokens: TreeSitterToken[];
}

export interface CodeIntelStatus {
    lspBackend: 'nvim-lsp' | 'mason-lsp' | 'ts-fallback' | 'none';
    lspServer: string;
    cmpBackend: 'nvim-cmp' | 'cm6-cmp' | 'off';
    treesitterBackend: 'nvim-treesitter' | 'lezer-fallback' | 'off';
    masonDir: string;
    availableMasonServers: string[];
}

export interface HoverInfoResult {
    contents: string;
    from: number;
    to: number;
}

export interface EditorCursorState {
    line: number;
    col: number;
    anchor: number;
    head: number;
    selectionCount: number;
    scrollTop: number;
    scrollLeft: number;
    mode: string;
}

export interface CachedDocumentSession {
    uuid: string;
    filePath: string;
    url: string;
    content: string;
    savedContent: string;
    dirty: boolean;
    mtimeMs: number;
    anchor: number;
    head: number;
    scrollTop: number;
    scrollLeft: number;
    externalConflict: boolean;
    lastSelfSaveAt: number;
}

export interface NvimStatusInfo {
    available: boolean;
    running: boolean;
    binaryPath: string;
    version: string;
    mode: string;
    activeFile: string;
    error?: string;
    cmdline?: string;
    statusMessage?: string;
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

export interface IEditorEngineHandlers {
    onDidChange?: (content: string, isExternalSync: boolean) => void;
    onCursorChange?: (cursor: EditorCursorState) => void;
    onModeChange?: (mode: string) => void;
    onSaveRequest?: () => void;
    onFormatRequest?: () => void;
    onFocusChange?: (focused: boolean) => void;
    onNvimKeyInput?: (nvimKey: string) => void;
    onNvimCursorClick?: (line: number, col: number) => void;
    onNvimHoverRequest?: () => void;
    onNvimExCommand?: (command: string) => void;
    onNvimSyncContent?: (content: string) => void;
    onQuitRequest?: () => void;
    provideTsDiagnostics?: (filePath: string, content: string) => Promise<CodeDiagnostic[]>;
    provideTsCompletions?: (
        filePath: string,
        content: string,
        offset: number,
        explicit: boolean
    ) => Promise<CodeCompletionItem[]>;
    providePathCompletions?: (filePath: string, prefix: string) => Promise<CodeCompletionItem[]>;
    provideTreeSitterHighlights?: (
        filePath: string,
        startLine: number,
        endLine: number
    ) => Promise<TreeSitterHighlightsResult | null>;
    provideTsHover?: (filePath: string, content: string, offset: number) => Promise<HoverInfoResult | null>;
}

export interface IEditorEngine {
    mount(container: HTMLElement, shadowRoot: ShadowRoot | Document): void;
    destroy(): void;
    setDocument(params: {
        filePath: string;
        content: string;
        language: CodeLanguage;
        readonly: boolean;
        cursor?: { anchor: number; head: number; scrollTop?: number; scrollLeft?: number };
    }): void;
    applyExternalContent(content: string | undefined, cursor?: { line: number; col: number }): void;
    getContent(): string;
    getCursorState(): EditorCursorState;
    setCursorPosition(line: number, col: number): void;
    scrollByLines(deltaLines: number, moveCursor: boolean): void;
    applySettings(settings: EditorSettings): void;
    setDiagnostics(diagnostics: CodeDiagnostic[]): void;
    runUndo(): boolean;
    runRedo(): boolean;
    openSearch(): void;
    focus(): void;
    refreshLayout(): void;
}

export type JsonValueKind = 'primitive' | 'object' | 'array';

export type JsonPrimitiveHint = 'number' | 'string' | 'boolean' | 'any';

export type JsonFormMode = 'strict' | 'soft';

export interface JsonSchemaField {
    name: string;
    kind: JsonValueKind;
    primitiveHint?: JsonPrimitiveHint;
    tsType: string;
    optional?: boolean;
    defaultValue: any;
    fields?: JsonSchemaField[];
    elementSchema?: JsonSchemaField;
}

export interface JsonFormSchema {
    id: string;
    name: string;
    kind: 'interface' | 'class';
    sourceFile: string;
    fields: JsonSchemaField[];
}

export interface JsonFileFormBinding {
    typeId: string;
    typeName: string;
    sourceFile: string;
    mode: JsonFormMode;
    knownFieldNames?: string[];
}

export interface JsonBindingPayload {
    binding: JsonFileFormBinding | null;
    schema: JsonFormSchema | null;
}
