[CmdletBinding()]
param([Parameter(Mandatory)][string]$Prompt,[string]$Model='gemini-4-hydrogen-high',[string]$Timeout='5m')
$ErrorActionPreference='Stop'
$agy=Join-Path $env:LOCALAPPDATA 'Nigamax\tools\agy-1.6.0\agy.exe'
if (!(Test-Path -LiteralPath $agy)) { $agy=(Get-Command agy.exe -ErrorAction Stop).Source }
& $agy login --status *> $null
if ($LASTEXITCODE -ne 0) { throw 'Sign in via the official Antigravity CLI first.' }
Push-Location -LiteralPath (Split-Path $PSScriptRoot)
try {
    & $agy --model $Model --disable-slash-commands --print-timeout $Timeout -p $Prompt
    if ($LASTEXITCODE -ne 0) { throw 'Antigravity CLI returned a nonzero status.' }
} finally { Pop-Location }
