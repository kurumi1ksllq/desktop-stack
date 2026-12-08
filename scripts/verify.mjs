/**
 * 仓库自检（零依赖）：确认核心交付物存在、可被直接使用
 *
 *   node scripts/verify.mjs
 *
 * 检查项：
 *   1. 必需文件都在（样式、示例、预览图、说明）
 *   2. 样式里没有拒用的写法（url(#...) 的 SVG filter、transition: all）
 *   3. 示例页没有 JS 依赖
 *   4. 没有泄漏本机绝对路径
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const failures = [];

const REQUIRED = [
  'styles/liquid-glass.css',
  'examples/glass-demo.html',
  'preview/glass-demo.png',
  'README.md',
  'LICENSE',
];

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
  if (/[A-Z]:\\|default-workspace|deepseek-harness/.test(css)) {
    failures.push('styles/liquid-glass.css: 泄漏本机绝对路径');
  }
}

// 2. 示例页检查
const htmlPath = join(root, 'examples/glass-demo.html');
if (existsSync(htmlPath)) {
  const html = readFileSync(htmlPath, 'utf8');
  if (/<script/i.test(html)) failures.push('examples/glass-demo.html: 不应依赖 JS');
  if (!/liquid-glass\.css/.test(html)) failures.push('examples/glass-demo.html: 没有引用样式');
  if (!/glass--card/.test(html)) failures.push('examples/glass-demo.html: 缺少 card 预设示例');
}

// 3. 预览图非空
const pngPath = join(root, 'preview/glass-demo.png');
if (existsSync(pngPath)) {
  const size = readFileSync(pngPath).length;
  if (size < 10000) failures.push(`preview/glass-demo.png: 太小（${size} 字节），可能是空图`);
}

if (failures.length) {
  console.error(`[verify] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}

console.log(`[verify] OK — ${REQUIRED.length} 个必需文件齐全，样式与示例通过检查`);
