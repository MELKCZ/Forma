# Jak přispívat do projektu Forma

Díky za pomoc s vývojem! Aby nám kód zůstal přehledný, bezpečný a bez konfliktů, drž se prosím těchto pravidel:

## 1. Práce s větvemi a GitHubem
1. Nikdy nepushuj neověřené změny přímo na `main` (pokud se nedomluvíme jinak).
2. Vytvoř si novou větev, např.:
   ```powershell
   git checkout -b feat/kategorie-jidel
   ```
3. Po úpravách aktualizuj [CHANGELOG.md](CHANGELOG.md) (stručně co jsi přidal/opravil).
4. Otevři Pull Request a uveď, co jsi změnil a jaké testy jsi spustil.

## 2. Architektura a pravidla kódu
- **Doménové výpočty patří do `packages/domain/`**: čistý TypeScript (`strict`), bez importů Reactu, React Native ani sítě. Používej `import type` pro typy, aby moduly běžely pod Node `--experimental-strip-types`.
- **SQLite je lokální autorita**: zápis potvrzuj až po commitu, deník nesmí nikdy čekat na internet.
- **Datové invarianty**:
  - Neznámá hodnota **není** nula.
  - Odděluj `100 g` a `100 ml`, složky a stopy/alergeny, příjem a plán, platbu a spotřebu.
  - Peníze počítej v celých **haléřích**, zaokrouhluj až při zobrazení.
- **Jazyk a UI**:
  - Texty pro uživatele česky, identifikátory v kódu anglicky.
  - Jako ikony používej vektorové SVG ikony z `apps/mobile/src/icons.tsx` (žádné emoji ikony).
  - Pro dialogy používej `appAlert` z `DialogContext.tsx` (ne nativní `Alert.alert`).

## 3. Povinná kontrola před commitem / PR
```powershell
npm.cmd run typecheck
npm.cmd test
git diff --check
```

## 4. Bezpečnost — NIKDY necommituj
- `apps/mobile/.env.local` nebo jakýkoli jiný `.env` s klíči
- `*.jks`, `*.keystore`, tokeny, hesla, `JWT_SECRET`, `GOOGLE_CLIENT_SECRET`, `.dev.vars`, `.wrangler/`
- `*.apk`, `*.aab`, `*.db*`
- osobní data, fotky uživatelů ani exporty záloh `.forma`
