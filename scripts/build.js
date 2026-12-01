'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const vendorDir = path.join(distDir, 'vendor');

function ensureDir(dir) {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function findBun() {
    const candidates = [
        'bun',
        'bun.exe',
        'E:\\.package\\bun\\bin\\bun.exe',
    ];
    for (const cmd of candidates) {
        const res = spawnSync(cmd, ['--version'], { stdio: 'pipe', shell: false });
        if (res.status === 0) return cmd;
    }
    throw new Error('bun executable not found on PATH or E:\\.package\\bun\\bin\\bun.exe');
}

function runTsc() {
    const tscJs = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
    if (!fs.existsSync(tscJs)) {
        throw new Error(`TypeScript compiler not found at ${tscJs}. Run "bun install" first.`);
    }
    console.log('[build] Compiling TypeScript...');
    execFileSync(process.execPath, [tscJs, '-p', path.join(rootDir, 'tsconfig.json')], {
        cwd: rootDir,
        stdio: 'inherit',
    });
}

function bundleVendor() {
    ensureDir(vendorDir);
    const bun = findBun();

    console.log('[build] Bundling CodeMirror 6 + Vim...');
    execFileSync(
        bun,
        [
            'build',
            path.join(rootDir, 'src', 'core', 'cm6-entry.ts'),
            '--outfile',
            path.join(vendorDir, 'cm6-bundle.js'),
            '--format=cjs',
            '--target=browser',
            '--minify',
        ],
        { cwd: rootDir, stdio: 'inherit' }
    );

    console.log('[build] Bundling @msgpack/msgpack...');
    const msgpackEntry = require.resolve('@msgpack/msgpack', { paths: [rootDir] });
    execFileSync(
        bun,
        [
            'build',
            msgpackEntry,
            '--outfile',
            path.join(vendorDir, 'msgpack-bundle.js'),
            '--format=cjs',
            '--target=node',
            '--minify',
        ],
        { cwd: rootDir, stdio: 'inherit' }
    );

    const mermaidMinSrc = path.join(rootDir, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
    if (!fs.existsSync(mermaidMinSrc)) {
        throw new Error(`mermaid.min.js not found at ${mermaidMinSrc}`);
    }
    fs.copyFileSync(mermaidMinSrc, path.join(vendorDir, 'mermaid.min.js'));
    console.log('[build] Copied mermaid.min.js -> dist/vendor/mermaid.min.js');
}

function main() {
    ensureDir(distDir);
    runTsc();
    bundleVendor();
    console.log('[build] Done ->', distDir);
}

main();
