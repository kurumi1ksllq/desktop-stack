/**
 * 发布前检查：版本号、tag、工作区状态是否自洽。
 *
 *   node scripts/release-check.mjs
 *   node scripts/release-check.mjs --root <dir>    # 查指定目录（selftest 用）
 *
 * 起因（issue #19）：v1.0.1 的 tag 打在 b2ca7a1（18:28），
 * PR #4 在 19:13 合入时 package.json 仍是 1.0.1 —— 同一个版本号对应了两棵树。
 * 后来靠 8bf5f78 补 bump 才盖住，但那一步是人工发现的。
 *
 * 这个脚本把那条规则变成可执行的：**已发布过的版本号不能再有新的提交**。
 *
 * 安全（issue #38）：所有 git 调用走 execFileSync 数组参数，不经过 shell；
 * version 先做 semver 校验再使用。拼接 shell 命令时，`&` / `;` / `$()` 都能注入。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const root = rootFlag >= 0 ? resolve(argv[rootFlag + 1]) : join(import.meta.dirname, '..');

// stdio 显式指定：git 的探测性调用（`describe` 在没有 tag 时、`rev-list HEAD..origin/main`
// 在没有该引用时）会把 `fatal: ...` 写到 stderr。若让 stderr 继承，CI 日志里会先冒出一行
// `fatal:`，看起来像脚本崩了，其实是「跳过这条检查」的正常路径。这里只留 stdout。
const git = (args) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
const gitOrNull = (args) => {
  try { return git(args); } catch { return null; }
};

const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);

// 只接受 X.Y.Z。docs/release.md 没有定义预发布流程，与其算出 NaN 静默放行，
// 不如在这里明确拒绝（issue #41）。
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const parseSemver = (s) => {
  const m = SEMVER.exec(s);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const cmpSemver = (a, b) => {
  const pa = parseSemver(a), pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const tagName = `v${version}`;

// 1. version 必须是合法 semver
if (!parseSemver(version)) {
  fail(`package.json 的 version「${version}」不是 X.Y.Z 形式；` +
    'docs/release.md 只定义了 X.Y.Z 的发布流程，预发布版本请先补文档');
}

// 2. 必须在 main 上发布（detached HEAD 不算 main —— 那是个绕过口子）
const branch = gitOrNull(['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch === null) {
  fail('读不到当前分支（不是一个 git 仓库？）');
} else if (branch !== 'main') {
  fail(`当前在 ${branch === 'HEAD' ? 'detached HEAD' : branch} 上；tag 只应该在 main 上打`);
} else {
  notes.push('分支：main');
}

// 3. 工作区必须干净（否则 tag 指向的内容和代码不一致）
const dirty = gitOrNull(['status', '--porcelain']);
if (dirty) fail(`工作区有未提交的改动：\n${dirty.split('\n').slice(0, 5).join('\n')}`);

// 4. 不能落后于 origin/main（落后时打出来的 tag 指向的不是最新代码）
const behind = gitOrNull(['rev-list', '--count', 'HEAD..origin/main']);
if (behind === null) {
  notes.push('没有 origin/main 引用，跳过「是否落后」检查');
} else if (Number(behind) > 0) {
  fail(`HEAD 落后 origin/main ${behind} 个提交；先 pull 再打 tag`);
}

// 5. 这个版本号如果已经发布过，HEAD 就必须正是那个提交
//    注意用 ^{commit}：标注 tag 的 rev-parse 返回的是 tag 对象 SHA，不是提交 SHA（issue #41）
const head = gitOrNull(['rev-parse', 'HEAD']);
const taggedCommit = gitOrNull(['rev-parse', '-q', '--verify', `refs/tags/${tagName}^{commit}`]);
if (taggedCommit) {
  if (taggedCommit !== head) {
    fail(`v${version} 已经打在 ${taggedCommit.slice(0, 7)} 上，但 HEAD 是 ${head?.slice(0, 7)} —— ` +
      '说明这个版本号之后又合入了提交。请先 bump package.json 的 version');
  } else {
    notes.push(`v${version} 指向 HEAD，可以重新打/确认 tag`);
  }
} else {
  notes.push(`v${version} 尚未发布`);
}

// 6. 版本号必须比最近一个 tag 大
//    注意：浅克隆 / 从没 fetch 过 tag 时，本行与第 7 条都会空转成「仓库还没有任何 tag」，
//    结论看着是绿的，其实一项没验。先 `git fetch --tags`（docs/release.md 第 3 步有说明）。
const latestTag = gitOrNull(['describe', '--tags', '--abbrev=0']);
if (!latestTag) {
  notes.push('仓库还没有任何 tag');
} else if (!parseSemver(latestTag.replace(/^v/, ''))) {
  // 不静默跳过：非 semver 的 tag 会让这条检查失去意义，必须说出来
  notes.push(`最近 tag「${latestTag}」不是 vX.Y.Z 形式，跳过版本号比较`);
} else {
  const c = cmpSemver(version, latestTag.replace(/^v/, ''));
  if (c === null) {
    fail(`无法比较版本 ${version} 与最近 tag ${latestTag}`);
  } else if (c < 0) {
    fail(`当前版本 ${version} 小于最近 tag ${latestTag}`);
  } else if (c === 0 && !taggedCommit) {
    fail(`当前版本 ${version} 与最近 tag ${latestTag} 相同，但没有对应的 tag —— 状态不一致`);
  } else {
    notes.push(`最近 tag：${latestTag}`);
  }
}

// 7. 每个 tag 指向的提交，其 package.json 版本必须与 tag 名一致
const tags = (gitOrNull(['tag', '--list']) ?? '').split('\n').filter(Boolean);
let legacy = 0;
let checked = 0;
for (const t of tags) {
  // 数组参数 + 无 shell：tag 名里带 & ; $() 也不会被执行（issue #38）
  const content = gitOrNull(['show', `${t}:package.json`]);
  if (!content) continue;
  checked++;
  try {
    const v = JSON.parse(content).version;
    // v0.1.0 指向的是早期 workspace 根（private，没有 version 字段），不算异常
    if (!v) { legacy++; continue; }
    if (`v${v}` !== t) fail(`tag ${t} 指向的提交里 version 是 ${v}，与 tag 名不符`);
  } catch {
    fail(`tag ${t} 的 package.json 解析失败`);
  }
}
if (legacy) notes.push(`${legacy} 个早期 tag 指向没有 version 字段的 workspace 根，已跳过`);
if (checked) notes.push(`核对了 ${checked} 个 tag 的版本号`);

for (const n of notes) console.log(`[release] ${n}`);

if (failures.length) {
  console.error(`[release] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log(`[release] OK — v${version} 可以发布`);
