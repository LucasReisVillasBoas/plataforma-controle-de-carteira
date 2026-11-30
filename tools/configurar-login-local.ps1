$ErrorActionPreference = 'Stop'
$ref = 'ppnlkjsoxhjrhutzivng'
$path = Join-Path (Split-Path $PSScriptRoot) '.env.local'
$Host.UI.RawUI.WindowTitle = 'TUA Seguros | Ativar login local'
Write-Host 'No Supabase da TUA, abra Settings > API Keys e copie Publishable key ou anon public.'
Write-Host 'Apenas a chave publica do navegador e aceita.'
while ($true) {
    $key = (Read-Host 'Chave publica da TUA' -MaskInput).Trim()
    if (!$key) { return }
    $valid = $key -cmatch '^sb_publishable_[A-Za-z0-9_-]+$'
    if (!$valid -and $key -cmatch '^[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$') {
        try {
            $encoded = $Matches[1].Replace('-', '+').Replace('_', '/')
            $encoded += '=' * ((4 - $encoded.Length % 4) % 4)
            $claims = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded)) | ConvertFrom-Json
            $valid = $claims.role -ceq 'anon' -and $claims.ref -ceq $ref
        } catch { $valid = $false }
    }
    if (!$valid) { Write-Host 'Use Publishable key ou anon public do projeto TUA.'; continue }
    try {
        $settings = Invoke-RestMethod -Uri "https://$ref.supabase.co/auth/v1/settings" -Headers @{apikey=$key} -MaximumRedirection 0 -TimeoutSec 15
    } catch { Write-Host 'O Supabase da TUA nao aceitou a chave ou esta inacessivel.'; continue }
    if (!$settings.external.email) { Write-Host 'O login por e-mail esta desativado no Supabase.'; break }
    $lines = if (Test-Path -LiteralPath $path) { [IO.File]::ReadAllLines($path) }
    $remaining = @($lines | Where-Object { $null -ne $_ -and $_ -notmatch '^\s*(export\s+)?VITE_SUPABASE_PUBLISHABLE_KEY\s*=' })
    [IO.File]::WriteAllLines($path, [string[]]($remaining + "VITE_SUPABASE_PUBLISHABLE_KEY=$key"))
    Write-Host 'Login configurado. Atualize http://127.0.0.1:5173/ e entre com seu e-mail.'
    break
}
Read-Host 'Pressione Enter para fechar' | Out-Null
