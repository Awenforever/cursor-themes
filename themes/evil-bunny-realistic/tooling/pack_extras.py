#!/usr/bin/env python3
"""Write launcher helpers and SHA256SUMS.txt into dist/windows (邪恶兔小兔（写实）)."""
from __future__ import annotations

import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "windows"

MENU = r'''# 邪恶兔小兔（写实） 鼠标主题 · 主菜单（右键 → 使用 PowerShell 运行）
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
while ($true) {
    Write-Host ''
    Write-Host '==== 邪恶兔小兔（写实） · 鼠标主题 ====' -ForegroundColor Magenta
    Write-Host '  1  原始 32x32（Windows 默认大小）'
    Write-Host '  2  小   64x64'
    Write-Host '  3  中   96x96'
    Write-Host '  4  大  128x128'
    Write-Host '  5  更多尺寸（15 档大小菜单）'
    Write-Host '  9  完全卸载 / 还原为安装前的光标方案'
    Write-Host '  0  退出'
    $c = Read-Host '请输入数字后回车'
    if ($null -eq $c) { $c = '' }
    switch ($c.Trim()) {
        '1' { & (Join-Path $root 'install-current-user-原始.ps1'); return }
        '2' { & (Join-Path $root 'install-current-user-小.ps1'); return }
        '3' { & (Join-Path $root 'install-current-user-中.ps1'); return }
        '4' { & (Join-Path $root 'install-current-user-大.ps1'); return }
        '5' { & (Join-Path $root '调鼠标大小.ps1'); return }
        '9' { & (Join-Path $root 'restore-default.ps1'); return }
        '0' { return }
        default { Write-Host '无效输入，请重新选择。' -ForegroundColor Yellow }
    }
}
'''

SIZE_MENU = r'''# 邪恶兔小兔（写实） 鼠标主题 · 鼠标指针大小调节（15 档；选完立即生效并持久化）
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$names = @{ 1 = '原始'; 2 = '48'; 3 = '小'; 4 = '80'; 5 = '中'; 6 = '112'; 7 = '大'; 8 = '144'; 9 = '160'; 10 = '176'; 11 = '192'; 12 = '208'; 13 = '224'; 14 = '240'; 15 = '256' }
$cur = (Get-ItemProperty 'HKCU:\Control Panel\Cursors' -ErrorAction SilentlyContinue).CursorBaseSize
Write-Host ''
Write-Host '==== 邪恶兔小兔（写实） · 鼠标指针大小（15 档）====' -ForegroundColor Magenta
Write-Host ("当前 CursorBaseSize = " + $cur + " px")
Write-Host '  1) 32     2) 48     3) 64     4) 80     5) 96'
Write-Host '  6) 112    7) 128    8) 144    9) 160   10) 176'
Write-Host ' 11) 192   12) 208   13) 224   14) 240   15) 256'
Write-Host '  r) 还原为安装前方案    0) 退出'
$sel = Read-Host '请输入档号后回车'
if ($null -eq $sel) { $sel = '' }
$sel = $sel.Trim()
if ($sel -eq '0' -or $sel -eq '') { return }
if ($sel -eq 'r' -or $sel -eq 'R') { & (Join-Path $root 'restore-default.ps1'); return }
$n = 0
if ([int]::TryParse($sel, [ref]$n) -and $names.ContainsKey($n)) {
    & (Join-Path $root ('install-current-user-' + $names[$n] + '.ps1'))
} else {
    Write-Host '无效输入。' -ForegroundColor Yellow
}
'''

UNINSTALL = r'''# 邪恶兔小兔（写实） 鼠标主题 · 完全卸载（还原安装前光标方案 + 清理主题文件）
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'restore-default.ps1')
Write-Host '卸载完成：已还原光标方案与大小、移除登录自启与方案名、清理 %LOCALAPPDATA% 下的主题文件。'
'''

CHECK = r'''# 邪恶兔小兔（写实） 鼠标主题 · 自检脚本（右键 → 使用 PowerShell 运行）
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Continue'
$ok = $true
function Say([string]$s) { Write-Host $s }
$roles = 'Arrow', 'Help', 'AppStarting', 'Wait', 'Crosshair', 'IBeam', 'NWPen', 'No', 'SizeNS', 'SizeWE', 'SizeNWSE', 'SizeNESW', 'SizeAll', 'UpArrow', 'Hand', 'Pin', 'Person'
$c = Get-ItemProperty 'HKCU:\Control Panel\Cursors' -ErrorAction SilentlyContinue
Say ("Scheme Source = " + $c.'Scheme Source' + " ; CursorBaseSize = " + $c.CursorBaseSize)
$acc = Get-ItemProperty 'HKCU:\Software\Microsoft\Accessibility' -ErrorAction SilentlyContinue
Say ("Accessibility.CursorSize = " + $acc.CursorSize)
$missing = 0
foreach ($r in $roles) {
    $p = [string]$c.$r
    if (-not $p -or -not (Test-Path -LiteralPath $p)) { $missing++; Say ("  MISSING " + $r + " -> " + $p) }
}
Say ("cursor files: " + ($roles.Count - $missing) + "/" + $roles.Count + " exist")
if ($missing -gt 0) { $ok = $false }
$run = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue
$hit = @($run.PSObject.Properties | Where-Object { $_.Name -like 'MousePointerTheme-*' })
if ($hit.Count -gt 0) { Say ("Logon autostart: " + $hit[0].Name + " (lock mode)") } else { Say 'Logon autostart: none (slider mode or not installed)' }
$inst = Get-ChildItem $env:LOCALAPPDATA -Filter 'MousePointerTheme*' -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
if ($inst) {
    $bk = Join-Path $inst.FullName 'cursor-backup.json'
    Say ("Install dir: " + $inst.FullName)
    Say ("  cur=" + (@(Get-ChildItem $inst.FullName -Filter '*.cur' -ErrorAction SilentlyContinue).Count) + " ani=" + (@(Get-ChildItem $inst.FullName -Filter '*.ani' -ErrorAction SilentlyContinue).Count) + " backup=" + (Test-Path -LiteralPath $bk))
    if (-not (Test-Path -LiteralPath $bk)) { $ok = $false; Say '  backup missing (restore may not work)' }
} else { Say 'Install dir: none'; $ok = $false }
$sc = Get-ItemProperty 'HKCU:\Control Panel\Cursors\Schemes' -ErrorAction SilentlyContinue
if ($sc -and $sc.PSObject.Properties['邪恶兔小兔（写实）']) { Say 'Scheme entry: present' } else { Say 'Scheme entry: absent' }
if ($inst) {
    try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class JadeCheckApi {
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr LoadCursorFromFile(string path);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool DestroyCursor(IntPtr h);
}
'@ -ErrorAction Stop
        $bad = 0
        foreach ($n in 'Arrow.cur', 'Wait.ani', 'No.ani') {
            $f = Join-Path $inst.FullName $n
            if (Test-Path -LiteralPath $f) {
                $h = [JadeCheckApi]::LoadCursorFromFile($f)
                if ($h -eq [IntPtr]::Zero) { $bad++; Say ("  LOADFAIL " + $n) } else { [void][JadeCheckApi]::DestroyCursor($h) }
            }
        }
        if ($bad -eq 0) { Say 'load check (Arrow.cur/Wait.ani/No.ani): OK' } else { Say 'load check: FAIL'; $ok = $false }
    } catch { Say ('load check skipped: ' + $_.Exception.Message) }
}
if ($ok) { Say 'RESULT: OK' } else { Say 'RESULT: has issues' }
'''


def main() -> int:
    (OUT / "切换菜单.ps1").write_text(MENU, encoding="utf-8-sig")
    (OUT / "调鼠标大小.ps1").write_text(SIZE_MENU, encoding="utf-8-sig")
    (OUT / "完全卸载.ps1").write_text(UNINSTALL, encoding="utf-8-sig")
    (OUT / "检查.ps1").write_text(CHECK, encoding="utf-8-sig")
    files = sorted(p for p in OUT.rglob("*") if p.is_file() and p.name != "SHA256SUMS.txt")
    lines = []
    for p in files:
        h = hashlib.sha256(p.read_bytes()).hexdigest()
        lines.append(f"{h}  {p.relative_to(OUT).as_posix()}")
    (OUT / "SHA256SUMS.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("helpers + SHA256SUMS written;", len(lines), "files hashed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
