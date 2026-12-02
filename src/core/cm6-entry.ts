// Browser/Renderer bundle entrypoint for CodeMirror 6
// Bundled by bun build into dist/vendor/cm6-bundle.js

export {
    EditorState,
    Compartment,
    StateEffect,
    StateField,
    Annotation,
    RangeSetBuilder,
    Text,
} from '@codemirror/state';

export {
    EditorView,
    keymap,
    lineNumbers,
    highlightActiveLineGutter,
    highlightSpecialChars,
    drawSelection,
    dropCursor,
    rectangularSelection,
    crosshairCursor,
    highlightActiveLine,
    Decoration,
    ViewPlugin,
    WidgetType,
    hoverTooltip,
    showTooltip,
    gutter,
    GutterMarker,
} from '@codemirror/view';

export {
    defaultKeymap,
    history,
    historyKeymap,
    undo,
    redo,
    indentWithTab,
    insertTab,
    indentMore,
    indentLess,
    toggleComment,
    toggleBlockComment,
} from '@codemirror/commands';

export {
    foldGutter,
    indentOnInput,
    syntaxHighlighting,
    defaultHighlightStyle,
    bracketMatching,
    foldKeymap,
    HighlightStyle,
    StreamLanguage,
    indentUnit,
} from '@codemirror/language';

export {
    search,
    searchKeymap,
    openSearchPanel,
    closeSearchPanel,
    highlightSelectionMatches,
} from '@codemirror/search';

export {
    autocompletion,
    completionKeymap,
    closeBrackets,
    closeBracketsKeymap,
    startCompletion,
    moveCompletionSelection,
    acceptCompletion,
    closeCompletion,
    completionStatus,
} from '@codemirror/autocomplete';

export {
    linter,
    lintGutter,
    setDiagnostics,
} from '@codemirror/lint';

export { tags } from '@lezer/highlight';

export { javascript } from '@codemirror/lang-javascript';
export { json } from '@codemirror/lang-json';
export { markdown } from '@codemirror/lang-markdown';
export { html } from '@codemirror/lang-html';
export { css } from '@codemirror/lang-css';
