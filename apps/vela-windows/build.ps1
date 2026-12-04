<#
  Build the Vela for Windows installer.

    ./build.ps1 -Version 0.2.7 -Ui <web release folder> [-Output <dir>] [-Architecture x64|arm64]

  -Ui is the root of a Vela web release (the folder tools/release/build.ts packs: index.html, _expo,
  assets, player, skins, routes.json, ...), so the desktop app ships the same UI bytes as the web.
  libmpv is the LGPL build of mpv-winbuild-cmake (mpv -Dgpl=false; FFmpeg without --enable-gpl or
  --enable-nonfree, LGPLv3 through --enable-version3), pinned by SHA-256 and audited before packaging:
  a GPL libmpv (shinchiro's default build links x264/x265, rubberband and dvdnav) is refused. Its
  publisher keeps releases for about two weeks, so pass -MpvArchive with a kept copy of the pinned
  archive (same hash) once the URL is gone. Needs .NET 8 SDK, Inno Setup 6 (iscc) and tar (bsdtar,
  which ships with Windows 10+ and reads .7z). See PLAYBACK.md.
#>
param(
  [string]$Version,
  [Parameter(Mandatory = $true)][string]$Ui,
  [string]$Output = (Join-Path $PSScriptRoot "dist"),
  [ValidateSet("x64", "arm64")][string]$Architecture = "x64",
  [string]$MpvArchive,
  [string]$CertificateProfileName,
  [string]$SigningAccountName = $env:VELA_SIGNING_ACCOUNT,
  [string]$SignTool = "signtool.exe",
  [string]$SigningDlib = $env:VELA_SIGNING_DLIB
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$targets = @{
  x64 = @{
    Mpv = "x86_64"
    Sha256 = "47540e48af9918f044688cb178d9e89d348f4c11868ad67bced3bc074abff8a9"
    Machine = 0x8664
    InstallOn = "x64compatible"
  }
  arm64 = @{
    Mpv = "aarch64"
    Sha256 = "f57735bb1fe2e2f770803fd1c09015638d787765c3863967a2212039f9ed8ecb"
    Machine = 0xAA64
    InstallOn = "arm64"
  }
}
$Architecture = $Architecture.ToLowerInvariant()
$target = $targets[$Architecture]
$MpvUrl = "https://github.com/zhongfly/mpv-winbuild/releases/download/2026-11-22-c2a42f414f/mpv-dev-lgpl-$($target.Mpv)-20261122-git-c2a42f414f.7z"
. (Join-Path $PSScriptRoot "pe.ps1")

if (-not $Version) {
  $Version = (Get-Content (Join-Path $Ui "app.version.json") -Raw | ConvertFrom-Json).version
}
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must be x.y.z" }
if (-not (Test-Path (Join-Path $Ui "index.html"))) { throw "$Ui is not a Vela web release (no index.html)" }
foreach ($required in @("_expo", "player", "skins", "routes.json")) {
  if (-not (Test-Path (Join-Path $Ui $required))) { throw "$Ui is missing $required" }
}

# Install Microsoft.Trusted.Signing.Client (or Microsoft.ArtifactSigning.Client),
# set VELA_SIGNING_DLIB to its x64 Azure.CodeSigning.Dlib.dll, and authenticate
# with Azure CLI (az login). Supply the account through VELA_SIGNING_ACCOUNT.
if ($CertificateProfileName) {
  if ([string]::IsNullOrWhiteSpace($SigningAccountName)) { throw "Set VELA_SIGNING_ACCOUNT or -SigningAccountName" }
  if (-not (Get-Command $SignTool -ErrorAction SilentlyContinue)) { throw "SignTool not found: $SignTool" }
  if (-not $SigningDlib -or -not (Test-Path $SigningDlib)) { throw "Set -SigningDlib to the x64 Azure.CodeSigning.Dlib.dll" }
}
function Sign-VelaFile([string]$File) {
  if (-not $CertificateProfileName) { return }
  & $SignTool sign /v /fd SHA256 /tr "http://timestamp.acs.microsoft.com" /td SHA256 /dlib $SigningDlib /dmdf $metadata $File
  if ($LASTEXITCODE -ne 0) { throw "Signing failed: $File" }
  & $SignTool verify /pa /v $File
  if ($LASTEXITCODE -ne 0) { throw "Signature verification failed: $File" }
}

$work = Join-Path $PSScriptRoot "obj\package-$Architecture"
$publish = Join-Path $work "Vela"
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $publish, $Output | Out-Null

$metadata = Join-Path $work "metadata.json"
if ($CertificateProfileName) {
  @{
    Endpoint = "https://eus.codesigning.azure.net/"
    CodeSigningAccountName = $SigningAccountName
    CertificateProfileName = $CertificateProfileName
  } | ConvertTo-Json | Set-Content -Encoding UTF8 $metadata
}

dotnet publish (Join-Path $PSScriptRoot "Vela.Windows.csproj") -c Release -r "win-$Architecture" --self-contained true `
  -p:Version=$Version -p:DebugType=none -o $publish
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }

$archive = Join-Path $work "mpv.7z"
if ($MpvArchive) { Copy-Item $MpvArchive $archive } else { Invoke-WebRequest -UseBasicParsing $MpvUrl -OutFile $archive }
$hash = (Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -ne $target.Sha256) { throw "libmpv archive hash mismatch: $hash" }
tar -xf $archive -C $work libmpv-2.dll
if ($LASTEXITCODE -ne 0) { throw "could not extract libmpv-2.dll" }
# mpv records its meson options in the library; FFmpeg's GPL encoders leave their banners.
$library = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes((Join-Path $work "libmpv-2.dll")))
if ($library.IndexOf("-Dgpl=false") -lt 0) { throw "libmpv-2.dll is not an LGPL build (-Dgpl=false absent)" }
foreach ($marker in @("x265 (build", "librubberband")) {
  if ($library.IndexOf($marker) -ge 0) { throw "libmpv-2.dll links a GPL component ($marker)" }
}
Copy-Item (Join-Path $work "libmpv-2.dll") $publish
Assert-VelaPayloadMachine $publish $target.Machine
$notices = Join-Path $publish "licenses"
New-Item -ItemType Directory -Force $notices | Out-Null
Copy-Item (Join-Path $PSScriptRoot "licenses\*") $notices

Copy-Item -Recurse $Ui (Join-Path $publish "ui")

Sign-VelaFile (Join-Path $publish "Vela.exe")

$iscc = $null
$found = Get-Command iscc -ErrorAction SilentlyContinue
if ($found) { $iscc = $found.Source }
if (-not $iscc) { $iscc = Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe" }
if (-not (Test-Path $iscc)) { $iscc = Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe" }
if (-not (Test-Path $iscc)) { $iscc = Join-Path $env:LOCALAPPDATA "Programs\Inno\ISCC.exe" }
if (-not (Test-Path $iscc)) { throw "Inno Setup 6 not found; add ISCC.exe to PATH" }
& $iscc "/DVersion=$Version" "/DSource=$publish" "/DOutput=$Output" "/DArchitecture=$Architecture" `
  "/DInstallOn=$($target.InstallOn)" (Join-Path $PSScriptRoot "installer\vela.iss")
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }
$installerName = "Vela-Setup-$Version-$Architecture.exe"
$installer = Join-Path $Output $installerName
# Inno Setup 6 uses an x86 bootstrapper, including for ARM64 payloads.
Assert-PeMachine $installer 0x014C
Sign-VelaFile $installer
$checksum = "$((Get-FileHash $installer -Algorithm SHA256).Hash.ToLowerInvariant())  $installerName"
[IO.File]::WriteAllText("$installer.sha256", "$checksum`n", [Text.Encoding]::ASCII)
"$installer"
$checksum
