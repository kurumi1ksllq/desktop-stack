/**
 * release-check.mjs 的自测：在临时 git 仓库里造真实场景，确认它该红的红、该绿的绿。
 *
 *   node scripts/release-check.selftest.mjs
 *
 * 覆盖 issue #38（shell 注入）与 #41（标注 tag / 预发布版本）：
 *   - 标注 tag 指向 HEAD 时必须是绿的（修前是假红：拿 tag 对象 SHA 比提交 SHA）
 *   - version / tag 名里带 shell 元字符时，必须被拦下且**一个字符都不执行**
 *
 * 注入判定的能力边界（写清楚，免得以后误以为这条测得比实际多）：
 * 行为层只能观察「有没有多出来的输出行」——脚本的诊断行以 `[release]` 或 `  - ` 开头。
 * 但 `execSync` 会把被注入命令的 stdout 捕获进变量、并不打印，所以**行为层看不见注入**。
 * 因此「一个字符都不执行」这条由 `verify.mjs` 的静态契约保证：
 * scripts/ 下不得出现 `execSync(`，git 调用必须是 execFileSync 数组参数。
 * 这里的两个载荷用例只负责「带元字符的版本号/tag 名会走拒绝路径，且不炸」。
 *
 * 仓库本身不会被改动。
 */
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const script = join(root, 'scripts', 'release-check.mjs');

const gitIn = (dir) => (args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** 造一个干净的小仓库：main 分支、一次提交、可选 tag */
function fixture({ version = '1.0.0', tag = false, extraCommit = false, tagName = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'glass-release-'));
  const git = gitIn(dir);
  git(['init', '-q']);
  git(['checkout', '-q', '-b', 'main']);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version }, null, 2) + '\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'init']);
  if (tag) git(['tag', '-a', tagName ?? `v${version}`, '-m', 'release']);
  if (extraCommit) {
    writeFileSync(join(dir, 'after.txt'), 'x\n');
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'after tag']);
  }
  return dir;
}

const run = (dir) => spawnSync(process.execPath, [script, '--root', dir], { encoding: 'utf8' });
const out = (r) => (r.stdout || '') + (r.stderr || '');

/** 去掉脚本自己的诊断行，剩下的才可能是「被执行的命令」吐出来的东西 */
const rawLines = (r) => out(r).split('\n')
  .filter((l) => !/^\[release\]/.test(l) && !/^ {2}- /.test(l))
  .map((l) => l.trim())
  .filter(Boolean);

const leaked = (r, marker) => rawLines(r).some((l) => l.includes(marker));

const CASES = [
  {
    name: '干净仓库、无 tag -> 绿',
    make: () => fixture(),
    expect: (r) => r.status === 0,
    detail: 'exit=0',
  },
  {
    name: '标注 tag v1.0.0 指向 HEAD -> 绿（修前是假红）',
    make: () => fixture({ tag: true }),
    expect: (r) => r.status === 0 && /指向 HEAD/.test(out(r)),
    detail: 'exit=0 且输出「指向 HEAD」',
  },
  {
    name: 'tag 之后又有提交、版本号没 bump -> 红',
    make: () => fixture({ tag: true, extraCommit: true }),
    expect: (r) => r.status === 1 && /又合入了提交|请先 bump/.test(out(r)),
    detail: 'exit=1 且提示 bump',
  },
  {
    name: 'version 里带 & / $() -> 走 semver 拒绝路径，不炸',
    make: () => fixture({ version: '1.0.0&echo${IFS}PWNED_VERSION' }),
    expect: (r) => r.status === 1 && /不是 X\.Y\.Z/.test(out(r)) && !leaked(r, 'PWNED_VERSION'),
    detail: 'exit=1、提示不是 X.Y.Z、没有多余输出行',
  },
  {
    name: 'version 是预发布版 1.1.0-rc.1 -> 红且说明原因（修前静默放行）',
    make: () => fixture({ version: '1.1.0-rc.1' }),
    expect: (r) => r.status === 1 && /不是 X\.Y\.Z/.test(out(r)),
    detail: 'exit=1 且提示不是 X.Y.Z',
  },
  {
    name: 'tag 名里带 & / $() -> 不炸，按「tag 内容不符」或「跳过」收场',
    make: () => fixture({ tag: true, tagName: 'v1.0.0&echo${IFS}PWNED_TAG' }),
    expect: (r) => !leaked(r, 'PWNED_TAG') && /\[release\]/.test(out(r)),
    detail: '没有多余输出行含 PWNED_TAG，且脚本仍输出结构化结论',
  },
  {
    name: 'detached HEAD -> 红（修前被当成合法）',
    make: () => { const d = fixture(); gitIn(d)(['checkout', '-q', '--detach']); return d; },
    expect: (r) => r.status === 1 && /detached HEAD/.test(out(r)),
    detail: 'exit=1 且提示 detached HEAD',
  },
];

let failed = 0;
const rows = [];

for (const c of CASES) {
  let dir = null;
  try {
    dir = c.make();
    const r = run(dir);
    const ok = c.expect(r);
    rows.push({ name: c.name, ok, exit: r.status });
    if (!ok) {
      failed++;
      console.error(`[release-selftest] FAIL  ${c.name}（期望 ${c.detail}，实际 exit=${r.status}）`);
      console.error('--- 输出 ---');
      console.error(out(r).split('\n').slice(0, 12).join('\n'));
    }
  } catch (e) {
    failed++;
    rows.push({ name: c.name, ok: false, exit: null });
    console.error(`[release-selftest] FAIL  ${c.name}：造场景就失败了 —— ${String(e.message).slice(0, 200)}`);
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

// 真实仓库：只要求脚本能跑出结构化结论。
// 开发中途必然在功能分支上、工作区必然脏，那不是脚本的错（那条由 docs/release.md 的流程管）。
const repoRun = spawnSync(process.execPath, [script], { encoding: 'utf8', cwd: root });
const repoRuns = /\[release\]/.test(out(repoRun));
const repoVerdict = repoRun.status === 0 ? '可以发布' : `${(out(repoRun).match(/\[release\] (\d+) 处问题/) || [])[1] ?? '?'} 处问题`;

console.log('[release-selftest] 用例：');
for (const r of rows) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
console.log(`[release-selftest] 本仓库现状：${repoRuns ? '脚本可运行' : '脚本没跑起来'}（当前判定：${repoVerdict}）`);
if (!repoRuns) {
  console.error(out(repoRun).split('\n').slice(0, 12).join('\n'));
  failed++;
}

if (failed) {
  console.error(`[release-selftest] ${failed} 条未通过`);
  process.exit(1);
}
console.log(`[release-selftest] OK — ${rows.length} 个场景全部符合预期`);
