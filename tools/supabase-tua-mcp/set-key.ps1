$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security

Write-Host 'Conexão Supabase TUA Plataforma — projeto ppnlkjsoxhjrhutzivng.'
Write-Host 'Cole a service_role no prompt abaixo. A entrada não será exibida nem salva em texto puro.'
$secure = Read-Host 'service_role' -AsSecureString
$key = [System.Net.NetworkCredential]::new('', $secure).Password
if ([string]::IsNullOrWhiteSpace($key)) { throw 'Chave vazia. Nada foi salvo.' }

try {
    $parts = $key.Split('.')
    if ($parts.Length -ne 3) { throw 'A chave informada não é um JWT service_role. Nada foi salvo.' }
    $payloadPart = $parts[1].Replace('-', '+').Replace('_', '/')
    $payloadPart += '=' * ((4 - $payloadPart.Length % 4) % 4)
    try {
        $payload = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payloadPart)) | ConvertFrom-Json
    } catch { throw 'A chave informada não é um JWT válido. Nada foi salvo.' }
    if ($payload.role -ne 'service_role') { throw 'A chave não possui a role service_role. Nada foi salvo.' }
    if ($payload.ref -and $payload.ref -ne 'ppnlkjsoxhjrhutzivng') {
        throw 'A chave pertence a outro projeto Supabase. Nada foi salvo.'
    }

    $headers = @{ apikey = $key; Authorization = "Bearer $key"; Accept = 'application/json' }
    try {
        $response = Invoke-WebRequest -Method Get -Uri 'https://ppnlkjsoxhjrhutzivng.supabase.co/auth/v1/admin/users?page=1&per_page=1' -Headers $headers -TimeoutSec 30 -UseBasicParsing
        if ([int]$response.StatusCode -ne 200) { throw 'Resposta inesperada.' }
    } catch {
        $status = 0
        if ($_.Exception.Response -and $_.Exception.Response.StatusCode) { $status = [int]$_.Exception.Response.StatusCode }
        if ($status -eq 401) { throw 'Supabase retornou 401: chave inválida ou revogada. Nada foi salvo.' }
        if ($status -eq 403) { throw 'Supabase retornou 403: a chave não autoriza o endpoint administrativo. Nada foi salvo.' }
        if ($status) { throw "Supabase retornou HTTP $status. Nada foi salvo." }
        throw 'Não foi possível validar a conexão com o Supabase. Nada foi salvo.'
    }

    $secretDirectory = Join-Path $env:USERPROFILE '.codex\secrets'
    $secretPath = Join-Path $secretDirectory 'supabase-tua-plataforma.dpapi'
    $null = New-Item -ItemType Directory -Path $secretDirectory -Force
    $clear = [System.Text.Encoding]::UTF8.GetBytes($key)
    $encrypted = [System.Security.Cryptography.ProtectedData]::Protect(
        $clear, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    [System.IO.File]::WriteAllBytes($secretPath, $encrypted)
    [Array]::Clear($clear, 0, $clear.Length)
    Write-Host 'Conexão validada. Credencial protegida para este usuário do Windows.'
} finally {
    $key = $null
    $secure.Dispose()
}
