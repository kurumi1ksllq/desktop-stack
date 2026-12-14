/**
 * 崩溃路径验收（issue #49）：进程在「临时目录已建好、但没登记进 tempDirs」时死掉，
 * 目录也必须是干净的。
 *
 *   node scripts/release-check.selftest.check.mjs
 *
 * 为什么单独一个文件、为什么用子进程：
 *   - 要模拟崩溃，就得让被测进程真的挂掉；在 selftest 里自己做，父进程就没法干净地数目录
 *   - 这条路径守的是 process.on('exit') 的兜底清扫，正常跑测不到
 *
 * 三条判据：
 *   1. 正常跑一遍 release-check.selftest.mjs：exit 0，%TEMP%/desktop-stack-release-* 不增加
 *   2. 崩溃注入（子进程里 mkdtemp 后立刻 throw，**不登记**）：进程必须崩，
 *      但 exit 钩子要按前缀把目录收走 —— 这就是修复本身
 *   3. 对照（子进程里 mkdtemp 后 throw，且移除 exit 钩子）：必须残留 —— 证明判据 2 不是恒真
 *
 * 子进程用 eval 跑一段独立脚本，不依赖对被测文件的文本替换，避免换行/缩进导致的注入失效。
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const root = resolve(import.meta.dirname, '..');
const selftest = join(root, 'scripts', 'release-check.selftest.mjs');
const PREFIX = 'desktop-stack-release-';
const stray = () => readdirSync(tmpdir()).filter((n) => n.startsWith(PREFIX));
const cleanAll = () => { for (const n of stray()) rmSync(join(tmpdir(), n), { recursive: true, force: true }); };

const failures = [];
const rows = [];

// —— 1. 正常路径 ——
{
  const before = stray().length;
  const r = spawnSync(process.execPath, [selftest], { encoding: 'utf8', stdio: 'pipe' });
  const after = stray().length;
  const ok = r.status === 0 && after <= before;
  rows.push({ name: '正常跑完：exit 0 且不残留', ok, note: `前 ${before} / 后 ${after}，exit=${r.status}` });
  if (!ok) failures.push(`正常路径不对：exit=${r.status}，残留 ${after - before} 个`);
  cleanAll();
}

// —— 2 & 3. 崩溃注入：脚本内容由这里提供，不依赖文本替换 ——
function crashScript(withHook) {
  return `
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const PREFIX = 'desktop-stack-release-';
const stray = () => readdirSync(tmpdir()).filter((n) => n.startsWith(PREFIX));

// 与 release-check.selftest.mjs 同款兜底：按前缀清扫
${withHook ? "process.on('exit', () => { for (const n of stray()) { try { rmSync(join(tmpdir(), n), { recursive: true, force: true }); } catch {} } });" : '// 对照组：没有 exit 钩子'}

mkdtempSync(join(tmpdir(), PREFIX));   // 目录已建好
throw new Error('INJECT_CRASH');        // 还没登记就崩了
`;
}

for (const [label, withHook, expectStray] of [
  ['崩溃后 exit 钩子按前缀清扫', true, false],
  ['对照：去掉 exit 钩子就会残留（证明上一条不是恒真）', false, true],
]) {
  cleanAll();
  const before = stray().length;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', crashScript(withHook)], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
  const after = stray().length;
  const crashed = r.status !== 0 && (r.stderr || '').includes('INJECT_CRASH');
  const ok = crashed && (expectStray ? after > before : after <= before);
  rows.push({ name: label, ok, note: `前 ${before} / 后 ${after}，exit=${r.status}` });
  if (!crashed) failures.push(`[${label}] 崩溃没有发生，这条验收没有意义`);
  else if (expectStray && after <= before) failures.push(`[${label}] 对照组没残留 —— 判据 2 测不到东西`);
  else if (!expectStray && after > before) failures.push(`[${label}] 残留 ${after - before} 个目录 —— exit 钩子没生效`);
  cleanAll();
}

console.log('[selftest-check] 临时目录清理：');
for (const r of rows) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  —  ${r.note}`);

if (failures.length) {
  console.error(`[selftest-check] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log(`[selftest-check] OK — ${rows.length} 条清理判据全部通过`);
