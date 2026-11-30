$ErrorActionPreference = 'Stop'
if (-not [Console]::IsOutputRedirected) { throw 'Use o conector local para acessar a credencial.' }
Add-Type -AssemblyName System.Security
$secretPath = Join-Path $env:USERPROFILE '.codex\secrets\supabase-tua-plataforma.dpapi'
if (-not (Test-Path -LiteralPath $secretPath -PathType Leaf)) { exit 1 }
try {
    $encrypted = [System.IO.File]::ReadAllBytes($secretPath)
    $clear = [System.Security.Cryptography.ProtectedData]::Unprotect(
        $encrypted, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($clear))
    [Array]::Clear($clear, 0, $clear.Length)
} catch { exit 1 }
