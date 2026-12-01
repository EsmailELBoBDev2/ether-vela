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
$env:VELA_DATA_DIR = Join-Path $env:RUNNER_TEMP 'vela-smoke-profile'
$env:VELA_NO_UPDATE_CHECK = '1'
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222 --mute-audio'
$exe = Join-Path $app 'Vela.exe'
$setup = Start-Process $installer -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
  '/TASKS=""', "/LOG=`"$setupLog`"" -PassThru
try {
  # Inno launches Vela after a silent install. Wait for Setup itself, not its process tree.
  if (-not $setup.WaitForExit(120000)) { throw 'Setup timed out' }
  if ($setup.ExitCode -ne 0) { throw "Setup exited with $($setup.ExitCode)" }
  Assert-VelaPayloadMachine $app $expected | Tee-Object -FilePath (Join-Path $evidence.FullName 'pe-machines.txt')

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

  node (Join-Path $PSScriptRoot 'webview-smoke.mjs') $evidence.FullName
  if ($LASTEXITCODE -ne 0) { throw 'WebView2 smoke failed' }

  Add-Type @"
using System.Runtime.InteropServices;
public static class ProcessMachine {
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool IsWow64Process2(System.IntPtr process, out ushort guest, out ushort native);
}
"@
  $browserId = Get-NetTCPConnection -LocalPort 9222 -State Listen |
    Select-Object -ExpandProperty OwningProcess -Unique
  $browser = Get-Process -Id $browserId
  if ($browser.ProcessName -ne 'msedgewebview2') { throw 'The DevTools listener does not belong to the WebView2 Runtime' }
  [uint16]$guest = 0
  [uint16]$native = 0
  if (-not [ProcessMachine]::IsWow64Process2($browser.Handle, [ref]$guest, [ref]$native) -or
      $guest -ne 0 -or $native -ne $expected) {
    throw ('Expected native WebView2 0x{0:X4}, got guest 0x{1:X4} on 0x{2:X4}' -f $expected, $guest, $native)
  }
  'WebView2 runtime: native machine 0x{0:X4}' -f $native |
    Tee-Object -Append -FilePath (Join-Path $evidence.FullName 'pe-machines.txt')
} finally {
  if (-not $setup.HasExited) { $setup.Kill($true) }
  $setup.Dispose()
  Get-Process -Name Vela -ErrorAction SilentlyContinue | Where-Object Path -eq $exe | ForEach-Object {
    $null = $_.CloseMainWindow()
    if (-not $_.WaitForExit(5000)) { $_.Kill($true) }
    $_.Dispose()
  }
}
