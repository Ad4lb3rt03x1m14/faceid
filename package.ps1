param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Lista explícita: nunca empacotar a raiz por wildcard, pois contém segredos/fotos.
$files = @(
    '.env.example', '.gitignore', 'package.json', 'README.md',
    'start.ps1', 'INICIAR.cmd', 'VALIDAR-NA-AREA-DE-TESTE.md', 'package.ps1',
    'src/face.mjs', 'src/server.mjs', 'src/edge.mjs',
    'public/index.html', 'public/app.js', 'public/style.css',
    'test/face.test.mjs', 'test/frontend.test.mjs', 'test/edge.test.mjs', 'data/referencias/LEIA-ME.txt'
)
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$outputDirectory = Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'package.json') -Raw | ConvertFrom-Json).version
$archivePath = Join-Path $outputDirectory "azure-face-demo-$version-windows-$stamp.zip"
$archive = [System.IO.Compression.ZipFile]::Open($archivePath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($relative in $files) {
        $source = Join-Path $PSScriptRoot $relative
        if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Arquivo esperado ausente: $relative" }
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive, $source, "azure-face-demo/$relative", [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
    }
}
finally { $archive.Dispose() }

$inspection = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
try {
    $actual = @($inspection.Entries | ForEach-Object { $_.FullName })
    $expected = @($files | ForEach-Object { "azure-face-demo/$_" })
    $difference = Compare-Object -ReferenceObject $expected -DifferenceObject $actual
    if ($difference) { throw 'O conteúdo do ZIP difere da lista autorizada.' }
}
finally { $inspection.Dispose() }

$hash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
$hashPath = "$archivePath.sha256"
[System.IO.File]::WriteAllText($hashPath, "$hash  $([System.IO.Path]::GetFileName($archivePath))`n", [System.Text.Encoding]::ASCII)
Write-Host "Pacote: $archivePath"
Write-Host "Arquivos: $($files.Count); sem credenciais, fotos ou runtime Node."
Write-Host "SHA256: $hash"
