# Forma

Offline-first česká Android aplikace (Expo / React Native / TypeScript strict) kombinující **nutriční deník**, **tréninkový deník**, **regeneraci a spánek**, **chytré hodinky (Health Connect)** a volitelnou **cloudovou sociální vrstvu (Supabase EU)**.

Cíleno primárně na Android `arm64-v8a` (testováno na **Samsung Galaxy S22+** a **Xiaomi Redmi Note 12**).

## Hlavní funkce

- **Strava & kategorie jídel**
  - Denní souhrn maker a mikroživin (koláčový graf, `Snědeno` / `Zbývá`, oddělení `100 g` a `100 ml`, neznámá hodnota ≠ 0).
  - Barevně a ikonově oddělené kategorie jídel (**Snídaně**, **Oběd**, **Večeře**, **Svačina**) + tvorba **vlastních kategorií** (vlastní název, SVG ikona a barva).
  - Skenování čárových kódů (kamera / galerie / ručně) přes [Open Food Facts](https://world.openfoodfacts.org/) (ODbL).
  - Týdenní jídelníček, spíž, nákupní seznam, výdaje v haléřích a lokální doporučovací algoritmus.
- **Trénink & regenerace**
  - Aktivní trénink na celou obrazovku, 9 typů sérií, globální odpočet pauzy, osobní rekordy (PR) a ×2 kg pro jednoručky.
  - Knihovna 40 cviků s 3D náhledy, anatomická mapa 16 svalových skupin a model regenerace.
  - Generátor tréninkového splitu podle dotazníku a hodnocení vyváženosti plánu.
- **Pokrok, spánek & hodinky**
  - Sjednocené menu spánku napříč **Dnes / Hodinky**, **Pokrok → Spánek** a **Růst** (zobrazí fáze spánku a tep jen když jsou připojené hodinky).
  - Propojení přes **Android Health Connect** (Samsung Health, Xiaomi Mi Fitness / Zepp, Google Fit aj.) + čtení stavu Bluetooth hodinek.
  - Měření výšky AM/PM, hmotnosti, rutiny mobility a zpětně testované prognózy.
- **Volitelná sociální vrstva (Supabase EU)**
  - Soukromý šifrovaný deník (`forma.db`, jídla, výška, váha, soukromé poznámky a galerie pokroku) se **nikdy** nenahrává do cloudu.
  - Veřejný profil (`@handle`), vyhledávání přátel, pozvánkové odkazy `forma://friend/add?handle=...`, sdílení dokončených tréninků (`Přátelé` / `Veřejné`), lajky a komentáře.
  - Komprimovaný ephemeral přenos fotek tréninků a avatarů (72 h TTL) s lokální cache a automatickým mazáním nepoužívaných fotek.
- **AI Asistent & témata**
  - Offline *Forma Kouč* zdarma + volitelné připojení Gemini, Groq, OpenRouter či Ollama.
  - Kombinace UI stylů (`TikTok`, `Liquid Glass`, `Spotify`, `YouTube`) a barevných schémat + světlý režim.

## Struktura projektu

```text
packages/domain/       # Čisté TypeScript výpočty a invarianty (bez Reactu, UI a sítě)
apps/mobile/           # Expo / React Native aplikace pro Android
  src/                 # Obrazovky, komponenty, SQLite úložiště, Supabase klient
  assets/              # 3D náhledy cviků a ikony aplikace
  .env.example         # Šablona veřejných env proměnných pro Supabase
supabase/migrations/   # SQL migrace a RLS politiky pro Supabase EU
tests/                 # Unit testy (Node --experimental-strip-types --test)
tools/                 # PowerShell skripty (Android SDK, instalace APK, diagnostika)
docs/                  # Architektura, rešerše a roadmapa
```

## Rychlý start pro spolupracovníky

### Požadavky
- Node.js 22+ a `npm`
- Pro Android build: Android SDK (API 36), NDK `27.1.12297006`, JDK 17+

### Instalace a ověření
```powershell
git clone https://github.com/MELKCZ/Forma.git
cd Forma
npm.cmd ci
Copy-Item apps/mobile/.env.example apps/mobile/.env.local
# (volitelné) vyplň EXPO_PUBLIC_SUPABASE_URL a EXPO_PUBLIC_SUPABASE_ANON_KEY

npm.cmd run typecheck
npm.cmd test
```

> Bez vyplněného `.env.local` aplikace funguje 100 % offline nad lokálním šifrovaným SQLite deníkem (`SQLCipher`).

### Sestavení a instalace na Android (Windows PowerShell)
```powershell
. .\tools\Use-Android.ps1
Set-Location apps/mobile
npx.cmd expo prebuild --platform android --no-install
Set-Location android
.\gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a
Set-Location ..\..\..
.\tools\Install-Forma.ps1
```

## Soukromí a bezpečnost
- Do repozitáře **nikdy** nepatří `.env.local`, API klíče, `service_role` klíče, `*.jks`/`*.keystore`, `*.db`, `*.apk` ani osobní údaje.
- Lokální databáze je šifrována klíčem uloženým v Android Keystore (`expo-secure-store`).
- Podrobné vývojářské konvence najdeš v [AGENTS.md](AGENTS.md) a [CONTRIBUTING.md](CONTRIBUTING.md).

## Dokumentace
- [CHANGELOG.md](CHANGELOG.md) — přehled změn po aktualizacích
- [CONTRIBUTING.md](CONTRIBUTING.md) — jak spolupracovat přes větve a PR
- [docs/01-research.md](docs/01-research.md) — datové a vědecké podklady
- [docs/02-architecture.md](docs/02-architecture.md) — architektura a offline-first model
- [docs/04-ai-workflow.md](docs/04-ai-workflow.md) — dělba práce a kontrakty
- [docs/05-roadmap.md](docs/05-roadmap.md) — plán a milníky
