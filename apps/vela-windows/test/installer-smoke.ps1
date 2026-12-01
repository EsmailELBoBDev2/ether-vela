$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../pe.ps1')

$expected = @{ x64 = 0x8664; arm64 = 0xAA64 }[$env:VELA_ARCHITECTURE]
$osArchitecture = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
if ($osArchitecture -ne $env:VELA_ARCHITECTURE) {
  throw "Expected a $env:VELA_ARCHITECTURE runner, got $osArchitecture"
}
$evidence = New-Item -ItemType Directory (Join-Path $env:RUNNER_TEMP 'windows-smoke')
$installer = Join-Path $env:RUNNER_TEMP "installer/Vela-Setup-$env:VELA_VERSION-$env:VELA_ARCHITECTURE.exe"
$app = Join-Path $env:LOCALAPPDATA 'Programs/Vela'
$setupLog = Join-Path $evidence.FullName 'setup.log'
$setup = Start-Process $installer -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
  '/TASKS=""', "/LOG=`"$setupLog`"" -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "Setup exited with $($setup.ExitCode)" }
Assert-VelaPayloadMachine $app $expected | Tee-Object -FilePath (Join-Path $evidence.FullName 'pe-machines.txt')

$env:VELA_DATA_DIR = Join-Path $env:RUNNER_TEMP 'vela-smoke-profile'
$env:VELA_NO_UPDATE_CHECK = '1'
$exe = Join-Path $app 'Vela.exe'
$reportPath = Join-Path $evidence.FullName 'av-report.json'
$probe = Start-Process $exe -ArgumentList '--av-report', "`"$reportPath`"" -PassThru
try {
  if (-not $probe.WaitForExit(30000)) { throw 'AV report timed out' }
  if ($probe.ExitCode -ne 0) { throw "AV report exited with $($probe.ExitCode)" }
  $report = Get-Content -Raw $reportPath | ConvertFrom-Json
  if ($report.libmpv.ffmpeg -notmatch '329157f58' -or $report.libmpv.configuration -notmatch '-Dgpl=false') {
    throw "Expected the pinned LGPL libmpv to load: $($report.libmpv | ConvertTo-Json -Compress)"
  }
} finally {
  if (-not $probe.HasExited) { $probe.Kill() }
  $probe.Dispose()
}

$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222 --mute-audio'
$vela = Start-Process $exe -PassThru
try {
  node (Join-Path $PSScriptRoot 'webview-smoke.mjs') $evidence.FullName
  if ($LASTEXITCODE -ne 0) { throw 'WebView2 smoke failed' }
} finally {
  if (-not $vela.HasExited) {
    $null = $vela.CloseMainWindow()
    if (-not $vela.WaitForExit(5000)) { $vela.Kill($true) }
  }
  $vela.Dispose()
}
