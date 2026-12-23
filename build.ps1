# Builds Strata and its single offline installer into release\.
#   .\build.ps1          build
#   .\build.ps1 -Test    run the tests first
param([switch]$Test)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (-not (Test-Path node_modules)) { npm ci; if ($LASTEXITCODE) { throw 'npm failed' } }
    npm run -s assets; if ($LASTEXITCODE) { throw 'Collecting assets failed' }
    if ($Test) {
        $ErrorActionPreference = 'Continue'
        npm test; if ($LASTEXITCODE) { throw 'Engine tests failed' }
        npm run -s build
        Push-Location src-tauri; cargo test; $code = $LASTEXITCODE; Pop-Location
        if ($code) { throw 'App tests failed' }
        $ErrorActionPreference = 'Stop'
    }
    node scripts/notices.mjs; if ($LASTEXITCODE) { throw 'Collecting licences failed' }
    # Without this, the program carries the paths, and so the user name, of this PC.
    $cargo = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $HOME '.cargo' }
    $env:CARGO_ENCODED_RUSTFLAGS = @("--remap-path-prefix=$HOME=home", "--remap-path-prefix=$PSScriptRoot=strata", "--remap-path-prefix=$cargo=cargo") -join [char]0x1f
    $ErrorActionPreference = 'Continue' # cargo reports progress on the error stream
    npx tauri build; if ($LASTEXITCODE) { throw 'Building the app failed' }
    $ErrorActionPreference = 'Stop'
    Push-Location src-tauri
    $target = (cargo metadata --format-version 1 --no-deps | ConvertFrom-Json).target_directory
    Pop-Location
    New-Item -ItemType Directory -Force release | Out-Null
    $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
    Copy-Item (Join-Path $target "release\bundle\nsis\Strata_${version}_x64-setup.exe") release\Strata-Setup.exe -Force
    Get-ChildItem release | Select-Object Name, @{ n = 'MB'; e = { [math]::Round($_.Length / 1MB, 1) } }
}
finally { Remove-Item Env:CARGO_ENCODED_RUSTFLAGS -ErrorAction SilentlyContinue; Pop-Location }
