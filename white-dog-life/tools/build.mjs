// Bundle the game into dist/ (what the APK and the browser both load).
import * as esbuild from 'esbuild'; import fs from 'node:fs'; import path from 'node:path';
const root = path.dirname(new URL(import.meta.url).pathname) + '/..', out = root + '/dist', dev = process.argv.includes('--dev');
fs.rmSync(out, {recursive: true, force: true}); fs.cpSync(root + '/public', out, {recursive: true});
const entry = {game: root + '/src/main.js'}; if (dev) entry.viewer = root + '/test/viewer.js';
for (const k in entry) if (!fs.existsSync(entry[k])) delete entry[k];
await esbuild.build({entryPoints: entry, bundle: true, format: 'esm', target: 'chrome90', minify: !dev, outdir: out, legalComments: 'none', logLevel: 'warning'});
if (dev) fs.writeFileSync(out + '/viewer.html', '<!doctype html><meta charset=utf8><body style="margin:0"><script type=module src=viewer.js></script>');
