function Assert-PeMachine([string]$Path, [uint16]$Expected) {
  $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($Path))
  try {
    if ($reader.ReadUInt16() -ne 0x5A4D) { throw "Invalid DOS header: $Path" }
    $reader.BaseStream.Position = 0x3C
    $reader.BaseStream.Position = $reader.ReadUInt32()
    if ($reader.ReadUInt32() -ne 0x00004550) { throw "Invalid PE signature: $Path" }
    $actual = $reader.ReadUInt16()
    if ($actual -ne $Expected) {
      throw ("Wrong PE machine for {0}: 0x{1:X4}, expected 0x{2:X4}" -f $Path, $actual, $Expected)
    }
    "{0}: PE machine 0x{1:X4}" -f $Path, $actual
  } finally {
    $reader.Dispose()
  }
}

function Assert-VelaPayloadMachine([string]$Folder, [uint16]$Expected) {
  foreach ($name in @("Vela.exe", "coreclr.dll", "libmpv-2.dll", "WebView2Loader.dll")) {
    Assert-PeMachine (Join-Path $Folder $name) $Expected
  }
}
