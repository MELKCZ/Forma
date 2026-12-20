# Společná pravidla projektu

Přečti [architekturu](docs/02-architecture.md), [aktuální milník](docs/05-roadmap.md) a své zadání v [prompts](prompts). Pro data a chování používej [rešerši](docs/01-research.md). [Provoz](docs/03-environment-setup.md) a [dělba práce](docs/04-ai-workflow.md) uvádějí podrobnosti.

## Schvalovací bod

Uživatel schválil fázi 2, NDK, instalaci na S22+ a rozšíření o skener, výživu a mobilitu. Při další práci používej pro spolupráci s Gemini přímo `tools/Invoke-Gemini.ps1` přes oficiální přihlášený Antigravity CLI. Nepoužívej ovládání počítače pro běžná zadání. Posílej jen nutné technické podklady, kontroluj výsledky a neměň souběžně stejný soubor.

## Při implementaci

- Pracuj v jednom přiděleném worktree, pouze v cestách z úkolu. Integrátor vlastní kořenové konfigurace, závislosti a lockfile, kontrakty, migrace, kryptografii, sync, zdravotní pravidla a sloučení. Změnu rozhraní popiš s důvodem, dopadem a příkladem. Nezaváděj vlastní paralelní definici.
- Android přes Expo, TypeScript strict a npm workspaces. Výpočty v čistých balíčcích bez UI a sítě. SQLite je lokální autorita. Zápis potvrď až po commitu. Deník nesmí čekat na připojení. Expo CLI spouštěj lokálně. Texty uživatele česky, názvy v kódu anglicky.
- Uchovej původ, verzi a jednotku. Neznámá hodnota není nula. Odděl 100 g a 100 ml, složky a stopy, příjem a plán, platbu a spotřebu. Žádné tiché doplnění z podobné suroviny. Nezaměňuj K1 s K2 ani součet D se složkami. Peníze v haléřích, zaokrouhluj na konci.
- Primal vyjadřuje volbu člověka. Žádné sliby růstu, diagnózy, předpovědi konečné výšky ani automatické omezování jídelníčku nezletilých nebo při neznámém věku.
- Používej syntetická data nebo povolené veřejné zdroje s atribucí. Bez osobního deníku, tokenů, sériových čísel, fotografií či údajů o zdraví v chatu, repozitáři a diagnostice. Neloguj URL s neveřejnými klíči. Žádný push, publikování, nákup, změna účtu nebo velká instalace bez příslušného souhlasu.
- Před předáním zkontroluj změněné cesty, proveď dostupné cílené testy a kontrolu typů. Uveď skutečně provedené příkazy a výsledky, dopad na offline stav, rizika a co zůstalo neověřeno. Neoznačuj vizuální výsledek, 120 Hz, sken ani fyzický test jako ověřený bez měření.
