param(
    [string]$NodePath = $env:AZURE_FACE_NODE_PATH,
    [switch]$CheckRuntime
)

$ErrorActionPreference = 'Stop'

function Find-NodeRuntime {
    if ($NodePath) {
        if (-not (Test-Path -LiteralPath $NodePath -PathType Leaf)) {
            throw 'O caminho informado em -NodePath ou AZURE_FACE_NODE_PATH não existe.'
        }
        return (Resolve-Path -LiteralPath $NodePath).Path
    }

    $portableNode = Join-Path $PSScriptRoot 'runtime\node.exe'
    if (Test-Path -LiteralPath $portableNode -PathType Leaf) { return $portableNode }

    $nodeCommand = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($nodeCommand) { return $nodeCommand.Source }

    # O runtime do Codex pode estar disponível sem constar no PATH do PowerShell.
    $runtimeRoot = Join-Path $env:ProgramFiles 'WindowsApps'
    $runtimeFolders = Get-ChildItem -LiteralPath $runtimeRoot -Directory `
        -Filter 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending
    foreach ($folder in $runtimeFolders) {
        $candidate = Join-Path $folder.FullName 'dependencies\node\bin\node.exe'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
    }

    throw 'Node não localizado. Informe o caminho de um Node já disponível: .\start.ps1 -NodePath "C:\caminho\node.exe". Nenhum componente foi instalado.'
}

try {
    $nodeExecutable = Find-NodeRuntime
    $versionText = & $nodeExecutable --version
    if ($LASTEXITCODE -ne 0 -or $versionText -notmatch '^v(\d+)\.(\d+)\.') {
        throw 'Não foi possível executar o Node selecionado.'
    }
    if ([int]$Matches[1] -lt 22 -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -lt 16)) {
        throw 'Este exemplo exige Node.js 22.16 ou superior.'
    }
    Write-Host "Node encontrado: $versionText"
    if ($CheckRuntime) { return }

    Push-Location -LiteralPath $PSScriptRoot
    try {
        if (-not (Test-Path -LiteralPath '.env' -PathType Leaf)) {
            Copy-Item -LiteralPath '.env.example' -Destination '.env'
            throw 'Arquivo .env criado a partir do modelo. Preencha AZURE_FACE_ENDPOINT e AZURE_FACE_KEY e execute .\start.ps1 novamente.'
        }
        & $nodeExecutable --env-file=.env src/server.mjs
        $serverExitCode = $LASTEXITCODE
    }
    finally { Pop-Location }
    exit $serverExitCode
}
catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
