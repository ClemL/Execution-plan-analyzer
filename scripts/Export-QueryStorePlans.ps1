#Requires -Version 7
#Requires -Modules SqlServer
<#
.SYNOPSIS
    Export the top Query Store plans by CPU as .sqlplan files, to seed the sample corpus.

.DESCRIPTION
    Query Store plans are estimated plans (no runtime counters). For actual plans use SSMS
    "Include Actual Execution Plan", SET STATISTICS XML ON, or sys.dm_exec_query_plan_stats
    with LAST_QUERY_PLAN_STATS = ON.

    Redact before any plan leaves the company:
        npm run redact -- .\results --rename

.EXAMPLE
    ./Export-QueryStorePlans.ps1 -Server "contoso-sql.database.windows.net" -Database "SalesDb" -TopN 20 -Days 7
#>
param(
    [string]$Server   = "contoso-sql.database.windows.net",  # example
    [string]$Database = "SalesDb",                             # example
    [int]$TopN        = 20,
    [int]$Days        = 7
)

$ErrorActionPreference = "Stop"
$token  = az account get-access-token --resource https://database.windows.net/ --query accessToken -o tsv
if (-not $token) { throw "az account get-access-token returned no token. Run 'az login' first." }
$stamp  = Get-Date -Format "yyyyMMdd_HHmm"
$outDir = Join-Path (Get-Location) "results"
New-Item -ItemType Directory -Path $outDir -Force | Out-Null

$query = @"
WITH agg AS (
    SELECT rs.plan_id,
           SUM(rs.count_executions) AS executions,
           SUM(rs.avg_cpu_time * rs.count_executions) / 1000.0 AS total_cpu_ms
    FROM sys.query_store_runtime_stats AS rs
    JOIN sys.query_store_runtime_stats_interval AS i
      ON i.runtime_stats_interval_id = rs.runtime_stats_interval_id
    WHERE i.start_time >= DATEADD(day, -$Days, SYSDATETIMEOFFSET())
    GROUP BY rs.plan_id
)
SELECT TOP ($TopN) p.query_id, p.plan_id, a.executions, a.total_cpu_ms, p.query_plan
FROM agg AS a
JOIN sys.query_store_plan AS p ON p.plan_id = a.plan_id
ORDER BY a.total_cpu_ms DESC;
"@

$rows = Invoke-Sqlcmd -ServerInstance $Server -Database $Database -AccessToken $token `
    -Query $query -MaxCharLength ([int]::MaxValue) -QueryTimeout 120

foreach ($r in $rows) {
    $path = Join-Path $outDir ("plan_q{0}_p{1}_{2}.sqlplan" -f $r.query_id, $r.plan_id, $stamp)
    [IO.File]::WriteAllText($path, $r.query_plan, [Text.UTF8Encoding]::new($false))
}
Write-Host "Saved $(@($rows).Count) plans to $((Resolve-Path $outDir).Path)"
