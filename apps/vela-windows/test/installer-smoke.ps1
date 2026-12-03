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
$exe = Join-Path $app 'Vela.exe'
$runtimeKey = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$installed = Get-ItemPropertyValue -Name pv -ErrorAction SilentlyContinue -Path @(
  "HKLM:\SOFTWARE\WOW6432Node\$runtimeKey", "HKCU:\SOFTWARE\$runtimeKey"
) | Where-Object { $_ -and $_ -ne '0.0.0.0' }
if (-not $installed) {
  # Microsoft's Evergreen bootstrapper selects the OS architecture.
  $bootstrapper = Join-Path $env:RUNNER_TEMP 'MicrosoftEdgeWebview2Setup.exe'
  Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrapper
  $signature = Get-AuthenticodeSignature $bootstrapper
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation') {
    throw 'Invalid WebView2 bootstrapper signature'
  }
  $bootstrap = Start-Process $bootstrapper -ArgumentList '/silent', '/install' -PassThru
  try {
    if (-not $bootstrap.WaitForExit(120000)) { throw 'WebView2 bootstrapper timed out' }
    if ($bootstrap.ExitCode -ne 0) { throw "WebView2 bootstrapper exited with $($bootstrap.ExitCode)" }
  } finally {
    if (-not $bootstrap.HasExited) { $bootstrap.Kill($true) }
    $bootstrap.Dispose()
  }
}

$setup = Start-Process $installer -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
  '/TASKS=""', "/LOG=`"$setupLog`"" -PassThru
try {
  # Inno launches Vela after a silent install. Wait for Setup itself, not its process tree.
  if (-not $setup.WaitForExit(120000)) { throw 'Setup timed out' }
  if ($setup.ExitCode -ne 0) { throw "Setup exited with $($setup.ExitCode)" }
  Assert-VelaPayloadMachine $app $expected | Tee-Object -FilePath (Join-Path $evidence.FullName 'pe-machines.txt')

  # Setup uses Explorer to reopen the app. Relaunch from this shell so Vela and
  # WebView2 inherit the temporary user profile and muted smoke configuration.
  Get-Process -Name Vela -ErrorAction SilentlyContinue | Where-Object Path -eq $exe | ForEach-Object {
    $null = $_.CloseMainWindow()
    if (-not $_.WaitForExit(5000)) { $_.Kill($true) }
    $_.Dispose()
  }
  $env:VELA_DATA_DIR = Join-Path $env:RUNNER_TEMP 'vela-smoke-profile'
  $env:VELA_NO_UPDATE_CHECK = '1'

  $reportPath = Join-Path $evidence.FullName 'av-report.json'
  $probe = Start-Process $exe -ArgumentList '--av-report', "`"$reportPath`"" -PassThru
  try {
    if (-not $probe.WaitForExit(30000)) { throw 'AV report timed out' }
    if ($probe.ExitCode -ne 0) { throw "AV report exited with $($probe.ExitCode)" }
    $report = Get-Content -Raw $reportPath | ConvertFrom-Json
    if ($report.libmpv.version -notmatch 'c2a42f414' -or $report.libmpv.ffmpeg -notmatch '329157f58' -or
        $report.libmpv.configuration -notmatch '-Dgpl=false') {
      throw "Expected the pinned LGPL libmpv to load: $($report.libmpv | ConvertTo-Json -Compress)"
    }
  } finally {
    if (-not $probe.HasExited) { $probe.Kill() }
    $probe.Dispose()
  }

  $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--mute-audio'
  $vela = Start-Process $exe -ArgumentList '--ui-smoke', "`"$($evidence.FullName)`"" -PassThru
  if (-not $vela.WaitForExit(90000)) { throw 'WebView2 smoke timed out' }
  $uiReport = Get-Content -Raw (Join-Path $evidence.FullName 'webview.json') | ConvertFrom-Json
  if ($uiReport.error) { throw $uiReport.error }
  if ($uiReport.processMachine -ne 0 -or $uiReport.nativeMachine -ne $expected) {
    throw "Expected native WebView2: $($uiReport | ConvertTo-Json -Compress)"
  }
  'WebView2 {0}: native machine 0x{1:X4}' -f $uiReport.browserVersion, $uiReport.nativeMachine |
    Tee-Object -Append -FilePath (Join-Path $evidence.FullName 'pe-machines.txt')
} finally {
  if (-not $setup.HasExited) { $setup.Kill($true) }
  $setup.Dispose()
  if ($vela) {
    if (-not $vela.HasExited) {
      $null = $vela.CloseMainWindow()
      if (-not $vela.WaitForExit(5000)) { $vela.Kill($true) }
    }
    $vela.Dispose()
  }
}
