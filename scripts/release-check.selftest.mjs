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
 * 但走 shell 的同步执行会把被注入命令的 stdout 捕获进变量、并不打印，所以**行为层看不见注入**。
 * 因此「一个字符都不执行」这条由本文件末尾的静态契约断言保证（见「静态契约」一节）：
 * scripts/ 下不得出现 execSync，git 调用必须是 execFileSync 数组参数。
 * 这条断言原先住在 `scripts/verify.mjs` 里；那个文件随「纯 CSS 玻璃」门禁一起删除，
 * 断言本身仍然需要，于是挪到这里（否则这条能力会静默失效，而注释还在说它在）。
 * 这里的两个载荷用例只负责「带元字符的版本号/tag 名会走拒绝路径，且不炸」。
 *
 * 仓库本身不会被改动。
 */
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const script = join(root, 'scripts', 'release-check.mjs');

/** 临时目录前缀；本脚本结束时应当一个都不剩（issue #49） */
const TMP_PREFIX = 'desktop-stack-release-';
const countStray = () =>
  readdirSync(tmpdir()).filter((n) => n.startsWith(TMP_PREFIX)).length;

/**
 * 临时目录登记表：每个建出来的目录都记在这里，正常路径由 finally 逐个删。
 * 它只是「偏好名单」，不是唯一手段 —— 见下面的 exit 钩子。
 */
const tempDirs = new Set();

function removeTemp(dir) {
  tempDirs.delete(dir);
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // 删不掉也不能把原始异常盖掉；exit 钩子还会再试一次
  }
}

let cleaned = false;
function cleanupAll() {
  if (cleaned) return;
  cleaned = true;
  // 先按登记表删，再按前缀扫一遍兜底。
  //
  // 为什么不能只靠登记表（issue #49）：如果进程死在「目录已建好、还没登记」之间
  // （mkdtempSync 之后那一行还没跑到就抛），登记表里根本没有它，最后的断言也就查不到 ——
  // 实测过一次：db 溢出之后 exit 钩子看到 tempDirs.size 是 0，而磁盘上留着一个空目录。
  // 按前缀扫能覆盖这条路径，代价是会把别的进程残留的同名目录也一起清掉，
  // 这些目录都是本脚本独有的前缀，没有第二个进程会建。
  for (const dir of [...tempDirs]) removeTemp(dir);
  try {
    for (const name of readdirSync(tmpdir())) {
      if (!name.startsWith(TMP_PREFIX)) continue;
      try { rmSync(join(tmpdir(), name), { recursive: true, force: true }); } catch {}
    }
  } catch {
    // tmpdir 读不到就算了，不掩盖原始失败
  }
}

// 正常结束、被 Ctrl+C、被 kill、以及未捕获异常，都要清干净
process.on('exit', cleanupAll);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    cleanupAll();
    process.exit(130);
  });
}

const gitIn = (dir) => (args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/**
 * 造一个干净的小仓库：main 分支、一次提交、可选 tag。
 * 返回的是 `{ dir }` 而不是裸字符串 —— 目录一旦建出来就立刻交给调用方，
 * 这样调用方的 finally 永远拿得到它（issue #49：以前建完立刻抛，目录就漏了）。
 */
/**
 * 造一个干净的小仓库：main 分支、一次提交、可选 tag。
 *
 * 顺序很关键（issue #49）：目录建出来之后**第一件事**就是登记进 tempDirs，
 * 再去做 git 操作。以前是「建完就干等」，一旦 git init 抛了，
 * 调用方拿不到 dir，finally 里的 if (dir) 是假，目录就漏了。
 */
function fixture({ version = '1.0.0', tag = false, extraCommit = false, tagName = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), TMP_PREFIX));
  tempDirs.add(dir);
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

// 跑之前先数一份：还有没有别的进程留下的同名目录，最后的断言要扣掉它（issue #49）
const strayBefore = countStray();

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
    rows.push({ name: c.name, ok: false, exit: null });
    console.error(`[release-selftest] FAIL  ${c.name}：造场景就失败了 —— ${String(e.message).slice(0, 200)}`);
    failed++;
  } finally {
    if (dir) removeTemp(dir);
  }
}

// 真实仓库：只要求脚本能跑出结构化结论。
// 开发中途必然在功能分支上、工作区必然脏，那不是脚本的错（那条由 docs/release.md 的流程管）。
const repoRun = spawnSync(process.execPath, [script], { encoding: 'utf8', cwd: root });
const repoRuns = /\[release\]/.test(out(repoRun));
const repoVerdict = repoRun.status === 0 ? '可以发布' : `${(out(repoRun).match(/\[release\] (\d+) 处问题/) || [])[1] ?? '?'} 处问题`;

// 临时目录：跑完一个都不能多（issue #49）
// 这条用例存在的意义就是抓住「fixture 中途抛异常时 finally 里的 if (dir) 是假」那个路径 ——
// 症状是造场景的用例已经 FAIL 了，但泄漏本身没人注意到。
const strayAfter = countStray();
const leakedCount = strayAfter - strayBefore;
const noLeak = leakedCount <= 0;
rows.push({ name: '临时目录不泄漏', ok: noLeak, exit: null });
if (!noLeak) {
  failed++;
  console.error(`[release-selftest] FAIL  临时目录不泄漏：本次新增了 ${leakedCount} 个 ${TMP_PREFIX}* 在 ${tmpdir()}`);
  console.error(`  跑之前 ${strayBefore} 个，跑之后 ${strayAfter} 个`);
}

// —— 静态契约：注入面必须是零 ——
//
// 「带元字符的版本号/tag 名不会被执行」这条，行为层测不到（见文件头的能力边界）。
// 它靠的是一个静态事实：scripts/ 下所有 git 调用都是 execFileSync + 数组参数，
// 没有任何一处走 shell。这条断言原先在 scripts/verify.mjs 里，那个文件已随迁移删除，
// 所以在这里补回来（issue #68：补齐递归子目录、.cjs/.ts 等扩展名与 exec 调用）。
//
// 自扫描注意：本文件也在 scripts/ 下会被自己扫到，所以下面凡是会被判为违规的测试载荷，
// 一律用字符串拼接拆开写（如 'exec' + 'Sync'），注释和提示文案也不出现连写的调用字面量，
// 否则断言会命中本文件自己的源码。
const SCRIPT_CODE_EXT = /\.(?:mjs|js|cjs|ts|mts|cts)$/;

function collectScriptFiles(dir) {
  const out = [];
  const walk = (cur) => {
    for (const ent of readdirSync(cur, { withFileTypes: true })) {
      const p = join(cur, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile() && SCRIPT_CODE_EXT.test(ent.name)) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

function shellExecReasons(src) {
  const reasons = [];
  // 同步 shell 调用：execSync 没有 RegExp 同名方法，带点或裸写都安全命中
  const syncCall = new RegExp('exec' + 'Sync\\s*\\(');
  if (syncCall.test(src)) reasons.push('用了同步 shell 执行');
  if (/shell\s*:\s*true/.test(src)) reasons.push('显式开启了 shell 选项');

  // 裸 exec 调用：RegExp 的 .exec 前面带点，不会被这里命中
  const bareExec = new RegExp('(?<![\\w$.])' + 'exec' + '\\s*\\(');
  if (bareExec.test(src)) reasons.push('裸调用 exec 走 shell');

  // child_process 的命名空间（import * as cp / const cp = require(...)）上的 exec 调用
  const nsSet = new Set();
  for (const m of src.matchAll(/import\s+\*\s+as\s+([\w$]+)\s+from\s*['"](?:node:)?child_process['"]/g)) nsSet.add(m[1]);
  for (const m of src.matchAll(/([\w$]+)\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)/g)) nsSet.add(m[1]);
  for (const ns of nsSet) {
    const esc = ns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(?<![\\w$])' + esc + '\\.' + 'exec' + '\\s*\\(');
    if (re.test(src)) reasons.push(`${ns} 上调用 exec 走 shell`);
  }

  // child_process 的 exec 重命名导入（import { exec as run }）与 require 解构别名
  const aliasNames = [];
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](?:node:)?child_process['"]/g)) {
    for (const part of m[1].split(',')) {
      const am = part.trim().match(/^exec\s+as\s+([\w$]+)$/);
      if (am) aliasNames.push(am[1]);
    }
  }
  for (const m of src.matchAll(/\{([^}]+)\}\s*=\s*require\(\s*['"](?:node:)?child_process['"]\s*\)/g)) {
    for (const part of m[1].split(',')) {
      const am = part.trim().match(/^exec\s*:\s*([\w$]+)$/);
      if (am) aliasNames.push(am[1]);
    }
  }
  for (const name of aliasNames) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(?<![\\w$.])' + esc + '\\s*\\(');
    if (re.test(src)) reasons.push(`别名 ${name} 调用 exec 走 shell`);
  }
  return reasons;
}

{
  const offenders = [];
  const scriptsDir = join(root, 'scripts');
  for (const p of collectScriptFiles(scriptsDir)) {
    const rel = relative(scriptsDir, p).split('\\').join('/');
    for (const why of shellExecReasons(readFileSync(p, 'utf8'))) {
      offenders.push(`scripts/${rel}: ${why}`);
    }
  }

  // 判据自检：保证上面几条检测器本身不是摆设（正例必须抓到，反例不许误伤 RegExp / execFileSync）
  const cpSpec = '"node:child_pro' + 'cess"';
  const detectorCases = [
    { name: 'sync .mjs', src: 'exec' + 'Sync("ls")', want: true },
    { name: 'sync 成员调用', src: 'x.exec' + 'Sync("ls")', want: true },
    { name: 'bare exec', src: 'exec' + '("id")', want: true },
    { name: 'namespace import', src: 'import * as cp from ' + cpSpec + ';\ncp.' + 'exec' + '("id")', want: true },
    { name: 'namespace require', src: 'const cp = require(' + cpSpec + ');\ncp.' + 'exec' + '("id")', want: true },
    { name: 'import alias', src: 'import { exec as run } from ' + cpSpec + ';\nrun("id")', want: true },
    { name: 'require destructure alias', src: 'const { exec: runCmd } = require(' + cpSpec + ');\nrunCmd("id")', want: true },
    { name: 'shell option', src: 'spawn("git", [], { ' + 'shell' + ': true })', want: true },
    { name: 'RegExp exec 反例', src: 'const m = /a/.exec(s); SEMVER.exec(t); re.exec(u)', want: false },
    { name: 'execFileSync 反例', src: 'execFileSync("git", ["status"], { encoding: "utf8" })', want: false },
    { name: '注释单词反例', src: '// 不使用 exec 与同步接口\nconst x = 1', want: false },
  ];
  for (const c of detectorCases) {
    const got = shellExecReasons(c.src).length > 0;
    if (got !== c.want) offenders.push(`判据自检失败：${c.name}（期望 ${c.want}，实际 ${got}）`);
  }

  const ok = offenders.length === 0;
  rows.push({ name: '静态契约：scripts/ 无 shell 执行面', ok, exit: null });
  if (!ok) {
    failed++;
    console.error('[release-selftest] FAIL  静态契约：scripts/ 无 shell 执行面');
    for (const o of offenders) console.error('  - ' + o);
  }
}

console.log('[release-selftest] 用例：');
for (const r of rows) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
if (noLeak) console.log(`  临时目录：跑之前 ${strayBefore} 个，跑之后 ${strayAfter} 个`);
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
