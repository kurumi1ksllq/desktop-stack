# 用干净环境块启动 Electron（绕开宿主注入的 ELECTRON_RUN_AS_NODE）
#
# 用法：
#   .\run-electron.ps1 -Page glass-demo.html -Out shot.png
#
# 前提：目录下有 electron 运行时（electron.exe + resources/ + *.pak + *.dll）

param(
  [string]$Dist   = '',
  [string]$Page   = 'glass-demo.html',
  [string]$Out    = 'shot.png',
  [int]$WaitMs    = 15000
)

$ErrorActionPreference = 'Stop'

if (-not $Dist) { $Dist = $PSScriptRoot }

$cs = @'
using System;
using System.Runtime.InteropServices;
public static class ElectronSpawn {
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

  // 关键：envBlock 是手工构造的，只含我们给的变量，绝不含 ELECTRON_RUN_AS_NODE
  public static int Launch(string exe, string cwd, string envBlock) {
    var si = new SI(); si.cb = Marshal.SizeOf(si);
    IntPtr ep = Marshal.StringToHGlobalUni(envBlock + "\0\0");
    PI pi;
    string cmd = "\"" + exe + "\"";
    bool ok = CreateProcessW(exe, cmd, IntPtr.Zero, IntPtr.Zero, false,
      0x400 /* CREATE_UNICODE_ENVIRONMENT */, ep, cwd, ref si, out pi);
    Marshal.FreeHGlobal(ep);
    if (!ok) return -1;
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return pi.dwProcessId;
  }
}
'@
if (-not ('ElectronSpawn' -as [type])) { Add-Type -TypeDefinition $cs -Language CSharp }

$exe = Join-Path $Dist 'electron.exe'
if (-not (Test-Path $exe)) { throw "electron.exe not found in $Dist" }

$appDir = Join-Path $Dist 'resources\app'
$target = Join-Path $appDir 'result.json'
if (Test-Path $target) { Remove-Item $target -Force }

# 白名单环境块：双 NUL 结尾，绝不含 ELECTRON_RUN_AS_NODE
$envBlock = @(
  "SystemRoot=$env:SystemRoot",
  "windir=$env:windir",
  "PATH=$env:PATH",
  "TEMP=$env:TEMP",
  "TMP=$env:TMP"
) -join "`0"

$procId = [ElectronSpawn]::Launch($exe, $Dist, $envBlock)
Write-Output "PID=$procId"

$waited = 0
while ($waited -lt $WaitMs) {
  Start-Sleep -Milliseconds 500
  $waited += 500
  $has = Test-Path $target
  $size = if ($has) { (Get-Item $target).Length } else { 0 }
  $alive = [bool](Get-Process -Id $procId -ErrorAction SilentlyContinue)
  Write-Output ("t={0,5}ms alive={1,-5} result={2} bytes={3}" -f $waited, $alive, $has, $size)
  if ($has -and $size -gt 0) { break }
}

if (Test-Path $target) {
  Write-Output '--- result ---'
  Get-Content $target -Raw
} else {
  Write-Output '--- no result (窗口可能起来了但没写文件) ---'
}
