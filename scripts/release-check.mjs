/**
 * 发布前检查：版本号、tag、工作区状态是否自洽。
 *
 *   node scripts/release-check.mjs
 *
 * 起因（issue #19）：v1.0.1 的 tag 打在 b2ca7a1（18:28），
 * PR #4 在 19:13 合入时 package.json 仍是 1.0.1 —— 同一个版本号对应了两棵树。
 * 后来靠 8bf5f78 补 bump 才盖住，但那一步是人工发现的。
 *
 * 这个脚本把那条规则变成可执行的：**已发布过的版本号不能再有新的提交**。
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const git = (args) => execSync(`git ${args}`, { cwd: root, encoding: 'utf8' }).trim();
const gitOrNull = (args) => {
  try { return git(args); } catch { return null; }
};

const failures = [];
const notes = [];

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const tagName = `v${version}`;

// 1. 必须在 main 上发布
const branch = gitOrNull('rev-parse --abbrev-ref HEAD');
if (branch && branch !== 'main' && branch !== 'HEAD') {
  failures.push(`当前在 ${branch} 上；tag 只应该在 main 上打`);
} else if (branch) {
  notes.push(`分支：${branch}`);
}

// 2. 工作区必须干净（否则 tag 指向的内容和代码不一致）
const dirty = gitOrNull('status --porcelain');
if (dirty) failures.push(`工作区有未提交的改动：\n${dirty.split('\n').slice(0, 5).join('\n')}`);

// 3. 这个版本号如果已经发布过，HEAD 就必须正是那个提交
const head = gitOrNull('rev-parse HEAD');
const taggedCommit = gitOrNull(`rev-parse -q --verify refs/tags/${tagName}`);
if (taggedCommit) {
  if (taggedCommit !== head) {
    failures.push(
      `v${version} 已经打在 ${taggedCommit.slice(0, 7)} 上，但 HEAD 是 ${head?.slice(0, 7)} —— ` +
        '说明这个版本号之后又合入了提交。请先 bump package.json 的 version'
    );
  } else {
    notes.push(`v${version} 指向 HEAD，可以重新打/确认 tag`);
  }
} else {
  notes.push(`v${version} 尚未发布`);
}

// 4. 版本号必须比最近一个 tag 大
const latestTag = gitOrNull('describe --tags --abbrev=0');
if (latestTag) {
  const cmp = (a, b) => {
    const pa = a.replace(/^v/, '').split('.').map(Number);
    const pb = b.replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
    return 0;
  };
  if (cmp(tagName, latestTag) < 0) {
    failures.push(`当前版本 ${version} 小于最近 tag ${latestTag}`);
  } else if (cmp(tagName, latestTag) === 0 && !taggedCommit) {
    failures.push(`当前版本 ${version} 与最近 tag ${latestTag} 相同，但没有对应的 tag —— 状态不一致`);
  } else {
    notes.push(`最近 tag：${latestTag}`);
  }
} else {
  notes.push('仓库还没有任何 tag');
}

// 5. 每个 tag 指向的提交，其 package.json 版本必须与 tag 名一致
const tags = (gitOrNull('tag --list') ?? '').split('\n').filter(Boolean);
let legacy = 0;
for (const t of tags) {
  const content = gitOrNull(`show ${t}:package.json`);
  if (!content) continue;
  try {
    const v = JSON.parse(content).version;
    // v0.1.0 指向的是早期 workspace 根（private，没有 version 字段），不算异常
    if (!v) { legacy++; continue; }
    if (`v${v}` !== t) failures.push(`tag ${t} 指向的提交里 version 是 ${v}，与 tag 名不符`);
  } catch {
    failures.push(`tag ${t} 的 package.json 解析失败`);
  }
}
if (legacy) notes.push(`${legacy} 个早期 tag 指向没有 version 字段的 workspace 根，已跳过`);

for (const n of notes) console.log(`[release] ${n}`);

if (failures.length) {
  console.error(`[release] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log(`[release] OK — v${version} 可以发布`);
