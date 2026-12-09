/**
 * verify.mjs 的自测：注入已知违规，确认它真的会红。
 *
 *   node scripts/verify.selftest.mjs
 *
 * 做法：把仓库复制到临时目录，逐条注入，用 `verify.mjs --root <临时目录>` 检查。
 * 仓库本身不会被改动。
 *
 * 这一组用例来自 issue #12 —— 当时这 6 处注入全部被放行（exit 0）。
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const verifyPath = join(root, 'scripts', 'verify.mjs');

const tmp = mkdtempSync(join(tmpdir(), 'glass-verify-'));
const SKIP = new Set(['.git', 'node_modules', '.probe', '.render']);

cpSync(root, tmp, {
  recursive: true,
  filter: (src) => {
    const name = src.split(/[\\/]/).pop();
    return !SKIP.has(name);
  },
});

const originals = new Map();
const read = (rel) => {
  if (!originals.has(rel)) originals.set(rel, readFileSync(join(tmp, rel), 'utf8'));
  return originals.get(rel);
};
const write = (rel, text) => writeFileSync(join(tmp, rel), text);
const restore = (rel) => writeFileSync(join(tmp, rel), read(rel));

const run = () => spawnSync(process.execPath, [verifyPath, '--root', tmp], { encoding: 'utf8' });

// 注入用的字符串要拼接出来：直接写死的话，本文件自己会被 verify 的路径泄漏规则命中
const drive = (letter) => letter + ':' + '\\';
const LEAK_LOCAL = drive('D') + 'Documents' + '\\' + 'deep' + 'seek' + '-' + 'harness' + '\\x';
const LEAK_USER = drive('C') + 'Users' + '\\' + 'someone' + '\\Desktop';

/** 每条用例：怎么注入 + 期望输出里出现的片段 */
const CASES = [
  {
    name: 'README 泄漏本机路径',
    file: 'README.md',
    apply: () => write('README.md', read('README.md') + '\n本机路径：' + LEAK_LOCAL + '\n'),
    expect: '泄漏本机路径片段',
  },
  {
    name: '示例页泄漏本机路径',
    file: 'examples/glass-demo.html',
    apply: () => write('examples/glass-demo.html', read('examples/glass-demo.html').replace('</body>', '<!-- ' + LEAK_USER + ' -->\n</body>')),
    expect: '疑似本机绝对路径',
  },
  {
    name: '@media 块里写死颜色',
    file: 'styles/liquid-glass.css',
    apply: () => write('styles/liquid-glass.css', read('styles/liquid-glass.css') + '\n@media (prefers-color-scheme: dark) { .glass { border-color: #333333; } }\n'),
    expect: '块里出现写死的颜色',
  },
  {
    name: '属性拼写错误（backdrop-filtr）',
    file: 'styles/liquid-glass.css',
    // 注意只打缩进的那条真声明：文件头部注释里也写着 backdrop-filter: blur()
    apply: () => write('styles/liquid-glass.css', read('styles/liquid-glass.css').replace(/\n  backdrop-filter: blur/, '\n  backdrop-filtr: blur')),
    expect: '未知属性 backdrop-filtr',
  },
  {
    name: '多余的大括号',
    file: 'styles/liquid-glass.css',
    apply: () => write('styles/liquid-glass.css', read('styles/liquid-glass.css') + '\n}\n'),
    expect: '多余的 }',
  },
  {
    name: 'README 图片指向不存在的文件',
    file: 'README.md',
    apply: () => write('README.md', read('README.md') + '\n![x](docs/missing.png)\n'),
    expect: '图片不存在',
  },
  {
    name: 'README 相对图片不在发布包里',
    file: 'README.md',
    apply: () => write('README.md', read('README.md') + '\n![y](preview/refraction-vs-blur.png)\n'),
    expect: '不在 package.json 的 files 里',
  },
  {
    name: 'README 写死行数',
    file: 'README.md',
    apply: () => write('README.md', read('README.md') + '\n这个文件 321 行。\n'),
    expect: '处行数声明',
  },
];

const results = [];
let failed = 0;

// 基线：未注入时必须绿
const baseline = run();
const baselineOk = baseline.status === 0;
if (!baselineOk) {
  failed++;
  console.error('[selftest] 基线就没过，后面不用测了：');
  console.error(baseline.stderr || baseline.stdout);
}

if (baselineOk) {
  for (const c of CASES) {
    restore(c.file);
    c.apply();
    const r = run();
    restore(c.file);
    const out = (r.stderr || '') + (r.stdout || '');
    const caught = r.status === 1 && out.includes(c.expect);
    results.push({ ...c, caught, status: r.status });
    if (!caught) failed++;
  }
}

// 恢复后必须重新变绿（确认注入没有污染临时副本）
const finalRun = run();
const cleanAgain = finalRun.status === 0;
if (!cleanAgain) failed++;

rmSync(tmp, { recursive: true, force: true });

console.log('[selftest] 基线（未注入）：' + (baselineOk ? 'PASS' : 'FAIL'));
for (const r of results) {
  console.log(`[selftest] ${r.caught ? 'PASS' : 'FAIL'}  ${r.name}  (exit=${r.status}, 期望包含「${r.expect}」)`);
}
console.log('[selftest] 恢复后复检：' + (cleanAgain ? 'PASS' : 'FAIL'));

if (failed) {
  console.error(`[selftest] ${failed} 条未通过`);
  process.exit(1);
}
console.log(`[selftest] OK — ${results.length} 处注入全部被拦住，恢复后重新变绿`);
