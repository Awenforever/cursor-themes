$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot '..\dist\windows'
$files = Get-ChildItem -Path $dir -Filter '*.ps1'
$failed = 0
foreach ($f in $files) {
    $tokens = $null
    $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tokens, [ref]$errors)
    if ($errors.Count -gt 0) {
        Write-Host "FAIL $($f.Name): $($errors[0].Message)"
        $failed++
    } else {
        Write-Host "OK   $($f.Name)"
    }
}
Write-Host "TOTAL: $($files.Count) files, $failed failed"
if ($failed -gt 0) { exit 1 }
