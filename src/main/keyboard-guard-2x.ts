/**
 * Cocos Creator 2.4.x intercepts Ctrl+S and Ctrl+Z at the Electron native menu
 * layer before renderer DOM listeners run. When our Inspector editor reports focus,
 * we intercept those combos in webContents 'before-input-event' and route them back
 * to the Inspector IDE instead of triggering Scene Save / Scene Undo.
 */
declare const Editor: any;

let _editorFocused = false;
const _boundContents = new Set<number>();

export function setInspectorEditorFocus2x(focused: boolean): void {
    _editorFocused = Boolean(focused);
}

export function attachKeyboardGuard2x(): () => void {
    const cleanups: Array<() => void> = [];
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { BrowserWindow } = require('electron');
        const bindWin = (win: any) => {
            if (!win || win.isDestroyed?.()) return;
            const wc = win.webContents;
            if (!wc || _boundContents.has(wc.id)) return;
            _boundContents.add(wc.id);

            const handler = (event: any, input: any) => {
                if (!_editorFocused || input?.type !== 'keyDown') return;
                const ctrlOrCmd = Boolean(input.control || input.meta);
                if (!ctrlOrCmd || input.alt) return;

                const key = String(input.key || '').toLowerCase();
                if (key === 's') {
                    event.preventDefault();
                    Editor.Ipc?.sendToWins?.('pts-code-inspector:shortcut', 'save');
                } else if (key === 'z' && !input.shift) {
                    event.preventDefault();
                    Editor.Ipc?.sendToWins?.('pts-code-inspector:shortcut', 'undo');
                } else if (key === 'z' && input.shift) {
                    event.preventDefault();
                    Editor.Ipc?.sendToWins?.('pts-code-inspector:shortcut', 'redo');
                } else if (key === 'y' && !input.shift) {
                    event.preventDefault();
                    Editor.Ipc?.sendToWins?.('pts-code-inspector:shortcut', 'ctrl-y');
                }
            };

            wc.on('before-input-event', handler);
            cleanups.push(() => {
                try {
                    wc.removeListener('before-input-event', handler);
                    _boundContents.delete(wc.id);
                } catch (_) {}
            });
        };

        for (const win of BrowserWindow.getAllWindows()) {
            bindWin(win);
        }
    } catch (_) {
        // Not running inside Electron main process (e.g., unit tests).
    }

    return () => {
        _editorFocused = false;
        for (const fn of cleanups) fn();
    };
}
