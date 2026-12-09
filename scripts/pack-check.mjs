/**
 * 打包自洽检查：`npm pack` 出来的 tarball 里，必须真的有 package.json 里注册的那些脚本。
 *
 *   node scripts/pack-check.mjs
 *
 * 起因（issue #37）：`files` 只写了 `scripts/verify.mjs`，但 `scripts` 注册了四条命令。
 * 安装后 `npm run check:render` 直接 ENOENT —— 而 verify.mjs 只做静态检查，
 * 看不出 `files` 的 glob 语义（目录、排除规则）在真实打包时的结果。
 *
 * 所以这里真的跑一次 `npm pack --dry-run --json`，拿产物清单说话。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';

const root = join(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

/**
 * 找到一种能真的跑起 npm 的方式。
 * Windows 上 npm 只有 .cmd，而 Node 20+ 不允许 execFileSync 直接执行 .cmd（EINVAL），
 * 所以优先用 `node <npm-cli.js>`，绕开 .cmd 这一层。
 */
function npmArgv() {
  const nodeDir = dirname(process.execPath);
  const candidates = [
    join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),          // Windows 官方安装包
    join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), // POSIX 官方安装包
  ];
  for (const c of candidates) {
    if (existsSync(c)) return [process.execPath, c];
  }
  return [process.platform === 'win32' ? 'npm.cmd' : 'npm'];
}

let packed;
try {
  const [cmd, ...pre] = npmArgv();
  const out = execFileSync(cmd, [...pre, 'pack', '--dry-run', '--json'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(out);
  // npm 8 返回数组，npm 9+ 返回以包名为 key 的对象 —— 两种都认
  packed = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
} catch (e) {
  console.error('[pack] 跑不动 `npm pack --dry-run --json`：');
  console.error(String(e.stderr || e.message).slice(0, 500));
  console.error('  这一条要在有 npm 的环境里跑（CI 的 verify job 会跑）。');
  process.exit(1);
}

const inTarball = new Set(packed.files.map((f) => f.path.split('\\').join('/')));
const failures = [];

// 1. scripts 里每条 `node <file>` 的文件都必须在包里
for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
  const m = /^node\s+(\S+)/.exec(cmd);
  if (!m) continue;
  const rel = m[1].replace(/^\.\//, '');
  if (!inTarball.has(rel)) failures.push(`scripts.${name} 指向 ${rel}，但 tarball 里没有它`);
}

// 2. 包内脚本 import 的本地模块也必须在包里
for (const rel of inTarball) {
  if (!rel.endsWith('.mjs')) continue;
  const text = readFileSync(join(root, rel), 'utf8');
  for (const im of text.matchAll(/from\s+'(\.\.?\/[^']+)'/g)) {
    const target = join(root, rel, '..', im[1]).replace(/\\/g, '/');
    const relTarget = target.slice(root.replace(/\\/g, '/').length + 1);
    if (!inTarball.has(relTarget)) failures.push(`${rel} 引用了 ${relTarget}，但 tarball 里没有它`);
  }
}

// 3. 该带的东西要带上（防止 files 收得太窄）
for (const must of ['styles/liquid-glass.css', 'examples/glass-demo.html', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md']) {
  if (!inTarball.has(must)) failures.push(`tarball 里缺 ${must}`);
}

// 4. 不该带的东西别带上（源码仓库专属）
for (const never of ['preview/glass-demo.png', 'docs/release.md']) {
  if (inTarball.has(never)) failures.push(`tarball 里不该出现 ${never}`);
}

console.log(`[pack] ${packed.name}@${packed.version}：${packed.files.length} 个文件，` +
  `${(packed.unpackedSize / 1024).toFixed(1)} KB`);
for (const f of packed.files.map((x) => x.path).sort()) console.log(`  ${f}`);

if (failures.length) {
  console.error(`[pack] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('[pack] OK — tarball 内容与 package.json 的 scripts 自洽');
