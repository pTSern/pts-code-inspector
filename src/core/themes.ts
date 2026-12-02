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

export const COCOS_EDITOR: ThemePalette = {
    id: 'cocos',
    label: 'Cocos',
    isDark: true,
    bg: '#2b2b2b',
    bgSurface: '#333333',
    bgCrust: '#1f1f1f',
    gutterBg: '#2b2b2b',
    gutterText: '#7a7a7a',
    gutterActiveText: '#cccccc',
    cursorLine: '#353535',
    selection: 'rgba(64, 170, 202, 0.28)',
    cursor: '#cccccc',
    text: '#cccccc',
    muted: '#8f8f8f',
    comment: '#789968',
    keyword: '#c586c0',
    string: '#ce9178',
    number: '#b5cea8',
    type: '#64daaf',
    function: '#e6c07b',
    variable: '#cccccc',
    property: '#65bdd7',
    operator: '#cccccc',
    constant: '#40aaca',
    border: '#424242',
    accent: '#40aaca',
    error: '#d85f6f',
    warning: '#f1a348',
    info: '#65bdd7',
    ok: '#64daaf',
};

export function getThemePalette(themeId: IdeThemeId): ThemePalette {
    if (themeId === 'cocos') return COCOS_EDITOR;
    if (themeId === 'cocos-dark') return COCOS_DARK;
    return CATPPUCCIN_MACCHIATO;
}

export function buildCm6ThemeExtension(cm6: any, settings: EditorSettings): any[] {
    const p = getThemePalette(settings.theme);
    const activeLineBg =
        settings.theme === 'cocos' && settings.cursorLineColor === '#353940'
            ? p.cursorLine
            : settings.cursorLineColor || p.cursorLine;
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
                backgroundColor: activeLineBg,
            },
            '.cm-gutters': {
                backgroundColor: p.gutterBg,
                color: p.gutterText,
                borderRight: `1px solid ${p.border}`,
                userSelect: 'none',
            },
            '.cm-activeLineGutter': {
                backgroundColor: activeLineBg,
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
            '.pts-doc-popup': {
                minWidth: '280px',
                maxWidth: '520px',
                backgroundColor: p.bgSurface,
                color: p.text,
                border: `1px solid ${p.border}`,
                borderRadius: '6px',
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.48)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                pointerEvents: 'auto',
                fontFamily: settings.fontFamily,
            },
            '.pts-doc-popup.is-compact': {
                minWidth: '220px',
                maxWidth: '420px',
                border: 'none',
                boxShadow: 'none',
                borderRadius: '4px',
            },
            '.pts-doc-popup.is-focused': {
                borderColor: p.accent,
                boxShadow: `0 0 0 1px ${p.accent}, 0 12px 32px rgba(0, 0, 0, 0.58)`,
            },
            '.pts-doc-popup-header': {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '4px 8px',
                backgroundColor: p.bgCrust,
                borderBottom: `1px solid ${p.border}`,
                fontSize: '10px',
                userSelect: 'none',
            },
            '.pts-doc-popup-title': {
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
            },
            '.pts-doc-popup-badge': {
                padding: '1px 5px',
                borderRadius: '3px',
                backgroundColor: p.bgSurface,
                color: p.accent,
                border: `1px solid ${p.border}`,
                fontWeight: '700',
                letterSpacing: '0.4px',
            },
            '.pts-doc-popup.is-focused .pts-doc-popup-badge': {
                backgroundColor: p.accent,
                color: p.bgCrust,
                borderColor: p.accent,
            },
            '.pts-doc-popup-status': {
                color: p.accent,
                fontWeight: '700',
            },
            '.pts-doc-popup-right': {
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
            },
            '.pts-doc-popup-hints': {
                color: p.muted,
                fontSize: '10px',
            },
            '.pts-doc-popup-scroll': {
                color: p.muted,
                backgroundColor: p.bgSurface,
                border: `1px solid ${p.border}`,
                borderRadius: '3px',
                padding: '0 4px',
                fontSize: '10px',
            },
            '.pts-doc-popup-close': {
                appearance: 'none',
                border: 'none',
                background: 'transparent',
                color: p.muted,
                cursor: 'pointer',
                fontSize: '13px',
                lineHeight: '1',
                padding: '0 3px',
                borderRadius: '3px',
            },
            '.pts-doc-popup-close:hover': {
                color: p.text,
                backgroundColor: p.bgSurface,
            },
            '.pts-doc-popup-body': {
                padding: '8px 10px',
                maxHeight: '280px',
                overflowY: 'auto',
                overflowX: 'auto',
                outline: 'none',
                fontSize: '12px',
                lineHeight: '1.5',
                userSelect: 'text',
            },
            '.pts-doc-popup.is-compact .pts-doc-popup-body': {
                maxHeight: '240px',
                padding: '6px 8px',
            },
            '.pts-doc-md > :first-child': {
                marginTop: '0',
            },
            '.pts-doc-md > :last-child': {
                marginBottom: '0',
            },
            '.pts-doc-md p': {
                margin: '0 0 6px 0',
                whiteSpace: 'normal',
                wordBreak: 'break-word',
            },
            '.pts-doc-md h1, .pts-doc-md h2, .pts-doc-md h3, .pts-doc-md h4': {
                margin: '8px 0 4px 0',
                color: p.function,
                fontWeight: '700',
                lineHeight: '1.3',
            },
            '.pts-doc-md h1': { fontSize: '14px' },
            '.pts-doc-md h2': { fontSize: '13px' },
            '.pts-doc-md h3, .pts-doc-md h4': { fontSize: '12px' },
            '.pts-doc-md em': {
                color: p.constant,
                fontStyle: 'italic',
            },
            '.pts-doc-md strong': {
                color: p.text,
                fontWeight: '700',
            },
            '.pts-doc-md code': {
                backgroundColor: p.bgCrust,
                color: p.accent,
                padding: '1px 4px',
                borderRadius: '3px',
                fontSize: '11.5px',
                fontFamily: settings.fontFamily,
            },
            '.pts-doc-md ul, .pts-doc-md ol': {
                margin: '4px 0 6px 0',
                paddingLeft: '18px',
            },
            '.pts-doc-md li': {
                margin: '2px 0',
            },
            '.pts-doc-md blockquote': {
                margin: '6px 0',
                padding: '4px 8px',
                borderLeft: `3px solid ${p.border}`,
                backgroundColor: p.bgCrust,
                color: p.muted,
                borderRadius: '0 4px 4px 0',
            },
            '.pts-doc-md hr': {
                border: 'none',
                borderTop: `1px solid ${p.border}`,
                margin: '8px 0',
            },
            '.pts-doc-md a': {
                color: p.info,
                textDecoration: 'underline',
            },
            '.pts-doc-md table': {
                width: '100%',
                borderCollapse: 'collapse',
                margin: '6px 0',
                fontSize: '11.5px',
            },
            '.pts-doc-md th, .pts-doc-md td': {
                border: `1px solid ${p.border}`,
                padding: '3px 6px',
                textAlign: 'left',
            },
            '.pts-doc-md th': {
                backgroundColor: p.bgCrust,
                color: p.function,
            },
            '.pts-doc-md .callout': {
                margin: '6px 0',
                padding: '6px 8px',
                borderRadius: '4px',
                borderLeft: `3px solid ${p.info}`,
                backgroundColor: p.bgCrust,
            },
            '.pts-doc-md .callout.tip': { borderLeftColor: p.ok },
            '.pts-doc-md .callout.warning': { borderLeftColor: p.warning },
            '.pts-doc-md .callout.important': { borderLeftColor: p.keyword },
            '.pts-doc-md .callout.caution': { borderLeftColor: p.error },
            '.pts-doc-md .callout-title': {
                fontSize: '10px',
                fontWeight: '700',
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
                marginBottom: '2px',
                color: p.info,
            },
            '.pts-doc-md .callout.tip .callout-title': { color: p.ok },
            '.pts-doc-md .callout.warning .callout-title': { color: p.warning },
            '.pts-doc-md .callout.important .callout-title': { color: p.keyword },
            '.pts-doc-md .callout.caution .callout-title': { color: p.error },
            '.pts-doc-code': {
                margin: '4px 0 8px 0',
                backgroundColor: p.bgCrust,
                border: `1px solid ${p.border}`,
                borderRadius: '4px',
                overflow: 'hidden',
            },
            '.pts-doc-code-bar': {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '2px 7px',
                borderBottom: `1px solid ${p.border}`,
                backgroundColor: p.bgSurface,
                fontSize: '10px',
            },
            '.pts-doc-code-lang': {
                color: p.muted,
                fontWeight: '700',
                letterSpacing: '0.4px',
            },
            '.pts-doc-copy-btn': {
                appearance: 'none',
                border: `1px solid ${p.border}`,
                backgroundColor: p.bgCrust,
                color: p.muted,
                borderRadius: '3px',
                padding: '1px 5px',
                fontSize: '10px',
                cursor: 'pointer',
            },
            '.pts-doc-copy-btn:hover, .pts-doc-copy-btn.copied': {
                color: p.accent,
                borderColor: p.accent,
            },
            '.pts-doc-pre': {
                margin: '0',
                padding: '6px 8px',
                overflowX: 'auto',
                fontFamily: settings.fontFamily,
                fontSize: '11.5px',
                lineHeight: '1.45',
                whiteSpace: 'pre',
            },
            '.pts-doc-pre code': {
                backgroundColor: 'transparent',
                color: p.text,
                padding: '0',
                fontSize: 'inherit',
            },
            '.pts-doc-md .tok-kw': { color: p.keyword },
            '.pts-doc-md .tok-type': { color: p.type },
            '.pts-doc-md .tok-fn': { color: p.function, fontWeight: '600' },
            '.pts-doc-md .tok-str': { color: p.string },
            '.pts-doc-md .tok-num': { color: p.number },
            '.pts-doc-md .tok-comment': { color: p.comment, fontStyle: 'italic' },
            '.pts-doc-md .tok-const': { color: p.constant },
            '.pts-doc-md .tok-op': { color: p.operator },
            '.pts-doc-md .tok-macro': { color: p.property },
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
            '.cm-tooltip:has(.pts-doc-popup)': {
                backgroundColor: 'transparent',
                border: 'none',
                boxShadow: 'none',
                padding: '0',
            },
            '.cm-tooltip.cm-completionInfo': {
                padding: '0',
                overflow: 'hidden',
            },
            '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
                backgroundColor: p.cursorLine,
                color: p.text,
            },
            '.cm-tooltip-autocomplete .cm-completionDetail': {
                color: p.muted,
                marginLeft: '8px',
                fontStyle: 'italic',
            },
            '.pts-ts-keyword': { color: p.keyword },
            '.pts-ts-function': { color: p.function, fontWeight: '600' },
            '.pts-ts-type': { color: p.type },
            '.pts-ts-string': { color: p.string },
            '.pts-ts-number': { color: p.number },
            '.pts-ts-comment': { color: p.comment, fontStyle: 'italic' },
            '.pts-ts-property': { color: p.property },
            '.pts-ts-constant': { color: p.constant },
            '.pts-ts-operator': { color: p.operator },
            '.pts-ts-variable': { color: p.variable },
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
