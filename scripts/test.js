'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const extRoot = path.resolve(__dirname, '..');
const projectRoot = path.resolve(extRoot, '..', '..');

async function testArtifactsExist() {
    const required = [
        'dist/main.js',
        'dist/vendor/cm6-bundle.js',
        'dist/vendor/msgpack-bundle.js',
        'dist/vendor/mermaid.min.js',
        'dist/inspector/adapter-3x.js',
        'dist/inspector/adapter-2x.js',
        'dist/panel/settings-panel.js',
        'dist/panel/settings-panel-2x.js',
    ];
    for (const rel of required) {
        const full = path.join(extRoot, rel);
        assert.ok(fs.existsSync(full), `Missing build artifact: ${rel}`);
    }
    console.log('[PASS] Build artifacts verified');
}

async function testCm6Bundle() {
    const cm6 = require(path.join(extRoot, 'dist', 'vendor', 'cm6-bundle.js'));
    assert.ok(cm6.EditorState, 'EditorState missing from cm6-bundle');
    assert.ok(cm6.EditorView, 'EditorView missing from cm6-bundle');
    assert.ok(cm6.javascript, 'javascript language missing');
    assert.ok(cm6.gutter, 'gutter missing from cm6-bundle');
    assert.ok(cm6.GutterMarker, 'GutterMarker missing from cm6-bundle');
    assert.ok(cm6.showTooltip, 'showTooltip missing from cm6-bundle');
    assert.strictEqual(cm6.vim, undefined, 'vim extension should be removed (only IDE & NVIM)');

    const compLang = new cm6.Compartment();
    let state = cm6.EditorState.create({
        doc: '',
        extensions: [compLang.of(cm6.javascript({ typescript: true }))],
    });
    const tr1 = state.update({
        changes: { from: 0, to: state.doc.length, insert: 'export const x: number = 1;' },
        effects: [compLang.reconfigure(cm6.javascript({ typescript: true }))],
    });
    state = tr1.state;
    const diagSpec = cm6.setDiagnostics(state, []);
    state = state.update(diagSpec).state;
    assert.strictEqual(state.doc.toString(), 'export const x: number = 1;');

    const { DEFAULT_SETTINGS, sanitizeSettings } = require(path.join(extRoot, 'dist', 'core', 'settings.js'));
    const { buildCm6ThemeExtension, getThemePalette } = require(path.join(extRoot, 'dist', 'core', 'themes.js'));
    assert.strictEqual(sanitizeSettings({ theme: 'cocos' }).theme, 'cocos');
    const cocosPalette = getThemePalette('cocos');
    assert.strictEqual(cocosPalette.bg, '#2b2b2b');
    assert.strictEqual(cocosPalette.label, 'Cocos');
    const cocosExts = buildCm6ThemeExtension(cm6, { ...DEFAULT_SETTINGS, theme: 'cocos' });
    assert.ok(Array.isArray(cocosExts) && cocosExts.length === 2, 'cocos CM6 theme extension should build');

    const { computeScrollStep } = require(path.join(extRoot, 'dist', 'core', 'cm6-engine.js'));
    assert.deepStrictEqual(computeScrollStep('scroll-down-short', 24), { deltaLines: 3, moveCursor: false });
    assert.deepStrictEqual(computeScrollStep('scroll-up-short', 24), { deltaLines: -3, moveCursor: false });
    assert.deepStrictEqual(computeScrollStep('scroll-up-half', 24), { deltaLines: -12, moveCursor: true });
    assert.deepStrictEqual(computeScrollStep('scroll-down-page', 24), { deltaLines: 22, moveCursor: true });

    const { buildCmpCompletionSource } = require(path.join(extRoot, 'dist', 'core', 'cmp-source.js'));
    const cmpSource = buildCmpCompletionSource({
        getLanguage: () => 'typescript',
        getFilePath: () => path.join(projectRoot, 'assets', 'Demo.ts'),
        isCmpEnabled: () => true,
        isIntelEnabled: () => true,
        provideRemoteCompletions: async () => [
            { label: 'myMethod', kind: 'function', detail: '() => void', insertText: 'myMethod', source: 'mason-lsp' },
        ],
        providePathCompletions: async () => [],
    });
    const cmpCtx = {
        pos: 24,
        explicit: true,
        state: { doc: { toString: () => 'const myBufferVar = 1;\nmy' } },
        matchBefore: (rx) => {
            if (String(rx) === '/[\\w$]+/') return { from: 23, to: 25, text: 'my' };
            return null;
        },
    };
    const cmpRes = await cmpSource(cmpCtx);
    assert.ok(cmpRes && cmpRes.options.some((o) => o.label === 'myMethod' && o.detail.includes('[Mason]')));
    assert.ok(cmpRes.options.some((o) => o.label === 'myBufferVar' && o.detail.includes('[Buf]')));
    assert.ok(cmpRes.options.some((o) => o.label === 'ccclass' && o.detail.includes('[Snip]')));

    console.log('[PASS] CodeMirror 6 bundle (gutter/showTooltip/setDiagnostics/cocos/cmp/scroll) verified');
}

async function testNvimConfigSync() {
    const { DEFAULT_SETTINGS } = require(path.join(extRoot, 'dist', 'core', 'settings.js'));
    const { syncSettingsFromNvimConfig } = require(path.join(extRoot, 'dist', 'main', 'nvim-config-sync.js'));

    // Fallback when config folder does not exist
    const miss = syncSettingsFromNvimConfig(DEFAULT_SETTINGS, path.join(os.tmpdir(), '__nonexistent_nvim_dir__'));
    assert.strictEqual(miss.found, false);

    // Real local Neovim config sync check (if present on machine)
    const localNvimDir = path.join(process.env.LOCALAPPDATA || '', 'nvim');
    if (localNvimDir && fs.existsSync(path.join(localNvimDir, 'init.lua'))) {
        const hit = syncSettingsFromNvimConfig(DEFAULT_SETTINGS, localNvimDir);
        assert.strictEqual(hit.found, true);
        assert.strictEqual(hit.settings.theme, 'catppuccin-macchiato');
        assert.strictEqual(hit.settings.fontSize, 13);
        assert.strictEqual(hit.settings.tabSize, 4);
        assert.strictEqual(hit.settings.lineNumbers, 'relative');
        assert.strictEqual(hit.settings.cursorLineColor, '#353940');
        assert.strictEqual(hit.settings.scrolloff, 10);
        assert.ok(hit.keymapCount > 0, `Expected synced keymaps, got ${hit.keymapCount}`);
        const badRhs = hit.settings.syncedKeymaps.filter((k) =>
            /(CocosHierarchy|CocosSave|CocosRefresh|ToggleTerm|LiveServer|lazygit_toggle|<cmd>\s*lua)/i.test(k.rhs)
        );
        assert.strictEqual(badRhs.length, 0, `Plugin-only keymaps leaked into syncedKeymaps: ${JSON.stringify(badRhs)}`);
        console.log(`[PASS] Local Neovim config sync (${hit.keymapCount} safe keymaps, plugin commands filtered) verified`);
    } else {
        console.log('[SKIP] Local Neovim config not present; fallback verified');
    }
}

async function testKeyMapping() {
    const { domKeyEventToNvimKey } = require(path.join(extRoot, 'dist', 'core', 'nvim-keymap.js'));
    assert.strictEqual(domKeyEventToNvimKey({ key: 'Escape' }), '<Esc>');
    assert.strictEqual(domKeyEventToNvimKey({ key: 'Enter' }), '<CR>');
    assert.strictEqual(domKeyEventToNvimKey({ key: 'j', ctrlKey: true }), '<C-j>');
    assert.strictEqual(domKeyEventToNvimKey({ key: 'Enter', altKey: true }), '<M-CR>');
    assert.strictEqual(domKeyEventToNvimKey({ key: ' ' }), '<Space>');
    assert.strictEqual(domKeyEventToNvimKey({ key: 'Shift' }), null);
    console.log('[PASS] Neovim keymap notation verified');
}

async function testTypeScriptService() {
    const { TsLanguageServiceManager } = require(path.join(extRoot, 'dist', 'main', 'ts-service.js'));
    const svc = new TsLanguageServiceManager();
    assert.ok(svc.isAvailable(projectRoot), 'TypeScript compiler should resolve');

    const tmpFile = path.join(projectRoot, 'assets', '__pts_test_tmp__.ts');
    const has3xCc = fs.existsSync(path.join(projectRoot, 'temp', 'declarations', 'cc.d.ts'));
    const has2xCreator = fs.existsSync(path.join(projectRoot, 'creator.d.ts'));
    const validCode = has3xCc
        ? [
              "import { Component, Vec3 } from 'cc';",
              'export class DemoTest extends Component {',
              '    private _pos = new Vec3(1, 2, 3);',
              '    start() { return this._pos.x; }',
              '}',
              '',
          ].join('\n')
        : has2xCreator
          ? [
                'export class DemoTest extends cc.Component {',
                '    private _pos = new cc.Vec3(1, 2, 3);',
                '    start() { return this._pos.x; }',
                '}',
                '',
            ].join('\n')
          : [
                'export class DemoTest {',
                '    private _pos = { x: 1, y: 2, z: 3 };',
                '    start() { return this._pos.x; }',
                '}',
                '',
            ].join('\n');

    const diagsOk = svc.getDiagnostics(projectRoot, tmpFile, validCode);
    const errorsOk = diagsOk.filter((d) => d.severity === 'error');
    assert.strictEqual(errorsOk.length, 0, `Expected 0 TS errors, got: ${JSON.stringify(errorsOk)}`);

    const badCode = 'const num: number = "not_a_number";\n';
    const diagsBad = svc.getDiagnostics(projectRoot, tmpFile, badCode);
    assert.ok(diagsBad.some((d) => d.severity === 'error'), 'Expected TS diagnostic error for bad type assignment');

    const compCode = 'const v = { alphaValue: 1, betaValue: 2 };\nv.';
    const comps = svc.getCompletions(projectRoot, tmpFile, compCode, compCode.length);
    assert.ok(comps.some((c) => c.label === 'alphaValue'), 'Expected alphaValue in TS completions');

    const formatted = svc.formatDocument(projectRoot, tmpFile, 'function  a(x:number){return x+1;}', 4, true);
    assert.ok(formatted.includes('function a(x: number)'), `Unexpected formatted output: ${formatted}`);

    const { detectMasonBinDir, listMasonBinaries, LspServiceManager } = require(path.join(
        extRoot,
        'dist',
        'main',
        'lsp-service.js'
    ));
    const { DEFAULT_SETTINGS } = require(path.join(extRoot, 'dist', 'core', 'settings.js'));
    const masonDir = detectMasonBinDir();
    const masonBins = listMasonBinaries(masonDir);
    const lspMgr = new LspServiceManager(svc);
    try {
        const lspComps = await lspMgr.getCompletions(projectRoot, tmpFile, compCode, compCode.length, DEFAULT_SETTINGS);
        assert.ok(lspComps.some((c) => c.label === 'alphaValue'), 'LspServiceManager should return Mason or TS fallback completions');
        const pathComps = lspMgr.listRelativePaths(path.join(extRoot, 'src', 'main.ts'), './core/');
        assert.ok(pathComps.some((p) => p.label.includes('types.ts')), 'cmp-path helper should resolve relative TS modules');
        console.log(`[PASS] LspServiceManager & cmp-path verified (masonDir=${masonDir || 'none'}, servers=${masonBins.length})`);
    } finally {
        lspMgr.disposeAll();
    }

    svc.disposeAll();
    console.log('[PASS] TypeScript LanguageService diagnostics, completions & format verified');
}

async function testLiveNvimRpc() {
    const { NvimRpcBridge, resolveNvimBinary } = require(path.join(extRoot, 'dist', 'main', 'nvim-rpc.js'));
    const bin = resolveNvimBinary('nvim');
    if (!bin) {
        console.log('[SKIP] Neovim binary not found; skipping live nvim --embed test');
        return;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pts-nvim-test-'));
    const tmpFile = path.join(tmpDir, 'sample.ts');
    fs.writeFileSync(tmpFile, 'line1\n', 'utf-8');

    const bridge = new NvimRpcBridge();
    try {
        const t0 = Date.now();
        const status = await bridge.start({ nvimPath: bin, cwd: os.tmpdir(), stripXdg: true });
        const bootMs = Date.now() - t0;
        assert.ok(status.running, `Neovim RPC process should be running: ${JSON.stringify(status)}`);
        assert.ok(status.version, `Expected nvim version, got: ${JSON.stringify(status)}`);
        assert.ok(bootMs < 1500, `Expected fast -u NONE startup (<1500ms), got ${bootMs}ms`);

        await bridge.openFile(tmpFile, 'alpha line\nfoo target\nbeta end', {
            nvimPath: bin,
            cwd: os.tmpdir(),
            stripXdg: true,
        });

        // 1. Test `/` cmdline search WITHOUT deadlock
        const slashRes = await bridge.sendInput('/');
        assert.strictEqual(slashRes.mode, 'COMMAND', `Expected COMMAND mode on /, got ${slashRes.mode}`);
        assert.ok(slashRes.cmdline && slashRes.cmdline.startsWith('/'), `Expected cmdline '/', got ${JSON.stringify(slashRes.cmdline)}`);

        const searchTyped = await bridge.sendInput('foo');
        assert.strictEqual(searchTyped.cmdline, '/foo', `Expected '/foo' in cmdline, got ${searchTyped.cmdline}`);
        assert.strictEqual(searchTyped.searchPattern, 'foo', 'Expected incsearch pattern "foo"');

        const searchExec = await bridge.sendInput('<CR>');
        assert.strictEqual(searchExec.mode, 'NORMAL');
        assert.strictEqual(searchExec.cursor.line, 2, `Expected /foo<CR> to jump to line 2, got ${searchExec.cursor.line}`);

        // 2. Test mark `ma`, `gg`, `'a` WITHOUT blocking hang
        const mBlocking = await bridge.sendInput('m');
        assert.strictEqual(mBlocking.blocking, true, 'Expected blocking=true after pressing m');
        const maDone = await bridge.sendInput('a');
        assert.strictEqual(maDone.blocking, false, 'Expected blocking=false after ma');
        assert.ok(maDone.marks.some((m) => m.mark === 'a' && m.line === 2), `Expected mark 'a' on line 2, got ${JSON.stringify(maDone.marks)}`);

        const gBlocking = await bridge.sendInput('g');
        assert.strictEqual(gBlocking.blocking, true);
        const ggDone = await bridge.sendInput('g');
        assert.strictEqual(ggDone.cursor.line, 1);

        await bridge.sendInput("'");
        const jumpedBack = await bridge.sendInput('a');
        assert.strictEqual(jumpedBack.cursor.line, 2, `Expected 'a to jump back to line 2, got ${jumpedBack.cursor.line}`);

        // 3. Test `g` + `j` prefix motion WITHOUT hang
        await bridge.sendInput('g');
        const gjDone = await bridge.sendInput('j');
        assert.strictEqual(gjDone.cursor.line, 3, `Expected gj to move to line 3, got ${gjDone.cursor.line}`);

        // 4. Test `<S-v>` (V) Visual-Line mode
        const vLineRes = await bridge.sendInput('V');
        assert.strictEqual(vLineRes.mode, 'V-LINE');
        assert.strictEqual(vLineRes.visualMode, 'line');
        assert.ok(vLineRes.visualAnchor && vLineRes.visualAnchor.line === 3);
        await bridge.sendInput('<Esc>');

        // 5. Test editing + `:w` save hook
        const editRes = await bridge.sendInput('Gi// typed via rpc<Esc>');
        assert.ok(editRes && editRes.content && editRes.content.includes('// typed via rpc'), 'Expected edited text in buffer');

        let sawSave = false;
        const onState = (ev) => {
            if (ev.saveRequested) sawSave = true;
        };
        bridge.on('state', onState);
        const wRes = await bridge.sendInput(':w<CR>');
        await new Promise((r) => setTimeout(r, 40));
        bridge.removeListener('state', onState);
        assert.ok(sawSave || wRes?.saveRequested, 'Expected :w<CR> to trigger saveRequested');

        const snapCursor = await bridge.setCursor(1, 2);
        assert.strictEqual(snapCursor.cursor.line, 1);
        assert.strictEqual(snapCursor.cursor.col, 2);

        // 6. Test _G.pts_snapshot self-heal if cleared
        await bridge.request('nvim_exec_lua', ['_G.pts_snapshot = nil', []]);
        const healedRes = await bridge.sendInput('j');
        assert.ok(healedRes && healedRes.cursor.line === 2, 'Expected self-healing _G.pts_snapshot recovery');

        // 7. Test Tree-sitter & intel capability Lua queries
        const intelCaps = await bridge.getIntelCapabilities();
        assert.strictEqual(typeof intelCaps.hasLsp, 'boolean');
        assert.strictEqual(typeof intelCaps.hasTreesitter, 'boolean');
        const tsRes = await bridge.queryTreeSitterHighlights(1, 20, 'typescript');
        assert.ok(tsRes && (tsRes.backend === 'nvim-treesitter' || tsRes.backend === 'lezer-fallback'));

        // 8. Test restart() preserves active file and keeps sendInput working
        const { DEFAULT_SETTINGS } = require(path.join(extRoot, 'dist', 'core', 'settings.js'));
        await bridge.restart(DEFAULT_SETTINGS, os.tmpdir());
        const afterRestart = await bridge.sendInput('j');
        assert.ok(afterRestart && afterRestart.cursor.line === 3, `Expected sendInput after restart to work, got ${JSON.stringify(afterRestart)}`);
        console.log(`[PASS] Non-blocking Live Neovim RPC (${status.version}, boot ${bootMs}ms, /, marks, gj, V-LINE, :w, treesitter=${tsRes.backend}, self-heal, restart) verified`);
    } finally {
        const exitPromise = new Promise((resolve) => bridge.once('exit', resolve));
        bridge.stop();
        await Promise.race([exitPromise, new Promise((r) => setTimeout(r, 500))]);
        try {
            fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (_) {}
    }
}

async function testDualHostMainLifecycle() {
    const originalEditor = global.Editor;
    try {
        global.Editor = {
            Ipc: { sendToWins: () => {} },
            inspectors: {
                typescript: 'packages://inspector/inspectors/typescript.js',
                javascript: 'packages://inspector/inspectors/javascript.js',
                json: 'packages://inspector/inspectors/text.js',
                text: 'packages://inspector/inspectors/text.js',
                markdown: 'packages://inspector/inspectors/markdown.js',
                effect: 'packages://inspector/inspectors/effect.js',
            },
            Project: { path: projectRoot },
        };

        delete require.cache[require.resolve(path.join(extRoot, 'dist', 'main.js'))];
        const mainMod = require(path.join(extRoot, 'dist', 'main.js'));
        mainMod.load();

        assert.strictEqual(
            global.Editor.inspectors.typescript,
            'packages://pts-code-inspector/dist/inspector/adapter-2x.js'
        );
        assert.strictEqual(
            global.Editor.inspectors.javascript,
            'packages://pts-code-inspector/dist/inspector/adapter-2x.js'
        );

        mainMod.unload();
        assert.strictEqual(
            global.Editor.inspectors.typescript,
            'packages://inspector/inspectors/typescript.js',
            'unload() must restore original 2.4.x inspector URL'
        );
        assert.strictEqual(
            global.Editor.inspectors.javascript,
            'packages://inspector/inspectors/javascript.js'
        );

        // Verify resetSettings resets backendMode='cm6', clears syncedKeymaps, and writes clean settings
        const resetRes = mainMod.resetSettings();
        assert.strictEqual(resetRes.backendMode, 'cm6');
        assert.strictEqual(resetRes.loadUserInitLua, false);
        assert.strictEqual(resetRes.syncedKeymaps.length, 0);
        console.log('[PASS] Dual 2.4.x/3.x main lifecycle, resetSettings & inspector restoration verified');
    } finally {
        global.Editor = originalEditor;
    }
}

async function testAdapterContracts() {
    const adapter3x = require(path.join(extRoot, 'dist', 'inspector', 'adapter-3x.js'));
    assert.ok(typeof adapter3x.template === 'string' && adapter3x.template.includes('pts-section-3x'));
    assert.ok(adapter3x.template.includes('data-md-view-btn="edit"'));
    assert.ok(adapter3x.template.includes('data-md-view-btn="preview"'));
    assert.ok(adapter3x.template.includes('data-md-preview'));
    assert.ok(adapter3x.template.includes('data-json-view-btn="code"'));
    assert.ok(adapter3x.template.includes('data-json-view-btn="box"'));
    assert.ok(adapter3x.template.includes('data-json-editor'));
    assert.ok((adapter3x.style || adapter3x.template).includes('.pts-json-editor'));
    assert.ok(typeof adapter3x.ready === 'function');
    assert.ok(typeof adapter3x.update === 'function');
    assert.ok(typeof adapter3x.close === 'function');
    assert.ok(typeof adapter3x.methods?.isDirty === 'function');
    assert.ok(typeof adapter3x.methods?.apply === 'function');

    const adapter2x = require(path.join(extRoot, 'dist', 'inspector', 'adapter-2x.js'));
    assert.strictEqual(typeof adapter2x.data, 'object', '2.4.x root data MUST be a plain object, not function');
    assert.ok(typeof adapter2x.template === 'string' && adapter2x.template.includes('data-md-view-btn="preview"'));
    assert.ok(adapter2x.template.includes('data-json-view-btn="code"'));
    assert.ok(adapter2x.template.includes('data-json-view-btn="box"'));
    assert.ok(adapter2x.template.includes('data-json-editor'));
    assert.ok((adapter2x.style || adapter2x.template).includes('.pts-json-editor'));
    assert.strictEqual(typeof adapter2x.destroyed, 'function', '2.4.x cleanup MUST use destroyed()');
    assert.strictEqual(adapter2x.beforeDestroy, undefined, '2.4.x must not rely on clobbered beforeDestroy');
    assert.ok(typeof adapter2x.methods?.resize === 'function');
    assert.ok(typeof adapter2x.methods?._onApply === 'function');

    const adapter2xSrc = fs.readFileSync(path.join(extRoot, 'dist', 'inspector', 'adapter-2x.js'), 'utf-8');
    const engineSrc = fs.readFileSync(path.join(extRoot, 'dist', 'core', 'cm6-engine.js'), 'utf-8');
    const themesSrc = fs.readFileSync(path.join(extRoot, 'dist', 'core', 'themes.js'), 'utf-8');
    const jsonStyleSrc = fs.readFileSync(path.join(extRoot, 'dist', 'json', 'json-style.js'), 'utf-8');
    const ideControllerSrc = fs.readFileSync(path.join(extRoot, 'dist', 'inspector', 'ide-controller.js'), 'utf-8');
    const settingsPanelSrc = fs.readFileSync(path.join(extRoot, 'dist', 'panel', 'settings-panel.js'), 'utf-8');
    const mainSrc = fs.readFileSync(path.join(extRoot, 'dist', 'main.js'), 'utf-8');
    assert.ok(adapter2xSrc.includes('container.isConnected'), 'adapter-2x must skip detached Vue ready() call');
    assert.ok(adapter2xSrc.includes('_initializing'), 'adapter-2x must guard re-entrant ready() mounting');
    assert.ok(adapter2xSrc.includes('_scheduleMountRetry'), 'adapter-2x must retry delayed panel attachment');
    assert.ok(adapter2xSrc.includes('reportDiagLog'), 'adapter-2x must surface runtime errors to main log');
    assert.ok(mainSrc.includes('diag-log'), 'main.ts must handle renderer diag-log telemetry');
    assert.ok(engineSrc.includes("container.innerHTML = ''"), 'cm6-engine mount must clear duplicate host nodes');
    assert.ok(engineSrc.includes('pts-has-doc-popup'), 'cm6-engine must apply pts-has-doc-popup class directly');
    assert.ok(!themesSrc.includes(':has(') && !jsonStyleSrc.includes(':has(') && !ideControllerSrc.includes(':has('), 'CSS must avoid :has() unsupported in Chromium 87 (Electron 11 / Cocos 2.4.5)');
    assert.ok(!jsonStyleSrc.includes('inset:'), 'CSS must use explicit top/right/bottom/left instead of inset for 2.4.x compatibility');
    assert.ok(settingsPanelSrc.includes('Panel?.extend') || settingsPanelSrc.includes('extend'), 'settings-panel must support 2.4.x extend');

    console.log('[PASS] 3.x & 2.x adapter contracts verified');
}

async function testMarkdownPreviewRenderer() {
    const { SimpleMarkdown } = require(path.join(extRoot, 'dist', 'markdown', 'md-renderer.js'));

    const sampleMd = [
        '# Title Heading',
        '',
        '> [!TIP] Helpful tip line 1',
        '> Helpful tip line 2',
        '',
        '| ColA | ColB |',
        '| --- | --- |',
        '| **bold** | `inline` |',
        '',
        '```ts',
        'export const val: number = 42;',
        '```',
        '',
        '```mermaid',
        'flowchart LR',
        '  A["Start"] --> B["Done"]',
        '```',
        '',
        '```packet',
        'title: Test Packet',
        '0-15: SrcPort',
        '16-31: DstPort',
        '```',
        '',
        '````carousel',
        'Slide 1 content',
        '<!-- slide -->',
        'Slide 2 content',
        '````',
    ].join('\n');

    const html = SimpleMarkdown.render(sampleMd, { baseDir: extRoot });
    assert.ok(html.includes('<h1 id="title-heading"'), 'Heading should render');
    assert.ok(html.includes('callout tip') && html.includes('Helpful tip line 2'), 'Multi-line callout should render');
    assert.ok(html.includes('<table') && html.includes('<strong>bold</strong>'), 'Table + inline should render');
    assert.ok(html.includes('code-box') && html.includes('tok-kw') && html.includes('data-copy-code'), 'Mac-dot code-box should render');
    assert.ok(html.includes('diagram-card') && html.includes('class="mermaid"'), 'Mermaid diagram-card should render');
    assert.ok(html.includes('class="packet-diagram"'), 'Packet SVG should render');
    assert.ok(html.includes('class="md-carousel"') && html.includes('1 / 2'), 'Carousel should render 2 slides');

    const prevWindow = global.window;
    const prevDoc = global.document;
    const prevNav = Object.getOwnPropertyDescriptor(global, 'navigator');
    try {
        global.window = Object.assign(global, { addEventListener: () => {} });
        global.document = {
            createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {} }),
            createElementNS: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {} }),
            addEventListener: () => {},
            querySelectorAll: () => [],
            head: { appendChild: () => {} },
            body: { appendChild: () => {} },
            documentElement: { style: {} },
        };
        Object.defineProperty(global, 'navigator', { value: { userAgent: 'node' }, configurable: true });
        const mermaidMod = require(path.join(extRoot, 'dist', 'vendor', 'mermaid.min.js'));
        assert.strictEqual(typeof (mermaidMod?.render || mermaidMod?.default?.render), 'function', 'Offline mermaid.min.js should expose render()');
        assert.strictEqual(typeof (mermaidMod?.initialize || mermaidMod?.default?.initialize), 'function', 'Offline mermaid.min.js should expose initialize()');
    } finally {
        global.window = prevWindow;
        global.document = prevDoc;
        if (prevNav) Object.defineProperty(global, 'navigator', prevNav);
    }
    console.log('[PASS] mdviewer Markdown, Callouts, CodeBox, Packet, Carousel & Mermaid verified');
}

async function testJsonBoxModelAndSchema() {
    const {
        parsePrimitiveInput,
        bakeObjectFromSchema,
        reconcileDataWithSchema,
    } = require(path.join(extRoot, 'dist', 'json', 'json-model.js'));
    const { JsonSchemaService } = require(path.join(extRoot, 'dist', 'main', 'json-schema-service.js'));

    // 1. Unified Primitive parser validation
    assert.deepStrictEqual(parsePrimitiveInput('"hello"'), { ok: true, value: 'hello', detectedType: 'string' });
    assert.deepStrictEqual(parsePrimitiveInput("'hi'"), { ok: true, value: 'hi', detectedType: 'string' });
    assert.deepStrictEqual(parsePrimitiveInput('10'), { ok: true, value: 10, detectedType: 'number' });
    assert.deepStrictEqual(parsePrimitiveInput('-3.5'), { ok: true, value: -3.5, detectedType: 'number' });
    assert.deepStrictEqual(parsePrimitiveInput('true'), { ok: true, value: true, detectedType: 'boolean' });
    assert.deepStrictEqual(parsePrimitiveInput('null'), { ok: true, value: null, detectedType: 'null' });
    assert.strictEqual(parsePrimitiveInput('not_a_number').ok, false);
    assert.strictEqual(parsePrimitiveInput('"unclosed').ok, false);

    // 2. Scan real workspace TypeScript Interfaces & Classes (public props only)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pts-json-schema-'));
    try {
        fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
        fs.writeFileSync(
            path.join(tmpDir, 'assets', 'SampleConfig.ts'),
            [
                'export class EnemyForm {',
                '    private _secret: number = 99;',
                '    protected _internal: string = "x";',
                '    public id: number = 1;',
                '    name: string = "Slime";',
                '    tags: string[] = [];',
                '    stats: { hp: number; armor: number } = { hp: 10, armor: 2 };',
                '}',
            ].join('\n'),
            'utf-8'
        );

        const svc = new JsonSchemaService();
        const schemas = svc.listSchemas(tmpDir);
        const enemySchema = schemas.find((s) => s.name === 'EnemyForm');
        assert.ok(enemySchema, 'Should discover EnemyForm class schema');
        const names = enemySchema.fields.map((f) => f.name);
        assert.deepStrictEqual(names, ['id', 'name', 'tags', 'stats'], 'Must include only public properties');

        // 3. Real project scan smoke check (portable across ecs-base, Glance_HomeIsland, etc.)
        const realSchemas = svc.listSchemas(projectRoot);
        assert.ok(Array.isArray(realSchemas), 'Project scan must return an array');
        if (fs.existsSync(path.join(projectRoot, 'assets', 'game', 'scripts', 'config', 'Config.Types.ts'))) {
            assert.ok(realSchemas.some((s) => s.name === 'Config_Range' || s.name === 'IBakedSkill'));
        }
        assert.ok(
            realSchemas.every((s) => s && s.id && s.name && Array.isArray(s.fields)),
            'Every discovered project schema must have id, name & fields'
        );

        // 4. Pre-bake & reconcile (Strict vs Soft)
        const baked = bakeObjectFromSchema(enemySchema, {});
        assert.deepStrictEqual(baked, { id: 1, name: 'Slime', tags: [], stats: { hp: 10, armor: 2 } });

        const withOldAndMissing = { id: 5, oldRemovedField: 42, extraSoftKey: 'keepMe' };
        const strictRec = reconcileDataWithSchema(withOldAndMissing, enemySchema, 'strict', ['id', 'oldRemovedField']);
        assert.strictEqual(strictRec.diskChanged, true);
        assert.strictEqual(Object.prototype.hasOwnProperty.call(strictRec.nextData, 'oldRemovedField'), false);
        assert.strictEqual(Object.prototype.hasOwnProperty.call(strictRec.nextData, 'extraSoftKey'), false);
        assert.ok(strictRec.addedKeys.includes('name'));
        assert.ok(strictRec.removedEntries.some((r) => r.key === 'oldRemovedField' && r.value === 42));

        const softRec = reconcileDataWithSchema(withOldAndMissing, enemySchema, 'soft', ['id', 'oldRemovedField']);
        assert.strictEqual(Object.prototype.hasOwnProperty.call(softRec.nextData, 'oldRemovedField'), false);
        assert.strictEqual(softRec.nextData.extraSoftKey, 'keepMe');
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }

    // 5. Verify per-field card CSS grid alignment, Enter blur & complex array-of-object containers
    const { JSON_EDITOR_STYLE } = require(path.join(extRoot, 'dist', 'json', 'json-style.js'));
    const jsonCtrlJs = fs.readFileSync(path.join(extRoot, 'dist', 'json', 'json-editor-controller.js'), 'utf-8');
    assert.ok(JSON_EDITOR_STYLE.includes('.pts-jbox-field-card'));
    assert.ok(JSON_EDITOR_STYLE.includes('.pts-jbox-root-list'));
    assert.ok(JSON_EDITOR_STYLE.includes('.pts-jbox-val-slot'));
    assert.ok(JSON_EDITOR_STYLE.includes('.pts-jbox-arr-item.is-complex'));
    assert.ok(JSON_EDITOR_STYLE.includes('.pts-jbox-arr-item-head'));
    assert.ok(JSON_EDITOR_STYLE.includes('grid-row: 1'));
    assert.ok(JSON_EDITOR_STYLE.includes('grid-row: 2'));
    assert.ok(JSON_EDITOR_STYLE.includes('overflow-x: hidden'));
    assert.ok(JSON_EDITOR_STYLE.includes('overflow-y: auto'));
    assert.ok(JSON_EDITOR_STYLE.includes('minmax(0, 1fr)'));
    assert.ok(JSON_EDITOR_STYLE.includes('grid-column: 1 / -1'));
    assert.ok(jsonCtrlJs.includes('pts-jbox-arr-complex-body'));
    assert.ok(jsonCtrlJs.includes("ev.key === 'Enter'"));
    assert.ok(jsonCtrlJs.includes('input.blur()'));

    console.log('[PASS] JSON Box model, primitive parser, TS Form schema scanner & Strict/Soft reconciliation verified');
}

async function testUnifiedDocPopup() {
    const {
        normalizeDocMarkdown,
        renderDocMarkdownHtml,
        computeDocPopupScrollAction,
        shouldDismissUnfocusedDocPopup,
    } = require(path.join(extRoot, 'dist', 'core', 'doc-popup.js'));
    const { TsLanguageServiceManager } = require(path.join(extRoot, 'dist', 'main', 'ts-service.js'));

    // 1. User's exact JSDoc + <br/> + NOTE example renders to Markdown + highlighted code + Callout
    const sample = [
        '```typescript',
        '(alias) class Component',
        'import Component',
        '```',
        '',
        '*@en* ',
        'Base class for everything attached to Node(Entity).<br/>',
        '<br/>',
        'NOTE: something',
    ].join('\n');

    const normalized = normalizeDocMarkdown(sample, 'typescript');
    assert.ok(normalized.includes('> [!NOTE] something'), 'NOTE: should promote to GitHub NOTE callout');

    const html = renderDocMarkdownHtml(sample, 'typescript');
    assert.ok(html.includes('pts-doc-code'), 'Must render compact syntax-highlighted code box');
    assert.ok(html.includes('tok-kw') && html.includes('class'), 'Must highlight TS keywords');
    assert.ok(html.includes('tok-type') && html.includes('Component'), 'Must highlight PascalCase types');
    assert.ok(html.includes('<em>@en</em>'), 'Must render italic @en tag');
    assert.ok(!html.includes('&lt;br/&gt;'), 'Prose <br/> must render as HTML break, not escaped text');
    assert.ok(html.includes('<div class="callout note"'), 'Must render NOTE: inside styled callout box');

    const inlineCodeHtml = renderDocMarkdownHtml('Literal tag `<br/>` stays code.<br/>Next line', 'typescript');
    assert.ok(inlineCodeHtml.includes('<code>&lt;br/&gt;</code>'), 'Inline code <br/> must stay escaped');
    assert.ok(inlineCodeHtml.includes('code.<br>Next line'), 'Prose <br/> becomes <br>');

    // 2. TsLanguageServiceManager.getHover emits fenced TS Markdown + @param/@en tags
    const tsSvc = new TsLanguageServiceManager();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pts-doc-hover-'));
    try {
        const hoverFile = path.join(tmpDir, 'hoverDemo.ts');
        const hoverSrc = [
            '/**',
            ' * Demo widget docs.',
            ' * @en Attachable helper.',
            ' * @param id Numeric id',
            ' */',
            'export function attachWidget(id: number): number {',
            '    return id + 1;',
            '}',
            'attachWidget(10);',
        ].join('\n');
        fs.writeFileSync(hoverFile, hoverSrc, 'utf-8');
        const info = tsSvc.getHover(tmpDir, hoverFile, hoverSrc, hoverSrc.lastIndexOf('attachWidget'));
        assert.ok(info && info.contents.includes('```typescript'), 'TS hover must fence signature in typescript');
        assert.ok(info.contents.includes('Demo widget docs.'), 'TS hover must preserve JSDoc body');
        assert.ok(info.contents.includes('*@en*'), 'TS hover must format @en tag');
        assert.ok(info.contents.includes('**@param** `id`'), 'TS hover must format @param tag');
    } finally {
        tsSvc.disposeProject(tmpDir);
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }

    // 3. <C-w> focus switching & Vim scroll navigation key table
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'w', ctrlKey: true }, false), { type: 'focus-editor' });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'j' }, false), { type: 'scroll-y', delta: 36 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'k' }, false), { type: 'scroll-y', delta: -36 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'e', ctrlKey: true }, false), { type: 'scroll-y', delta: 64 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'y', ctrlKey: true }, false), { type: 'scroll-y', delta: -64 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'u', ctrlKey: true }, false), { type: 'scroll-page', factor: -0.5 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'd', ctrlKey: true }, false), { type: 'scroll-page', factor: 0.5 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'f', ctrlKey: true }, false), { type: 'scroll-page', factor: 0.9 });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'g' }, false), { type: 'pending-g' });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'g' }, true), { type: 'scroll-top' });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'G' }, false), { type: 'scroll-bottom' });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'q' }, false), { type: 'close' });
    assert.deepStrictEqual(computeDocPopupScrollAction({ key: 'Escape' }, false), { type: 'close' });

    // Unfocused popup dismisses instantly on ANY key except <C-w> (and bare modifier keys)
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'Control', ctrlKey: true }), false);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'Shift', shiftKey: true }), false);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'Alt', altKey: true }), false);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'w', ctrlKey: true }), false);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'j' }), true);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'k' }), true);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'a' }), true);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'Escape' }), true);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'ArrowDown' }), true);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'Enter' }), true);
    assert.strictEqual(shouldDismissUnfocusedDocPopup({ key: 'K', shiftKey: true }), true);

    // 4. Verify single unified popup in cm6-engine (no separate hoverTooltip or legacy .pts-hover-card)
    const engineJs = fs.readFileSync(path.join(extRoot, 'dist', 'core', 'cm6-engine.js'), 'utf-8');
    assert.ok(!engineJs.includes('hoverTooltip('), 'Separate cm6.hoverTooltip must be removed');
    assert.ok(!engineJs.includes('pts-hover-card'), 'Legacy plain pts-hover-card must be removed');
    assert.ok(engineJs.includes('buildDocPopupDom'), 'cm6-engine must use unified buildDocPopupDom');
    assert.ok(engineJs.includes('focusHoverPopup'), 'cm6-engine must support <C-w> focusHoverPopup');
    assert.ok(engineJs.includes('shouldDismissUnfocusedDocPopup'), 'cm6-engine must dismiss unfocused popup on any key except <C-w>');

    console.log('[PASS] Unified persistent Markdown Doc Popup, TS/JSDoc formatting & <C-w> scroll nav verified');
}

async function main() {
    await testArtifactsExist();
    await testCm6Bundle();
    await testKeyMapping();
    await testNvimConfigSync();
    await testMarkdownPreviewRenderer();
    await testJsonBoxModelAndSchema();
    await testUnifiedDocPopup();
    await testTypeScriptService();
    await testLiveNvimRpc();
    await testDualHostMainLifecycle();
    await testAdapterContracts();
    console.log('\nALL TESTS PASSED');
}

main().catch((err) => {
    console.error('\nTEST FAILED:', err);
    process.exit(1);
});
