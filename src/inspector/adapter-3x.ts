import { detectLanguageFromAsset } from '../core/settings';
import { AssetTargetInfo, EditorSettings } from '../core/types';
import { IDE_SHARED_STYLE, IDE_SHARED_TEMPLATE, ScriptIdeController } from './ide-controller';

declare const Editor: any;

export const template = /* html */ `
<section class="pts-section-3x">
    ${IDE_SHARED_TEMPLATE}
</section>
`;

export const style = /* css */ `
:host {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
}
.pts-section-3x {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    margin-top: 4px;
}
${IDE_SHARED_STYLE}
`;

export const $ = {
    root: '.pts-section-3x',
};

interface Panel3xState {
    controller: ScriptIdeController;
    currentTarget: AssetTargetInfo | null;
    hiddenSiblings: Array<{ panel: HTMLElement; origDisplay: string; origCodeDisplay?: string; origContainerStyle?: string }>;
    onSettingsChanged: (settings: EditorSettings) => void;
    onNvimState: (ev: any) => void;
}

const _panelStates = new WeakMap<any, Panel3xState>();

function restoreSiblings(state: Panel3xState): void {
    for (const item of state.hiddenSiblings) {
        try {
            item.panel.style.display = item.origDisplay;
            const codeEl = item.panel.shadowRoot?.querySelector('ui-code, #code') as HTMLElement | null;
            if (codeEl && item.origCodeDisplay !== undefined) {
                codeEl.style.display = item.origCodeDisplay;
            }
            const jsContainer = item.panel.shadowRoot?.querySelector('.asset-javascript, .asset-effect') as HTMLElement | null;
            if (jsContainer && item.origContainerStyle !== undefined) {
                jsContainer.setAttribute('style', item.origContainerStyle);
            }
        } catch (_) {}
    }
    state.hiddenSiblings = [];
}

function adjustSiblingBuiltins(thisPanelEl: HTMLElement, importer: string, state: Panel3xState): void {
    restoreSiblings(state);
    const parent = thisPanelEl?.parentElement;
    if (!parent) return;

    thisPanelEl.style.flex = '1 1 auto';
    thisPanelEl.style.minHeight = '0';

    const siblings = Array.from(parent.querySelectorAll(':scope > ui-panel')) as HTMLElement[];
    for (const sibling of siblings) {
        if (sibling === thisPanelEl) continue;

        if (importer === 'javascript') {
            // Preserve JS plugin checkboxes, hide redundant read-only #code preview
            const codeEl = sibling.shadowRoot?.querySelector('#code, ui-code') as HTMLElement | null;
            const jsContainer = sibling.shadowRoot?.querySelector('.asset-javascript') as HTMLElement | null;
            const entry = {
                panel: sibling,
                origDisplay: sibling.style.display,
                origCodeDisplay: codeEl ? codeEl.style.display : undefined,
                origContainerStyle: jsContainer ? jsContainer.getAttribute('style') || '' : undefined,
            };
            if (codeEl) codeEl.style.display = 'none';
            if (jsContainer) {
                jsContainer.style.height = 'auto';
                jsContainer.style.flex = '0 0 auto';
            }
            sibling.style.flex = '0 0 auto';
            state.hiddenSiblings.push(entry);
        } else if (importer === 'effect') {
            // Keep shader dropdown + combinations compact above our editor
            const effectContainer = sibling.shadowRoot?.querySelector('.asset-effect') as HTMLElement | null;
            const entry = {
                panel: sibling,
                origDisplay: sibling.style.display,
                origContainerStyle: effectContainer ? effectContainer.getAttribute('style') || '' : undefined,
            };
            sibling.style.flex = '0 0 auto';
            state.hiddenSiblings.push(entry);
        } else {
            // typescript, json, text: replace read-only preview completely
            state.hiddenSiblings.push({
                panel: sibling,
                origDisplay: sibling.style.display,
            });
            sibling.style.display = 'none';
        }
    }
}

export async function ready(this: any): Promise<void> {
    const rootEl = this.$?.root as HTMLElement;
    const shadowRoot = (rootEl?.getRootNode?.() as ShadowRoot) || document;

    const controller = new ScriptIdeController(rootEl, shadowRoot, {
        onDirtyChanged: () => {
            this.dispatch('change');
        },
        onSaved: () => {
            this.dispatch('change');
        },
    });

    const state: Panel3xState = {
        controller,
        currentTarget: null,
        hiddenSiblings: [],
        onSettingsChanged: (settings: EditorSettings) => {
            controller.applySettings(settings);
        },
        onNvimState: (ev: any) => {
            controller.handleNvimStateEvent(ev);
        },
    };
    _panelStates.set(this, state);

    await controller.init();

    if (typeof Editor !== 'undefined' && Editor.Message?.addBroadcastListener) {
        Editor.Message.addBroadcastListener('pts-code-inspector:settings-changed', state.onSettingsChanged);
        Editor.Message.addBroadcastListener('pts-code-inspector:nvim-state', state.onNvimState);
    }
}

export async function update(this: any, assetList: any[], _metaList: any[]): Promise<void> {
    const state = _panelStates.get(this);
    const rootEl = this.$?.root as HTMLElement;
    if (!state || !rootEl) return;

    if (!Array.isArray(assetList) || assetList.length !== 1 || !assetList[0]?.file) {
        rootEl.style.display = 'none';
        restoreSiblings(state);
        state.currentTarget = null;
        return;
    }

    rootEl.style.display = 'flex';
    const asset = assetList[0];
    const target: AssetTargetInfo = {
        uuid: asset.uuid,
        name: asset.displayName || asset.name || 'Script',
        filePath: asset.file,
        url: asset.url,
        importer: asset.importer || 'text',
        readonly: Boolean(asset.readonly),
        language: detectLanguageFromAsset(asset.file, asset.importer),
    };
    state.currentTarget = target;

    if (this.$this) {
        adjustSiblingBuiltins(this.$this, target.importer, state);
    }

    await state.controller.loadTarget(target);
}

export function beforeClose(this: any): boolean {
    const state = _panelStates.get(this);
    if (!state) return true;
    // Cocos asset.js handles Save / Discard / Cancel dialog automatically via isDirty() + apply() + abort().
    return true;
}

export function close(this: any): void {
    const state = _panelStates.get(this);
    if (!state) return;

    restoreSiblings(state);
    if (typeof Editor !== 'undefined' && Editor.Message?.removeBroadcastListener) {
        Editor.Message.removeBroadcastListener('pts-code-inspector:settings-changed', state.onSettingsChanged);
        Editor.Message.removeBroadcastListener('pts-code-inspector:nvim-state', state.onNvimState);
    }
    state.controller.destroy();
    _panelStates.delete(this);
}

export const methods = {
    isDirty(this: any): boolean {
        const state = _panelStates.get(this);
        return Boolean(state?.controller.isDirty());
    },
    canApply(): boolean {
        return true;
    },
    async apply(this: any): Promise<void | boolean> {
        const state = _panelStates.get(this);
        if (!state || !state.controller.isDirty()) return;
        const ok = await state.controller.save();
        if (!ok) return false;
        // Return undefined so asset.js still persists any meta changes (e.g., JS isPlugin toggles)
    },
    abort(this: any): void {
        const state = _panelStates.get(this);
        state?.controller.revert();
    },
    reset(this: any): void {
        const state = _panelStates.get(this);
        if (!state || !state.currentTarget) return;
        // Only reload from disk if not triggered by our own save
        void state.controller.loadTarget(state.currentTarget, false);
    },
};
