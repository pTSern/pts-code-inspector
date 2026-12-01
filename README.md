# `pts-code-inspector` — Properties Panel Script IDE (Cocos 2.4.x & 3.8.x)

In-place code & script IDE inside the Cocos Creator Properties (Inspector) panel for both **Cocos Creator 2.4.x (`>=2.4.1`)** and **Cocos Creator 3.8.x (`3.8.8`)**, with a clean `IEditorEngine` + MessagePack-RPC seam wired to local **Neovim (`nvim --embed`)**.

---

## Architecture Overview

```mermaid
flowchart TB
    subgraph EditorHost["Cocos Editor Host (Main Process)"]
        MAIN["dist/main.js<br/>Dual 2.4.x & 3.x Entry"]
        TS["TsLanguageServiceManager<br/>tsconfig + cc.d.ts / creator.d.ts"]
        NVIM["NvimRpcBridge<br/>nvim --embed (MessagePack-RPC)"]
        KGUARD["KeyboardGuard2x<br/>before-input-event Ctrl+S/Z/Y"]
        MAIN --> TS
        MAIN --> NVIM
        MAIN --> KGUARD
    end

    subgraph InspectorUI["Inspector Renderer (ShadowRoot)"]
        AD3["adapter-3x.ts<br/>contributions.inspector.section.asset"]
        AD2["adapter-2x.ts<br/>Editor.Panel.extend + Vue 1"]
        CTRL["ScriptIdeController<br/>Toolbar, Dirty/Conflict, Statusline"]
        STORE["SessionStore<br/>Cursor, Scroll & Draft Cache"]
        CM6["Cm6EditorEngine<br/>CodeMirror 6 + Vim + Themes"]

        AD3 --> CTRL
        AD2 --> CTRL
        CTRL --> STORE
        CTRL --> CM6
    end

    NVIMPROC["Local Neovim v0.11.2<br/>init.lua + Mason LSP"]

    CTRL <-->|"Editor.Message / Editor.Ipc"| MAIN
    NVIM <-->|"stdio MsgPack"| NVIMPROC
```

---

## Key Features Implemented

| Area | Details | Source |
|---|---|---|
| **Supported Assets** | `.ts`, `.js` (retains `isPlugin` / platform checkboxes), `.json`, `.txt`, `.md` (`[Edit \| Preview]` toggle), `.effect` (retains compiled shader UI) | [`package.json`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/package.json), [`settings.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/core/settings.ts) |
| **Markdown Preview (`mdviewer` Port)** | Top toolbar **`[Edit \| Preview]`** for `.md` files: headings, Catppuccin styling, tables, task lists, multi-line GitHub callouts (`[!NOTE]`..`[!CAUTION]`), Mac-dot syntax `.code-box` + Copy, interactive `carousel` blocks, native SVG `PacketRenderer`, and offline **Mermaid `10.9.8`** inside draggable/zoomable `.diagram-card` containers | [`md-renderer.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/markdown/md-renderer.ts), [`md-preview-controller.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/markdown/md-preview-controller.ts), [`md-style.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/markdown/md-style.ts) |
| **3.8.8 Inspector Integration** | Registers `contributions.inspector.section.asset`, hides redundant `<ui-code>` siblings, fixes `:only-child` flex collapse, hooks `isDirty`/`apply`/`abort`/`reset` | [`adapter-3x.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/inspector/adapter-3x.ts) |
| **2.4.5 / 2.4.12 Integration** | Dynamically overrides `Editor.inspectors` on `load()` & cleanly restores built-ins on `unload()`, plain-object `data`, cleanup in `destroyed()`, `FocusMgr` guard, `before-input-event` `Ctrl+S`/`Ctrl+Z` intercept | [`main.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/main.ts), [`adapter-2x.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/inspector/adapter-2x.ts), [`keyboard-guard-2x.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/main/keyboard-guard-2x.ts) |
| **CodeMirror 6 IDE** | Self-contained `0.64 MB` browser bundle (`cm6-bundle.js`), ShadowRoot-native mount, folding, bracket matching, search/replace (`Ctrl+F`), multi-cursor, relative line numbers | [`cm6-engine.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/core/cm6-engine.ts), [`cm6-entry.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/core/cm6-entry.ts) |
| **Themes & Ergonomics** | `Catppuccin Macchiato` (matches Neovim palette `#24273a`, `#353940` cursorline) & `Cocos Dark`, `Hack Nerd Font` default, `4`-space soft tabs | [`themes.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/core/themes.ts) |
| **TypeScript IntelliSense** | Project-cached `ts.LanguageService` loading `tsconfig.json`, `temp/tsconfig.cocos.json`, `cc.d.ts` / `creator.d.ts` for live diagnostics, completions, hover & formatting | [`ts-service.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/main/ts-service.ts) |
| **2 Editor Modes** | **IDE** (standard CM6) and **NVIM** (non-blocking `nvim --embed` `-u NONE` + `nvim_ui_attach` `ext_cmdline`, bold block/insert/replace cursors, `<S-k>` TS hover, `<S-v>` full-line Visual, `/` live cmdline + incsearch, `ma`/`'a` marks + gutter badges, `:w` Cocos save) | [`ide-controller.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/inspector/ide-controller.ts), [`nvim-rpc.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/main/nvim-rpc.ts) |
| **Neovim Config Sync & Reset** | Auto-syncs on first startup from `%LOCALAPPDATA%\nvim` (filtering out plugin-only commands) + manual **Sync from Neovim Config** & **Reset to Default** buttons (also in Extension Menu -> `Reset to Default Settings`, and Inspector error banner `[Reset Default]`) | [`nvim-config-sync.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/main/nvim-config-sync.ts), [`main.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/main.ts) |
| **Settings & Neovim Panel** | Dockable preferences panel (`Extension -> pTS Code Inspector -> Settings & Neovim Bridge`) with quick toggle pills, color picker, Neovim config sync, Restart/Stop/Check Neovim & Open Config Folder | [`settings-panel-core.ts`](file:///e:/__pTSern/ecs-base/extensions/pts-code-inspector/src/panel/settings-panel-core.ts) |

---

## NVIM Mode Keys & Features

| Key / Action | Behavior |
|---|---|
| `/` or `?` | Opens live bottom cmdline bar with cursor + `incsearch` / `hlsearch` viewport highlights |
| `<S-k>` (`K`) in `NORMAL` | Opens TypeScript quick-info / documentation popup at cursor (`<Esc>` or move dismisses) |
| `<S-v>` (`V`) in `NORMAL` | Enters `V-LINE` mode and selects + highlights the entire line (`0v$` full-width tint) |
| `m<a-z>` / `'<a-z>` / `` `<a-z> `` | Sets and jumps to buffer marks without blocking, with mark badges rendered in the gutter |
| `g` prefixes (`gg`, `gj`, `gk`, `gb`) | Non-blocking operator/prefix handling via `nvim_get_mode().blocking` |
| `:w` / `Ctrl+S` | Saves through Cocos `asset-db` and triggers script recompile |

---

## Neovim RPC (`nvim --embed`) Wiring Sequence

```mermaid
sequenceDiagram
    participant UI as Inspector IDE (CM6)
    participant Host as Main Host (NvimRpcBridge)
    participant Nvim as nvim --embed --headless -n -u NONE

    UI->>Host: nvim-open(filePath, content, line, col)
    Host->>Nvim: spawn + nvim_ui_attach(ext_cmdline, ext_messages) + synced options/keymaps
    Host->>Nvim: nvim_command("edit ...") + nvim_buf_set_lines + nvim_buf_attach
    UI->>Host: nvim-input("/foo")
    Host->>Nvim: nvim_input + nvim_get_mode()
    Nvim-->>Host: redraw cmdline_show("/foo")
    Host-->>UI: fast non-blocking state (mode=COMMAND, cmdline="/foo", searchPattern="foo")
```

> [!TIP]
> By default `loadUserInitLua` is `false` so embedded Neovim boots in ~120ms using synced options & safe keymaps without loading TUI-only plugins (`screenkey`, `dashboard`, `barbar`, `avante`). Toggle **Load Full init.lua** in Settings if you want full `init.lua` loaded (guard TUI plugins on `vim.g.pts_embedded ~= 1`).

---

## Using in Cocos 2.4.x (`PLACore_2x`)

Because `dist/vendor/cm6-bundle.js` and `dist/vendor/msgpack-bundle.js` are pre-bundled with zero runtime `node_modules` dependency, you can junction/symlink this folder directly into a 2.4.x project's `packages/` directory:

```powershell
cmd /c mklink /J "E:\__pTSern\PLACore_2x\packages\pts-code-inspector" "E:\__pTSern\ecs-base\extensions\pts-code-inspector"
```

---

## Verification Results

Ran `npm run build` and `npm test` inside `e:\__pTSern\ecs-base\extensions\pts-code-inspector`:
- `tsc` + `bun build`: `cm6-bundle.js` (`0.64 MB`), `msgpack-bundle.js` (`27.21 KB`), and offline `mermaid.min.js` (`10.9.8`) built cleanly.
- `npm test`: **ALL TESTS PASSED**
  - Build artifacts verified (including `dist/vendor/mermaid.min.js`)
  - CodeMirror 6 bundle (`gutter` / `showTooltip` / `setDiagnostics`) verified
  - Neovim keymap notation verified
  - Local Neovim config sync (`33` safe keymaps, plugin commands filtered) verified
  - `mdviewer` Markdown, GitHub Callouts, Mac-dot CodeBox, Packet SVG, Carousel & Mermaid `10.9.8` verified
  - TypeScript LanguageService diagnostics, completions & format verified (against `ecs-base`)
  - Non-blocking Live Neovim RPC (`0.11.2`, boot `117ms`, `/`, `ma`/`'a` marks, `gj`, `V-LINE`, `:w`, `_G.pts_snapshot` self-heal, `restart()`) verified
  - Dual 2.4.x / 3.x `main.js` lifecycle, `resetSettings()` & `Editor.inspectors` restoration verified
  - 3.x & 2.x adapter contracts (`[Edit | Preview]` template buttons) verified
