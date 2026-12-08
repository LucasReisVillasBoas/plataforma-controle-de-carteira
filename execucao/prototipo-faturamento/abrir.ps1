[CmdletBinding()]
param([switch]$SemNavegador)
$ErrorActionPreference = 'Stop'
$url = 'http://127.0.0.1:8764'
$nodeBin = @(
    "$env:APPDATA/fnm/node-versions/v22.23.1/installation/node.exe"
    "$env:USERPROFILE/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe"
    (Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
) | Where-Object {$_ -and (Test-Path -LiteralPath $_)} | Select-Object -First 1
if (!$nodeBin) {throw 'Node.js 22.13 ou superior necessario.'}
function Test-Central {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2
        return $response.StatusCode -eq 200 -and $response.Content.Contains('<title>Faturamento')
    } catch { return $false }
}
if (!(Test-Central)) {
    $entry = Join-Path $PSScriptRoot 'servidor.cjs'
    $server = Start-Process -FilePath $nodeBin -ArgumentList ('"'+$entry+'"') -WindowStyle Hidden -PassThru
    for ($attempt=0; $attempt -lt 12; $attempt++) {
        Start-Sleep -Milliseconds 400
        if (Test-Central) {break}
        if ($server.HasExited) {throw 'Servidor indisponivel. Confira a porta 8764.'}
    }
}
if (!(Test-Central)) {throw 'A central ainda nao respondeu.'}
if (!$SemNavegador) {Start-Process $url}
Write-Output $url
