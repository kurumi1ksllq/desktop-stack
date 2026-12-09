/**
 * 用本机 Chromium 内核浏览器重拍预览图 —— 不需要 Electron。
 *
 *   node scripts/shot.mjs                       # 暗色，覆盖 preview/glass-demo.png
 *   node scripts/shot.mjs --out .render/x.png   # 只出图不覆盖
 *   node scripts/shot.mjs --theme light         # 亮色
 *   node scripts/shot.mjs --browser /path/to/chrome
 *
 * 尺寸固定 1064×555、1× 缩放，和仓库里的基准图保持一致。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withRenderedScenes, PROBE_SOURCE } from './lib/render.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};

const root = join(import.meta.dirname, '..');
const theme = arg('theme', 'dark');
const out = resolve(root, arg('out', 'preview/glass-demo.png'));
const browserPath = arg('browser', undefined);
const pageUrl = pathToFileURL(join(root, 'examples', 'glass-demo.html')).href;

mkdirSync(dirname(out), { recursive: true });

const features =
  theme === 'dark'
    ? [{ name: 'prefers-color-scheme', value: 'dark' }]
    : [{ name: 'prefers-color-scheme', value: 'light' }];

let result;
const { browser } = await withRenderedScenes({
  browserPath,
  pageUrl,
  scenes: [{ name: theme, features, afterLoad: PROBE_SOURCE }],
  onScene: ({ png, measure }) => {
    writeFileSync(out, png);
    result = { bytes: png.length, measure };
  },
});

console.log(`[shot] ${browser} / ${theme} / 1064x555`);
console.log(`[shot] -> ${out} (${result.bytes} 字节)`);
console.log(`[shot] 实测：${result.measure.glassCount} 个 .glass，chip 阴影 ${result.measure.chipFilter}`);
