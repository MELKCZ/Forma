# 05 · Od lokálního deníku k synchronizovanému webu

**Stav 18. 12. 2026 · Fáze 2 schválena, aktivní M1.** Základ pro rozdělení práce označuje Git tag `m1-base`. Níže jsou navržené cíle a zkoušky aplikace.

| Milník | Uživatel pozná výsledek takto | Podmínka před zahájením |
|---|---|---|
| M1 · Offline MVP | Zapíše jídlo, sérii, výšku i spánek bez účtu | Schválit kostru, lokální build a NDK |
| M2 · Sken a výživa | Načte etiketu, vidí původ hodnot a doplní porci | M1, jednotky a neměnné revize |
| M3 · Posilovna | Odjede trénink podle šablony s pauzami a historií | M1. UI lze připravovat současně s M2 |
| M4 · Primal a nákup | Zvolí recept a porovná rozpočet s cenou v obchodě | M2, zdrojový katalog a pravidla |
| M5 · Vývoj | Rozezná měření, scénář a ověřený odhad | Dostatečná historie z M1–M4 a validace |
| M6 · Web a synchronizace | Upraví deník na dvou zařízeních bez ztracené změny | Verze kontraktů, účet, souhlasy, RLS a test obnovy |

## M1 · První použitelná verze pro S22+

1. Po schválení provést [kontrolu prostředí](03-environment-setup.md), doinstalovat NDK, založit Git a minimální npm workspaces. Ověřit manifesty SDK 57, lockfile, sestavení prázdného Android klienta a spuštění na telefonu. Přidat testovací sestavení s lokálně zabaleným JS.
2. Integrátor připraví identifikátory, jednotky, lokální den, migraci 001, SQLite se SQLCipher, export a obnovu. Vymezí typy pro ruční jídlo, sérii, měření a čas. Agentům předá UI Dnes a nezávislé testy podle [workflow](04-ai-workflow.md).
3. Zprovoznit jednu cestu přes celé řešení. Dnes → nové jídlo → vlastní výrobek a porce → souhrn. Dále aktivní trénink s ruční sérií a uloženým časem pauzy, ranní a večerní výška, hmotnost, spánek a oprava záznamu. Zobrazit pouze dostupné funkce.

**Převzetí.** Čistá instalace bez sítě a účtu. Po potvrzení 250 ml při 3,2 g bílkovin na 100 ml vidíme 8 g a chybějící Ca. Dvojitý dotyk nepřidá druhou sérii. Násilné ukončení procesu před a po commitu, restart telefonu a přechod půlnoci neztratí potvrzenou položku. Ověřit odmítnutí nesprávného klíče, migraci, import exportu do čistého profilu a absenci citlivých dat v diagnostice. Selhání obnovy blokuje používání skutečného deníku.

## M2 · Čárové kódy, složení a mikroživiny

- CameraView s EAN-8/13 a UPC-A/E, kontrolní číslice, zámek opakování, ruční náhrada, upozornění na nejasnou identitu. OFF 3.6 s cache, lokální výběr USDA a české vyhledávání. Pro vzdálený FDC zřídit proxy až s vlastním klíčem. Ruční opravy mají původ a novou revizi.
- Detail živin s jednotkami, zdrojem, pokrytím a rozlišením odhadů. Vybraná makra a mikroživiny, příjem proti výdeji bez zdvojení. NOVA, složky, alergeny a stopy jako samostatná data. Před distribucí potvrdit atribuci a použitelnost dat.
- Pilot 60 skutečných EAN ze tří prodejců podle [rešerše](01-research.md). Pro každý porovnat s etiketou identitu, jednotku, energii, makra, složení, NOVA, Ca, D3 a K2. Zveřejnit počty včetně jmenovatele po kategoriích. Při chybné identitě nebo jednotce vyžadovat ruční potvrzení a opravit mapování.

**Převzetí.** První sken po instalaci v režimu letadlo, známý i neznámý kód, zamítnutá kamera, dva kódy v záběru, 404 proti 429/503 a timeout. Test FDC rozliší bílek a vejce. U tvarohu používá 95 kcal z etikety před dopočtem 94. Aktualizace etikety sama nepřepíše minulý den.

## M3 · Trénink a regenerace

Knihovna cviků s vybavením, šablony, historie a předvyplnění, série kg × opakování nebo čas, RPE, pracovní a zahřívací série, rychlé vrácení, pauza a volitelná notifikace. Vlastní přední a zadní mapa s textovým seznamem. Oddělit hlavní a pomocné svaly, dopomoc, visy, mobilitu a axiální zatížení. Zavést týdenní souhrn a únavu bez diagnóz.

**Převzetí.** Zopakovat šablonu a dokončit předvyplněnou sérii jedním potvrzením. Od 60 kg × 5 dostat u vhodné série odhad 70 kg, objem 300 kg a u visu pouze sekundy. Po přepnutí do skeneru, uzamčení a návratu obnovit čas i sérii. Mapu a seznam lze rozkliknout až na stejnou sadu zdrojových sérií. Ověřit čitelnost s TalkBack a zvětšeným písmem.

## M4 · Primal, recepty a rozpočet v Kč

- Vysvětlitelná pravidla v češtině, výjimky pro produkt nebo složku. Ověřit „slunečnicový olej“, „bez lepku“, „může obsahovat stopy“, neúplné složení a nezávislé zobrazení alergenů. Přísný profil nesmí zablokovat zápis už snědeného jídla.
- První šablony s výtěžkem, jednoduché recepty, zbylé cíle a dostupnost údajů. Tři varianty nabídek, oblíbené, zásoba, akce, cena za balení, 100 g/ml, porci a 10 g bílkovin. V denním, týdenním a měsíčním souhrnu oddělit spotřebu od zaplaceného nákupu.

**Převzetí.** Pro 300 g ze standardních balení 250 g za 27 Kč dostat nákup 54 Kč, spotřebu 32,40 Kč, zbytek 200 g. Další kontrola podle návrhu Gemini vezme 250 ml z litru za 39,90 Kč a rozdělí do tří porcí. Přesná spotřeba je 997,5 haléře, porce 332,5 haléře. Při zaokrouhlení poloviny nahoru zobrazit 9,98 Kč celkem a 3,33 Kč na jednu porci. Součet počítat z nezkrácených hodnot. Neznámá cena nedokládá splnění rozpočtu. U nulových bílkovin nelze spočítat cenu za 10 g.

## M5 · Vývoj výkonu a tělesných měření

Srovnávat stejné provedení cviku, pozorovat objem a vývoj únavy. Odhadovat příští srovnatelný výkon, týdenní objem a u vhodných dospělých sedmidenní vývoj hmotnosti. Energii a mikroživiny ukazovat jako scénáře podle plánu. Výšku zobrazit odděleně podle času, postoje a metody. Růstové reference použít až po kontrole licence a správnosti. Současný průběh spánku, mobility a příjmu nevysvětluje příčinu změny výšky. DXA jen jako ručně převzatý výsledek klinického vyšetření.

**Převzetí.** Časově postupný test porovná MAE s poslední hodnotou pro každý horizont. Slabší model, nedostatek historie nebo neověřený interval znamená potlačení příslušného výstupu. Změna 178,1 na 177,5 cm během dne je kolísání. U neznámého věku či nezletilého a chybějícího K2 ukázat neúplnost, bez automatického deficitu, omezování jídelníčku či slibů růstu.

## M6 · Synchronizace a web

1. Připravit oddělené testovací prostředí, Supabase EU, Auth, vlastnické klíče, RLS a smlouvu push/pull. Prověřit práva, retenci, export, výmaz a režim nezletilých před použitím skutečných dat.
2. První import lokálního profilu a obousměrné přehrávání změn ověřit na dvou klientech ještě před nasazením webového UI. Realtime jen vyvolává kontrolu nových událostí.
3. Next.js a IndexedDB napojit na stejné výpočty a případy užití. Začít obrazovkou Dnes a editací série a porce. Potom přidat historii a konflikty.

**Převzetí.** Při souběžné editaci série v1 na webu a telefonu první změna vytvoří v2. Druhá obdrží výsledek `conflict`, obě hodnoty zůstanou dostupné a výběr vytvoří v3. Ověřit opakovaný přenos po ztrátě odpovědi, smazání proti editaci, propadlý kurzor, obnovu po pádu, výpadek Realtime a odhlášení. Dva účty se nesmějí číst ani měnit navzájem včetně vazeb, snapshotů a logu. Stejná sada vstupů musí na webu a mobilu dát stejné součty.

### Kritická zkouška od M1 do M6

Kontrola v Antigravity přes Gemini 4 Neon High upozornila na první přenos starého deníku bez historie serverových změn. **Test připravit už v M1** nad syntetickým profilem s neměnnými UUID, revizí jídla a navázaným tréninkem. V M2 přidat scénář, kdy během pauzy člověk naskenuje neznámé mléko, zadá 250 ml a ukončí aplikaci. Po obnovení zachovat rozpracovaný zápis a čas, potvrdit novou etiketu bez automatického převodu na gramy. V M6 přerušit první import po nahrání rodičů, na telefonu upravit porci, znovu připojit a zopakovat totéž. Očekáváme právě jednu kopii každého záznamu, platné vazby, žádnou ztrátu rozpracovaných změn a shodný přehled na obou zařízeních. Bez úspěchu této zkoušky nezapínat sync pro skutečný deník.

## Měřitelné cíle a důkazy

Následující hodnoty jsou **návrh produktových cílů**, nikoli dosažené výsledky. U každého testu uložit sestavení, firmware, teplotní stav, obnovovací frekvenci, velikost dat a stav sítě. Testovat lokální release, pro trasování profileable sestavení, samostatně při 60 a skutečně aktivních 120 Hz podle [metodiky](02-architecture.md).

| Kdy | Opakování | Navržené kritérium |
|---|---|---|
| M1 a dále | 10 studených startů s roční syntetickou historií | Medián prvního vykreslení ≤ 1,5 s a funkčního přehledu ≤ 2 s. Zapsat i nejhorší běh |
| M1 a M3 | 20 průchodů seznamem a potvrzení série | P95 od klepnutí po lokální uložení ≤ 100 ms. P95 frameOverrunMs ≤ 0 ms při podporovaném měření. Doložit P99 a podíl zpožděných snímků |
| M2 | 20 otevření kamery a skenů čitelné etikety včetně studeného běhu | P95 náhledu ≤ 1,2 s, od stabilního záběru k detekci ≤ 0,7 s a lokálního dohledání ≤ 100 ms samostatně. Síť mimo kritickou cestu |
| Každá verze | Restart, letový režim, chybějící oprávnění a neúplné hodnoty | Žádná ztráta potvrzené změny, duplikace ani tichá záměna jednotek. Při selhání opravit před přidáváním další funkce |

Při problému s plynulostí uložit stopu a rozlišit JS, UI, dotaz do DB a kameru. Při selhání prvního offline skenu ověřit přibalený ML Kit a případně vyměnit kamerový adaptér. Health Connect, hodinky, AI recepty a komunitní funkce jsou další samostatná rozhodnutí po ověření základního deníku.
