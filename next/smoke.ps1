param([switch]$Exam)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot 'src-tauri')
$previous=$env:TAURI_CONFIG
try {
    $id="app.nkdb.smoke.$([guid]::NewGuid().ToString('N'))"
    if($Exam){$id+=".exam"}
    $dist=if($Exam){"../dist-exam"}else{"../dist"}
    $env:TAURI_CONFIG=@{identifier=$id;app=@{windows=@()};build=@{frontendDist=$dist}}|ConvertTo-Json -Compress -Depth 6
    cargo run --example smoke --features tauri/custom-protocol -j 2
    if($LASTEXITCODE -ne 0){throw "Desktop smoke failed ($LASTEXITCODE)"}
} finally {
    $env:TAURI_CONFIG=$previous
    Pop-Location
}
