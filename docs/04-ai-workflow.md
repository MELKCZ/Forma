# 04 · Spolupráce s Antigravity a Gemini

## Aktualizace pro fázi 2

**Nyní používáme přímo CLI.** Níže uvedená kontrola GUI a chybějících příkazů popisuje původní audit. V průběhu implementace přibyl přenosný oficiální Antigravity CLI 1.6.0 v uživatelské složce pod `%LOCALAPPDATA%\Nigamax\tools\agy-1.6.0\agy.exe`. SHA-256 byl ověřen vůči WinGet Google.AntigravityCLI. Příkaz `agy login --status` vrátil 0 a skutečně proběhlo několik úloh s Gemini. Nebylo třeba získávat API klíč ani znovu přihlašovat účet.

Z kořene projektu lze použít následující příklad. [Skript](../tools/Invoke-Gemini.ps1) používá [neinteraktivní režim](https://antigravity.google/docs/cli/headless/) s časovým limitem a standardními oprávněními. Spouštět pouze pro zamýšlený úkol. Volání využívají kvótu Antigravity. Výsledky nejsou automaticky správné, integrátor je kontroluje před uložením.

```powershell
.\tools\Invoke-Gemini.ps1 -Model gemini-4-hydrogen-high -Prompt 'Pouze přečti packages/domain/barcode.ts. Vrať tři hraniční testy. Neupravuj soubory.'
```

**Pro tento PC doporučuji používat už nainstalovaný Antigravity App.** Jedna konverzace má jeden úkol a vlastní Git worktree. Integrátor schvaluje rozhraní a jako jediný sestavuje Android. Při 16 GB RAM začít se dvěma souběžnými konverzacemi a jedním buildem. Obsah a testy lze řešit souběžně i bez dalších emulátorů.

## Co bylo ověřeno 18. 12. 2026

- Aplikace `%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe` verze 2.38.0, platný podpis. V rozhraní je dostupný projekt Nigamax, režim This Computer → Local Checkout a volba **Orchestrator Gemini 4 Neon High**. V nové konverzaci jsem zadal samostatnou kontrolu modelového scénáře pro M1–M6 bez nástrojů a bez práce se soubory. Údaj o Pro pochází od uživatele. Fakturaci, dostupné limity ani stav všech modelů jsem nekontroloval.
- Existují `%USERPROFILE%\.gemini\config` a `.gemini\antigravity`. Do obsahu soukromých nastavení ani tokenů nebylo potřeba zasahovat. `agentapi.bat --help` je dostupný přes úplnou cestu pod `.gemini\antigravity\bin`. Pokus založit konverzaci z běžného shellu vrátil `ANTIGRAVITY_LS_ADDRESS is not set`. Pomocný příkaz vyžaduje prostředí aplikace. Workflow tedy používá přímo grafické rozhraní.
- Samostatné `agy`, `antigravity` ani `gemini` nebyly nalezeny v PATH. Další CLI není pro tento postup nutné. Pokud později vznikne potřeba dávkového běhu, použít [oficiální instalátor](https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli) po kontrole skriptu a potvrzení přihlášení. Po instalaci ověřit `agy --version` a `agy models`. Názvy modelů z nabídky aplikace nekopírovat naslepo jako API ID.
- [Pravidla Antigravity](https://antigravity.google/docs/rules/) podporují kořenový [AGENTS.md](../AGENTS.md) bez frontmatteru. Otevřít celý kořen projektu. Geminimu a integrátorovi tím stačí jeden autoritativní soubor. Při první úloze nechat vypsat povolené cesty a aktivní milník. Pokud se pravidla nenačetla, explicitně odkázat na soubor.

### Výsledek společné kontroly

Gemini v aplikaci vrátil šest akceptačních scénářů. V [roadmapě](05-roadmap.md) jsou zapracované mimo jiné obnova rozpracované etikety během pauzy, výpočet ceny mléka přes půlhaléře a přerušený první import staršího deníku. V posledním případě zůstává zvolený snímek s navazujícím outboxem. Při dávkovém přenosu se konflikt hlásí u konkrétní mutace, aby šlo potvrdit ostatní úspěšné zápisy. Jde o kontrolu návrhu, implementaci teprve prověří testy.

## Kdo co dělá

„Astra 6.3“ používáme jako uživatelovo označení role integrátora. Jde o rozdělení odpovědnosti, bez závislosti na dostupnosti konkrétního modelového ID. Podle [výběru modelů Google](https://antigravity.google/docs/models/?app=antigravity) lze v Orchestratoru na podporovaných plánech párovat plánovač a rychlejšího vykonavatele. Pro náročné mapování a revize použít Neon High, pro izolovanou práci Hydrogen, pokud jej účet nabízí. Dostupnost ověřit ve výběru modelu při zadání. Nepřepínat automaticky na placené navýšení.

| Etapa | Integrátor | Paralelní práce Gemini a hotové zadání |
|---|---|---|
| Fáze 1 | Rozhodnutí, audit, ověření dat, kontrola rizik | [Revize návrhu pouze pro čtení](../prompts/00-review.md) |
| M1 | Monorepo, verze, tokeny, DTO, úložiště, migrace, výpočty a první build | [Dnes](../prompts/01-today.md) a [nezávislé testy](../prompts/02-tests.md) |
| M2 | Port pro katalog, cache, oprávnění, kamera, zdrojová priorita a kontrola jednotek | [OFF](../prompts/03-off.md) souběžně s [FDC](../prompts/04-fdc.md), pak [kurátorovaný katalog](../prompts/05-content.md) a okrajové testy |
| M3 | Stav tréninku, transakce, výpočet e1RM, pauzy | [Aktivní trénink](../prompts/06-training.md), oponent ověří průchod pouze čtením |
| M4 | Filtr, výjimky, optimalizace porcí a peníze | [Vlastní recepty](../prompts/05-content.md) a nezávislé kontrolní výpočty |
| M5 | Statistika, validace, ochrany pro věk a zdravotní tvrzení | Syntetické řady s výpadky, slepé porovnání s jednoduchým odhadem. Bez osobních dat |
| M6 | Sync, autorizace, RLS, migrace, kritické refaktoringy a vydání | Webové komponenty nad schváleným DTO a samostatná sada konfliktů se dvěma testovacími účty bez přístupu k produkci |

## Provozní postup

1. **Nyní** lze v projektu Nigamax otevřít New Conversation a zadat „Přečti AGENTS.md a proveď prompts/00-review.md. Pouze čtení.“ Nespouštět žádné implementační zadání. Zkontrolovat změny ručně před spuštěním nástrojů.
2. **Po schválení fáze 2** integrátor zaznamená aktivní rozsah v AGENTS.md, založí Git v této složce, zkontroluje lokální identitu, výluky citlivých souborů a první commit. Připraví kostru jen pro M1, základní testy, skripty `typecheck`, `lint` a `test`, vstupní data, rozhraní a lockfile. Po zeleném ověření předá SHA. Citlivé lokální údaje z auditu před případným veřejným sdílením odstranit.
3. Založit pro každou konverzaci [New Worktree Mode](https://antigravity.google/docs/projects/?app=antigravity) ze stejného výchozího commitu. Alternativa je připravit z kořene worktrees ručně podle příkladu níže a každý otevřít přes **Local Checkout** jako samostatnou složku. Zvolit jen jeden postup. Souběžné Local Checkout ve stejné složce by si přepisovaly změny.
4. Vložit zadání „Ověř výchozí SHA, přečti AGENTS.md a prompts/01-today.md. Pracuj jen v uvedených cestách. Vrať změny, provedené testy a nejistoty. Bez push.“ Ve druhé konverzaci zaměnit soubor za `02-tests.md`. Pokud je nutná závislost nebo nové DTO, agent zastaví pouze dotčenou část a pošle návrh změny. Integrátor aktualizuje společný základ a oznámí novou revizi.
5. Každý worktree má vlastní závislosti z `npm.cmd ci`. Před předáním ověřit `git status --short` včetně nových souborů, `git diff --check` a cílené testy. Do chatu předat ID úkolu, SHA základu, změněné cesty, výsledky, rizika a stručný postup ověření. Integrátor zkontroluje diff i nově přidané soubory, teprve poté sloučí jednu větev a znovu otestuje další nad aktuálním stavem.
6. Integrační pořadí tvoří kontrakty → doména → adaptéry → UI → průchod na S22+. Očekávané hodnoty testů kontrolovat nezávisle před úpravou implementace. Při omezení kvóty zastavit duplicity, uložit stav rozpracované větve a předat jen nejmenší selhávající příklad. Současný úkol se nepouští podruhé v jiném modelu.

```powershell
# Az po schvaleni M1 a prvnim commitu. Rucni alternativa k New Worktree Mode.
$base = git rev-parse --verify HEAD
if ($LASTEXITCODE -ne 0) { throw 'Missing baseline commit' }
git worktree add -b gem/today ..\ng-today $base
git worktree add -b gem/tests ..\ng-tests $base
git worktree list
```

Příkazy byly ověřeny proti syntaxi lokálního Git. Žádné worktrees zatím nevznikly. Po integraci uklízet pouze čisté, sloučené větve. Nevynucovat odstranění rozpracovaných změn.

## Gemini API uvnitř aplikace

Výchozí generátor M4 pracuje offline nad lokálními recepty. Volitelný experiment až po doložení přínosu. Pro aplikaci samostatně ověřit [klíč a účtování Gemini API](https://ai.google.dev/gemini-api/docs/billing). Předplatné editoru nepočítat do rozpočtu API. Po výslovném zapnutí může server poslat omezený seznam povolených kódů surovin, rozsahy porcí a obecné cenové pásmo. Vynechat deník, zdravotní měření, věk a identifikátory. Klíč zůstane na serveru. Omezit počet dotazů, čas a náklady, povolit vypnutí. Vrácená ID a gramáže znovu ověřit vůči pravidlům, zásobám, cenám a živinám v lokálním výpočtu. Neúspěch, nepovolený výsledek nebo offline stav vrátí původní lokální návrhy.
