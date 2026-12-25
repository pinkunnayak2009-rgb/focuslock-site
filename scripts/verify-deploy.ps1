param(
    [string]$ReleaseJsonPath = "$PSScriptRoot\..\public\release.json"
)
$ErrorActionPreference = "Stop"

$rel = Get-Content $ReleaseJsonPath -Raw | ConvertFrom-Json
if (-not $rel.available) {
    Write-Output "release.json has available=false (Coming soon / unavailable). Skipping APK checksum check."
    exit 0
}

$tmp = Join-Path $env:TEMP "focuslock-verify.apk"
Invoke-WebRequest -Uri $rel.url -OutFile $tmp -UseBasicParsing
$actualHash = (Get-FileHash -Path $tmp -Algorithm SHA256).Hash.ToLowerInvariant()
Remove-Item $tmp -Force -ErrorAction SilentlyContinue

if ($actualHash -ne $rel.sha256.ToLowerInvariant()) {
    throw "APK integrity mismatch! Expected $($rel.sha256), got $actualHash"
}
Write-Output "APK integrity verified: $actualHash"
