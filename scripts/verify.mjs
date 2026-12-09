/**
 * 仓库自检（零依赖）：确认核心交付物存在、可被直接使用
 *
 *   node scripts/verify.mjs
 *
 * 在哪里跑都行 —— 仓库根由脚本自身位置推导，不依赖 cwd。
 *
 * 检查项：
 *   1. 必需文件都在（样式、示例、预览图、说明）
 *   2. 样式里没有拒用的写法（url(#...) 的 SVG filter、transition: all）
 *   3. 示例页没有 JS 依赖
 *   4. 没有泄漏本机绝对路径
 *   5. 文字颜色必须走变量（暗色主题下写死颜色会看不清，见 issue #1）
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const failures = [];

const REQUIRED = [
  'styles/liquid-glass.css',
  'examples/glass-demo.html',
  'README.md',
  'LICENSE',
];

// 只有在源码仓库里才有的东西：npm 包里不带预览图（见 package.json 的 files）
const REPO_ONLY = ['preview/glass-demo.png'];

for (const rel of REQUIRED) {
  if (!existsSync(join(root, rel))) failures.push(`${rel}: 缺失`);
}

// 1. 样式检查
const cssPath = join(root, 'styles/liquid-glass.css');
if (existsSync(cssPath)) {
  const css = readFileSync(cssPath, 'utf8');
  const code = css.replace(/\/\*[\s\S]*?\*\//g, ''); // 去掉注释再判断

  if (/url\(\s*#/.test(code)) {
    failures.push('styles/liquid-glass.css: 不应使用 url(#...)，SVG filter 方案实测无效');
  }
  if (/transition\s*:\s*all/.test(code)) {
    failures.push('styles/liquid-glass.css: 不应使用 transition: all');
  }
  if (!/backdrop-filter\s*:\s*blur/.test(code)) {
    failures.push('styles/liquid-glass.css: 缺少 backdrop-filter: blur(...)');
  }
  if (!/filter\s*:\s*contrast/.test(code)) {
    failures.push('styles/liquid-glass.css: 缺少父层 filter: contrast(...)');
  }
  if (!/inset\s+2px\s+-2px/.test(code)) {
    failures.push('styles/liquid-glass.css: 缺少对角硬高光 inset 阴影');
  }
  if (/outline\s*:\s*[^;]*#[0-9a-f]{3,8}/i.test(code)) {
    failures.push('styles/liquid-glass.css: outline 颜色写死，应改用 var(--glass-focus-ring)');
  }
  if (/[A-Z]:\\|default-workspace|deepseek-harness/.test(css)) {
    failures.push('styles/liquid-glass.css: 泄漏本机绝对路径');
  }

  // 文字色与焦点环必须定义成变量，否则暗色主题无法覆盖
  for (const v of ['--glass-text', '--glass-text-muted', '--glass-focus-ring']) {
    if (!new RegExp(`${v}\\s*:`).test(code)) {
      failures.push(`styles/liquid-glass.css: 缺少 ${v}（文字色必须走变量，暗色下才看得清）`);
    }
  }

  // —— 高对比模式必须走变量（issue #11）——
  // 写死黑色描边时，暗色下边界对比度实测从 14.3:1 掉到 1.07:1：
  // 用户打开「增强对比度」，边界反而消失。
  const contrastBlock = code.match(/@media\s*\(prefers-contrast:\s*more\)\s*\{([\s\S]*?)\n\}/);
  if (!contrastBlock) {
    failures.push('styles/liquid-glass.css: 缺少 @media (prefers-contrast: more) 块');
  } else if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(contrastBlock[1])) {
    failures.push(
      'styles/liquid-glass.css: prefers-contrast 块里出现写死的颜色，应改用 var(--glass-contrast-*)（暗色下否则不可见）'
    );
  }
  for (const v of ['--glass-contrast-rim', '--glass-contrast-border']) {
    if (!new RegExp(`${v}\\s*:`).test(code)) {
      failures.push(`styles/liquid-glass.css: 缺少 ${v}（高对比模式在暗色主题下需要独立色）`);
    }
  }

  // —— drop-shadow 偏移必须跟尺寸挂钩（issue #8）——
  // 写死 25px 时：chip 只有 36px 高，阴影被 overflow:hidden 整段裁掉（空操作）；
  // pill 100px 高时阴影可见，叠出「Get started 像两行」的幽灵。
  const dropShadowLines = code.split('\n').filter((l) => l.includes('drop-shadow'));
  for (const line of dropShadowLines) {
    if (!/calc\(/.test(line) || !/var\(--h\)/.test(line)) {
      failures.push(
        `styles/liquid-glass.css: drop-shadow 偏移写死（${line.trim()}），应改为 calc(var(--h) * …) 跟随预设高度`
      );
    }
  }

  // —— 嵌套内容必须复位 white-space（issue #7）——
  // .glass > div 设了 nowrap，它是继承属性，内层 div 会跟着 nowrap；
  // 但 text-overflow 只对自身行内内容生效，于是内层文字被祖先 overflow 硬切、没有省略号。
  if (!/white-space:\s*normal/.test(code)) {
    failures.push(
      'styles/liquid-glass.css: 缺少 white-space: normal 复位，嵌套结构会被祖先的 nowrap 硬切（无省略号）'
    );
  }
}

// 2. 示例页检查
const htmlPath = join(root, 'examples/glass-demo.html');
if (existsSync(htmlPath)) {
  const html = readFileSync(htmlPath, 'utf8');
  if (/<script/i.test(html)) failures.push('examples/glass-demo.html: 不应依赖 JS');
  if (!/liquid-glass\.css/.test(html)) failures.push('examples/glass-demo.html: 没有引用样式');
  if (!/glass--card/.test(html)) failures.push('examples/glass-demo.html: 缺少 card 预设示例');

  // 写死的中性灰文字在暗色主题下会被 brightness(0.9) 压到看不见
  const hardcoded = html.match(/color:\s*#(?:3[0-9a-f]{2}|[45678][0-9a-f]{2})\b/gi) || [];
  if (hardcoded.length) {
    failures.push(
      `examples/glass-demo.html: ${hardcoded.length} 处文字颜色写死为中性灰（${[...new Set(hardcoded)].join(', ')}），应改用 var(--glass-text) / var(--glass-text-muted)`
    );
  }
}

// 3. README 不得写死 CSS 行数（issue #9）
// 行数声明没有单一来源：PR #6 加了 21 行 CSS、同步了 README 三处、漏了 flow 记录，
// 于是 README 的 296 与 docs/specs/.flow/1.json 的 275 并存。
// 只要还允许写死数字，这类漂移就会重复发生 —— 直接禁掉。
const readmePath = join(root, 'README.md');
if (existsSync(readmePath)) {
  const readme = readFileSync(readmePath, 'utf8');
  const claims = readme.match(/\d+\s*行/g) || [];
  if (claims.length) {
    failures.push(
      `README.md: ${claims.length} 处行数声明（${[...new Set(claims)].join(', ')}），行数没有单一来源，请删掉具体数字`
    );
  }
}

// 4. 预览图非空（仅源码仓库；npm 包里不带 preview/，跳过）
const pngPath = join(root, 'preview/glass-demo.png');
if (existsSync(pngPath)) {
  const size = readFileSync(pngPath).length;
  if (size < 10000) failures.push(`preview/glass-demo.png: 太小（${size} 字节），可能是空图`);
} else if (existsSync(join(root, '.git'))) {
  // 在源码仓库里却少了预览图 —— 这是真问题
  for (const rel of REPO_ONLY) failures.push(`${rel}: 源码仓库里缺失`);
}

if (failures.length) {
  console.error(`[verify] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}

console.log(`[verify] OK — ${REQUIRED.length + 1} 个必需文件齐全，样式与示例通过检查`);