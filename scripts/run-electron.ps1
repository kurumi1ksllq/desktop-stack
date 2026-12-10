# 在 Electron 里渲染 examples/glass-demo.html 并截图 —— 可选的截图探针
#
# 用法（在仓库根目录）：
#   .\scripts\run-electron.ps1 -ElectronDir 'C:\path\to\electron\dist'
#
#   # 或者给一个 electron.exe 的完整路径：
#   .\scripts\run-electron.ps1 -ElectronExe 'C:\path\to\node_modules\electron\dist\electron.exe'
#
# 它做的事：
#   1. 在仓库内 .probe/ 下生成一个最小 Electron 应用（main.js + 示例页 + 样式副本）
#   2. 用干净环境块启动 Electron，截 1 张图到 .probe/shot.png，并写 .probe/probe.json
#   3. 输出实际生效的 DOM 尺寸、圆角、backdrop-filter 与文字颜色
#
# 为什么需要它：从某些宿主（IDE、agent 工具）拉起的 shell 里可能带着
# ELECTRON_RUN_AS_NODE=1，此时 Electron 进 Node 模式、app 为 undefined，
# 窗口根本不会出现。本脚本用原始 Win32 CreateProcessW 手工构造环境块绕开它。
#
# 前提：你自己有 electron 运行时（本仓库不带，也不会替你下载）。
#       没有的话直接双击 examples/glass-demo.html 用浏览器看效果即可。

param(
  [string]$ElectronDir = '',
  [string]$ElectronExe = '',
  [string]$Page        = '',
  [string]$Out         = '',
  [int]$Width          = 1180,
  [int]$Height         = 420,
  [int]$WaitMs         = 20000
)

$ErrorActionPreference = 'Stop'

$repo    = Split-Path $PSScriptRoot -Parent
$probe   = Join-Path $repo '.probe'
$srcPage = if ($Page) { $Page } else { Join-Path $repo 'examples\glass-demo.html' }
$srcCss  = Join-Path $repo 'styles\liquid-glass.css'
$outPng  = if ($Out) { $Out } else { Join-Path $probe 'shot.png' }

if (-not $ElectronExe) {
  if (-not $ElectronDir) { throw '需要 -ElectronDir 或 -ElectronExe（本仓库不带 electron 运行时）' }
  $ElectronExe = Join-Path $ElectronDir 'electron.exe'
}
if (-not (Test-Path $ElectronExe)) { throw "找不到 electron.exe：$ElectronExe" }
if (-not (Test-Path $srcPage))     { throw "找不到示例页：$srcPage" }

# ---- 1. 生成探针应用 ----
New-Item -ItemType Directory -Path $probe -Force | Out-Null
Copy-Item $srcCss (Join-Path $probe 'liquid-glass.css') -Force

# 示例页引用的是 ../styles/liquid-glass.css；拷到平铺目录后改成同级引用
$html = [System.IO.File]::ReadAllText($srcPage)
$html = $html -replace '\.\./styles/liquid-glass\.css', 'liquid-glass.css'
[System.IO.File]::WriteAllText((Join-Path $probe 'page.html'), $html, (New-Object System.Text.UTF8Encoding($false)))

$mainJs = @'
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs');
const D = __dirname;
const W = Number(process.env.PROBE_W), H = Number(process.env.PROBE_H);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: W, height: H, show: false, backgroundColor: '#f3f3f3' });
  await win.loadFile(path.join(D, 'page.html'));
  await new Promise(r => setTimeout(r, 1200));
  const info = await win.webContents.executeJavaScript(`({
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    dom: Array.from(document.querySelectorAll('.glass')).map(el => {
      const cs = getComputedStyle(el), b = el.getBoundingClientRect();
      return { cls: el.className, size: [Math.round(b.width), Math.round(b.height)],
               radius: cs.borderTopLeftRadius,
               backdrop: cs.backdropFilter || cs.webkitBackdropFilter };
    }),
    text: Array.from(document.querySelectorAll('.glass .title, .glass .label'))
      .map(el => ({ sel: el.className, color: getComputedStyle(el).color }))
  })`);
  fs.writeFileSync(path.join(D, 'probe.json'), JSON.stringify(info, null, 2));
  try {
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: W, height: H });
    fs.writeFileSync(process.env.PROBE_OUT, img.toPNG());
    info.shot = process.env.PROBE_OUT;
  } catch (e) {
    info.captureError = String(e && e.message || e);
  }
  fs.writeFileSync(path.join(D, 'probe.json'), JSON.stringify(info, null, 2));
  app.quit();
}).catch(e => {
  fs.writeFileSync(path.join(D, 'probe-error.txt'), String(e && e.stack || e));
  app.quit();
});
'@
[System.IO.File]::WriteAllText((Join-Path $probe 'main.js'), $mainJs, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText((Join-Path $probe 'package.json'),
  '{"name":"glass-probe","version":"1.0.0","main":"main.js","private":true}',
  (New-Object System.Text.UTF8Encoding($false)))

$resultJson = Join-Path $probe 'probe.json'
foreach ($stale in $resultJson, $outPng, (Join-Path $probe 'probe-error.txt')) {
  if (Test-Path $stale) { Remove-Item $stale -Force }
}

# ---- 2. 干净环境块启动 ----
$cs = @'
using System;
using System.Runtime.InteropServices;
public static class GlassProbeSpawn {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct SI {
    public int cb; public string lpReserved, lpDesktop, lpTitle;
    public int a, b, c, d, e, f, g, h;
    public short i, j; public IntPtr k, l, m, n;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct PI { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool CreateProcessW(string app, string cmd, IntPtr pa, IntPtr ta,
    bool inherit, uint flags, IntPtr env, string cwd, ref SI si, out PI pi);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  // envBlock 是手工构造的 UTF-16 环境块（CreateProcessW + CREATE_UNICODE_ENVIRONMENT），
  // 只含我们给的变量，绝不含 ELECTRON_RUN_AS_NODE。
  // 块内以单个 NUL 分隔，整块以两个 NUL 结尾；StringToHGlobalUni 自己会补 1 个终止 NUL，
  // 所以这里再补 1 个正好凑够两个。
  public static int Launch(string exe, string args, string cwd, string envBlock) {
    var si = new SI(); si.cb = Marshal.SizeOf(si);
    IntPtr ep = Marshal.StringToHGlobalUni(envBlock + "\0");
    PI pi;
    string cmd = "\"" + exe + "\"" + (args.Length > 0 ? " " + args : "");
    bool ok = CreateProcessW(exe, cmd, IntPtr.Zero, IntPtr.Zero, false,
      0x400 /* CREATE_UNICODE_ENVIRONMENT */, ep, cwd, ref si, out pi);
    Marshal.FreeHGlobal(ep);
    if (!ok) return -Marshal.GetLastWin32Error();
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return pi.dwProcessId;
  }
}
'@
if (-not ('GlassProbeSpawn' -as [type])) { Add-Type -TypeDefinition $cs -Language CSharp }

# 探针用的环境变量（尺寸、页面、输出）也要进这个白名单块
$envBlock = @(
  "SystemRoot=$env:SystemRoot",
  "windir=$env:windir",
  "PATH=$env:PATH",
  "TEMP=$env:TEMP",
  "TMP=$env:TMP",
  "USERPROFILE=$env:USERPROFILE",
  "APPDATA=$env:APPDATA",
  "LOCALAPPDATA=$env:LOCALAPPDATA",
  "PROBE_W=$Width",
  "PROBE_H=$Height",
  "PROBE_OUT=$outPng"
) -join "`0"

$procId = [GlassProbeSpawn]::Launch($ElectronExe, "`"$probe`"", $probe, $envBlock)
if ($procId -le 0) { throw "CreateProcessW 失败，Win32 错误码 $(-$procId)" }
Write-Output "PID=$procId"

$waited = 0
while ($waited -lt $WaitMs) {
  Start-Sleep -Milliseconds 500
  $waited += 500
  $has   = Test-Path $resultJson
  $size  = if ($has) { (Get-Item $resultJson).Length } else { 0 }
  $shot  = Test-Path $outPng
  $alive = [bool](Get-Process -Id $procId -ErrorAction SilentlyContinue)
  Write-Output ("t={0,5}ms alive={1,-5} probe={2} bytes={3} shot={4}" -f $waited, $alive, $has, $size, $shot)
  if ($shot -or -not $alive) { break }
}

# ---- 3. 结果 ----
$ok = $false
if (Test-Path $resultJson) {
  Write-Output '--- probe.json ---'
  Get-Content $resultJson -Raw
  $ok = $true
} else {
  Write-Output '--- 没有 probe.json：窗口可能没起来 ---'
  $err = Join-Path $probe 'probe-error.txt'
  if (Test-Path $err) { Get-Content $err -Raw }
  Write-Output '  先确认环境里没有 ELECTRON_RUN_AS_NODE；再确认 -ElectronExe 指向的是 electron.exe 而不是打包好的应用 exe。'
}
if (Test-Path $outPng) {
  Write-Output "截图：$outPng（$((Get-Item $outPng).Length) 字节）"
} else {
  Write-Output "没有截图：$outPng"
  $ok = $false
}

# 拿不到产物就必须让调用方（含 CI）知道 —— 否则"跑过了"和"跑失败了"看起来一样
if (-not $ok) {
  Write-Output 'FAILED'
  exit 1
}
Write-Output 'OK'