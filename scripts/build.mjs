import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

process.chdir(join(import.meta.dirname, '..'));
const require = createRequire(import.meta.url);
const formatter = require.resolve('oxc-ark/npm/oxk/format.js');
const oxkLicense = require.resolve('oxc-ark/LICENSE');
const bundle = { bundle: true, minify: true, legalComments: 'eof', format: 'cjs' };

function buildFormatter() {
  const targetDir = resolve('out/formatter/target');
  execFileSync('cargo', [
    'build', '--locked', '--lib', '-p', 'oxk-napi', '--no-default-features',
    '--profile', 'formatter', '--target-dir', targetDir,
  ], { cwd: dirname(formatter), stdio: 'inherit' });

  const library = { darwin: 'liboxk_napi.dylib', linux: 'liboxk_napi.so', win32: 'oxk_napi.dll' };
  const binary = join(targetDir, process.env.CARGO_BUILD_TARGET || '', 'formatter', library[process.platform]);
  copyFileSync(binary, 'out/formatter/oxk.node');
  copyFileSync(oxkLicense, 'out/formatter/LICENSE');
}

function copyPrebuiltBinding(destination) {
  let binding = `${process.platform}-${process.arch}`;
  if (process.platform === 'win32') binding += '-msvc';
  if (process.platform === 'linux') {
    const libc = process.report.getReport().header.glibcVersionRuntime ? 'gnu' : 'musl';
    binding += process.arch === 'arm' ? '-gnueabihf' : `-${libc}`;
  }
  const source = require.resolve(`@ohos-rs/oxk-${binding}`);
  if (process.platform === 'win32') return copyFileSync(source, destination);
  const flag = process.platform === 'darwin' ? '-x' : '--strip-unneeded';
  execFileSync('strip', [flag, '-o', destination, source], { stdio: 'inherit' });
}

async function buildNative(formatterOnly) {
  if (formatterOnly) {
    buildFormatter();
    copyFileSync('out/formatter/oxk.node', 'out/src/oxk.node');
  } else {
    copyPrebuiltBinding('out/src/oxk.node');
  }

  await build({
    ...bundle,
    entryPoints: ['src/extension.ts'],
    outfile: 'out/src/extension.js',
    platform: 'node',
    target: 'node22',
    mainFields: ['module', 'main'], // Use jsonc-parser's ESM entry instead of its UMD loader.
    external: ['vscode', 'prettier', 'prettier-plugin-*'],
    plugins: [{
      name: 'oxk-native-binding',
      setup(build) {
        // Keep oxk's formatter callbacks and replace only its platform loader.
        build.onResolve({ filter: /^\.\/index\.js$/ }, ({ importer }) => {
          if (importer === formatter) return { path: './oxk.node', external: true };
        });
      },
    }],
  });
}

async function buildWeb() {
  const wasi = 'node_modules/@ohos-rs/oxk-wasm32-wasi';
  const web = { ...bundle, platform: 'browser', target: 'es2022', define: { global: 'globalThis' } };
  await Promise.all([
    build({ ...web, entryPoints: ['src/web/extension.ts'], outfile: 'out/web/extension.js', external: ['vscode'] }),
    build({
      ...web, format: 'esm',
      entryPoints: [`${wasi}/wasi-worker-browser.mjs`],
      outfile: 'out/web/wasi-worker.js',
    }),
  ]);
  copyFileSync(`${wasi}/oxk.wasm32-wasi.wasm`, 'out/web/oxk.wasm');
}

async function buildExtension() {
  const mode = process.env.ARKTS_BUILD || process.env.VSCE_TARGET;
  const web = mode === 'web';
  rmSync('out/web', { recursive: true, force: true });
  mkdirSync('out/web', { recursive: true });
  mkdirSync('out/src', { recursive: true });
  if (web) {
    rmSync('out/src/oxk.node', { force: true });
    await buildWeb();
  } else {
    await buildNative(mode === 'formatter');
  }

  // VSCE checks both manifest entry points even in a platform-specific VSIX.
  writeFileSync(web ? 'out/src/extension.js' : 'out/web/extension.js', '');
}

const command = process.argv[2];
if (command === 'formatter') {
  buildFormatter();
} else {
  await (command === 'web' ? buildWeb() : buildExtension());
  copyFileSync(oxkLicense, 'out/oxc-ark.LICENSE');
}
