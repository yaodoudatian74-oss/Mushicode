// node test/shot.mjs out.png '<json list>' [w h]
import {createRequire} from 'node:module'; import {serve} from './serve.mjs'; const {chromium} = createRequire('/opt/node22/lib/node_modules/')('playwright');
const [out, list, w = 1400, h = 900] = process.argv.slice(2), s = await serve(new URL('../dist', import.meta.url).pathname), b = await chromium.launch({args: ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']}), p = await b.newPage({viewport: {width: +w, height: +h}});
p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 1500))); p.on('pageerror', e => console.log(e.stack.slice(0, 800)));
await p.goto(s.url + 'viewer.html'); await p.waitForFunction('window.ready'); await p.evaluate(([l, w, h]) => go(l, w, h), [JSON.parse(list), +w, +h]); await p.screenshot({path: out}); await b.close(); s.close();
