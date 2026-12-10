/**
 * verify.mjs 的自测：逐条注入已知违规，确认**每一条规则**真的会红，且报错行号指得准。
 *
 *   node scripts/verify.selftest.mjs
 *
 * 做法：每个用例把仓库复制到一个全新的临时目录，注入一处违规，用
 * `verify.mjs --root <临时目录>` 检查。仓库本身不会被改动。
 *
 * 三条断言（issue #43）：
 *   1. 退出码必须是 1
 *   2. 输出里必须出现 `[rule:<期望的规则 id>]`
 *   3. 若用例给了 marker，报出的 `文件:行号` 那一行必须**真的包含 marker**
 *      —— 这一条是唯一能抓住「行号算错」的机制（issue #42 就栽在这里）
 *
 * 覆盖率由 `verify.mjs --list-rules` 反查：有任何一条规则没有用例，直接 FAIL。
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const verifyPath = join(root, 'scripts', 'verify.mjs');
const SKIP = new Set(['.git', 'node_modules', '.probe', '.render', '.verify']);

/** 临时目录登记表：进程退出时统一清（issue #49） */
const tempDirs = new Set();
function removeTemp(dir) {
  tempDirs.delete(dir);
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}
process.on('exit', () => {
  for (const d of [...tempDirs]) removeTemp(d);
  // 按前缀兜底扫一遍：死在「目录建好、还没登记」之间时，登记表里没有它
  try {
    for (const name of readdirSync(tmpdir())) {
      if (!name.startsWith('glass-verify-')) continue;
      try { rmSync(join(tmpdir(), name), { recursive: true, force: true }); } catch {}
    }
  } catch {}
});

/** 把仓库复制到一个全新的临时目录（不带 .git，但留一个空目录让「源码仓库」分支成立） */
function copyRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'glass-verify-'));
  tempDirs.add(dir);
  cpSync(root, dir, {
    recursive: true,
    filter: (src) => !SKIP.has(src.split(/[\\/]/).pop()),
  });
  mkdirSync(join(dir, '.git'), { recursive: true });
  return dir;
}

const run = (dir) => spawnSync(process.execPath, [verifyPath, '--root', dir], { encoding: 'utf8' });
const out = (r) => (r.stderr || '') + (r.stdout || '');

/** 解析 verify 的失败条目：`  - 文件:行号: 说明 [rule:id]` / `  - 文件: 说明 [rule:id]` */
function parseFailures(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const withLine = /^\s*-\s+(.+?):(\d+): (.*) \[rule:([a-z0-9-]+)\]$/.exec(line);
    if (withLine) {
      rows.push({ file: withLine[1], line: Number(withLine[2]), msg: withLine[3], rule: withLine[4] });
      continue;
    }
    const noLine = /^\s*-\s+(.+?): (.*) \[rule:([a-z0-9-]+)\]$/.exec(line);
    if (noLine) rows.push({ file: noLine[1], line: 0, msg: noLine[2], rule: noLine[3] });
  }
  return rows;
}

// 注入用的字符串要拼接出来：直接写死的话，本文件自己会被 no-local-paths 命中
const drive = (letter) => letter + ':' + '\\';
const LEAK_LOCAL = drive('D') + 'Documents' + '\\' + 'deep' + 'seek' + '-' + 'harness' + '\\x';

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const write = (dir, rel, text) => writeFileSync(join(dir, rel), text);
const patch = (dir, rel, from, to) => {
  const before = read(dir, rel);
  if (!before.includes(from)) throw new Error(`${rel} 里找不到注入锚点：${from.slice(0, 60)}`);
  write(dir, rel, before.replace(from, to));
};
const append = (dir, rel, text) => write(dir, rel, read(dir, rel) + text);

const CSS = 'styles/liquid-glass.css';
const HTML = 'examples/glass-demo.html';
const README = 'README.md';

/**
 * 每个用例：rule = 期望命中的规则 id；expect = 报错文本片段；marker = 报出的那一行必须包含的字符串。
 * marker 为 null 表示这条规则不产生行号（文件级），跳过行号断言。
 */
const CASES = [
  { rule: 'required-files', name: '必需文件缺失', expect: '缺失', marker: null,
    apply: (d) => rmSync(join(d, 'THIRD-PARTY-NOTICES.md')) },

  { rule: 'repo-only-files', name: '源码仓库里缺预览图', expect: '源码仓库里缺失', marker: null,
    apply: (d) => rmSync(join(d, 'preview/glass-demo.png')) },

  { rule: 'no-svg-filter-url', name: 'url(#…) 的 SVG filter', expect: '不应使用 url(#', marker: 'url(#f)',
    apply: (d) => append(d, CSS, '\n.glass-x { backdrop-filter: url(#f); }\n') },

  { rule: 'no-transition-all', name: 'transition: all', expect: '不应使用 transition', marker: 'transition: all',
    apply: (d) => append(d, CSS, '\n.glass-x { transition: all 0.2s; }\n') },

  { rule: 'has-backdrop-blur', name: '缺 backdrop-filter: blur', expect: '缺少 backdrop-filter', marker: null,
    apply: (d) => patch(d, CSS, '  backdrop-filter: blur(var(--glass-blur));\n', '') },

  { rule: 'has-parent-contrast', name: 'contrast 只出现在 backdrop-filter 里（issue #42）',
    expect: '缺少父层 filter: contrast', marker: null,
    apply: (d) => patch(d, CSS, 'filter: contrast(var(--glass-contrast));', 'backdrop-filter: contrast(3);') },

  { rule: 'has-diagonal-inset', name: '缺对角硬高光', expect: '缺少对角硬高光', marker: null,
    apply: (d) => patch(d, CSS, 'inset 2px -2px 1px -1px', 'inset 3px -3px 1px -1px') },

  { rule: 'outline-color-not-hardcoded', name: 'outline 写死颜色', expect: 'outline 颜色写死',
    marker: '#3e3e3e',
    apply: (d) => patch(d, CSS, 'outline: 2px solid var(--glass-focus-ring);', 'outline: 2px solid #3e3e3e;') },

  { rule: 'css-braces-balanced', name: '多余的 }', expect: '多余的 }', marker: '}',
    apply: (d) => append(d, CSS, '\n}\n') },

  { rule: 'css-known-properties', name: '属性拼写错误（backdrop-filtr）', expect: '未知属性 backdrop-filtr',
    marker: 'backdrop-filtr',
    apply: (d) => append(d, CSS, '\n.glass-x { backdrop-filtr: blur(2px); }\n') },

  { rule: 'css-known-properties', name: '选择器里的伪类不能被当成未知属性（issue #42）',
    expect: '未知属性 input', marker: null, invert: true,
    apply: (d) => append(d, CSS, '\n.glass input:focus { color: var(--glass-text); }\n') },

  { rule: 'theme-block-no-hardcoded-color', name: '@media 块里写死颜色，行号必须准确',
    expect: '块里出现写死的颜色', marker: '#333333',
    apply: (d) => append(d, CSS, '\n@media (prefers-color-scheme: dark) { .glass { border-color: #333333; } }\n') },

  { rule: 'theme-block-no-hardcoded-color', name: '.dark .glass 里写死颜色（issue #42：以前漏检）',
    expect: '块里出现写死的颜色', marker: '#444444',
    apply: (d) => append(d, CSS, '\n.dark .glass { border-color: #444444; }\n') },

  { rule: 'required-css-vars', name: '缺 --glass-focus-ring', expect: '缺少 --glass-focus-ring', marker: null,
    apply: (d) => write(d, CSS, read(d, CSS).replaceAll('--glass-focus-ring:', '--glass-focus-rin:')) },

  { rule: 'drop-shadow-follows-height', name: 'drop-shadow 写死像素', expect: '写死的 px 偏移',
    marker: '25px',
    apply: (d) => {
      const before = read(d, CSS);
      const after = before
        .replaceAll('calc(var(--glass-h) * 0.08)', '25px')
        .replaceAll('calc(var(--glass-h) * 0.025)', '3px');
      if (after === before) throw new Error('drop-shadow 的注入锚点找不到（变量名改过了？）');
      write(d, CSS, after);
    } },

  { rule: 'nested-white-space-reset', name: '缺 white-space: normal 复位', expect: '缺少 white-space: normal',
    marker: null,
    apply: (d) => patch(d, CSS, 'white-space: normal;', 'white-space: inherit;') },

  { rule: 'demo-no-script', name: '示例页引入 JS', expect: '不应依赖 JS', marker: null,
    apply: (d) => append(d, HTML, '<script>1</script>\n') },

  { rule: 'demo-references-css', name: '示例页没引用样式', expect: '没有引用样式', marker: null,
    apply: (d) => patch(d, HTML, '../styles/liquid-glass.css', 'x.css') },

  { rule: 'demo-has-card', name: '示例页缺 card 预设', expect: '缺少 card 预设', marker: null,
    apply: (d) => write(d, HTML, read(d, HTML).replaceAll('glass--card', 'glass--kard')) },

  { rule: 'demo-no-hardcoded-text-color', name: '示例页文字色写死为 6 位 hex（issue #42：以前漏检）',
    expect: '处文字颜色写死', marker: '#3e3e3e',
    apply: (d) => append(d, HTML, '<div style="color: #3e3e3e">x</div>\n') },

  // issue #62：以前只认 `color: #hex`，box-shadow 里的 rgba() 一路绿灯
  { rule: 'demo-no-hardcoded-color', name: '示例页在 box-shadow 里写死 rgba（issue #62 的盲区）',
    expect: '处写死的颜色', marker: 'rgba(0,0,0,.3)',
    apply: (d) => append(d, HTML, '<div style="box-shadow:0 0 6px rgba(0,0,0,.3)">x</div>\n') },

  { rule: 'demo-no-hardcoded-color', name: '示例页写死 hsl() 颜色',
    expect: '处写死的颜色', marker: 'hsl(0, 0%, 100%)',
    apply: (d) => append(d, HTML, '<div style="background:hsl(0, 0%, 100%)">x</div>\n') },

  // 反例：var() 的回退值不是违规，不能被误报
  { rule: 'demo-no-hardcoded-color', name: 'var() 的回退值不算写死颜色（不该误报）',
    expect: '没有被误报', marker: 'var(--glass-text, #000)',
    apply: (d) => append(d, HTML, '<div style="color:var(--glass-text, #000)">x</div>\n'), invert: true },

  { rule: 'no-local-paths', name: '泄漏本机绝对路径', expect: '疑似本机绝对路径', marker: 'PWNEDPATH',
    apply: (d) => append(d, README, '\n本机路径：' + LEAK_LOCAL + '_PWNEDPATH\n') },

  { rule: 'readme-no-line-counts', name: 'README 写死行数', expect: '处行数声明', marker: '321 行',
    apply: (d) => append(d, README, '\n这个文件 321 行。\n') },

  { rule: 'readme-image-exists', name: 'README 图片不存在', expect: '图片不存在', marker: 'docs/missing.png',
    apply: (d) => append(d, README, '\n![x](docs/missing.png)\n') },

  { rule: 'readme-image-shipped', name: 'README 相对图片不在发布包里', expect: '不在 package.json 的 files 里',
    marker: 'preview/refraction-vs-blur.png',
    apply: (d) => append(d, README, '\n![y](preview/refraction-vs-blur.png)\n') },

  { rule: 'preview-image-size', name: '预览图过小', expect: '可能是空图', marker: null,
    apply: (d) => writeFileSync(join(d, 'preview/glass-demo.png'), Buffer.alloc(100)) },

  { rule: 'license-consistency', name: 'LICENSE 与 package.json 声明不一致（issue #27）',
    expect: '与 package.json 声明的', marker: null,
    apply: (d) => {
      const pkg = JSON.parse(read(d, 'package.json'));
      pkg.license = 'MIT';
      write(d, 'package.json', JSON.stringify(pkg, null, 2) + '\n');
    } },

  { rule: 'license-consistency', name: 'NOTICES 把上游写成 MIT（issue #27）',
    expect: '把上游声明成 MIT', marker: 'License: MIT',
    apply: (d) => append(d, 'THIRD-PARTY-NOTICES.md', '\n- License: MIT\n') },

  { rule: 'scripts-files-consistency', name: 'scripts 指向的文件不在 files 里（issue #37）',
    expect: '不在 files 里', marker: null,
    apply: (d) => {
      const pkg = JSON.parse(read(d, 'package.json'));
      pkg.files = pkg.files.filter((f) => f !== 'scripts');
      write(d, 'package.json', JSON.stringify(pkg, null, 2) + '\n');
    } },

  { rule: 'no-shell-string-exec', name: '脚本里用了 execSync（issue #38）', expect: '用了 execSync',
    marker: 'execSync',
    apply: (d) => write(d, 'scripts/bad-shell.mjs', "import { execSync } from 'node:child_process';\nexecSync('x');\n") },

  { rule: 'readme-single-electron-version', name: 'GLASS.md 出现与选型口径不同的 Electron 版本（issue #44）',
    expect: '与选型口径', marker: 'Electron 45.3.9',
    apply: (d) => append(d, 'docs/GLASS.md', '\n> 也在 Electron 45.3.9 里跑过。\n') },

  // issue #56：以前这条规则只扫 README + GLASS，STACK.md 里的 45.3.3 从来没被查过。
  // 这个用例专门盯那个盲区 —— 往 STACK.md 追加一个不同版本，必须红，且行号指向 STACK.md。
  { rule: 'readme-single-electron-version', name: 'docs/STACK.md 出现不同版本（issue #56 的盲区）',
    expect: '与选型口径', marker: 'Electron 45.3.9',
    apply: (d) => append(d, 'docs/STACK.md', '\n\n在 Electron 45.3.9 内也跑过。\n') },

  // 反向用例：写成「当时为 …」的历史实测记录必须放行，否则这条规则会逼人伪造证据
  { rule: 'readme-single-electron-version', name: '标了「当时为」的历史实测版本不算漂移（issue #56）',
    expect: '与选型口径', marker: null, invert: true,
    apply: (d) => append(d, 'docs/STACK.md', '\n\n> 当时为 Electron 45.3.2，实测通过。\n') },

  { rule: 'glass-box-sizing', name: '.glass 缺 box-sizing: border-box（issue #29）',
    expect: '缺少 box-sizing', marker: null,
    apply: (d) => patch(d, CSS, '  box-sizing: border-box;\n', '') },

  { rule: 'no-bare-var-aliases', name: '定义了裸别名 --w（issue #34）',
    expect: '定义了裸别名 --w', marker: '--w:',
    apply: (d) => append(d, CSS, '\n.glass-x { --w: 100px; }\n') },
];

// ---------------------------------------------------------------- 规则覆盖率
const listRules = spawnSync(process.execPath, [verifyPath, '--list-rules'], { encoding: 'utf8' });
if (listRules.status !== 0) {
  console.error('[selftest] verify.mjs --list-rules 跑不起来：');
  console.error(out(listRules).split('\n').slice(0, 10).join('\n'));
  process.exit(1);
}
const allRules = listRules.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
const covered = new Set(CASES.map((c) => c.rule));
const uncovered = allRules.filter((r) => !covered.has(r));

// ---------------------------------------------------------------- 跑用例
const rows = [];
let failed = 0;

for (const c of CASES) {
  let dir = null;
  try {
    dir = copyRepo();
    c.apply(dir);
    const r = run(dir);
    const failures = parseFailures(out(r));
    const hits = failures.filter((f) => f.rule === c.rule && f.msg.includes(c.expect));

    if (c.invert) {
      // 反向用例：这条规则**不该**被触发
      const ok = r.status === 0 || hits.length === 0;
      rows.push({ ok, name: c.name, note: ok ? '没有被误报' : `误报了 ${hits.length} 条` });
      if (!ok) {
        failed++;
        console.error(`[selftest] FAIL  ${c.name}：${hits.map((h) => h.msg).join(' | ')}`);
      }
      continue;
    }

    const problems = [];
    if (r.status !== 1) problems.push(`退出码是 ${r.status}，应为 1`);
    if (!hits.length) problems.push(`没有出现 [rule:${c.rule}] 且含「${c.expect}」的条目`);

    if (!problems.length && c.marker) {
      const hit = hits[0];
      if (!hit.line) {
        problems.push('报的是文件级条目，但这条规则应当给出具体行号');
      } else {
        const lines = read(dir, hit.file).split('\n');
        const text = lines[hit.line - 1] ?? '';
        if (!text.includes(c.marker)) {
          problems.push(`报的行号 ${hit.file}:${hit.line} 指向「${text.trim().slice(0, 50)}」，` +
            `里面没有 marker「${c.marker}」——行号算错了`);
        }
      }
    }

    const ok = problems.length === 0;
    rows.push({ ok, name: c.name, note: ok ? (c.marker ? '行号准确' : '命中') : problems.join('；') });
    if (!ok) {
      failed++;
      console.error(`[selftest] FAIL  ${c.name}`);
      for (const p of problems) console.error(`         ${p}`);
      console.error('--- 输出 ---');
      console.error(out(r).split('\n').slice(0, 14).join('\n'));
    }
  } catch (e) {
    failed++;
    rows.push({ ok: false, name: c.name, note: '注入失败：' + String(e.message).slice(0, 120) });
    console.error(`[selftest] FAIL  ${c.name}：${String(e.message).slice(0, 200)}`);
  } finally {
    if (dir) removeTemp(dir);
  }
}

// ---------------------------------------------------------------- 基线
const baseDir = copyRepo();
const baseline = run(baseDir);
removeTemp(baseDir);
const baselineOk = baseline.status === 0;
if (!baselineOk) {
  failed++;
  console.error('[selftest] 基线（未注入）就没过：');
  console.error(out(baseline).split('\n').slice(0, 20).join('\n'));
}

// ---------------------------------------------------------------- 汇总
console.log('[selftest] 规则覆盖率：');
for (const rule of allRules) {
  const n = CASES.filter((c) => c.rule === rule).length;
  const mark = n > 0 ? 'PASS' : 'FAIL';
  if (n === 0) failed++;
  console.log(`  ${mark}  ${rule.padEnd(32)} ${n} 个用例`);
}
console.log('[selftest] 用例：');
for (const r of rows) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  —  ${r.note}`);
console.log(`[selftest] 基线（未注入）：${baselineOk ? 'PASS' : 'FAIL'}`);

if (failed) {
  if (uncovered.length) console.error(`[selftest] 没有用例的规则：${uncovered.join(', ')}`);
  console.error(`[selftest] ${failed} 条未通过`);
  process.exit(1);
}
console.log(`[selftest] OK — ${allRules.length} 条规则全部有用例，${rows.length} 个注入用例全部被拦住`);
