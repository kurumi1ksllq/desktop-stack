// 用 PS7 与 5.1 两个解析器检查 scripts/*.ps1 能不能解析。
// 起因（issue #51）：run-electron.ps1 在 PowerShell 5.1 下解析失败
// （"Unexpected token ')'" / "The string is missing the terminator"），
// 而 README 让人直接跑这个脚本。
// 注：run-electron.ps1 已随 lens-ui 迁移删除，scripts/ 下当前没有 .ps1 ——
// 本脚本会走「跳过」分支。检查本身保留：仓库将来重新引入 .ps1 时它立刻恢复作用，
// 且「编码契约」（含中文却没有 UTF-8 BOM 会被 5.1 吞字符）这条仍然值得留着。
//
// 零依赖：直接调用系统上的 pwsh / powershell.exe。
// 两个都拿不到时明确跳过并说明，不静默通过。
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const scriptsDir = join(root, 'scripts');

const files = readdirSync(scriptsDir).filter((f) => f.toLowerCase().endsWith('.ps1'));
if (files.length === 0) {
  console.log('[ps-parse] scripts/ 下没有 .ps1，跳过');
  process.exit(0);
}

const CANDIDATES = [
  { name: 'PS7 (pwsh)', cmd: 'pwsh' },
  { name: 'PS5.1 (powershell)', cmd: 'powershell.exe' },
];

/** 用 PowerShell 自己的解析器解析文件；返回 { ok, errors[] } */
function parseWith(cmd, file) {
  // 双引号里嵌入单引号路径：PowerShell 原样当成字符串字面量
  const script = [
    '$e = $null; $t = $null',
    `[void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$t, [ref]$e)`,
    'if ($e.Count -gt 0) { $e | ForEach-Object { "ERR|" + $_.Extent.StartLineNumber + "|" + $_.Message } } else { "OK" }',
  ].join('; ');

  const r = spawnSync(cmd, ['-NoProfile', '-Command', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error || r.status === null) {
    // 这个 PowerShell 不存在或起不来 —— 交给调用方决定是跳过还是失败
    return { available: false, reason: r.error ? r.error.code : `exit=${r.status}` };
  }
  const lines = (r.stdout || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const errors = lines.filter((l) => l.startsWith('ERR|')).map((l) => {
    const [, line, ...rest] = l.split('|');
    return { line: Number(line), message: rest.join('|') };
  });
  return { available: true, ok: lines.includes('OK') && errors.length === 0, errors };
}

const failures = [];
const rows = [];
let anyAvailable = false;

// —— 0. 编码契约：带中文的 .ps1 必须有 UTF-8 BOM（issue #51）——
// 原因：PowerShell 5.1 对「无 BOM」的文件按系统代码页解码（中文 Windows 是 GBK/936）。
// UTF-8 中文的第三字节落在 GBK 尾字节范围内，会把它后面那个 ASCII 字符一起吞掉 ——
// 实测 `CreateProcessW` 的 `W` 就这样被吃掉，C# 编译失败，整份脚本解析崩。
for (const f of files) {
  const buf = readFileSync(join(scriptsDir, f));
  const hasBom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  // 没有 BOM 时，只在「文件里有非 ASCII 字符」才算问题；纯 ASCII 脚本 5.1 读没问题
  const hasNonAscii = buf.some((b) => b > 0x7f);
  const ok = hasBom || !hasNonAscii;
  rows.push({
    eng: '编码',
    file: f,
    status: ok ? 'PASS' : 'FAIL',
    detail: hasBom ? 'UTF-8 BOM' : hasNonAscii ? '无 BOM 且含非 ASCII —— 5.1 会吞字符' : '纯 ASCII',
  });
  if (!ok) {
    failures.push(`${f} 含非 ASCII 却没有 UTF-8 BOM：PowerShell 5.1 会按 GBK 解码并吞掉紧跟在汉字后的 ASCII 字符`);
  }
}

for (const eng of CANDIDATES) {
  for (const f of files) {
    const res = parseWith(eng.cmd, join(scriptsDir, f));
    if (!res.available) {
      rows.push({ eng: eng.name, file: f, status: 'SKIP', detail: `解析器不可用（${res.reason}）` });
      continue;
    }
    anyAvailable = true;
    rows.push({ eng: eng.name, file: f, status: res.ok ? 'PASS' : 'FAIL', detail: res.errors.slice(0, 2).map((e) => `L${e.line}: ${e.message}`).join(' / ') });
    if (!res.ok) failures.push(`${eng.name} 解析 ${f} 失败：${res.errors.slice(0, 2).map((e) => `L${e.line} ${e.message}`).join('；')}`);
  }
}

for (const r of rows) console.log(`  ${r.status.padEnd(4)} ${r.eng.padEnd(22)} ${r.file}${r.detail ? '  —  ' + r.detail : ''}`);

if (!anyAvailable) {
  console.error('[ps-parse] 本机既没有 pwsh 也没有 powershell.exe，无法检查 .ps1 语法');
  process.exit(1);
}
if (failures.length) {
  console.error(`[ps-parse] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('[ps-parse] OK — scripts/*.ps1 在所有可用解析器下都能解析');
