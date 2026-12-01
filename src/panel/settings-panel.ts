import { bindSettingsPanel, SETTINGS_PANEL_STYLE, SETTINGS_PANEL_TEMPLATE } from './settings-panel-core';

declare const Editor: any;

let _cleanup: (() => void) | null = null;

const rawPanelDef = {
    template: SETTINGS_PANEL_TEMPLATE,
    style: SETTINGS_PANEL_STYLE,
    $: {
        root: '#panel-root',
    },
    ready(this: any) {
        const rootEl = this.$?.root as HTMLElement | undefined;
        if (!rootEl) return;
        _cleanup = bindSettingsPanel(rootEl);
    },
    close() {
        _cleanup?.();
        _cleanup = null;
    },
};

const panelDef =
    typeof Editor !== 'undefined' && typeof Editor.Panel?.define === 'function'
        ? Editor.Panel.define(rawPanelDef)
        : rawPanelDef;

export = panelDef;
