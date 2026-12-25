param(
    [Parameter(Mandatory = $true)]
    [string]$ApkPath,

    [string]$Repo = "pinkunnayak2009-rgb/focuslock-site",
    [string]$AppName = "FocusLock",
    [string[]]$Changelog = @(
        "Signed Android release build."
    )
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $ApkPath)) {
    throw "APK not found: $ApkPath"
}

$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$bt = Get-ChildItem "$sdk\build-tools" | Sort-Object Name -Descending | Select-Object -First 1
if (-not $bt) { throw "Android SDK build-tools not found under $sdk" }

$aapt2 = Join-Path $bt.FullName "aapt2.exe"
$apksigner = Join-Path $bt.FullName "apksigner.bat"
$gh = "C:\Program Files\GitHub CLI\gh.exe"
if (-not (Test-Path $gh)) { $gh = "gh" }

# 1. Inspect APK metadata & reject debug-signed builds
$certOut = & $apksigner verify --print-certs $ApkPath 2>&1
if ($LASTEXITCODE -ne 0) {
    throw "APK signature verification failed:`n$certOut"
}
if ($certOut -match "CN=Android Debug") {
    throw "Refusing to publish: APK is signed with Android Debug keystore. Sign with a private release keystore first."
}
$certLine = ($certOut | Select-String "certificate SHA-256 digest:" | Select-Object -First 1).ToString()
$certFingerprint = ($certLine -split ":")[-1].Trim()

$badging = & $aapt2 dump badging $ApkPath
$pkgLine = ($badging | Select-String "^package:" | Select-Object -First 1).ToString()
$versionName = ([regex]::Match($pkgLine, "versionName='([^']+)'")).Groups[1].Value
$versionCode = [int]([regex]::Match($pkgLine, "versionCode='([^']+)'")).Groups[1].Value
$minSdkLine = ($badging | Select-String "^(?:minSdkVersion|sdkVersion):" | Select-Object -First 1).ToString()
$minSdk = ([regex]::Match($minSdkLine, "(?:minSdkVersion|sdkVersion):'([^']+)'")).Groups[1].Value

# 2. Compute SHA-256 and size
$sha256 = (Get-FileHash -Path $ApkPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sizeBytes = (Get-Item $ApkPath).Length
$sizeMb = [math]::Round($sizeBytes / 1048576, 2)

# 3. Stage versioned APK + stable FocusLock.apk alias in temp dir and create GitHub Release
$stageDir = Join-Path $env:TEMP "focuslock-release-stage"
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
$versionedApk = Join-Path $stageDir "$AppName-$versionName.apk"
$stableApk = Join-Path $stageDir "$AppName.apk"
Copy-Item $ApkPath $versionedApk -Force
Copy-Item $ApkPath $stableApk -Force

$tag = "v$versionName-$versionCode"
$notes = ($Changelog | ForEach-Object { "- $_" }) -join "`n"
& $gh release create $tag $versionedApk $stableApk --repo $Repo --title "$AppName v$versionName" --notes $notes
if ($LASTEXITCODE -ne 0) { throw "gh release create failed" }

# 4. Write public/release.json and commit
$releaseUrl = "https://github.com/$Repo/releases/latest/download/$AppName.apk"
$releaseObj = [ordered]@{
    available       = $true
    comingSoon      = $false
    appName         = $AppName
    version         = $versionName
    versionCode     = $versionCode
    minAndroid      = "API $minSdk+"
    sizeBytes       = $sizeBytes
    sizeLabel       = "$sizeMb MB"
    date            = (Get-Date).ToString("yyyy-MM-dd")
    sha256          = $sha256
    certFingerprint = $certFingerprint
    changelog       = $Changelog
    url             = $releaseUrl
    githubRepo      = $Repo
}

$siteRoot = Split-Path -Parent $PSScriptRoot
$releaseJsonPath = Join-Path $siteRoot "public\release.json"
$releaseObj | ConvertTo-Json -Depth 4 | Set-Content -Path $releaseJsonPath -Encoding UTF8

Push-Location $siteRoot
try {
    git add public/release.json
    git commit -m "Release $AppName v$versionName ($versionCode)"
} finally {
    Pop-Location
}

Write-Output "Published $tag -> $releaseUrl (SHA-256: $sha256)"
