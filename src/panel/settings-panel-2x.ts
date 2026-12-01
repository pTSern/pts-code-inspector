import { bindSettingsPanel, SETTINGS_PANEL_STYLE, SETTINGS_PANEL_TEMPLATE } from './settings-panel-core';

declare const Editor: any;

let _cleanup: (() => void) | null = null;

const panelDef2x = {
    template: SETTINGS_PANEL_TEMPLATE,
    style: SETTINGS_PANEL_STYLE,
    $: {
        root: '#panel-root',
    },
    ready(this: any) {
        const rootEl =
            (this.$?.root as HTMLElement | undefined) ||
            (this.shadowRoot?.querySelector?.('#panel-root') as HTMLElement | undefined) ||
            (this.$el?.querySelector?.('#panel-root') as HTMLElement | undefined);
        if (!rootEl) return;
        _cleanup = bindSettingsPanel(rootEl);
    },
    close() {
        _cleanup?.();
        _cleanup = null;
    },
};

if (typeof Editor !== 'undefined' && typeof Editor.Panel?.extend === 'function') {
    Editor.Panel.extend(panelDef2x);
}

module.exports = panelDef2x;
export default panelDef2x;
