const SPECIAL_KEY_MAP: Record<string, string> = {
    Escape: 'Esc',
    Enter: 'CR',
    Backspace: 'BS',
    Tab: 'Tab',
    Delete: 'Del',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    ' ': 'Space',
    '<': 'lt',
};

const MODIFIER_ONLY_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);

/**
 * Convert a DOM KeyboardEvent to Neovim key notation (e.g., "<Esc>", "<C-j>", "<M-CR>", "a").
 * Returns null for standalone modifier presses.
 */
export function domKeyEventToNvimKey(e: KeyboardEvent): string | null {
    if (!e || MODIFIER_ONLY_KEYS.has(e.key)) {
        return null;
    }

    const ctrl = e.ctrlKey;
    const alt = e.altKey;
    const shift = e.shiftKey;
    const meta = e.metaKey;

    // Ignore Windows/Command OS combos other than Cmd on macOS if mapped.
    if (meta && !ctrl && !alt) {
        return null;
    }

    const special = SPECIAL_KEY_MAP[e.key];
    if (special) {
        const mods: string[] = [];
        if (ctrl) mods.push('C');
        if (alt) mods.push('M');
        if (shift && special !== 'lt' && special !== 'Space') mods.push('S');
        if (mods.length === 0) {
            return `<${special}>`;
        }
        return `<${mods.join('-')}-${special}>`;
    }

    // Function keys F1..F12
    if (/^F\d{1,2}$/.test(e.key)) {
        const mods: string[] = [];
        if (ctrl) mods.push('C');
        if (alt) mods.push('M');
        if (shift) mods.push('S');
        return mods.length ? `<${mods.join('-')}-${e.key}>` : `<${e.key}>`;
    }

    // Printable single character
    if (e.key.length === 1) {
        if (ctrl || alt) {
            const mods: string[] = [];
            if (ctrl) mods.push('C');
            if (alt) mods.push('M');
            const lower = e.key.toLowerCase();
            if (shift && e.key !== lower && !ctrl) {
                mods.push('S');
            }
            return `<${mods.join('-')}-${e.key}>`;
        }
        return e.key;
    }

    return null;
}
