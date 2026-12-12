import { mkdirSync } from 'node:fs';
import { createVSIX } from '@vscode/vsce';
import manifest from '../package.json' with { type: 'json' };

const musl = process.platform === 'linux' && !process.report.getReport().header.glibcVersionRuntime;
const platform = musl ? 'alpine' : process.platform;
const arch = process.arch === 'arm' ? 'armhf' : process.arch;
const defaultTarget = process.env.VSCE_TARGET || `${platform}-${arch}`;
const variant = process.argv[2] || defaultTarget;
const target = variant === 'formatter' ? defaultTarget : variant;

// VSCE runs vscode:prepublish before collecting the files.
process.env.ARKTS_BUILD = variant;
mkdirSync('dist', { recursive: true });
await createVSIX({
  target,
  useYarn: true,
  dependencies: target !== 'web',
  packagePath: `dist/${manifest.name}-${manifest.version}-${target}.vsix`,
});
