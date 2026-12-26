param([switch]$Exam,[switch]$Restart)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot 'src-tauri')
$previous=$env:TAURI_CONFIG
$oldStage=$env:NKDB_SMOKE_STAGE
try {
    $id="app.nkdb.smoke.$([guid]::NewGuid().ToString('N'))"
    if($Exam){$id+=".exam"}
    $dist=if($Exam){"../dist-exam"}else{"../dist"}
    $env:TAURI_CONFIG=@{identifier=$id;app=@{windows=@()};build=@{frontendDist=$dist}}|ConvertTo-Json -Compress -Depth 6
    $stages=if($Restart){'seed','restore'}else{'normal'}
    foreach($stage in $stages){
        $env:NKDB_SMOKE_STAGE=$stage
        cargo run --example smoke --features tauri/custom-protocol -j 2
        if($LASTEXITCODE -ne 0){throw "Desktop smoke failed ($stage, $LASTEXITCODE)"}
    }
} finally {
    $env:NKDB_SMOKE_STAGE=$oldStage
    $env:TAURI_CONFIG=$previous
    Pop-Location
}
