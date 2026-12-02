import { detectLanguageFromAsset } from '../core/settings';
import { AssetTargetInfo, EditorSettings } from '../core/types';
import { reportDiagLog } from './host-bridge';
import { IDE_SHARED_STYLE, IDE_SHARED_TEMPLATE, ScriptIdeController } from './ide-controller';

declare const Editor: any;

function getIpcRenderer(): any {
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require('electron')?.ipcRenderer || null;
    } catch (_) {
        return null;
    }
}

function setFocusMgrDisabled(disabled: boolean): void {
    try {
        if (typeof Editor !== 'undefined' && Editor.UI?.FocusMgr) {
            Editor.UI.FocusMgr.disabled = disabled;
        }
    } catch (_) {}
}

function buildTargetInfo2x(target: any): AssetTargetInfo | null {
    if (!target || !target.__path__) return null;
    const assetType = target.__assetType__ || 'text';
    const readonly = Boolean(target.__url__ && String(target.__url__).startsWith('internal://'));
    return {
        uuid: target.uuid || target.metas?.[0]?.uuid || target.__path__,
        name: target.__name__ || 'Script',
        filePath: target.__path__,
        url: target.__url__ || '',
        importer: assetType,
        readonly,
        language: detectLanguageFromAsset(target.__path__, assetType),
    };
}

const INSPECTOR_ICON_MAP: Record<string, string> = {
    typescript: 'unpack://static/icon/assets/typescript.png',
    javascript: 'unpack://static/icon/assets/javascript.png',
    markdown: 'unpack://static/icon/assets/markdown.png',
    effect: 'unpack://static/icon/assets/shader.png',
};

const panelDef: any = {
    dependencies: [
        'packages://inspector/share/meta-header.js',
        'packages://inspector/share/markdown-preview.js',
        'packages://inspector/share/code-preview.js',
    ],

    style: /* css */ `
        .pts-2x-wrap {
            display: flex;
            flex-direction: column;
            flex: 1 1 auto;
            min-height: 0;
            height: 100%;
        }
        .pts-2x-ide {
            display: flex;
            flex-direction: column;
            flex: 1 1 auto;
            min-height: 280px;
            margin-top: 6px;
        }
        .shader-title {
            font-size: 14px;
            margin-bottom: 4px;
            font-weight: bold;
        }
        ${IDE_SHARED_STYLE}
    `,

    template: /* html */ `
        <div class="pts-2x-wrap">
            <cc-meta-header
                :target="target"
                :icon="headerIcon"
            ></cc-meta-header>

            <div class="props" v-if="isJavascript">
                <ui-prop
                    name="Import As Plugin"
                    tooltip="Whether to import this script as a plugin"
                >
                    <ui-checkbox
                        v-value="target.isPlugin"
                        v-values="target.multiValues.isPlugin"
                        :multi-values="multi"
                    ></ui-checkbox>
                </ui-prop>
                <div v-if="target.isPlugin">
                    <ui-prop name="Load In Web">
                        <ui-checkbox
                            v-value="target.loadPluginInWeb"
                            v-values="target.multiValues.loadPluginInWeb"
                            :multi-values="multi"
                        ></ui-checkbox>
                    </ui-prop>
                    <ui-prop name="Load In Editor" v-disabled="!target.loadPluginInWeb">
                        <ui-checkbox
                            v-value="target.loadPluginInEditor"
                            v-values="target.multiValues.loadPluginInEditor"
                            :multi-values="multi"
                        ></ui-checkbox>
                    </ui-prop>
                    <ui-prop name="Load In Native">
                        <ui-checkbox
                            v-value="target.loadPluginInNative"
                            v-values="target.multiValues.loadPluginInNative"
                            :multi-values="multi"
                        ></ui-checkbox>
                    </ui-prop>
                </div>
            </div>

            <div class="pts-2x-ide" v-show="!multi" v-el:idecontainer>
                ${IDE_SHARED_TEMPLATE}
            </div>

            <div class="props" v-if="!multi && isEffect && target.compiledShaders" style="margin-top: 6px;">
                <div v-for="(index, shader) in target.compiledShaders">
                    <ui-section folded>
                        <div slot="header shader-title">Compiled Pass {{index}} Vertex Shader</div>
                        <cc-code-preview type="glsl" :code="shader.glsl1.vert"></cc-code-preview>
                    </ui-section>
                    <ui-section folded>
                        <div slot="header shader-title">Compiled Pass {{index}} Fragment Shader</div>
                        <cc-code-preview type="glsl" :code="shader.glsl1.frag"></cc-code-preview>
                    </ui-section>
                </div>
            </div>
        </div>
    `,

    // IMPORTANT (Cocos 2.4.x): root `data` MUST be a plain object so inspector/panel/index.js can inject target & multi.
    data: {
        _controller: null,
        _initializing: false,
        _ipcCleanup: null,
        _mountRetryTimer: null,
        _mountRetryCount: 0,
    },

    computed: {
        headerIcon(this: any): string {
            const type = this.target?.__assetType__ || 'text';
            return INSPECTOR_ICON_MAP[type] || 'unpack://static/icon/assets/text.png';
        },
        isJavascript(this: any): boolean {
            return this.target?.__assetType__ === 'javascript';
        },
        isEffect(this: any): boolean {
            return this.target?.__assetType__ === 'effect';
        },
    },

    watch: {
        target: {
            handler(this: any) {
                void this._loadCurrentTarget();
            },
        },
        multi: {
            handler(this: any, isMulti: boolean) {
                if (!isMulti) {
                    void this._loadCurrentTarget();
                }
            },
        },
    },

    methods: {
        _clearMountRetry(this: any) {
            if (this._mountRetryTimer) {
                clearTimeout(this._mountRetryTimer);
                this._mountRetryTimer = null;
            }
            this._mountRetryCount = 0;
        },
        _scheduleMountRetry(this: any) {
            if (this._mountRetryTimer || this._controller || this._initializing) return;
            if ((this._mountRetryCount || 0) >= 25) return;
            this._mountRetryCount = (this._mountRetryCount || 0) + 1;
            this._mountRetryTimer = setTimeout(() => {
                this._mountRetryTimer = null;
                if (!this._controller && !this._initializing && this.$els?.idecontainer?.isConnected) {
                    void this._initPanel();
                } else if (!this._controller && !this._initializing && this.$els?.idecontainer && !this.$els.idecontainer.isConnected) {
                    this._scheduleMountRetry();
                }
            }, 32);
        },
        _reportRenderError(this: any, stage: string, err: any, container?: HTMLElement | null) {
            const msg = err?.stack || err?.message || String(err);
            reportDiagLog(stage, msg, 'error');
            try {
                if (typeof Editor !== 'undefined' && typeof Editor.error === 'function') {
                    Editor.error(`[pts-code-inspector] ${stage}:`, msg);
                }
            } catch (_) {}
            if (this._controller && typeof this._controller.showFatalError === 'function') {
                this._controller.showFatalError(`${stage}: ${err?.message || err}`);
                return;
            }
            const root = container || (this.$els?.idecontainer as HTMLElement | undefined);
            const host = root?.querySelector?.('[data-editor-host]') as HTMLElement | null;
            if (host) {
                host.innerHTML = `<div style="padding:10px;color:#ed8796;font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap;">pts-code-inspector error (${stage}): ${String(err?.message || err).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] || c))}</div>`;
            }
        },
        async _loadCurrentTarget(this: any) {
            if (!this._controller || this.multi) return;
            try {
                const info = buildTargetInfo2x(this.target);
                if (!info) {
                    if (this.target && !this.target.__path__) {
                        reportDiagLog(
                            'adapter-2x:target',
                            `Target missing __path__ (assetType=${this.target.__assetType__}, uuid=${this.target.uuid})`,
                            'warn'
                        );
                    }
                    return;
                }
                await this._controller.loadTarget(info);
                if (typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(() => this._controller?.refreshLayout());
                }
            } catch (err) {
                this._reportRenderError('adapter-2x:loadTarget', err);
            }
        },
        resize(this: any) {
            this._controller?.refreshLayout();
        },
        async _onApply(this: any): Promise<boolean | void> {
            if (this._controller && this._controller.isDirty()) {
                const ok = await this._controller.save();
                if (!ok) return false;
            }
        },
        async _initPanel(this: any) {
            const container = this.$els?.idecontainer as HTMLElement;
            // Cocos 2.4.5 calls ready() once inside new Vue(d) BEFORE appending $el into DOM,
            // and calls ready() a second time right after $view.appendChild(el). Skip the detached call.
            if (!container || !container.isConnected) {
                this._scheduleMountRetry();
                return;
            }
            this._clearMountRetry();

            if (this._controller) {
                await this._loadCurrentTarget();
                if (typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(() => this._controller?.refreshLayout());
                }
                return;
            }
            if (this._initializing) return;
            this._initializing = true;

            try {
                const rawRoot = container.getRootNode?.();
                const shadowRoot: ShadowRoot | Document =
                    typeof ShadowRoot !== 'undefined' && rawRoot instanceof ShadowRoot ? rawRoot : document;

                const controller = new ScriptIdeController(container, shadowRoot, {
                    onDirtyChanged: (dirty) => {
                        if (this.target) {
                            this.target.__dirty__ = dirty;
                        }
                    },
                    onFocusChanged: (focused) => {
                        setFocusMgrDisabled(focused);
                    },
                    onSaved: () => {
                        if (this.target) {
                            this.target.__dirty__ = false;
                        }
                    },
                });
                this._controller = controller;
                await controller.init();

                const ipc = getIpcRenderer();
                if (ipc) {
                    const onShortcut = (_ev: any, cmd: string) => {
                        if (cmd === 'save') void controller.save();
                        else if (cmd === 'undo') controller.undo();
                        else if (cmd === 'redo') controller.redo();
                        else if (cmd === 'ctrl-y') controller.handleCtrlY();
                    };
                    const onSettings = (_ev: any, settings: EditorSettings) => {
                        controller.applySettings(settings);
                    };
                    const onNvimState = (_ev: any, payload: any) => {
                        controller.handleNvimStateEvent(payload);
                    };
                    ipc.on('pts-code-inspector:shortcut', onShortcut);
                    ipc.on('pts-code-inspector:settings-changed', onSettings);
                    ipc.on('pts-code-inspector:nvim-state', onNvimState);
                    this._ipcCleanup = () => {
                        ipc.removeListener('pts-code-inspector:shortcut', onShortcut);
                        ipc.removeListener('pts-code-inspector:settings-changed', onSettings);
                        ipc.removeListener('pts-code-inspector:nvim-state', onNvimState);
                    };
                }

                await this._loadCurrentTarget();
                if (typeof requestAnimationFrame === 'function') {
                    requestAnimationFrame(() => this._controller?.refreshLayout());
                }
            } catch (err) {
                this._controller = null;
                this._reportRenderError('adapter-2x:ready', err, container);
            } finally {
                this._initializing = false;
            }
        },
    },

    ready(this: any) {
        return this._initPanel();
    },

    // IMPORTANT (Cocos 2.4.x): root `beforeDestroy` is overwritten by inspector/panel/index.js — cleanup MUST be in `destroyed()`.
    destroyed(this: any) {
        this._clearMountRetry();
        setFocusMgrDisabled(false);
        this._ipcCleanup?.();
        this._ipcCleanup = null;
        this._controller?.destroy();
        this._controller = null;
    },
};

if (typeof Editor !== 'undefined' && typeof Editor.Panel?.extend === 'function') {
    Editor.Panel.extend(panelDef);
}

module.exports = panelDef;
export default panelDef;
