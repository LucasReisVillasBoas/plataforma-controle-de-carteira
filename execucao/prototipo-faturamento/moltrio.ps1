[CmdletBinding()]
param([long]$Policy = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$baseUrl = 'https://tuaseguros-insurance.moltrio.com.br/api/v1'
$profilePath = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.env.moltrio'
$secret = ConvertTo-SecureString (Get-Content -Raw -Encoding ASCII -LiteralPath $profilePath).Trim()
$raw = [Net.NetworkCredential]::new('', $secret).Password.Trim() -replace '^(?i:Basic)\s+', ''
$headers = @{Accept='application/json';Authorization=('Basic '+$raw)}
function Read-Route([string]$route){
    $res = Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl+$route) -Headers $headers -MaximumRedirection 0 -TimeoutSec 100
    return ($res.Content | ConvertFrom-Json)
}
try {
    if ($Policy -gt 0) {
        $data = Read-Route ('/policies/'+$Policy)
        $policies = @($data.policies | Where-Object { [long]$_.id -eq $Policy })
        if ($policies.Count -ne 1 -or !$policies[0].PSObject.Properties['pending_invoices']) {throw 'Unexpected policy response'}
        $pending = @($policies[0].pending_invoices | Where-Object {$_} | Select-Object due_date,scope_month,still_pending)
        ConvertTo-Json -InputObject @{pending=$pending} -Depth 5 -Compress
    } else {
        $data = Read-Route '/benefit_contracts?status=active'
        if (!$data.PSObject.Properties['contracts'] -or $null -eq $data.meta.total_entries) {throw 'Unexpected contract response'}
        $all = @($data.contracts | Where-Object {$_})
        $pages = [int]$data.meta.total_pages
        $total = [int]$data.meta.total_entries
        for ($pg=2; $pg -le $pages; $pg++) {
            $part = Read-Route ('/benefit_contracts?status=active&page='+$pg)
            if ([int]$part.meta.current_page -ne $pg -or [int]$part.meta.total_entries -ne $total) {throw 'Incomplete pagination'}
            $all += @($part.contracts | Where-Object {$_})
        }
        if ($all.Count -ne $total -or @($all.id | Sort-Object -Unique).Count -ne $total) {throw 'Coverage mismatch'}
        $items = @($all | Select-Object id,stipulator_name,substipulator_name,insurer_name,number,product_name,due_day,apolice_id)
        ConvertTo-Json -InputObject @{items=$items;total=$total} -Depth 5 -Compress
    }
} catch {
    if ($_.Exception.Response) { [Console]::Error.WriteLine('Moltrio HTTP '+[int]$_.Exception.Response.StatusCode) }
    else { [Console]::Error.WriteLine('Consulta incompleta ou indisponivel.') }
    exit 1
} finally { $headers.Clear(); $secret.Dispose(); $raw=$null }
