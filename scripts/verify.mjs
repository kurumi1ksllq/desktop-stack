/**
 * 仓库自检（零依赖）：确认核心交付物存在、可被直接使用
 *
 *   node scripts/verify.mjs                 # 查当前仓库
 *   node scripts/verify.mjs --root <dir>    # 查指定目录（selftest 用）
 *
 * 检查项：
 *   1. 必需文件都在（样式、示例、预览图、说明）
 *   2. 样式里没有拒用的写法（url(#...) 的 SVG filter、transition: all）
 *   3. 样式语法：括号平衡、未知属性、@media/.dark 块里不得出现写死颜色
 *   4. 示例页没有 JS 依赖、文字色走变量
 *   5. 没有泄漏本机绝对路径（扫全部文本文件，放行文档里的占位符路径）
 *   6. README 不写死行数、图片路径必须存在于发布包里
 *
 * 输出格式是「文件:行号: 说明」，方便直接跳过去。
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, extname } from 'node:path';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const root = rootFlag >= 0 ? resolve(argv[rootFlag + 1]) : join(import.meta.dirname, '..');

const failures = [];
const fail = (file, line, msg) =>
  failures.push(line ? `${file}:${line}: ${msg}` : `${file}: ${msg}`);

/** 把字符串下标换算成 1 起始的行号 */
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** 注释替换成等长空格，保留偏移，方便回算行号 */
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

// 本文件当前用到的属性。新增属性需要在这里登记 —— 这是一次有意识的动作，
// 也是拦住 backdrop-filtr 这类拼写错误的方式（见 issue #12）。
const KNOWN_PROPERTIES = new Set([
  'align-items', 'backdrop-filter', 'background', 'background-color', 'background-image',
  'background-size', 'border', 'border-color', 'border-radius', 'box-shadow', 'color',
  'content', 'cursor', 'display', 'filter', 'flex-wrap', 'gap', 'height', 'inset',
  'justify-content', 'left', 'margin', 'max-width', 'min-height', 'outline',
  'outline-offset', 'overflow', 'overflow-wrap', 'padding', 'place-items', 'pointer-events',
  'position', 'text-overflow', 'top', 'transform', 'transition', 'transition-duration',
  'transition-property', 'transition-timing-function', 'white-space', 'width', 'z-index',
]);
const VENDOR = /^-(webkit|moz|ms|o)-/;

const REQUIRED = ['styles/liquid-glass.css', 'examples/glass-demo.html', 'README.md', 'LICENSE'];
const REPO_ONLY = ['preview/glass-demo.png'];

// ---------------------------------------------------------------- 1. 必需文件
for (const rel of REQUIRED) {
  if (!existsSync(join(root, rel))) fail(rel, 0, '缺失');
}

// ---------------------------------------------------------------- 2 & 3. 样式
const cssPath = join(root, 'styles/liquid-glass.css');
if (existsSync(cssPath)) {
  const raw = readFileSync(cssPath, 'utf8');
  const css = stripComments(raw);
  const at = (index, msg) => fail('styles/liquid-glass.css', lineOf(css, index), msg);

  // 2. 拒用的写法
  let m;
  const urlRef = /url\(\s*#/g;
  while ((m = urlRef.exec(css))) at(m.index, '不应使用 url(#...)，SVG filter 方案实测无效');

  const transitionAll = /transition\s*:\s*all/g;
  while ((m = transitionAll.exec(css))) at(m.index, '不应使用 transition: all');

  if (!/backdrop-filter\s*:\s*blur/.test(css)) fail('styles/liquid-glass.css', 0, '缺少 backdrop-filter: blur(...)');
  if (!/filter\s*:\s*contrast/.test(css)) fail('styles/liquid-glass.css', 0, '缺少父层 filter: contrast(...)');
  if (!/inset\s+2px\s+-2px/.test(css)) fail('styles/liquid-glass.css', 0, '缺少对角硬高光 inset 阴影');

  const outlineHex = /outline\s*:[^;]*#[0-9a-f]{3,8}/gi;
  while ((m = outlineHex.exec(css))) at(m.index, 'outline 颜色写死，应改用 var(--glass-focus-ring)');

  // 3a. 括号平衡
  const braces = [];
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') braces.push(i);
    else if (css[i] === '}') {
      if (!braces.length) at(i, '多余的 }');
      else braces.pop();
    }
  }
  for (const open of braces) at(open, '{ 没有闭合');

  // 3b. 未知属性（含厂商前缀归一）
  const decl = /(?:^|[{;\s])(-?[a-zA-Z][a-zA-Z-]*)\s*:/g;
  while ((m = decl.exec(css))) {
    const prop = m[1];
    if (prop.startsWith('--')) continue;               // 自定义属性
    if (/^prefers-/.test(prop)) continue;              // @media 特性名
    const bare = prop.replace(VENDOR, '');
    if (!KNOWN_PROPERTIES.has(bare)) {
      at(m.index + m[0].indexOf(prop), `未知属性 ${prop}（拼写错误？新增属性请登记到 KNOWN_PROPERTIES）`);
    }
  }

  // 3c. @media 与 .dark 块里不得写死颜色（自定义属性定义除外）
  const blockAt = (start) => {
    let depth = 0;
    for (let i = start; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && --depth === 0) return { start, end: i };
    }
    return null;
  };
  const preludes = /(@media[^{]*|\.dark\s*)\{/g;
  while ((m = preludes.exec(css))) {
    const open = m.index + m[0].length - 1;
    const block = blockAt(open);
    if (!block) continue;
    const body = css.slice(block.start + 1, block.end).replace(/--[\w-]+\s*:[^;]*;/g, '');
    const color = /#[0-9a-f]{3,8}\b|rgba?\(/i.exec(body);
    if (color) {
      const abs = block.start + 1 + color.index;
      at(abs, `${m[1].trim()} 块里出现写死的颜色（${color[0]}），应改用变量`);
    }
  }

  // 变量必须定义（文字色/焦点环/高对比）
  for (const v of ['--glass-text', '--glass-text-muted', '--glass-focus-ring', '--glass-contrast-rim', '--glass-contrast-border']) {
    if (!new RegExp(`${v}\\s*:`).test(css)) {
      fail('styles/liquid-glass.css', 0, `缺少 ${v}（暗色/高对比主题下需要独立色）`);
    }
  }

  // drop-shadow 必须跟 --h 挂钩（写死 25px 在 chip 上会被 overflow:hidden 裁掉）
  css.split('\n').forEach((line, i) => {
    if (!line.includes('drop-shadow')) return;
    if (!/calc\(/.test(line) || !/var\(--h\)/.test(line)) {
      fail('styles/liquid-glass.css', i + 1, `drop-shadow 偏移写死（${line.trim()}），应改为 calc(var(--h) * …)`);
    }
  });

  // 嵌套内容必须复位 white-space
  if (!/white-space:\s*normal/.test(css)) {
    fail('styles/liquid-glass.css', 0, '缺少 white-space: normal 复位，嵌套结构会被祖先 nowrap 硬切');
  }
}

// ---------------------------------------------------------------- 4. 示例页
const htmlPath = join(root, 'examples/glass-demo.html');
if (existsSync(htmlPath)) {
  const html = readFileSync(htmlPath, 'utf8');
  if (/<script/i.test(html)) fail('examples/glass-demo.html', 0, '不应依赖 JS');
  if (!/liquid-glass\.css/.test(html)) fail('examples/glass-demo.html', 0, '没有引用样式');
  if (!/glass--card/.test(html)) fail('examples/glass-demo.html', 0, '缺少 card 预设示例');

  const hardcoded = /color:\s*#(?:3[0-9a-f]{2}|[45678][0-9a-f]{2})\b/gi;
  const hits = html.match(hardcoded) || [];
  if (hits.length) {
    fail('examples/glass-demo.html', lineOf(html, html.search(hardcoded)),
      `${hits.length} 处文字颜色写死为中性灰（${[...new Set(hits)].join(', ')}），应改用 var(--glass-text)`);
  }
}

// ---------------------------------------------------------------- 5. 路径泄漏
const TEXT_EXT = new Set(['.css', '.html', '.md', '.mjs', '.js', '.json', '.ps1', '.yml', '.yaml', '.txt']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.probe', '.render', '.verify']);
// 文档里的占位符（C:\path\to\…）与各平台默认安装路径不是"泄漏"
const PLACEHOLDER = /^[\\/]?(path[\\/]|Program|Windows[\\/])/i;
// 拆开写：否则本文件自己会被自己的规则命中
const LEAK_WORDS = ['default' + '-workspace', 'deepseek' + '-harness'];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (TEXT_EXT.has(extname(name))) out.push(full);
  }
  return out;
}

if (existsSync(root)) {
  for (const file of walk(root)) {
    const rel = relative(root, file).split('\\').join('/');
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      // 用「行内剩余部分」判断，而不是被空白截断的匹配片段 ——
      // 否则 "C:\Program Files (x86)\…" 只会匹配到 "C:\Program"
      const driveRe = /\b[A-Za-z]:\\/g;
      let d;
      while ((d = driveRe.exec(line))) {
        const rest = line.slice(d.index + 3);
        if (!PLACEHOLDER.test(rest)) {
          fail(rel, i + 1, `疑似本机绝对路径 ${line.slice(d.index, d.index + 40).trim()}（文档示例请用 C:\\path\\to\\…）`);
        }
      }
      for (const word of LEAK_WORDS) {
        if (line.includes(word)) fail(rel, i + 1, `泄漏本机路径片段 "${word}"`);
      }
    });
  }
}

// ---------------------------------------------------------------- 6. README
const readmePath = join(root, 'README.md');
if (existsSync(readmePath)) {
  const readme = readFileSync(readmePath, 'utf8');

  // 行数声明没有单一来源，直接禁掉
  const claims = readme.match(/\d+\s*行/g) || [];
  if (claims.length) {
    fail('README.md', lineOf(readme, readme.search(/\d+\s*行/)),
      `${claims.length} 处行数声明（${[...new Set(claims)].join(', ')}），请删掉具体数字`);
  }

  // 相对图片路径必须在发布包里，否则 npm 页会指向不存在的文件（issue #14）
  const pkgPath = join(root, 'package.json');
  const files = existsSync(pkgPath) ? (JSON.parse(readFileSync(pkgPath, 'utf8')).files ?? []) : [];
  const imgRe = /!\[[^\]]*\]\(([^)\s]+)\)/g;
  let im;
  while ((im = imgRe.exec(readme))) {
    const src = im[1];
    if (/^https?:/i.test(src)) continue;
    const rel = src.replace(/^\.\//, '');
    if (!existsSync(join(root, rel))) {
      fail('README.md', lineOf(readme, im.index), `图片不存在：${rel}`);
      continue;
    }
    const shipped = files.some((f) => rel === f || rel.startsWith(f.replace(/\/$/, '') + '/'));
    if (!shipped) {
      fail('README.md', lineOf(readme, im.index),
        `图片 ${rel} 不在 package.json 的 files 里，发布后会指向不存在的文件（用绝对 URL 或加进 files）`);
    }
  }
}

// ---------------------------------------------------------------- 7. 预览图
const pngPath = join(root, 'preview/glass-demo.png');
if (existsSync(pngPath)) {
  const size = readFileSync(pngPath).length;
  if (size < 10000) fail('preview/glass-demo.png', 0, `太小（${size} 字节），可能是空图`);
} else if (existsSync(join(root, '.git'))) {
  for (const rel of REPO_ONLY) fail(rel, 0, '源码仓库里缺失');
}

// ---------------------------------------------------------------- 汇总
if (failures.length) {
  console.error(`[verify] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}

console.log(`[verify] OK — ${REQUIRED.length + 1} 个必需文件齐全，样式、示例、路径与文档通过检查`);
