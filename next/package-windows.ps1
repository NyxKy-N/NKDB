# From the repository root with Windows x64 PowerShell 7
# npm ci --prefix desktop
# npm ci --prefix tools/collab
# npm ci --prefix next
# pwsh -File next/package-windows.ps1
# -PrebuiltWeb uses already tested next/dist and next/dist-exam.
param(
    [switch]$PrebuiltWeb,
    [ValidateSet('both','standard','exam')][string]$Edition='both'
)
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    if ((rustc -vV) -notcontains 'host: x86_64-pc-windows-msvc') {
        throw 'Use an x86_64-pc-windows-msvc Rust host'
    }
    $reader='../desktop/node_modules/electron/dist'
    $archiveTool='../desktop/node_modules/electron-winstaller/vendor/7z-x64.exe'
    if (!(Test-Path "$reader/electron.exe") -or !(Test-Path $archiveTool)) {
        throw 'Run npm ci --prefix desktop from the repository root first'
    }
    $config=Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json
    $version=$config.version
    $out=New-Item -ItemType Directory -Force -Path release
    $target=(cargo metadata --manifest-path src-tauri/Cargo.toml --format-version 1 --no-deps | ConvertFrom-Json).target_directory
    if (!$target) {throw 'Cannot determine cargo target directory'}
    foreach ($kind in 'standard','exam') {
        if ($Edition -ne 'both' -and $Edition -ne $kind) {continue}
        $options=@('build','--bundles','nsis')
        $name=$config.productName
        $dist='dist'
        if ($kind -eq 'exam') {
            $name=(Get-Content src-tauri/tauri.exam.conf.json -Raw | ConvertFrom-Json).productName
            $dist='dist-exam'
            $options+=@('--config','src-tauri/tauri.exam.conf.json')
        }
        $patch=@{mainBinaryName=$name}
        if ($PrebuiltWeb) {
            if (!(Test-Path "$dist/assets/js/next.js")) {throw "Missing $dist"}
            $patch.build=@{beforeBuildCommand=$null}
        }
        $options+=@('--config',($patch | ConvertTo-Json -Compress),'--','--locked')
        $since=[DateTime]::UtcNow
        node node_modules/@tauri-apps/cli/tauri.js @options
        if ($LASTEXITCODE -ne 0) {throw "$kind Tauri build failed"}
        # The Windows platform config owns both associations, including 4.x
        # upgrades. Reject packaging if a CLI/config change bypasses our hooks.
        $installer=Get-Content -LiteralPath "$target/release/nsis/x64/installer.nsi" -Raw
        if ($installer -notmatch '(?im)^\s*!include\s+"[^"]*associations\.nsh"' -or
            $installer -match '(?im)^\s*!insertmacro\s+APP_(UN)?ASSOCIATE\b' -or
            !$installer.Contains(('!define MAINBINARYNAME "{0}"' -f $name))) {
            throw "$kind NSIS application or association policy mismatch"
        }
        $bundle=Get-Item -LiteralPath "$target/release/bundle/nsis/${name}_${version}_x64-setup.exe"
        if ($bundle.LastWriteTimeUtc -lt $since) {throw 'Stale NSIS output'}
        $entries=& $archiveTool l -slt $bundle.FullName
        if ($LASTEXITCODE -ne 0) {throw 'NSIS listing failed'}
        foreach ($file in @("$name.exe",'reader\electron.exe','reader\icudtl.dat','reader\resources.pak','reader\locales\en-US.pak')) {
            if ($entries -notcontains "Path = $file") {throw "Missing NSIS entry $file"}
        }
        & $archiveTool t $bundle.FullName | Select-Object -Last 5
        if ($LASTEXITCODE -ne 0) {throw 'NSIS archive test failed'}
        $dest=Join-Path $out.FullName "$($name.Replace(' ','-'))-$version-windows-x64-setup.exe"
        Copy-Item -LiteralPath $bundle.FullName -Destination $dest -Force
        Get-FileHash -LiteralPath $dest -Algorithm SHA256
    }
} finally {
    Pop-Location
}
