# Manual smoke test only. No account data, app data, personal API keys, or payloads are stored.
# USDA uses the public DEMO_KEY. Supply your project contact only for the optional OFF test.
[CmdletBinding()]
param([ValidatePattern('^[^()\s@]+@[^()\s@]+\.[^()\s@]+$')][string]$OffContact, [switch]$SkipUsda)
$ErrorActionPreference = 'Stop'
if ($SkipUsda -and !$OffContact) { throw 'Specify -OffContact or omit -SkipUsda.' }
Add-Type -AssemblyName System.Net.Http
$http = [System.Net.Http.HttpClient]::new()
$http.Timeout = [TimeSpan]::FromSeconds(15)
function Read-SampleJson {
    param([string]$Uri, [string]$Agent)
    $req = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Get, $Uri)
    $response = $null
    try {
        $req.Headers.Add('User-Agent', $Agent)
        $response = $http.SendAsync($req).GetAwaiter().GetResult()
        $status = [int]$response.StatusCode
        if ($status -eq 429 -or $status -eq 503) { throw "HTTP $status, pause and respect Retry-After." }
        if ($status -notin @(200,404)) { throw "Unexpected HTTP $status." }
        $json = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
        [pscustomobject]@{Http=$status; Json=$json}
    } finally {
        if ($response) { $response.Dispose() }
        $req.Dispose()
    }
}
try {
    if (!$SkipUsda) {
        $fdc = Read-SampleJson 'https://api.nal.usda.gov/fdc/v1/food/171287?api_key=DEMO_KEY' 'NutritionPilot/0.1'
        $protein = @($fdc.Json.foodNutrients | Where-Object { $_.nutrient.id -eq 1003 })
        if ($fdc.Http -ne 200 -or $fdc.Json.fdcId -ne 171287 -or $protein.Count -ne 1 -or
            $protein[0].nutrient.unitName -ne 'g' -or $null -eq $protein[0].amount) { throw 'USDA detail shape changed.' }
        Write-Output "USDA 171287 HTTP 200 | $($fdc.Json.description) | protein $($protein[0].amount) g/100g"
    }
    if ($OffContact) {
        $fields = 'code,product_name,product_name_cs,brands,quantity,nutrition,ingredients_text,nova_group'
        $expected = [ordered]@{'8593803224015'='100ml';'8593803614014'='100g';'8593803225036'='missing'}
        foreach ($code in $expected.Keys) {
            $r = Read-SampleJson "https://world.openfoodfacts.org/api/v3.6/product/$($code)?fields=$fields" "NutritionPilot/0.1 ($OffContact)"
            if ($r.Http -eq 404 -and $r.Json.result.id -eq 'product_not_found') {
                Write-Output "OFF $code HTTP 404 | product_not_found"
                if ($expected[$code] -ne 'missing') { Write-Warning 'Previously available product is missing.' }
            } else {
                $p = $r.Json.product
                if ($r.Http -ne 200 -or $r.Json.status -ne 'success' -or $p.code -ne $code) { throw "OFF $code response mismatch." }
                $a = $p.nutrition.aggregated_set
                $prot = $a.nutrients.proteins
                if (!$a.per -or $null -eq $prot.value -or $prot.unit -ne 'g') {
                    Write-Warning "OFF $code HTTP 200 | missing basis/protein, inspect manually."
                } else {
                    Write-Output "OFF $code HTTP 200 | $($a.per) | protein $($prot.value) g | calcium present $($null -ne $a.nutrients.calcium.value) | NOVA present $($null -ne $p.nova_group)"
                }
                if ($a.per -ne $expected[$code]) { Write-Warning 'Source data changed since the audit.' }
            }
            if ($code -ne '8593803225036') { Start-Sleep -Seconds 5 }
        }
    }
} finally { $http.Dispose() }
