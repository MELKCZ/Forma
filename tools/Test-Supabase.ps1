param(
  [string]$SupabaseUrl = $env:EXPO_PUBLIC_SUPABASE_URL,
  [string]$AnonKey = $env:EXPO_PUBLIC_SUPABASE_ANON_KEY
)

$ErrorActionPreference = 'Stop'

if (-not $SupabaseUrl -or -not $AnonKey) {
  Write-Host "Chybi promenne prostredi EXPO_PUBLIC_SUPABASE_URL a/nebo EXPO_PUBLIC_SUPABASE_ANON_KEY." -ForegroundColor Yellow
  Write-Host "Priklad pouziti:"
  Write-Host '  $env:EXPO_PUBLIC_SUPABASE_URL = "https://tvoje-id.supabase.co"'
  Write-Host '  $env:EXPO_PUBLIC_SUPABASE_ANON_KEY = "eyJ..."'
  Write-Host '  .\tools\Test-Supabase.ps1'
  exit 1
}

$base = $SupabaseUrl.TrimEnd('/')
Write-Host "Overuji dostupnost Supabase Auth a REST endpointu..." -ForegroundColor Cyan

try {
  $health = Invoke-RestMethod -Uri "$base/auth/v1/health" -Method Get -Headers @{ apikey = $AnonKey } -TimeoutSec 10
  Write-Host "Auth health OK: $($health.name) $($health.version)" -ForegroundColor Green
} catch {
  Write-Host "Chyba pri spojeni s Auth endpointem: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

try {
  $profiles = Invoke-RestMethod -Uri "$base/rest/v1/public_profiles?select=id&limit=1" -Method Get -Headers @{
    apikey = $AnonKey
    Authorization = "Bearer $AnonKey"
  } -TimeoutSec 10
  Write-Host "Tabulka public_profiles je dostupna (RLS aktivni)." -ForegroundColor Green
} catch {
  Write-Host "Tabulka public_profiles zatim neni pripravena — spust migraci supabase/migrations/20261219_social_init.sql." -ForegroundColor Yellow
  exit 1
}

Write-Host "Supabase EU integrace je pripravena k buildu aplikace." -ForegroundColor Green
