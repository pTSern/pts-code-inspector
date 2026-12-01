import { EditorSettings, IdeThemeId } from './types';

export interface ThemePalette {
    id: IdeThemeId;
    label: string;
    isDark: boolean;
    bg: string;
    bgSurface: string;
    bgCrust: string;
    gutterBg: string;
    gutterText: string;
    gutterActiveText: string;
    cursorLine: string;
    selection: string;
    cursor: string;
    text: string;
    muted: string;
    comment: string;
    keyword: string;
    string: string;
    number: string;
    type: string;
    function: string;
    variable: string;
    property: string;
    operator: string;
    constant: string;
    border: string;
    accent: string;
    error: string;
    warning: string;
    info: string;
    ok: string;
}

export const CATPPUCCIN_MACCHIATO: ThemePalette = {
    id: 'catppuccin-macchiato',
    label: 'Catppuccin Macchiato',
    isDark: true,
    bg: '#24273a',
    bgSurface: '#1e2030',
    bgCrust: '#181926',
    gutterBg: '#24273a',
    gutterText: '#6e738d',
    gutterActiveText: '#b7bdf8',
    cursorLine: '#353940',
    selection: 'rgba(138, 173, 244, 0.25)',
    cursor: '#f4dbd6',
    text: '#cad3f5',
    muted: '#8087a2',
    comment: '#6e738d',
    keyword: '#c6a0f6',
    string: '#a6da95',
    number: '#f5a97f',
    type: '#eed49f',
    function: '#8aadf4',
    variable: '#cad3f5',
    property: '#8bd5ca',
    operator: '#91d7e3',
    constant: '#f5a97f',
    border: '#363a4f',
    accent: '#8aadf4',
    error: '#ed8796',
    warning: '#eed49f',
    info: '#91d7e3',
    ok: '#a6da95',
};

export const COCOS_DARK: ThemePalette = {
    id: 'cocos-dark',
    label: 'Cocos Dark',
    isDark: true,
    bg: '#1e1e1e',
    bgSurface: '#252526',
    bgCrust: '#181818',
    gutterBg: '#1e1e1e',
    gutterText: '#767676',
    gutterActiveText: '#d4d4d4',
    cursorLine: '#2a2d2e',
    selection: 'rgba(38, 79, 120, 0.65)',
    cursor: '#aeafad',
    text: '#d4d4d4',
    muted: '#858585',
    comment: '#6a9955',
    keyword: '#c586c0',
    string: '#ce9178',
    number: '#b5cea8',
    type: '#4ec9b0',
    function: '#dcdcaa',
    variable: '#9cdcfe',
    property: '#9cdcfe',
    operator: '#d4d4d4',
    constant: '#4fc1ff',
    border: '#3c3c3c',
    accent: '#fd971f',
    error: '#f44747',
    warning: '#cca700',
    info: '#3794ff',
    ok: '#89d185',
};

export function getThemePalette(themeId: IdeThemeId): ThemePalette {
    return themeId === 'cocos-dark' ? COCOS_DARK : CATPPUCCIN_MACCHIATO;
}

export function buildCm6ThemeExtension(cm6: any, settings: EditorSettings): any[] {
    const p = getThemePalette(settings.theme);
    const { EditorView, HighlightStyle, syntaxHighlighting, tags } = cm6;

    const editorTheme = EditorView.theme(
        {
            '&': {
                backgroundColor: p.bg,
                color: p.text,
                fontFamily: settings.fontFamily,
                fontSize: `${settings.fontSize}px`,
                height: '100%',
            },
            '.cm-scroller': {
                fontFamily: settings.fontFamily,
                lineHeight: '1.5',
                overflow: 'auto',
            },
            '.cm-content': {
                caretColor: p.cursor,
                padding: '6px 0',
            },
            '.cm-cursor, .cm-dropCursor': {
                borderLeftColor: p.cursor,
                borderLeftWidth: '2px',
            },
            '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
                {
                    backgroundColor: p.selection,
                },
            '.cm-activeLine': {
                backgroundColor: settings.cursorLineColor || p.cursorLine,
            },
            '.cm-gutters': {
                backgroundColor: p.gutterBg,
                color: p.gutterText,
                borderRight: `1px solid ${p.border}`,
                userSelect: 'none',
            },
            '.cm-activeLineGutter': {
                backgroundColor: settings.cursorLineColor || p.cursorLine,
                color: p.gutterActiveText,
                fontWeight: '600',
            },
            '.pts-mark-gutter': {
                width: '14px',
                fontSize: '10px',
                textAlign: 'center',
            },
            '.pts-mark-badge': {
                color: p.keyword,
                fontWeight: '700',
                fontSize: '10px',
                lineHeight: '1.5',
            },
            '.pts-nvim-visual-line': {
                backgroundColor: p.selection,
            },
            '.pts-nvim-search-match': {
                backgroundColor: 'rgba(238, 212, 159, 0.25)',
                outline: `1px solid ${p.warning}`,
                borderRadius: '2px',
            },
            '.pts-hover-card': {
                padding: '6px 10px',
                maxWidth: '460px',
                maxHeight: '220px',
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                fontFamily: settings.fontFamily,
                fontSize: '12px',
                backgroundColor: p.bgSurface,
                color: p.text,
                border: `1px solid ${p.accent}`,
                borderRadius: '4px',
            },
            '.cm-foldPlaceholder': {
                backgroundColor: p.bgSurface,
                border: `1px solid ${p.border}`,
                color: p.muted,
                borderRadius: '3px',
                padding: '0 4px',
            },
            '.cm-panels': {
                backgroundColor: p.bgSurface,
                color: p.text,
                borderBottom: `1px solid ${p.border}`,
            },
            '.cm-panels input, .cm-panels button': {
                fontSize: '12px',
            },
            '.cm-searchMatch': {
                backgroundColor: 'rgba(238, 212, 159, 0.22)',
                outline: `1px solid ${p.warning}`,
            },
            '.cm-searchMatch.cm-searchMatch-selected': {
                backgroundColor: 'rgba(138, 173, 244, 0.38)',
            },
            '.cm-tooltip': {
                backgroundColor: p.bgSurface,
                border: `1px solid ${p.border}`,
                color: p.text,
                borderRadius: '4px',
                boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
            },
            '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
                backgroundColor: p.cursorLine,
                color: p.text,
            },
            '.cm-diagnostic-error': {
                borderBottom: `2px wavy ${p.error}`,
            },
            '.cm-diagnostic-warning': {
                borderBottom: `2px wavy ${p.warning}`,
            },
            '.cm-diagnostic-info': {
                borderBottom: `1px dotted ${p.info}`,
            },
            '.cm-vim-panel': {
                backgroundColor: p.bgCrust,
                color: p.text,
                padding: '2px 8px',
                fontFamily: settings.fontFamily,
                fontSize: '12px',
                borderTop: `1px solid ${p.border}`,
            },
            // Neovim Mode Authentic Cursor Styling
            '&.pts-nvim-block .cm-cursorLayer .cm-cursor': {
                opacity: '0 !important',
            },
            '&.pts-nvim-insert .cm-cursor, &.pts-nvim-insert .cm-dropCursor': {
                borderLeftColor: p.ok,
                borderLeftWidth: '2.5px',
            },
            '&.pts-nvim-replace .cm-cursorLayer .cm-cursor': {
                opacity: '0 !important',
            },
            '.pts-nvim-block-char': {
                backgroundColor: `${p.cursor} !important`,
                color: `${p.bgCrust} !important`,
                fontWeight: '700',
                borderRadius: '1px',
            },
            '&.pts-mode-VISUAL .pts-nvim-block-char, &.pts-mode-V-LINE .pts-nvim-block-char, &.pts-mode-V-BLOCK .pts-nvim-block-char': {
                backgroundColor: `${p.keyword} !important`,
                color: `${p.bgCrust} !important`,
            },
            '&.pts-mode-COMMAND .pts-nvim-block-char': {
                backgroundColor: `${p.warning} !important`,
                color: `${p.bgCrust} !important`,
            },
            '.pts-nvim-block-eol': {
                display: 'inline-block',
                width: '1ch',
                height: '1.35em',
                verticalAlign: 'text-bottom',
                backgroundColor: p.cursor,
                borderRadius: '1px',
            },
            '&.pts-mode-VISUAL .pts-nvim-block-eol, &.pts-mode-V-LINE .pts-nvim-block-eol, &.pts-mode-V-BLOCK .pts-nvim-block-eol': {
                backgroundColor: p.keyword,
            },
            '&.pts-mode-COMMAND .pts-nvim-block-eol': {
                backgroundColor: p.warning,
            },
            '.pts-nvim-replace-char': {
                borderBottom: `3px solid ${p.error}`,
                backgroundColor: 'rgba(237, 135, 150, 0.22)',
            },
            '&:not(.cm-focused) .pts-nvim-block-char': {
                backgroundColor: 'transparent !important',
                color: `${p.text} !important`,
                outline: `1.5px solid ${p.cursor}`,
            },
            '&:not(.cm-focused) .pts-nvim-block-eol': {
                backgroundColor: 'transparent',
                outline: `1.5px solid ${p.cursor}`,
            },
        },
        { dark: p.isDark }
    );

    const highlightStyle = HighlightStyle.define([
        { tag: tags.comment, color: p.comment, fontStyle: 'italic' },
        { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: p.keyword },
        { tag: [tags.controlKeyword], color: p.keyword, fontStyle: 'italic' },
        { tag: [tags.string, tags.special(tags.string)], color: p.string },
        { tag: [tags.number, tags.bool, tags.null, tags.atom], color: p.number },
        { tag: [tags.typeName, tags.className, tags.namespace], color: p.type },
        { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: p.function, fontWeight: '600' },
        { tag: [tags.definition(tags.variableName)], color: p.variable },
        { tag: [tags.propertyName, tags.attributeName], color: p.property },
        { tag: [tags.operator, tags.punctuation], color: p.operator },
        { tag: [tags.regexp], color: p.constant },
        { tag: [tags.heading], color: p.function, fontWeight: '700' },
        { tag: [tags.link], color: p.info, textDecoration: 'underline' },
        { tag: [tags.meta], color: p.constant },
    ]);

    return [editorTheme, syntaxHighlighting(highlightStyle)];
}
