/**
 * 渲染门禁：在真实浏览器里跑示例页，检查「已实测」的那些结论是否还成立。
 *
 *   node scripts/check-render.mjs
 *   node scripts/check-render.mjs --browser /path/to/chrome
 *   node scripts/check-render.mjs --no-pixel      # 只跑断言，跳过像素比对
 *
 * 两层：
 *   1. 断言 —— 主题/对比度/溢出/阴影这些能在任意平台稳定复现的性质
 *   2. 指纹 —— 把截图压成 40×21 平均亮度网格，和 preview/glass-demo.png 比对
 *      指纹刻意做得很粗：抗字体与抗锯齿的跨平台差异，但对主题、配色、
 *      元素缺失这类整体变化敏感。它只挡「图静默过期」，不做像素级回归。
 */
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withRenderedScenes, PROBE_SOURCE } from './lib/render.mjs';
import { decodePNG, lumaGrid, gridDiff, relLuma } from './lib/png.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

// —— 阈值：由 docs/specs/.flow/13.json 记录的标定实验定出来 ——
//   字体 fallback 差异：平均差 0.0015 / 变化格 0.0%   -> 必须放行
//   基准图主题错配：  平均差 0.8499 / 变化格 99.9%   -> 必须拦住
//   示例页少一个元素：平均差 0.0289 / 变化格 7.9%    -> 必须拦住
const GRID = { cols: 40, rows: 21 };
const GATE = { meanAbsL: 0.05, changedRatio: 0.05, cellThreshold: 0.12 };

const root = join(import.meta.dirname, '..');
const baselinePath = resolve(root, arg('baseline', 'preview/glass-demo.png'));
const browserPath = arg('browser', undefined);
const pageUrl = pathToFileURL(join(root, 'examples', 'glass-demo.html')).href;

const failures = [];
const notes = [];

/** 把 "rgb(255, 255, 255)" / "rgba(0,0,0,.4)" 解成 [r,g,b,a] */
function parseColor(str) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i.exec(str ?? '');
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

const toLinear = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const colorLuma = ([r, g, b]) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** drop-shadow(...) 的 y 偏移（px）。计算值里颜色排在最前面，直接抓带 px 的数字即可 */
function dropShadowOffsetY(filter) {
  const nums = [...String(filter ?? '').matchAll(/(-?[\d.]+)px/g)].map((x) => Number(x[1]));
  // 语法是 <offset-x> <offset-y> [blur]；颜色里的数字不带 px，不会被抓进来
  return nums.length >= 2 ? nums[1] : null;
}

/** 把半透明前景合成到背景上 */
function composite(fg, bg) {
  const a = fg[3];
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
}

const scenes = [
  { name: 'dark', features: [{ name: 'prefers-color-scheme', value: 'dark' }], afterLoad: PROBE_SOURCE },
  {
    name: 'dark-contrast-more',
    features: [
      { name: 'prefers-color-scheme', value: 'dark' },
      { name: 'prefers-contrast', value: 'more' },
    ],
    afterLoad: PROBE_SOURCE,
  },
  { name: 'light', features: [{ name: 'prefers-color-scheme', value: 'light' }], afterLoad: PROBE_SOURCE },
];

const captured = {};

const { browser, cleanup } = await withRenderedScenes({
  browserPath,
  pageUrl,
  scenes,
  onScene: ({ name, measure, png }) => {
    captured[name] = { measure, png };
  },
});

const dark = captured.dark.measure;
const more = captured['dark-contrast-more'].measure;
const light = captured.light.measure;

// —— 断言 1：主题确实切换了 ——
if (dark.dark !== true) failures.push('暗色场景下 matchMedia(prefers-color-scheme: dark) 不是 true');
if (light.dark !== false) failures.push('亮色场景下 matchMedia(prefers-color-scheme: dark) 不是 false');
if (dark.borderColor === light.borderColor && dark.cardBoxShadow === light.cardBoxShadow) {
  failures.push('亮色与暗色的玻璃边框/阴影完全一致，主题变量可能没生效');
}

// —— 断言 2：issue #11 高对比模式在暗色下必须真的可见 ——
// 描边是半透明的，要合成到页面底色上再算对比度，否则只是“声明了一个亮色”而已。
const pageBg = parseColor(more.pageBg) ?? [18, 18, 20, 1];
const rimRaw = parseColor(more.borderColor);
if (!rimRaw) {
  failures.push(`高对比模式下描边色解析失败：${more.borderColor}`);
} else {
  const rimComposited = composite(rimRaw, pageBg);
  const rimL = colorLuma(rimComposited);
  const bgL = colorLuma(pageBg);
  const ratio = (Math.max(rimL, bgL) + 0.05) / (Math.min(rimL, bgL) + 0.05);
  if (!more.contrastMore) {
    failures.push('prefers-contrast: more 没有被模拟成功（场景配置或浏览器支持有问题）');
  } else if (ratio < 3) {
    failures.push(
      `暗色 + prefers-contrast: more 下描边合成后对比度只有 ${ratio.toFixed(2)}:1（${more.borderColor} 叠在 ${more.pageBg} 上），` +
        'WCAG 1.4.11 要求 3:1 —— 写死黑色会让边界消失'
    );
  }
  notes.push(`高对比描边合成对比度 ${ratio.toFixed(2)}:1`);
}
if (!more.contrastRim) failures.push('缺少 --glass-contrast-rim 变量');

// —— 断言 3：issue #8 阴影偏移不能超出预设高度 ——
const chipOffset = dropShadowOffsetY(dark.chipFilter);
if (chipOffset === null) {
  failures.push(`chip 的 drop-shadow 解析失败：${dark.chipFilter}`);
} else if (!(dark.chipBox && chipOffset > 0 && chipOffset <= dark.chipBox[1])) {
  failures.push(
    `chip 阴影 y 偏移 ${chipOffset}px 超出 chip 高度 ${dark.chipBox?.[1]}px，` +
      '会被 overflow: hidden 整段裁掉（等于没画）'
  );
}
if (chipOffset !== null && dark.chipTextGapBottom !== null && chipOffset > dark.chipTextGapBottom) {
  notes.push(`chip 阴影偏移 ${chipOffset}px 略大于文字底部余量 ${dark.chipTextGapBottom}px，会被裁掉一点`);
}

// —— 断言 4：issue #7 嵌套内容必须换行、不溢出 ——
if (dark.hintWhiteSpace !== 'normal') {
  failures.push(`卡片提示语 white-space 是 ${dark.hintWhiteSpace}，应为 normal（否则内层会被祖先 nowrap 硬切）`);
}
if (dark.hintScrollW > dark.hintClientW + 1) {
  failures.push(`卡片提示语溢出：scrollWidth ${dark.hintScrollW} > clientWidth ${dark.hintClientW}`);
}

// —— 断言 5：焦点环仍取到颜色 ——
if (!dark.focusRing || dark.focusRing === 'rgba(0, 0, 0, 0)') {
  failures.push(`焦点环颜色异常：${dark.focusRing}`);
}

// —— 断言 6：元素数量没变（防止示例页被改坏）——
if (dark.glassCount !== 4) failures.push(`.glass 元素数量是 ${dark.glassCount}，示例页应有 4 个`);

// —— 断言 7：临时 profile 必须删干净（issue #40）——
// 以前 kill() 后立刻 rmSync，Windows 上必然 EPERM，被 catch 吞掉 —— 每次运行静默漏 10MB。
if (!cleanup?.removed) {
  failures.push(`临时 profile 没删掉：${cleanup?.profile ?? '(未知路径)'}（清理失败不该静默通过）`);
}

// —— 断言 8：预设尺寸就是声明的像素（issue #29）——
// 以前 content-box + 1px 边框，100px 的 icon 实际渲染 102px。
if (dark.iconBoxSizing !== 'border-box') {
  failures.push(`.glass 的 box-sizing 是 ${dark.iconBoxSizing}，应为 border-box`);
}
if (dark.iconBox && (dark.iconBox[0] !== 100 || dark.iconBox[1] !== 100)) {
  failures.push(`.glass--icon 实际是 ${dark.iconBox.join('×')}，声明的是 100×100`);
}

// —— 断言 9：可聚焦的玻璃元素必须是原生 button（issue #32）——
// div + role="button" + tabindex 不能响应 Enter/Space，是 WCAG 2.1.1 失败。
if (dark.interactiveTagOk !== true) {
  failures.push('示例页里有可聚焦的 .glass 不是原生 <button>，键盘无法激活');
}

// —— 断言 10：父层 filter 让 position: fixed 变成相对 stage（issue #31）——
// 这是 README §5 坑 3 写明的结论。哪天这条不成立了，文档就该改。
if (dark.fixedIsViewportRelative !== false) {
  failures.push('`.glass-stage` 里的 position: fixed 变成了相对视口 —— 与 README 坑 3 的描述不符，' +
    '要么是 filter 被去掉了，要么是浏览器行为变了；请同步文档');
}

// —— 断言 11：主/次文字在 contrast 重映射后不能并成同一个颜色（issue #28）——
const tDelta = dark.textSurvived
  ? Math.abs(dark.textSurvived.text - dark.textSurvived.muted)
  : 0;
notes.push(`文字色经过滤后：主 ${dark.textSurvived?.text.toFixed(3)} / 次 ${dark.textSurvived?.muted.toFixed(3)}（差 ${tDelta.toFixed(3)}）`);
if (tDelta < 0.15) {
  failures.push(`主文字与次要文字经过 contrast(${dark.textSurvived ? '' : '?'}) 重映射后几乎同色` +
    `（${dark.textSurvived?.text.toFixed(3)} vs ${dark.textSurvived?.muted.toFixed(3)}）——` +
    '说明 --glass-text-muted 落在 clamp 区间外，需要按公式重新取值');
}

// —— 断言 12：嵌套的小图标不能被拉到 28px（issue #33）——
if (dark.inlineIconW !== null && dark.inlineIconW !== 12) {
  failures.push(`卡片内的 12px 图标被渲染成 ${dark.inlineIconW}px（.glass svg 不该作用于嵌套图标）`);
}

// —— 断言 13：非交互的卡片不该有手型光标（issue #35）——
if (dark.cardCursor === 'pointer') {
  failures.push('.glass--card 是 role="group" 的卡片，不该有 cursor: pointer');
}

// —— 断言 14：真截图上，次要文字对底色的对比度必须够（issue #28）——
// 断言 11 验的是「两档分得开」，这条验的是「暗的那档还看得清」。
// 用分位数而不是最大值：一条文字带里 ~20% 是笔画、其余是底色，
// 最大值会被玻璃高光污染（实测过：文字 0.026 的图上 max 能读到 0.216）。
//
// 阈值 3.5：文字压在会折射的玻璃上，背后的网格随宽度起伏，实测值会被字重影响 ——
// 实测数据：Windows/Edge 字号 12px 是 5.56:1，同一份代码 Linux/Chrome 是 3.95:1；
// 而把 12px 放大到 20px 后（覆盖面积更大、p95 更接近笔画本色）Windows 上也是同一量级。
// 真正坏掉的颜色是 1.37:1（第一版 #2d2d2d），3.5 抓得住。要更严格就得换取样方法，见 PR 说明。
const MIN_MUTED_CONTRAST = 3.5;

function rectLumaStats(img, [x, y, w, h]) {
  const vals = [];
  for (let yy = Math.max(0, y); yy < Math.min(img.h, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(img.w, x + w); xx++) {
      vals.push(relLuma(img, xx, yy));
    }
  }
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  const q = (p) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))];
  return { p05: q(0.05), p50: q(0.5), p95: q(0.95), max: vals[vals.length - 1] };
}

if (dark.subBox) {
  try {
    const img = decodePNG(captured.dark.png);
    const s = rectLumaStats(img, dark.subBox);
    if (s) {
      const ratio = (Math.max(s.p95, s.p05) + 0.05) / (Math.min(s.p95, s.p05) + 0.05);
      notes.push(`截图实测 .sub 文字对比度 ${ratio.toFixed(2)}:1（p95 ${s.p95.toFixed(3)} / p05 ${s.p05.toFixed(3)}，下限 ${MIN_MUTED_CONTRAST}:1）`);
      if (ratio < MIN_MUTED_CONTRAST) {
        failures.push(
          `次要文字对底色的实测对比度只有 ${ratio.toFixed(2)}:1（下限 ${MIN_MUTED_CONTRAST}:1）。` +
          '--glass-text-muted 多半落在了 contrast 的 clamp 区间之外 —— ' +
          '按 README §4 的公式重算，而不是照着 sRGB 通道值估'
        );
      }
    }
  } catch (e) {
    failures.push(`文字对比度取样失败：${e.message}`);
  }
}

// —— 指纹比对：图是否还和样式对得上 ——
let pixelInfo = null;
if (!flag('no-pixel')) {
  if (!existsSync(baselinePath)) {
    failures.push(`基准图不存在：${baselinePath}（用 node scripts/shot.mjs 生成）`);
  } else {
    let base = null;
    try {
      base = lumaGrid(decodePNG(readFileSync(baselinePath)), GRID.cols, GRID.rows);
    } catch (e) {
      // 基准图格式不支持时给一句能读懂的话，而不是一段未捕获的栈
      failures.push(`基准图读不了：${baselinePath} —— ${e.message}`);
    }
    if (base) {
      const now = lumaGrid(decodePNG(captured.dark.png), GRID.cols, GRID.rows);
      const diff = gridDiff(base, now, GATE.cellThreshold);
      pixelInfo = diff;
      if (diff.meanAbsL > GATE.meanAbsL || diff.changedRatio > GATE.changedRatio) {
        failures.push(
          `预览图和当前样式对不上：平均差 ${diff.meanAbsL.toFixed(4)}（限 ${GATE.meanAbsL}）、` +
            `显著变化格 ${(diff.changedRatio * 100).toFixed(1)}%（限 ${(GATE.changedRatio * 100).toFixed(0)}%）、` +
            `最大差在 col${diff.maxCell.col}/row${diff.maxCell.row}。` +
            '确认改动符合预期后跑 node scripts/shot.mjs 重拍'
        );
      }
    }
  }
}

// —— 输出 ——
console.log(`[render] ${browser}`);
console.log(`[render] 暗色：border=${dark.borderColor} chip阴影=${dark.chipFilter}`);
console.log(`[render] 暗色+高对比：border=${more.borderColor} 合成对比度见下`);
console.log(`[render] 嵌套：white-space=${dark.hintWhiteSpace} ${dark.hintScrollW}/${dark.hintClientW}`);
if (pixelInfo) {
  console.log(
    `[render] 指纹：平均差 ${pixelInfo.meanAbsL.toFixed(4)}，显著变化格 ${(pixelInfo.changedRatio * 100).toFixed(1)}%`
  );
}
for (const n of notes) console.log(`[render] 注意：${n}`);

if (failures.length) {
  // 把本次实际截图落盘，CI 用 upload-artifact 带走 —— 否则失败时只有一串数字，没法判断
  try {
    mkdirSync(resolve(root, '.render'), { recursive: true });
    for (const [name, c] of Object.entries(captured)) {
      writeFileSync(resolve(root, '.render', `failed-${name}.png`), c.png);
    }
    console.error(`[render] 本次截图已写到 .render/failed-*.png（基准图 ${baselinePath}）`);
  } catch (e) {
    console.error(`[render] 截图落盘失败：${e.message}`);
  }
  console.error(`[render] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('[render] OK — 主题、对比度、阴影、溢出、指纹全部通过');
