// Visual JSON Box Editor CSS (inspired by temp/agents/json_editor.jpg & json_removed_prop.jpg)
// Scoped cleanly to .pts-json-editor for ShadowRoot isolation across Cocos 2.4.x & 3.8.x.

export const JSON_EDITOR_STYLE = /* css */ `
.pts-json-editor {
    display: none;
    flex-direction: column;
    flex: 1 1 auto;
    width: 100%;
    max-width: 100%;
    min-height: 240px;
    overflow: hidden;
    background-color: #1f2328;
    background-image:
        linear-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255, 255, 255, 0.045) 1px, transparent 1px);
    background-size: 16px 16px;
    color: #e6edf3;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    box-sizing: border-box;
    user-select: none;
}

.pts-json-editor.visible {
    display: flex;
}

.pts-json-editor * {
    box-sizing: border-box;
}

.pts-json-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px 10px;
    background: rgba(24, 26, 32, 0.94);
    border-bottom: 1px solid #363c46;
    flex-shrink: 0;
}

.pts-json-bar-group {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    min-width: 0;
}

.pts-json-btn {
    appearance: none;
    border: 1px solid #48505c;
    background: #2c313a;
    color: #e6edf3;
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    line-height: 16px;
    white-space: nowrap;
}

.pts-json-btn:hover:not(:disabled) {
    background: #3a414d;
    border-color: #6b7688;
}

.pts-json-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
}

.pts-json-btn.add {
    background: #356920;
    border-color: #5ca638;
    color: #ffffff;
}

.pts-json-btn.add:hover:not(:disabled) {
    background: #44832a;
}

.pts-json-form-wrap {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: #23272e;
    border: 1px solid #48505c;
    border-radius: 4px;
    padding: 2px 6px;
    max-width: 100%;
    min-width: 0;
    flex: 1 1 auto;
}

.pts-json-form-label {
    font-size: 10.5px;
    font-weight: 700;
    color: #8aadf4;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    flex-shrink: 0;
}

.pts-json-form-select {
    background: #1b1e24;
    color: #e6edf3;
    border: 1px solid #3c434f;
    border-radius: 3px;
    padding: 2px 5px;
    font-size: 11px;
    max-width: 100%;
    min-width: 0;
    flex: 1 1 100px;
    outline: none;
}

.pts-json-form-select:focus {
    border-color: #5ea3e3;
}

.pts-json-mode-seg {
    display: inline-flex;
    border: 1px solid #48505c;
    border-radius: 4px;
    overflow: hidden;
    background: #1b1e24;
}

.pts-json-mode-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: #9aa4b2;
    font-size: 10.5px;
    font-weight: 700;
    padding: 3px 7px;
    cursor: pointer;
}

.pts-json-mode-btn.active[data-form-mode="strict"] {
    background: #c75450;
    color: #ffffff;
}

.pts-json-mode-btn.active[data-form-mode="soft"] {
    background: #4e8d29;
    color: #ffffff;
}

.pts-json-banner {
    display: none;
    padding: 5px 10px;
    font-size: 11px;
    background: rgba(217, 107, 39, 0.2);
    border-bottom: 1px solid rgba(217, 107, 39, 0.45);
    color: #f5c396;
    flex-shrink: 0;
}

.pts-json-banner.visible {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.pts-json-banner.error {
    background: rgba(229, 57, 53, 0.2);
    border-bottom-color: rgba(229, 57, 53, 0.5);
    color: #ffb4b2;
}

.pts-json-canvas {
    flex: 1 1 auto;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 10px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    width: 100%;
    max-width: 100%;
}

/* Root Stack & Nested Object Container Boxes */
.pts-jbox-root-list {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 0;
}

.pts-jbox-object {
    background: rgba(56, 65, 76, 0.92);
    border: 1px solid #6b7685;
    border-radius: 16px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 0;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
}

.pts-jbox-object.depth-nested {
    background: rgba(52, 48, 66, 0.94);
    border-color: #776f8e;
    border-radius: 14px;
    padding: 8px 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 0;
}

.pts-jbox-field-card {
    background: rgba(56, 65, 76, 0.92);
    border: 1px solid #6b7685;
    border-radius: 14px;
    padding: 9px 11px 11px 11px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 0;
    overflow: visible;
}

.pts-jbox-object.depth-nested .pts-jbox-field-card {
    background: rgba(44, 49, 60, 0.88);
    border-color: #5b6475;
    border-radius: 11px;
    padding: 7px 9px 9px 9px;
}

.pts-jbox-obj-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    border-bottom: 1px dashed rgba(255, 255, 255, 0.14);
    padding-bottom: 6px;
}

.pts-jbox-obj-tag {
    font-size: 10px;
    font-weight: 700;
    color: #b4c0cf;
    text-transform: uppercase;
    letter-spacing: 0.4px;
}

/* Fluid Row Grid: Shrinks with Inspector width (vertical scroll only) */
.pts-jbox-row {
    position: relative;
    display: grid;
    grid-template-columns: minmax(64px, 36%) clamp(16px, 6%, 42px) minmax(0, 1fr);
    grid-template-rows: auto auto;
    column-gap: 0;
    row-gap: 5px;
    align-items: start;
    width: 100%;
    max-width: 100%;
    min-width: 0;
}

.pts-jbox-row.is-primitive {
    align-items: center;
}

.pts-jbox-row.is-nested {
    align-items: center;
}

.pts-jbox-row.is-nested > .pts-jbox-key {
    grid-column: 1;
    grid-row: 1;
}

.pts-jbox-row.is-nested > .pts-jbox-wire {
    grid-column: 2;
    grid-row: 1;
}

.pts-jbox-row.is-nested > .pts-jbox-val-controls {
    grid-column: 3;
    grid-row: 1;
    justify-content: flex-end;
}

.pts-jbox-row.is-nested > .pts-jbox-val-slot {
    grid-column: 1 / -1;
    grid-row: 2;
    padding-top: 4px;
}

/* Green Key Box */
.pts-jbox-key {
    grid-column: 1;
    grid-row: 2;
    background: #4e8d29;
    border: 1px solid #74b84b;
    border-radius: 3px;
    width: 100%;
    min-width: 0;
    max-width: none;
    min-height: 32px;
    padding: 3px 6px;
    display: flex;
    align-items: center;
    gap: 4px;
    color: #ffffff;
    flex-shrink: 1;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
}

.pts-jbox-key.locked {
    background: #3f7322;
    border-color: #5f963d;
}

.pts-jbox-key-input {
    flex: 1 1 0;
    width: 0;
    min-width: 0;
    background: transparent;
    border: none;
    color: #ffffff;
    font-family: Consolas, monospace;
    font-size: 11.5px;
    font-weight: 600;
    outline: none;
}

.pts-jbox-key-input:read-only {
    cursor: default;
}

.pts-jbox-key-input:focus:not(:read-only) {
    background: rgba(0, 0, 0, 0.22);
    border-radius: 2px;
}

/* Connector Wire (||-----o) */
.pts-jbox-wire {
    grid-column: 2;
    grid-row: 2;
    width: 100%;
    min-width: 16px;
    height: 32px;
    flex-shrink: 1;
    position: relative;
    display: flex;
    align-items: center;
}

.pts-jbox-wire::before {
    content: '';
    position: absolute;
    left: 2px;
    right: 6px;
    top: 50%;
    height: 1.5px;
    background: #9aa4b2;
}

.pts-jbox-wire::after {
    content: '';
    position: absolute;
    right: 1px;
    top: 50%;
    width: 6px;
    height: 6px;
    transform: translateY(-50%);
    border-radius: 50%;
    border: 1.5px solid #c3ccd8;
    background: #23272e;
}

.pts-jbox-wire.nested {
    width: 100%;
    min-width: 16px;
    height: 32px;
}

.pts-jbox-val-controls {
    grid-column: 3;
    grid-row: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 6px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    min-height: 20px;
}

.pts-jbox-val-slot {
    grid-column: 3;
    grid-row: 2;
    display: flex;
    align-items: flex-start;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow: visible;
}

.pts-jbox-type-sel {
    background: #23272e;
    color: #b4c0cf;
    border: 1px solid #4d5664;
    border-radius: 3px;
    font-size: 10px;
    padding: 1px 4px;
    min-width: 0;
    max-width: 100%;
    flex: 0 1 auto;
    text-align: center;
    text-align-last: center;
    outline: none;
    cursor: pointer;
}

.pts-jbox-type-sel:disabled {
    opacity: 0.55;
    cursor: not-allowed;
}

.pts-jbox-del-btn {
    appearance: none;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(0, 0, 0, 0.24);
    color: #d0d7de;
    width: 18px;
    height: 18px;
    border-radius: 3px;
    font-size: 11px;
    line-height: 14px;
    cursor: pointer;
    padding: 0;
    flex-shrink: 0;
}

.pts-jbox-del-btn:hover:not(:disabled) {
    background: rgba(229, 57, 53, 0.65);
    color: #ffffff;
}

.pts-jbox-del-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

/* Blue Primitive Value Box */
.pts-jbox-primitive {
    position: relative;
    background: #3a82b5;
    border: 1px solid #63aee3;
    border-radius: 3px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    min-height: 32px;
    padding: 3px 6px;
    display: flex;
    align-items: center;
    gap: 4px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
}

.pts-jbox-primitive.has-error {
    border-color: #ff5252;
    box-shadow: 0 0 0 1px #ff5252, 0 2px 6px rgba(229, 57, 53, 0.4);
}

.pts-jbox-prim-input {
    flex: 1 1 0;
    width: 0;
    min-width: 0;
    background: transparent;
    border: none;
    color: #ffffff;
    font-family: Consolas, monospace;
    font-size: 11.5px;
    font-weight: 600;
    text-align: center;
    outline: none;
}

.pts-jbox-prim-input:focus {
    background: rgba(0, 0, 0, 0.22);
    border-radius: 2px;
    text-align: left;
}

.pts-jbox-prim-kind {
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    padding: 0 4px;
    border-radius: 2px;
    background: rgba(0, 0, 0, 0.24);
    color: #dcefff;
    flex-shrink: 0;
}

.pts-jbox-err-badge {
    position: absolute;
    top: -8px;
    right: -8px;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    background: #e53935;
    border: 1.5px solid #ffffff;
    color: #ffffff;
    font-size: 11px;
    font-weight: 800;
    line-height: 14px;
    text-align: center;
    cursor: help;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
    z-index: 4;
}

/* Blue Array Stack with Orange/Yellow Pills */
.pts-jbox-array {
    background: #1f72bd;
    border: 2px solid #4ba3ec;
    border-radius: 5px;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    flex-shrink: 1;
    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.35);
}

.pts-jbox-arr-item {
    position: relative;
    border-radius: 6px;
    border: 1.5px solid #16181d;
    padding: 4px 6px;
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    background: #d96b27;
    color: #181a1f;
}

.pts-jbox-arr-item.is-complex {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding: 6px 8px;
}

.pts-jbox-arr-item-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px;
    width: 100%;
    min-width: 0;
}

.pts-jbox-arr-idx {
    font-family: Consolas, monospace;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 3px;
    background: rgba(0, 0, 0, 0.28);
    color: #ffffff;
}

.pts-jbox-arr-controls {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.pts-jbox-arr-complex-body {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    width: 100%;
    max-width: 100%;
    min-width: 0;
}

.pts-jbox-arr-item .pts-jbox-type-sel {
    min-width: 0;
}

.pts-jbox-arr-item.is-even {
    background: #d96b27;
    color: #16181d;
}

.pts-jbox-arr-item.is-odd {
    background: #f5e642;
    color: #16181d;
}

.pts-jbox-arr-item.has-error {
    border-color: #ff5252;
    box-shadow: 0 0 0 1px #ff5252;
}

.pts-jbox-arr-item .pts-jbox-prim-input {
    color: #16181d;
    font-weight: 700;
}

.pts-jbox-arr-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-top: 2px;
}

.pts-jbox-arr-add {
    appearance: none;
    width: 100%;
    border: 1px dashed rgba(255, 255, 255, 0.45);
    background: rgba(0, 0, 0, 0.22);
    color: #ffffff;
    border-radius: 3px;
    padding: 2px 6px;
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
}

.pts-jbox-arr-add:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.14);
}

/* Removed Schema Property Tombstone (json_removed_prop.jpg) */
.pts-jbox-row.is-removed {
    display: flex;
    align-items: center;
    gap: 0;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    opacity: 0.88;
}

.pts-jbox-row.is-removed > .pts-jbox-key,
.pts-jbox-row.is-removed > .pts-jbox-primitive {
    flex: 1 1 0;
    min-width: 0;
}

.pts-jbox-row.is-removed > .pts-jbox-wire {
    width: 32px;
    min-width: 16px;
    flex-shrink: 0;
}

.pts-jbox-row.is-removed .pts-jbox-key,
.pts-jbox-row.is-removed .pts-jbox-primitive {
    background: #464e56;
    border-color: #6b7685;
    color: #d0d7de;
}

.pts-jbox-removed-label {
    font-family: Consolas, monospace;
    font-size: 11.5px;
    color: #e6edf3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pts-jbox-slash {
    position: absolute;
    top: -2px;
    right: -4px;
    bottom: -2px;
    left: -4px;
    width: calc(100% + 8px);
    height: calc(100% + 4px);
    pointer-events: none;
    z-index: 5;
}

.pts-jbox-dismiss-removed {
    margin-left: 8px;
    align-self: center;
    position: relative;
    z-index: 6;
}

.pts-ts-hint {
    font-size: 9.5px;
    color: #9aa4b2;
    font-family: Consolas, monospace;
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* Official Cocos Editor Gray Theme Overrides */
.pts-ide-root[data-theme="cocos"] .pts-json-editor {
    background-color: #2b2b2b;
    color: #cccccc;
}

.pts-ide-root[data-theme="cocos"] .pts-json-bar {
    background: #242424;
    border-bottom-color: #141414;
}

.pts-ide-root[data-theme="cocos"] .pts-json-btn {
    background: #3d3d3d;
    border-color: #424242;
    color: #cccccc;
}

.pts-ide-root[data-theme="cocos"] .pts-json-btn:hover:not(:disabled) {
    background: #525252;
}

.pts-ide-root[data-theme="cocos"] .pts-json-form-wrap {
    background: #2b2b2b;
    border-color: #424242;
}

.pts-ide-root[data-theme="cocos"] .pts-json-form-select {
    background: #1f1f1f;
    border-color: #424242;
    color: #cccccc;
}

.pts-ide-root[data-theme="cocos"] .pts-json-form-label {
    color: #40aaca;
}

.pts-ide-root[data-theme="cocos"] .pts-jbox-field-card {
    background: #383838;
    border-color: #4c4c4c;
}

.pts-ide-root[data-theme="cocos"] .pts-jbox-object.depth-nested .pts-jbox-field-card {
    background: #2f2f2f;
    border-color: #464646;
}
`;
