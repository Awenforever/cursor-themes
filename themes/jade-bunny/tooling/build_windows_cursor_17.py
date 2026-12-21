#!/usr/bin/env python3
"""Build Windows `.cur` files and persistent 64/96/128 runtime installers."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import struct
import zlib
from pathlib import Path
from typing import Any, NamedTuple

from prepare_cursor import CURSOR_SIZE, PNG_SIGNATURE, read_png_metadata
from normalize import clarify_small


class WindowsCursorRole(NamedTuple):
    state: str
    system_cursor_id: int


BUNDLE_VERSION = "8.8"   # 光标管家 v3 / 主题包版本（写入 theme.json）

WINDOWS_CURSOR_ROLES = {
    "Arrow": WindowsCursorRole("arrow", 32512),
    "Help": WindowsCursorRole("help", 32651),
    "AppStarting": WindowsCursorRole("appstarting", 32650),
    "Wait": WindowsCursorRole("wait", 32514),
    "Crosshair": WindowsCursorRole("crosshair", 32515),
    "IBeam": WindowsCursorRole("ibeam", 32513),
    "NWPen": WindowsCursorRole("nwpen", 32631),
    "No": WindowsCursorRole("no", 32648),
    "SizeNS": WindowsCursorRole("sizens", 32645),
    "SizeWE": WindowsCursorRole("sizewe", 32644),
    "SizeNWSE": WindowsCursorRole("sizenwse", 32642),
    "SizeNESW": WindowsCursorRole("sizenesw", 32643),
    "SizeAll": WindowsCursorRole("sizeall", 32646),
    "UpArrow": WindowsCursorRole("uparrow", 32516),
    "Hand": WindowsCursorRole("hand", 32649),
    "Pin": WindowsCursorRole("pin", 32671),
    "Person": WindowsCursorRole("person", 32672),
}

WINDOWS_CURSOR_VARIANTS = {
    "原始": 32,
    "48": 48,
    "小": 64,
    "80": 80,
    "中": 96,
    "112": 112,
    "大": 128,
    "144": 144,
    "160": 160,
    "176": 176,
    "192": 192,
    "208": 208,
    "224": 224,
    "240": 240,
    "256": 256,
}

# 15 slider steps (32..256, +16) plus display-scale bucket sizes (100-149% x1.0; 150-199% x1.5 ->
# 48/72/96/120/144/168/192/216/240; >=200% x2/2.5/3 assumed) so Windows can pick a native layer.
WINDOWS_CURSOR_RESOURCE_SIZES = (32, 48, 64, 72, 80, 96, 112, 120, 128, 144, 160, 168, 176, 192, 200, 208, 216, 224, 240, 256)

SCHEME_NAME = "国风玉兔"
SCHEME_ORDER = (
    "Arrow", "Help", "AppStarting", "Wait", "Crosshair", "IBeam", "NWPen", "No",
    "SizeNS", "SizeWE", "SizeNWSE", "SizeNESW", "SizeAll", "UpArrow", "Hand", "Pin", "Person",
)


def _paeth(left: int, above: int, upper_left: int) -> int:
    estimate = left + above - upper_left
    distances = (abs(estimate - left), abs(estimate - above), abs(estimate - upper_left))
    return (left, above, upper_left)[distances.index(min(distances))]


def read_rgba_png(path: Path, expected_size: int = CURSOR_SIZE) -> tuple[int, bytes]:
    """Decode an 8-bit RGBA PNG into top-down rows of RGBA pixels."""
    data = path.read_bytes()
    position = len(PNG_SIGNATURE)
    width = height = bit_depth = color_type = None
    compressed = bytearray()
    while position < len(data):
        if position + 12 > len(data):
            raise ValueError("truncated PNG chunk")
        length = struct.unpack(">I", data[position : position + 4])[0]
        kind = data[position + 4 : position + 8]
        end = position + 12 + length
        if end > len(data):
            raise ValueError("truncated PNG payload")
        payload = data[position + 8 : position + 8 + length]
        if kind == b"IHDR":
            width, height, bit_depth, color_type, compression, filtering, interlace = struct.unpack(">IIBBBBB", payload)
            if (width, height, bit_depth, color_type, compression, filtering, interlace) != (width, height, 8, 6, 0, 0, 0):
                raise ValueError("Windows cursor PNG must be a non-interlaced 8-bit RGBA PNG")
        elif kind == b"IDAT":
            compressed.extend(payload)
        elif kind == b"IEND":
            break
        position = end
    if width is None or not compressed:
        raise ValueError("PNG is missing IHDR or IDAT data")
    try:
        filtered = zlib.decompress(compressed)
    except zlib.error as error:
        raise ValueError(f"invalid PNG compressed data: {error}") from error

    if width != height or width != expected_size:
        raise ValueError(f"Windows cursor PNG must be {expected_size}×{expected_size} pixels")
    stride = expected_size * 4
    expected = (stride + 1) * expected_size
    if len(filtered) != expected:
        raise ValueError("PNG scanline data has an unexpected length")
    decoded = bytearray(expected_size * stride)
    previous = bytearray(stride)
    offset = 0
    for row_index in range(expected_size):
        filter_type = filtered[offset]
        offset += 1
        raw = filtered[offset : offset + stride]
        offset += stride
        row = bytearray(stride)
        for index, value in enumerate(raw):
            left = row[index - 4] if index >= 4 else 0
            above = previous[index]
            upper_left = previous[index - 4] if index >= 4 else 0
            if filter_type == 0:
                decoded_value = value
            elif filter_type == 1:
                decoded_value = (value + left) & 0xFF
            elif filter_type == 2:
                decoded_value = (value + above) & 0xFF
            elif filter_type == 3:
                decoded_value = (value + ((left + above) // 2)) & 0xFF
            elif filter_type == 4:
                decoded_value = (value + _paeth(left, above, upper_left)) & 0xFF
            else:
                raise ValueError(f"unsupported PNG filter type: {filter_type}")
            row[index] = decoded_value
        decoded[row_index * stride : (row_index + 1) * stride] = row
        previous = row
    return expected_size, bytes(decoded)


def write_cur(source_png: Path | list[Path], output_cur: Path, hotspot: tuple[int, int], *, use_png: bool = True) -> Path:
    """Write a Windows cursor; use_png=True stores PNG entries, otherwise 32-bit DIB entries."""
    if len(hotspot) != 2 or not all(isinstance(value, int) and 0 <= value < CURSOR_SIZE for value in hotspot):
        raise ValueError("hotspot must be two integers inside the 32×32 cursor")
    sources = source_png if isinstance(source_png, list) else [source_png]
    if not 1 <= len(sources) <= len(WINDOWS_CURSOR_RESOURCE_SIZES):
        raise ValueError("too many cursor images for the supported resource sizes")
    items: list[tuple[int, bytes, bytes]] = []
    for source in sources:
        metadata = read_png_metadata(source)
        expected_size = metadata.width
        if metadata.width != metadata.height or expected_size not in WINDOWS_CURSOR_RESOURCE_SIZES:
            raise ValueError("Windows CUR images must be square 8-bit RGBA PNGs at a supported resource size")
        if items and expected_size <= items[-1][0]:
            raise ValueError("Windows CUR images must be listed in ascending size order")
        size, rgba = read_rgba_png(source, expected_size=expected_size)
        items.append((size, source.read_bytes(), rgba))
    if items[0][0] != CURSOR_SIZE:
        raise ValueError("Windows CUR must start with a 32×32 image")

    payloads: list[tuple[int, bytes]] = []
    if use_png:
        payloads = [(size, png) for size, png, _rgba in items]
    else:
        for size, _png, rgba in items:
            xor = bytearray()
            for row_index in reversed(range(size)):
                row = rgba[row_index * size * 4 : (row_index + 1) * size * 4]
                for index in range(0, len(row), 4):
                    red, green, blue, alpha = row[index : index + 4]
                    xor.extend((blue, green, red, alpha))
            mask_row_bytes = ((size + 31) // 32) * 4
            and_mask = bytes(size * mask_row_bytes)
            payloads.append((size, struct.pack(
                "<IiiHHIIiiII", 40, size, size * 2, 1, 32, 0, len(xor), 0, 0, 0, 0
            ) + bytes(xor) + and_mask))

    header_size = 6 + len(payloads) * 16
    entries = []
    offset = header_size
    for size, data in payloads:
        factor = size / CURSOR_SIZE
        entries.append(struct.pack(
            "<BBBBHHII",
            size if size < 256 else 0,
            size if size < 256 else 0,
            0,
            0,
            round(hotspot[0] * factor),
            round(hotspot[1] * factor),
            len(data),
            offset,
        ))
        offset += len(data)
    header = struct.pack("<HHH", 0, 2, len(payloads))
    output_cur.parent.mkdir(parents=True, exist_ok=True)
    output_cur.write_bytes(header + b"".join(entries) + b"".join(d for _, d in payloads))
    return output_cur


def parse_cur(data: bytes) -> dict[str, Any]:
    """Return structural fields needed to validate a Windows CUR (PNG or DIB entries)."""
    if len(data) < 22:
        raise ValueError("CUR file is too small")
    reserved, cursor_type, count = struct.unpack("<HHH", data[:6])
    if reserved != 0 or cursor_type != 2 or count < 1:
        raise ValueError("not a Windows cursor")
    if len(data) < 6 + count * 16:
        raise ValueError("CUR directory is truncated")
    entries = []
    for index in range(count):
        start = 6 + index * 16
        width, height, color_count, entry_reserved, hotspot_x, hotspot_y, image_size, image_offset = struct.unpack("<BBBBHHII", data[start : start + 16])
        actual_width = width or 256
        actual_height = height or 256
        if (
            color_count != 0
            or entry_reserved != 0
            or image_offset + image_size > len(data)
            or actual_width != actual_height
            or hotspot_x >= actual_width
            or hotspot_y >= actual_height
        ):
            raise ValueError("invalid CUR image entry")
        payload = data[image_offset : image_offset + image_size]
        if payload[:8] == b"\x89PNG\r\n\x1a\n":
            png_width, png_height = struct.unpack(">II", payload[16:24])
            bit_depth, color_type = payload[24], payload[25]
            if (png_width, png_height) != (actual_width, actual_height) or bit_depth != 8 or color_type != 6:
                raise ValueError("invalid PNG cursor image entry")
            entries.append({
                "size": (actual_width, actual_height),
                "hotspot": (hotspot_x, hotspot_y),
                "size_image": image_size,
                "and_mask_length": 0,
                "first_pixel_bgra": (0, 0, 0, 0),
                "format": "png",
            })
            continue
        dib_size, dib_width, dib_height, planes, bit_count, compression, size_image, *_rest = struct.unpack("<IiiHHIIiiII", payload[:40])
        if (
            dib_height != actual_height * 2
            or (dib_size, dib_width, planes, bit_count, compression) != (40, actual_width, 1, 32, 0)
        ):
            raise ValueError("unsupported CUR bitmap")
        xor_length = actual_width * actual_width * 4
        entry_mask = image_size - 40 - xor_length
        if entry_mask < 0:
            raise ValueError("CUR bitmap is truncated")
        entries.append({
            "size": (actual_width, actual_height),
            "hotspot": (hotspot_x, hotspot_y),
            "size_image": size_image,
            "and_mask_length": entry_mask,
            "first_pixel_bgra": tuple(payload[40:44]),
            "format": "dib",
        })
    first = entries[0]
    return {
        "type": cursor_type,
        "count": count,
        "size": first["size"],
        "sizes": [entry["size"] for entry in entries],
        "hotspots": [entry["hotspot"] for entry in entries],
        "hotspot": first["hotspot"],
        "bit_count": 32,
        "dib_height": first["size"][1] * 2 if first.get("format") == "dib" else 0,
        "size_image": first["size_image"],
        "first_pixel_bgra": first["first_pixel_bgra"],
        "and_mask_length": first["and_mask_length"],
    }


def _load_windows_manifest(path: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"cannot read manifest {path}: {error}") from error
    if not isinstance(manifest, dict) or not isinstance(manifest.get("theme"), dict) or not isinstance(manifest.get("cursors"), dict):
        raise ValueError("manifest must contain theme and cursors objects")
    missing = {role.state for role in WINDOWS_CURSOR_ROLES.values()} - set(manifest["cursors"])
    if missing:
        raise ValueError(f"manifest is missing Windows source artwork: {', '.join(sorted(missing))}")
    return manifest, manifest["cursors"]


def _safe_theme_slug(theme_name: str, theme_identifier: str = "") -> str:
    identity = theme_identifier.strip() or theme_name.strip() or "custom"
    slug = re.sub(r"[^A-Za-z0-9]+", "-", identity).strip("-").lower()[:48].rstrip("-") or "theme"
    suffix = hashlib.blake2s(identity.encode("utf-8"), digest_size=5).hexdigest()
    return f"{slug}-{suffix}"


def _runtime_source(manifest_path: Path, cursor: dict[str, Any], state: str) -> Path:
    candidates = []
    preview_source = cursor.get("preview_source")
    if isinstance(preview_source, str):
        candidates.append(manifest_path.parent / preview_source)
    representations = cursor.get("representations")
    if isinstance(representations, list) and len(representations) >= 4 and isinstance(representations[3], str):
        candidates.append(manifest_path.parent / representations[3])

    for source in candidates:
        if not source.is_file():
            continue
        try:
            metadata = read_png_metadata(source)
        except ValueError:
            continue
        if metadata.has_alpha and metadata.width == metadata.height and metadata.width >= 320:
            return source
    raise ValueError(
        f"{state} needs a transparent square preview_source or 10x PNG of at least 320×320 for Windows output"
    )


def _scale_hotspot(hotspot: list[int], size: int) -> tuple[int, int]:
    return tuple(round(value * size / CURSOR_SIZE) for value in hotspot)


def _write_runtime_artwork(source: Path, output_root: Path, state: str, small32: Path | None = None) -> None:
    try:
        from PIL import Image
    except ImportError as error:
        raise ValueError("Pillow is required to build high-resolution Windows cursors; install it with python -m pip install Pillow") from error

    try:
        with Image.open(source) as image:
            if image.width != image.height or image.width < 320 or "A" not in image.getbands():
                raise ValueError(f"{state} runtime source must be a square transparent PNG of at least 320×320")
            rgba = image.convert("RGBA")
            sizes = sorted(set(WINDOWS_CURSOR_VARIANTS.values()) | set(WINDOWS_CURSOR_RESOURCE_SIZES))
            for size in sizes:
                destination = output_root / str(size) / f"{state}.png"
                destination.parent.mkdir(parents=True, exist_ok=True)
                if size == 32 and small32 is not None:
                    shutil.copyfile(small32, destination)
                elif size == 48:
                    clarify_small(rgba, size).save(destination, format="PNG")
                else:
                    rgba.resize((size, size), Image.Resampling.LANCZOS).save(destination, format="PNG")
    except OSError as error:
        raise ValueError(f"cannot decode high-resolution {state} artwork at {source}: {error}") from error


def _runtime_role_lines(cursors: dict[str, Any], size: int, animated: frozenset[str] = frozenset()) -> str:
    lines = []
    for role, role_spec in WINDOWS_CURSOR_ROLES.items():
        if role in animated:
            lines.append(f"    '{role}' = @('ani', '{role}.ani', 0, 0, {role_spec.system_cursor_id})")
            continue
        hotspot = _scale_hotspot(cursors[role_spec.state]["hotspot"], size)
        lines.append(
            f"    '{role}' = @('png', '{role_spec.state}', {hotspot[0]}, {hotspot[1]}, {role_spec.system_cursor_id})"
        )
    return "\n".join(lines)


def _install_script(theme_slug: str, install_root_name: str, label: str, size: int, cursors: dict[str, Any], animated: frozenset[str] = frozenset()) -> str:
    role_lines = "\n".join(
        f"    '{role}' = '{role}.ani'" if role in animated else f"    '{role}' = '{role}.cur'"
        for role in WINDOWS_CURSOR_ROLES
    )
    cursor_step = (size - 32) // 16 + 1
    scheme_name = SCHEME_NAME
    scheme_order_ps = ",".join(f"'{role}'" for role in SCHEME_ORDER)
    return f"""# Generated by mouse-pointer-theme-maker. Right-click and choose Run with PowerShell.
$ErrorActionPreference = 'Stop'
$size = {size}
$scriptName = Split-Path -Leaf $PSCommandPath
$installRoot = Join-Path $env:LOCALAPPDATA '{install_root_name}'
$sourceRoot = $PSScriptRoot
$cursorKey = 'HKCU:\\Control Panel\\Cursors'
$accessKey = 'HKCU:\\Software\\Microsoft\\Accessibility'
$schemesKey = 'HKCU:\\Control Panel\\Cursors\\Schemes'
$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
$runName = 'MousePointerTheme-{theme_slug}'
$backupPath = Join-Path $installRoot 'cursor-backup.json'
$signature = @'
using System;
using System.Runtime.InteropServices;
public static class MousePointerThemeApi {{
    [DllImport("user32.dll", SetLastError=true, EntryPoint="SystemParametersInfoW")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SystemParametersInfoW(uint action, uint uiParam, IntPtr pvParam, uint winIni);
    public static bool SetPointerSize(int pixels) {{
        return SystemParametersInfoW(0x2029, 0, new IntPtr(pixels), 0x03);
    }}
    public static bool ReloadCursors() {{
        return SystemParametersInfoW(0x0057, 0, IntPtr.Zero, 0x00);
    }}
}}
'@
if (-not ('MousePointerThemeApi' -as [type])) {{ Add-Type -TypeDefinition $signature }}
$files = @{{
{role_lines}
}}
New-Item -Path $installRoot -ItemType Directory -Force | Out-Null
if (-not (Test-Path -LiteralPath $cursorKey)) {{ New-Item -Path $cursorKey -Force | Out-Null }}
if (-not (Test-Path -LiteralPath $backupPath)) {{
    $current = Get-ItemProperty -Path $cursorKey
    $backup = [ordered]@{{}}
    foreach ($role in $files.Keys) {{
        $value = $current.PSObject.Properties[$role]
        if ($null -ne $value -and $null -ne $value.Value) {{ $backup[$role] = [string]$value.Value }}
    }}
    $scheme = $current.PSObject.Properties['Scheme Source']
    if ($null -ne $scheme -and $null -ne $scheme.Value) {{ $backup['Scheme Source'] = $scheme.Value }}
    $baseSize = $current.PSObject.Properties['CursorBaseSize']
    if ($null -ne $baseSize -and $null -ne $baseSize.Value) {{ $backup['CursorBaseSize'] = $baseSize.Value }}
    $acc = Get-ItemProperty -Path $accessKey -ErrorAction SilentlyContinue
    if ($null -ne $acc) {{
        $cs = $acc.PSObject.Properties['CursorSize']
        if ($null -ne $cs -and $null -ne $cs.Value) {{ $backup['CursorSize'] = $cs.Value }}
    }}
    $backup | ConvertTo-Json | Set-Content -LiteralPath $backupPath -Encoding UTF8
}}
foreach ($entry in $files.GetEnumerator()) {{
    $sourcePath = [IO.Path]::GetFullPath((Join-Path $sourceRoot $entry.Value))
    $destinationPath = [IO.Path]::GetFullPath((Join-Path $installRoot $entry.Value))
    if (-not [string]::Equals($sourcePath, $destinationPath, [StringComparison]::OrdinalIgnoreCase)) {{
        Copy-Item -LiteralPath $sourcePath -Destination $destinationPath -Force
    }}
}}
foreach ($entry in $files.GetEnumerator()) {{
    Set-ItemProperty -Path $cursorKey -Name $entry.Key -Value (Join-Path $installRoot $entry.Value)
}}
Set-ItemProperty -Path $cursorKey -Name 'Scheme Source' -Value 1
New-ItemProperty -Path $cursorKey -Name 'CursorBaseSize' -Value {size} -PropertyType DWord -Force | Out-Null
if (-not (Test-Path -LiteralPath $accessKey)) {{ New-Item -Path $accessKey | Out-Null }}
New-ItemProperty -Path $accessKey -Name 'CursorSize' -Value {cursor_step} -PropertyType DWord -Force | Out-Null
if (-not (Test-Path -LiteralPath $schemesKey)) {{ New-Item -Path $schemesKey | Out-Null }}
$schemePath = (@({scheme_order_ps}) | ForEach-Object {{ Join-Path $installRoot $files[$_] }}) -join ','
New-ItemProperty -Path $schemesKey -Name '{scheme_name}' -Value $schemePath -PropertyType ExpandString -Force | Out-Null
$sizeOk = $false
try {{ $sizeOk = [MousePointerThemeApi]::SetPointerSize($size) }} catch {{ $sizeOk = $false }}
$reloadOk = [MousePointerThemeApi]::ReloadCursors()
$installedScript = [IO.Path]::GetFullPath((Join-Path $installRoot $scriptName))
if (-not [string]::Equals([IO.Path]::GetFullPath($PSCommandPath), $installedScript, [StringComparison]::OrdinalIgnoreCase)) {{
    Copy-Item -LiteralPath $PSCommandPath -Destination $installedScript -Force
}}
$restoreSource = Join-Path $sourceRoot 'restore-default.ps1'
$restoreDest = Join-Path $installRoot 'restore-default.ps1'
if ((Test-Path -LiteralPath $restoreSource) -and -not [string]::Equals([IO.Path]::GetFullPath($restoreSource), [IO.Path]::GetFullPath($restoreDest), [StringComparison]::OrdinalIgnoreCase)) {{ Copy-Item -LiteralPath $restoreSource -Destination $restoreDest -Force }}
if (-not (Test-Path -LiteralPath $runKey)) {{ New-Item -Path $runKey -Force | Out-Null }}
$runCommand = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $installedScript + '"'
Set-ItemProperty -Path $runKey -Name $runName -Value $runCommand
Write-Host ('Cursor scheme applied at {size}px from the scheme files (native layer selection; size-call=' + $sizeOk + ' reload=' + $reloadOk + '). The same scheme and size will be reapplied for this user at logon.')
"""


def _restore_script(theme_slug: str, install_root_name: str) -> str:
    names = ", ".join(f"'{role}'" for role in WINDOWS_CURSOR_ROLES)
    return f"""# Removes only the cursor values installed by this package.
$ErrorActionPreference = 'Stop'
$cursorKey = 'HKCU:\\Control Panel\\Cursors'
$runKey = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
$runName = 'MousePointerTheme-{theme_slug}'
$installRoot = Join-Path $env:LOCALAPPDATA '{install_root_name}'
$backupPath = Join-Path $installRoot 'cursor-backup.json'
if (-not (Test-Path -LiteralPath $backupPath)) {{
    throw 'Cursor backup was not found. Current-user cursor settings were left unchanged.'
}}
$backup = Get-Content -Raw -LiteralPath $backupPath | ConvertFrom-Json
Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue
@({names}) | ForEach-Object {{
    $property = $backup.PSObject.Properties[$_]
    if ($null -ne $property -and $null -ne $property.Value) {{
        Set-ItemProperty -Path $cursorKey -Name $_ -Value ([string]$property.Value)
    }} else {{
        Remove-ItemProperty -Path $cursorKey -Name $_ -ErrorAction SilentlyContinue
    }}
}}
$scheme = $backup.PSObject.Properties['Scheme Source']
if ($null -ne $scheme -and $null -ne $scheme.Value) {{
    Set-ItemProperty -Path $cursorKey -Name 'Scheme Source' -Value $scheme.Value
}} else {{
    Remove-ItemProperty -Path $cursorKey -Name 'Scheme Source' -ErrorAction SilentlyContinue
}}
$baseSize = $backup.PSObject.Properties['CursorBaseSize']
if ($null -ne $baseSize -and $null -ne $baseSize.Value) {{
    New-ItemProperty -Path $cursorKey -Name 'CursorBaseSize' -Value ([int]$baseSize.Value) -PropertyType DWord -Force | Out-Null
}}
$cursorSize = $backup.PSObject.Properties['CursorSize']
if ($null -ne $cursorSize -and $null -ne $cursorSize.Value) {{
    New-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Accessibility' -Name 'CursorSize' -Value ([int]$cursorSize.Value) -PropertyType DWord -Force | Out-Null
}}
Remove-ItemProperty -Path 'HKCU:\\Control Panel\\Cursors\\Schemes' -Name '{SCHEME_NAME}' -ErrorAction SilentlyContinue
if (-not ('MousePointerRestoreApi' -as [type])) {{ Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MousePointerRestoreApi {{
    [DllImport("user32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SystemParametersInfo(uint action, uint param, IntPtr value, uint flags);
}}
'@ }}
$refreshed = [MousePointerRestoreApi]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 0x03)
if (-not $refreshed) {{ $refreshed = [MousePointerRestoreApi]::SystemParametersInfo(0x57, 0, [IntPtr]::Zero, 0) }}
if (-not $refreshed) {{ Write-Warning 'Cursor registry values were restored, but the live refresh failed; sign out and sign in again to see the original cursors.' }}
Remove-Item -LiteralPath $backupPath -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $installRoot -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Cursor theme startup and current-user cursor values restored. Select another scheme in Mouse Properties if needed.'
"""


def _windows_readme(theme_name: str) -> str:
    return f"""# {theme_name} — Windows 10/11 鼠标指针主题（17 角色全量 · 动态版）

## 包含内容

- 17 个 `.cur` 文件：Arrow（正常选择）、Help（帮助选择）、AppStarting（后台运行）、Wait（忙碌状态）、Crosshair（精确选择）、IBeam（文本选择）、NWPen（手写）、No（不可用）、SizeNS（垂直调整）、SizeWE（水平调整）、SizeNWSE（对角调整一）、SizeNESW（对角调整二）、SizeAll（移动）、UpArrow（候选选择）、Hand（链接选择）、Pin（位置选择）、Person（人员选择）
- 5 个动画状态（`.ani`）：Wait（玉盘旋转箭头 + 蚊香眼自转 + 轻微晕摆，16 帧/70ms）、AppStarting（旋转小圈 8 帧/90ms）、Help（问号浮动 8 帧/100ms）、Pin（图钉轻弹 8 帧/110ms）、No（摇头 8 帧/110ms）
- `.cur` 内嵌 20 档尺寸（滑块 15 档 32/48/64/80/96/112/128/144/160/176/192/208/224/240/256 + 高分屏缩放桶尺寸 72/120/168/200/216；PNG 压缩条目，热点按档等比缩放）；`.ani` 帧为 PNG 图层，覆盖 32/48/64/72/80/96/120/128（No 为 32/48/64/80/96/120/128）—— 满足 ANI 帧内每张图起始偏移 ≤ 65535 的加载器限制
- `runtime/`：不随发布包分发（构建时生成，供再生成 .cur 的源）
- `JadeCursorSetup.exe`：**图形安装 / 卸载向导（推荐入口）**——先校验包完整性（SHA256SUMS.txt）再安装；可选 15 档大小、登录自启、自动守护、立即启动「光标管家」；「卸载 / 还原」一键恢复安装前方案并清理全部文件；同时登记到「设置 → 应用 → 已安装的应用」
- `JadeCursorTray.exe`（光标管家）：通用鼠标光标管家（托盘）——托盘滚轮 / 一键 ±1 档调大小；锁屏解锁 / 睡眠唤醒 / 显示变更后自动重套所选方案与大小；可切换任意系统/自定义光标方案并继续守护；`--set N` 命令行；通用光标图标，不绑定本主题图案
- 15 个尺寸安装脚本：`install-current-user-原始.ps1`(32)、`…-48.ps1`、`…-小.ps1`(64)、`…-80.ps1`、`…-中.ps1`(96)、`…-112.ps1`、`…-大.ps1`(128)、`…-144.ps1`、`…-160.ps1`、`…-176.ps1`、`…-192.ps1`、`…-208.ps1`、`…-224.ps1`、`…-240.ps1`、`…-256.ps1`
- `调鼠标大小.ps1`：**15 档大小调节菜单**（推荐入口；选完立即生效 + 持久化：写 Run 自启 / CursorBaseSize / Accessibility.CursorSize）
- `切换菜单.ps1`：主菜单（1 原始 / 2 小 / 3 中 / 4 大 / 5 更多尺寸 / 9 还原 / 0 退出）
- `restore-default.ps1` / `完全卸载.ps1`：还原安装前方案（含清除登录自启、方案名、CursorBaseSize/CursorSize 并清理 %LOCALAPPDATA% 主题目录）
- `检查.ps1`：自检（注册表 17 值/文件存在/备份/Run 状态/可加载性）
- `preview.png` / `small-sizes.png`：17 状态总览与小尺寸对照（红色十字为热点校准标记，安装后不显示）
- `anim-gif/`：5 个动效的 GIF 预览
- `SHA256SUMS.txt`：包内文件校验清单

安装脚本会同步写入：
- `HKCU\\Control Panel\\Cursors`（17 个角色路径 + Scheme Source=1 + CursorBaseSize）
- `HKCU\\Software\\Microsoft\\Accessibility`（CursorSize = 对应滑块档位，(px-32)/16+1）
- `HKCU\\Control Panel\\Cursors\\Schemes`（方案名「国风玉兔」= 17 个角色路径按系统顺序拼接，便于在方案列表里识别/恢复）
- `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run`（登录时重新应用所选档位）
- 复制 `.cur/.ani`、安装脚本与 `restore-default.ps1` 到 `%LOCALAPPDATA%\\MousePointerTheme-<slug>`
- 调用系统原生的指针大小接口 `SystemParametersInfo(0x2029)` 并刷新光标（`SPI_SETCURSORS`）：Windows 按「大小 × 显示缩放桶」从 `.cur/.ani` 图层里挑出原生尺寸显示（不放大不模糊）

热点按 32×32 画布标定并等比放大到全部尺寸。

## 安装步骤

**推荐：双击 `JadeCursorSetup.exe`** → 在向导里选光标大小（15 档）与选项（登录自启 / 自动守护 / 立即启动光标管家）→「开始安装」。全程不需要管理员权限；向导会先做 SHA256 完整性校验，失败则拒绝安装。重复运行即「更新 / 修复」，不会覆盖最初的备份。
命令行（脚本化部署）：`JadeCursorSetup.exe --install --size 96 --quiet`（可选 `--autostart 0|1 --guard 0|1 --start 0|1 --logfile <path>`）；`--status [file]` 输出状态；`--uninstall --yes --quiet` 静默卸载。

脚本方式（不使用向导时）：

1. 把整个文件夹解压并保留（还原脚本还要用；`restore-default.ps1` 也会被复制到安装目录一份）。
2. 若这是从网络下载的压缩包：先右键 zip → 属性 → 勾选「解除锁定」再解压；或解压后在 PowerShell 运行 `Get-ChildItem -Recurse | Unblock-File`。
3. 在文件资源管理器里选一个方式：
   - 右键 `切换菜单.ps1` → **使用 PowerShell 运行**（主菜单）；
   - 或右键 `调鼠标大小.ps1` → **使用 PowerShell 运行**（15 档大小调节菜单）；
   - 或直接右键某个 `install-current-user-*.ps1` → **使用 PowerShell 运行**。
4. Windows 若弹出确认，确认是本主题包后允许。
5. 所选尺寸立即生效；之后每次登录会由当前用户的启动项自动重新应用。

不需要管理员权限。首次安装前会把原来的 17 个光标角色值、Scheme Source、CursorBaseSize 与 Accessibility.CursorSize 备份到 `%LOCALAPPDATA%\\MousePointerTheme-<slug>\\cursor-backup.json`。

## 还原 / 完全卸载

**推荐：`JadeCursorSetup.exe` →「卸载 / 还原」→「确认卸载并还原」**（或「设置 → 应用 → 已安装的应用 → 国风玉兔 鼠标主题 → 卸载」）：停止光标管家、移除登录自启与守护配置、从备份还原光标方案与大小、删除主题目录 / 程序目录 / 卸载登记。

脚本方式：右键 `restore-default.ps1`（或 `完全卸载.ps1`，或在 `切换菜单.ps1` 里选 9）：会移除启动项、恢复安装前保存的光标角色值 / Scheme Source / CursorBaseSize / CursorSize、移除方案名「国风玉兔」、并清理 `%LOCALAPPDATA%\\MousePointerTheme-<slug>` 目录。

## 调整大小 / 不要用 Windows 设置里的滑块

- 调大小：右键 `调鼠标大小.ps1`（15 档）或 `切换菜单.ps1` 选 1–5；选完立即生效并写入登录自启。原理是调用 Windows 设置滑块本身使用的指针大小接口（`SystemParametersInfo(0x2029)`），Windows 会从 `.cur` 的 20 档图层里按「大小 × 显示缩放桶」挑出原生尺寸，清晰不模糊。
- **不要在「设置 → 辅助功能 → 鼠标指针和触控」里拖「大小」滑块或改「指针样式」**：Windows 11 会借此把自定义光标方案重置回系统默认（实测：方案名与 17 个路径都会被清掉）。万一被重置：重新运行任一 `install-current-user-*.ps1`（或 `调鼠标大小.ps1`）即可恢复。
- 若系统出现锁屏/解锁后光标变大或变糊：使用「光标管家」时已自动处理（解锁/唤醒后立即重套并每秒守护）；仅用脚本模式时，重新运行一次 `调鼠标大小.ps1` 选回原档即可。

## 自检

右键 `检查.ps1` → **使用 PowerShell 运行**：核对注册表方案/大小/17 角色路径、文件是否存在、备份是否在、Run 自启状态、方案名，以及对 `.cur/.ani` 做一次 LoadCursorFromFile 可加载性检查。

## 预期表现

Arrow、文本选择、链接选择、调整大小类最常用；忙碌、后台运行、不可用、手写、位置选择、人员选择这些角色是否出现取决于应用程序是否请求它们（部分应用会用自带 UI 替代）。动画只在光标处于对应状态时由系统播放，不显示时不耗资源。

## 小尺寸提示

32/48 档采用预乘 alpha 抗锯齿下采样 + 柔和描边增强（无硬阈值灰晕）；日常建议 64×64（小）或更高档位。
"""


def build_windows_theme(manifest_path: Path, output_dir: Path, force: bool = False) -> Path:
    """Create a user-scoped Windows cursor package from the eight approved artworks."""
    if output_dir.exists() and not force:
        raise FileExistsError(f"refusing to overwrite existing Windows package: {output_dir}")
    manifest, cursors = _load_windows_manifest(manifest_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    runtime_sources = {
        state: _runtime_source(manifest_path, cursors[state], state)
        for state in {role.state for role in WINDOWS_CURSOR_ROLES.values()}
    }
    runtime_root = output_dir / "runtime"
    if force and runtime_root.exists():
        import shutil

        shutil.rmtree(runtime_root)
    for state, source in runtime_sources.items():
        _write_runtime_artwork(source, runtime_root, state, manifest_path.parent / cursors[state]["path"])

    for role, role_spec in WINDOWS_CURSOR_ROLES.items():
        state = role_spec.state
        cursor = cursors[state]
        if not isinstance(cursor, dict) or not isinstance(cursor.get("path"), str):
            raise ValueError(f"{state} must define a cursor PNG path")
        hotspot = cursor.get("hotspot")
        if not isinstance(hotspot, list) or len(hotspot) != 2 or not all(isinstance(value, int) for value in hotspot):
            raise ValueError(f"{state} must define a two-integer hotspot")
        source_paths = [manifest_path.parent / cursor["path"]]
        source_paths.extend(runtime_root / str(size) / f"{state}.png" for size in WINDOWS_CURSOR_RESOURCE_SIZES[1:])
        output_cur = write_cur(source_paths, output_dir / f"{role}.cur", (hotspot[0], hotspot[1]))
        parsed = parse_cur(output_cur.read_bytes())
        if [width for width, _height in parsed["sizes"]] != list(WINDOWS_CURSOR_RESOURCE_SIZES):
            raise ValueError(f"{role} CUR is missing a required native size")
    theme_name = str(manifest["theme"].get("name") or "Custom Cursor Theme")
    theme_identifier = str(manifest["theme"].get("identifier") or "")
    theme_slug = _safe_theme_slug(theme_name, theme_identifier)
    install_root_name = f"MousePointerTheme-{theme_slug}"
    animated = frozenset(role for role in WINDOWS_CURSOR_ROLES if (output_dir / f"{role}.ani").is_file())
    for label, size in WINDOWS_CURSOR_VARIANTS.items():
        (output_dir / f"install-current-user-{label}.ps1").write_text(
            _install_script(theme_slug, install_root_name, label, size, cursors, animated), encoding="utf-8-sig"
        )
    (output_dir / "restore-default.ps1").write_text(
        _restore_script(theme_slug, install_root_name), encoding="utf-8-sig"
    )
    (output_dir / "README-Windows.md").write_text(_windows_readme(theme_name), encoding="utf-8")
    theme_info = {
        "format": 1,
        "name": theme_name,
        "identifier": theme_identifier,
        "slug": theme_slug,
        "version": BUNDLE_VERSION,
        "installRootName": install_root_name,
        "schemeName": SCHEME_NAME,
        "roles": {role: role + (".ani" if role in animated else ".cur") for role in WINDOWS_CURSOR_ROLES},
    }
    (output_dir / "theme.json").write_text(json.dumps(theme_info, ensure_ascii=False, indent=2) + chr(10), encoding="utf-8")
    return output_dir


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    try:
        package = build_windows_theme(args.manifest, args.output, args.force)
    except (ValueError, FileExistsError) as error:
        parser.error(str(error))
    print(f"Windows package: {package} ({len(WINDOWS_CURSOR_ROLES)} cursor roles)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
