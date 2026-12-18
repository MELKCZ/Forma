# 02 · Architektura Androidu a budoucího webu

**Rozhodnutí k potvrzení · 18. 12. 2026.** React Native s Expo a TypeScriptem, npm workspaces, lokální SQLite se SQLCipher. Next.js a Supabase s PostgreSQL přijdou při synchronizaci. V M1 lze založit deník bez účtu, zapisovat v letovém režimu a přežít restart procesu. Dokument určuje cílové hranice a schéma. Složky aplikací ani migrace zatím nevznikly.

## Proč tento stack

| Kritérium | React Native + Expo + TS | Flutter + Dart | Kotlin Multiplatform |
|---|---|---|---|
| Android, odezva a 120 Hz | Nativní přechody, animace mimo JS, riziko při synchronním zpracování velkých dat. Změřit JS i UI | Vlastní renderer cílí i na 120 fps, dobrý pro vlastní grafiku. Ověřit náklady vykreslení a kamery | Největší přímá kontrola nad Compose, CameraX a Androidem. Stále nutné měření |
| První sken offline | CameraView s přibaleným ML Kit. Vlastní nativní modul možný | mobile_scanner s přibaleným ML Kit. Drift pro SQLite | CameraX ImageAnalysis + ML Kit, Room KMP. Jemné řízení fronty snímků |
| Budoucí web | Next.js používá přímo stejné TS výpočty a kontrakty. UI a storage samostatně | Vysoké sdílení s Flutter Web, s Next.js navíc hranice Dart/JS | Kotlin/JS použitelné, integrace do TS vyžaduje export. Compose pro web přes Wasm je ve fázi beta |
| Cena iterací zde | Node i Android nástroje přítomny. Agent může měnit izolovaný balíček a testovat bez telefonu | Další SDK a pro zvolený web dva jazykové ekosystémy | Nejlepší volba při dominantním nativním Androidu, více práce okolo webových exportů a Gradlu |

Rozhoduje možnost testovat **stejný výpočet a datový kontrakt** na telefonu, serveru i webu a současně mít skener dostupný bez sítě. Přínos práce s Gemini je odhad vycházející z oddělení úkolů. Rychlost modelů jsme neporovnávali. Pokud Expo kamera nesplní test, nejprve nahradit adaptér CameraX. Přehodnocení celého stacku až při přetrvávajícím problému v hlavní interakci.

Podklady pro porovnání poskytují [React Native](https://reactnative.dev/docs/performance), [Expo workspaces](https://docs.expo.dev/guides/monorepos/), [Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/transpilePackages), [Flutter](https://docs.flutter.dev/perf/ui-performance), [mobile_scanner](https://pub.dev/packages/mobile_scanner), [Drift web](https://drift.simonbinder.eu/platforms/web/), [Kotlin targets](https://kotlinlang.org/docs/multiplatform/supported-platforms.html), [Room KMP](https://developer.android.com/kotlin/multiplatform/room) a [CameraX](https://developer.android.com/media/camera/camerax/analyze).

### Ověřená výchozí matice

| Oblast | Volba pro první reprodukovatelný build |
|---|---|
| Nástroje | Node 24.15.0, npm 11.12.1, TypeScript ~6.0.3. Jeden kořenový `package-lock.json`, CI přes `npm ci` |
| Runtime | `expo@57.0.34`, `react-native@0.86.3`, `react@19.2.3`, Hermes. Expo development build, odlišný samostatný release pro měření |
| Navigace, pohyb, mapa | `expo-router@~57.0.32`, `react-native-reanimated@4.5.1`, `react-native-worklets@0.10.1`, `react-native-svg@15.15.4` |
| Zařízení a data | `expo-dev-client@~57.0.22`, `expo-camera@~57.0.6`, `expo-sqlite@~57.0.6`, `expo-secure-store@~57.0.4`, `expo-crypto@~57.0.4`, `expo-notifications@~57.0.26`. Přidávat po milnících |
| Android | min 24, compile/target 36/36, Build Tools 36.0.0, NDK 27.1.12297006. Katalog RN uvádí AGP 8.12.0, šablona Expo Gradle 9.3.1. JDK 21. Skutečné závislosti ověřit po prebuild |
| Později | Next.js App Router. [Next 16.5.3](https://registry.npmjs.org/next/16.5.3) při auditu vyžaduje Node ≥20.9.0 a připouští React 19. Verzi před M6 znovu zvolit podle podpory a aktualizací |

Kontrola proběhla nad [tagy npm](https://registry.npmjs.org/-/package/expo/dist-tags), [šablonou 57.0.36](https://registry.npmjs.org/expo-template-default/57.0.36), [manifestem Expo](https://unpkg.com/expo@57.0.34/bundledNativeModules.json), [RN engines](https://registry.npmjs.org/react-native/0.86.3), [katalogem RN](https://raw.githubusercontent.com/facebook/react-native/v0.86.3/packages/react-native/gradle/libs.versions.toml), [wrapperem Expo](https://raw.githubusercontent.com/expo/expo/sdk-57/templates/expo-template-bare-minimum/android/gradle/wrapper/gradle-wrapper.properties) a [maticí Gradle/JDK](https://docs.gradle.org/current/userguide/compatibility.html). Zvolena opravená větev [SDK 57](https://expo.dev/changelog/sdk-57) kvůli místní platformě 36. V době auditu je stabilní i [58.1.4](https://expo.dev/changelog/sdk-58), [vyžaduje compile 37](https://docs.expo.dev/versions/latest/). Před založením ověřit dostupnost oprav a podporu. Před publikací znovu zkontrolovat požadavky cílového API. Balíčky vybírat přes lokální `npx expo install` v mobilní aplikaci a uzamknout po `npx expo install --check`. Shoda manifestů není test sestavení.

## Cílová struktura monorepa

```text
/
├─ AGENTS.md                       společná pravidla a schvalovací bod
├─ docs/                           01–05, později adr/, měření a runbook
├─ prompts/                        zadání pro oddělené větve
├─ tools/                          lokální PowerShell, později ověření dat
├─ apps/
│  ├─ mobile/                      package.json, app.config.ts, tsconfig.json
│  │  ├─ src/app/                   Expo Router, (tabs)/, scan, workout/[id], settings
│  │  ├─ src/features/              today, diary, training, scan, progress, recipes, budget
│  │  ├─ src/ui/                    RN komponenty a vlastní vektorové mapy
│  │  ├─ src/adapters/              camera, sqlite, secure-store, notifications, health
│  │  ├─ src/bootstrap/             otevření DB, migrace, sestavení závislostí
│  │  └─ assets/                    vlastní/licencované fonty, ikony a anatomie
│  └─ web/                         M6 Next.js, src/app/, features/, adapters/indexed-db/
├─ packages/
│  ├─ domain/                      ID, jednotky, peníze, lokální den, entity a porty
│  ├─ contracts/                   schémata DTO, command/change v1, OpenAPI a testovací data
│  ├─ nutrition/                   porce, převody, pokrytí, zdroje, bilance
│  ├─ training/                    série, RPE, objem, e1RM, pauzy a mapa
│  ├─ primal/                      pravidla, výjimky a důvody
│  ├─ planning/                    rozpočet, nabídky, recepty, nákup
│  ├─ forecasts/                   trendy, validace, prahy a verze modelů
│  ├─ catalog/                     čisté mapovače off/, fdc/, barcode/
│  ├─ application/                 případy užití, integrační porty, příkazy
│  ├─ storage-sqlite/              migrations/, repositories/, transakce
│  ├─ sync/                        outbox, protokol, řešení konfliktů
│  └─ design-tokens/               barvy, typografie, mezery a význam stavů
├─ data/                           fdc/, recipes/, exercises/, licenses/, manifesty
├─ services/api/                   M2 proxy FDC, M6 autentizace a synchronizace
├─ supabase/                       M6 migrations/, tests/rls/, lokální konfigurace
├─ tests/                          contracts/, integration/, e2e/, benchmarks/, fixtures/
├─ .github/workflows/              po volbě hostingu kontroly a buildy
└─ package.json, package-lock.json, tsconfig.base.json, .gitignore
```

Workspaces budou `apps/*`, `packages/*` a `services/*`. Zakládat jen používané části. Nativní `android/` generovat přes Expo prebuild a změny držet v konfiguračních pluginech, dokud není potřeba vlastnit nativní projekt. Žádné souběžné přepisování vygenerovaných souborů. Next zpracuje vlastní TS balíčky přes `transpilePackages`. Web dostane samostatné rozhraní a lokální IndexedDB, protože [webová podpora expo-sqlite](https://docs.expo.dev/versions/v57.0.0/sdk/sqlite/) je zatím alpha.

**Směr závislostí.** UI volá případy užití, ty využívají čisté doménové funkce a rozhraní `DiaryRepository`, `FoodLookup`, `Clock`, `UnitOfWork` a `ChangeTransport`. Adaptéry je implementují. Doména neimportuje React, síť, Supabase ani Android. DTO se validují na hranici a převádějí na jednotné hodnoty. Datum a čas přicházejí přes `Clock`. Pro Health Connect a hodinky počítat s `ObservationSource`, oprávněním po typu dat a unikátním ID importu. Komunita bude oddělený model publikovaných dat s ruční volbou sdílení. AI dostane případně jen omezený port na návrh kombinací surovin.


## Databázový návrh

### Konvence a vztahy

Soukromá data jsou v `journal.db`, obnovitelná cache OFF v `off-cache.db` a kurátorovaný balík CC0 v `fdc.db`. Transakce deníku nesmí záviset na změně v jiné DB. Při zápisu se vybraná fakta s původem zmrazí do soukromé revize. Zápis a potravina tak přežijí vyčištění cache. Web i server čtou stejný verzovaný formát. Podmínky [licencí a použití dat](01-research.md) platí i při odděleném uložení.

Každá soukromá synchronizovaná tabulka níže má kromě uvedených polí `owner_id, id, version, updated_at, deleted_at?`. V zařízení je vlastník lokální profil, na serveru identita odvozená z Auth. PK `(owner_id,id)`, soukromé odkazy vždy složeným FK `(owner_id,ref_id)`. ID je [UUID v4](https://docs.expo.dev/versions/v57.0.0/sdk/crypto/), generuje ho zapisující zařízení. Server drží `uuid`, `bigint` pro verzi a `timestamptz`. SQLite používá TEXT pro UUID a ISO UTC, INTEGER pro verzi. `?` označuje volitelný údaj. U časových záznamů ukládat rovněž původní IANA zónu, offset a lokální datum. Profil lze užívat bez data narození. Verze serveru a lokální revize rozpracované změny jsou oddělené.

```mermaid
erDiagram
  PROFILE ||--o{ OBSERVATION : records
  OBSERVATION ||--o{ HEIGHT_SAMPLE : repeats
  PROFILE ||--o{ WORKOUT : logs
  WORKOUT ||--o{ WORKOUT_MOVE : contains
  EXERCISE ||--o{ WORKOUT_MOVE : selects
  WORKOUT_MOVE ||--o{ LIFT_SET : logs
  EXERCISE ||--o{ EXERCISE_MUSCLE : targets
  PROFILE ||--o{ MEAL : logs
  MEAL ||--o{ MEAL_ITEM : contains
  FOOD ||--o{ BARCODE : identifies
  FOOD ||--o{ FOOD_REVISION : versions
  FOOD_REVISION ||--o{ FOOD_VALUE : supplies
  NUTRIENT ||--o{ FOOD_VALUE : defines
  FOOD_REVISION ||--o{ MEAL_ITEM : supplies
  FOOD_REVISION ||--o{ RECIPE_ITEM : ingredient
  RECIPE_REVISION ||--o{ RECIPE_ITEM : contains
  FOOD ||--o{ OFFER : costs
  OFFER |o--o{ MEAL_ITEM : priced
  PROFILE ||--o{ PREFERENCE_RULE : chooses
  PROFILE ||--o{ DEVICE : syncs
```

ERD ukazuje hlavní vazby. Následující slovník je podklad pro postupné migrace. Jména v ERD odpovídají tabulkám malými písmeny. Číselníky bez vlastníka mají neměnný veřejný kód a verzi, uživatelská data do nich klient nezapisuje.

### Profil, měření a čas

| Tabulka | Pole a integrita |
|---|---|
| `profile` | PK `id`, locale, time_zone, currency=CZK, age_band?, reference_group?, safety_mode, preferences_rev. Výchozí režim při neznámém věku je konzervativní |
| `observation` | kind, measured_at, local_day, zone, offset_min, source, source_record_id?, device_ref?, protocol_rev, quality. Unikátní zdroj a externí ID v profilu, je-li známé |
| `height_sample` | observation_id, ordinal, mm, day_part, minutes_since_wake?, posture, prior_load?, age_months?, reference_id?. Unikátní pořadí při jednom měření. Medián se odvozuje |
| `body_reading`, `sleep_interval`, `recovery` | První nese observation_id, mass_g?, waist_mm?. Druhá observation_id, started_at, ended_at, awake_s?, quality?. Třetí observation_id, fatigue_1_5?, soreness_1_5?, posture_note?. Konec po začátku, řešit překryv importů |
| `dxa_report`, `growth_reference` | Klinický záznam s observation_id, site, scanner?, bmd_g_cm2, z_score?, reference?. Číselník referencí nese population, age_bounds, group, version, license, source_url |
| `energy_event` | observation_id, start_at, end_at, kind=total/base/net_activity, kcal, workout_id?, includes_activity, method, estimated. Celkový výdej a jeho již zahrnuté části nesčítat |
| `forecast_run` | metric, segment_id, cutoff, horizon, model_rev, sample_n, baseline_mae?, mae?, point?, lower?, upper?, suppressed_reason?. Odvozená obnovitelná data, lokálně |

### Trénink

| Tabulka | Pole a integrita |
|---|---|
| `exercise`, `exercise_muscle` | name_cs, equipment, movement, mode=reps/time, axial_tag, library_code?, instructions_rev. Vazba exercise_id, muscle_code, role=primary/secondary, unikátní trojice |
| `template`, `template_move` | name, revision. Dále template_id, position, exercise_id, planned_sets, reps_min?, reps_max?, seconds?, rest_s. Start vytvoří nezávislou kopii plánu |
| `workout`, `workout_move` | start_at, end_at?, local_day, template_id?, session_rpe?, state. Pohyb má workout_id, position, exercise_id, equipment_snapshot, rom, variation, rest_s |
| `lift_set` | move_id, position, kind, load_g?, load_mode=external/body/assisted, reps?, seconds?, rpe_x2?, completed_at?, confirmed_max. RPE po polovinách 1–10. Vyplnit opakování nebo čas, pro dokončenou sérii kladné. Zahřívací série mimo pracovní objem |
| `rest_clock` | workout_id, set_id, deadline_utc, duration_s, state, notification_id?. Lokální stav zařízení. Odpočet po obnovení z termínu, trvání v aktivním procesu podle monotónních hodin |

### Potraviny, složení a deník

| Tabulka | Pole a integrita |
|---|---|
| `food`, `barcode` | name_cs, brand?, variant, favorite, origin, external_id?. Kód má food_id, raw_code TEXT, format, gtin14, provider_code?, market. Zachovat nuly, GTIN není samo o sobě ID revize |
| `food_revision` | food_id, revision_no, source, source_key, source_revision?, fetched_at, name_snapshot, basis_qty, basis_unit, preparation, density?, edible_fraction?, nova_group?, ingredients_text?, license_id, supersedes_id?. Neměnné, UNIQUE(food_id,revision_no) v rámci vlastníka, NOVA 1–4 nebo NULL |
| `nutrient`, `nutrient_map` | Číselník code, form, canonical_unit, family, definition_version. Mapa provider, schema_rev, external_key, nutrient_code, source_unit, conversion, aggregation_group. Oddělit D, D2, D3 i K1, MK-4 a MK-7, B1 až B12 podle skutečných vitaminů, aminokyseliny a různé definice sacharidů |
| `food_value` | revision_id, nutrient_code, amount?, unit, original_value?, original_unit?, modifier?, source_per?, status, source, source_record?, user_confirmed, method. Jeden vybraný údaj pro dvojici revize a živina. Neznámé a hodnoty pod mezí nemají výpočetní nulu |
| `ingredient_fact`, `preference_rule` | revision_id, tag, type=ingredient/allergen/trace/additive, excerpt?, source, confidence. Pravidlo má scope, target_code, action, priority, rule_version, active. Konkrétní výjimka má vyšší prioritu než kategorie |
| `rule_match`, `nutrient_target` | revision_id, rule_id, dictionary_rev, excerpt?, result, reason. Přepočítat po změně. Cíl má nutrient_code, reference_version, age_band, group_code, kind=PRI/AI/UL/custom, amount, unit, applicable_source, valid_from, valid_to? |
| `meal`, `meal_item` | eaten_at, local_day, zone, slot, recipe_revision_id?, planned. Položka má meal_id, food_revision_id, qty, unit, basis_multiplier, offer_id?, cost_minor_numerator?, cost_minor_denominator?, price_source?. Recept se při zápisu rozloží na položky jednou, v součtech už nepřidávat celek |
| `catalog_cache` | Lokální mimo privátní deník. provider, schema_rev, key, product_rev?, fetched_at, expires_at, state, payload?, attribution. PK podle zdroje, verze schématu a klíče, žádný token ani profil |
| `scan_draft` | Lokální v šifrovaném deníku. id, raw_code, format, qty?, unit?, local_day, return_workout_id?, created_at, updated_at. Při odchodu uchovat, při potvrzení převést na položku a odstranit koncept v jedné transakci. Nezapočítávat do příjmu před potvrzením |

Hmotnost porcí v mg, objem v µl, kusy ve zlomcích, hodnoty živin jako desetinný řetězec s jednotkou při přenosu a pevnou škálou pro každou živinu v SQLite. PostgreSQL `numeric`. Peníze v haléřích, poměrné náklady jako zlomek s kladným jmenovatelem, součty před zaokrouhlením. V TS používat celočíselnou aritmetiku s kontrolou rozsahu, přes hranici JSON přenášet velká čísla jako řetězce. Neznámé množství nebo cena mají vlastní stav. **250 ml mléka ze vzorku dává 8 g bílkovin a neznámý vápník.** Základ 100 ml nelze nahradit 100 g bez znalosti hustoty.

### Plánování a finance

| Tabulka | Pole a integrita |
|---|---|
| `recipe`, `recipe_revision`, `recipe_item` | name, favorite. Verze má recipe_id, instructions, yield_qty, yield_unit, portions. Surovina má recipe_revision_id, food_revision_id, qty, unit, prep_state, edible_fraction, alternative_group?. Zamezit cyklům, v M4 jen přímé ingredience |
| `store`, `offer`, `purchase` | Řetězec a pobočka dle volby. Nabídka má store_id, food_id, tier, pack_qty, unit, price_minor, currency=CZK, valid_from, valid_until?, recorded_at, loyalty_required. Nákup má offer_id, bought_at, local_day, pack_count, paid_minor. Cenová historie přidává řádky |
| `meal_plan`, `plan_slot`, `stock` | from_day, to_day, budget_minor. Slot má plan_id, local_day, recipe_revision_id, portions. Zásoba má food_id, usable_qty, unit, as_of. Plánované položky nepočítat do snědených |
| `shopping_list`, `shopping_item` | plan_id, generated_at, expected_minor?, missing_prices. Položka má list_id, food_id, offer_id?, required_qty, unit, pack_count?, expected_minor?, checked. Zaokrouhlit až po sloučení a odečtení zásob |

První indexy za `owner_id` zahrnou `meal(local_day,eaten_at)`, `meal_item(meal_id)`, `workout(start_at)`, `workout_move(exercise_id,workout_id)`, `lift_set(move_id,position)`, `observation(kind,measured_at)`, `barcode(gtin14,market)` a `offer(food_id,valid_from)`. Filtrovat aktivní záznamy. Při růstu historie ověřit `EXPLAIN QUERY PLAN` na datech za 365 dní. Denní souhrny jsou přepočitatelná projekce, nikdy autorita zápisů.


## Offline zápis, smlouva API a obnova

```mermaid
flowchart LR
  A[Telefon] --> B[SQLite a outbox]
  C[Web] --> D[IndexedDB a outbox]
  B <-->|push a pull| E[API v1]
  D <-->|push a pull| E
  E --> F[PostgreSQL a RLS]
  F -. podnět k pull .-> A
  F -. podnět k pull .-> C
  A --> G[OFF pouze kód]
  E --> H[USDA pouze dotaz na surovinu]
```

1. **M1, bez účtu.** Zápis mění data i stav odvozených souhrnů uvnitř jedné transakce. UI potvrdí úspěch po commitu. Serializovat všechny příkazy na vyhrazeném zapisovacím spojení přes `withTransactionAsync`. Po odemknutí nastavit WAL a `foreign_keys=ON` před transakcemi, zkontrolovat je i na čtecích spojeních. [Expo SQLite 57](https://docs.expo.dev/versions/v57.0.0/sdk/sqlite/) upozorňuje na nové spojení bez těchto nastavení u `withExclusiveTransactionAsync`. Parametrizované dotazy, žádná síť v transakci. Číslované migrace, `user_version`, test migrace z předchozí verze i po přerušení. Při chybě nepřepisovat DB prázdným souborem.
2. **Přechod do M6.** Lokální profil má vlastní UUID. Bez souhlasu neodesílat nic a nehromadit neomezené přenosové záznamy. Na prvním připojení zobrazit přehled dat, nabídnout export a potvrzení svázání profilu s konkrétním účtem. Vytvořit konzistentní snímek a od této hranice zapisovat i outbox. Vazba `account_binding(local_profile_id, auth_user_id, dataset_id, state)` překládá lokálního vlastníka. Konflikt s existujícím účtem řešit náhledem a explicitní volbou. Import po dávkách s pořadím rodičů před potomky a opakovatelnými ID. Po odhlášení izolovat DB i frontu podle účtu.
3. **Lokální metadata.** `device(id,owner_id,registered_at,last_seen,revoked_at?)`, `outbox(mutation_id,local_seq,kind,entity_id,base_version,operation,payload_v,body,state,attempts,next_try_at,depends_on?)`, `sync_state(dataset_id,cursor,schema_version,last_success_at)`, `conflict(entity_id,local_body,remote_body,remote_version,status)`. V profilu se zapnutou synchronizací vždy měnit data a outbox atomicky. Příkazy stejné entity odesílat v pořadí. Další lokální editaci navázat na potvrzenou verzi předchůdce. Obsah již odeslaného ID nikdy neměnit.
4. **Server.** `sync_head(owner_id,seq,epoch)`, `applied_mutation(owner_id,mutation_id,body_hash,result)` s unikátní dvojicí vlastníka a mutace, `change_log(owner_id,seq,kind,entity_id,version,op,payload_v,body,committed_at)` s PK vlastníka a pořadí. V jedné transakci zamknout řádek vlastníka `FOR UPDATE`, vrátit výsledek shodného opakování, odmítnout stejný identifikátor s odlišným obsahem, zkontrolovat verzi, použít změnu a uložit výsledek i událost. Čítač posunovat pod stejným zámkem. Tím klient nepřeskočí opožděný commit s nižším číslem. [Sekvence](https://www.postgresql.org/docs/current/functions-sequence.html) samy pořadí commitů nezaručí, [řádkový zámek](https://www.postgresql.org/docs/current/explicit-locking.html) serializuje jen tento profil.
5. **Konflikty.** Dvě nové série s různými UUID se zachovají. Změní-li telefon sérii v7 na 65 kg a web stejnou v7 na 62,5 kg, první potvrzení vytvoří v8. Druhá úprava narazí na konflikt, obě verze jsou viditelné a uživatel vybere, kterou uloží novou mutací nad v8. Současné smazání a editace nesmějí samy obnovit záznam. Archivovat smazání jako tombstone. Stejná ochrana pro potraviny, ceny, pořadí řádků a časové záznamy.
6. **Stažení.** Při návratu aplikace, obnovení sítě, ručním vyžádání i [události Realtime](https://github.com/supabase/realtime#does-this-server-guarantee-message-delivery) načíst stránky po kurzoru. Změny včetně smazání i nový kurzor uložit ve stejné lokální transakci. Nesmazat nepotvrzené editace. Potvrzení push neposouvá pull kurzor. Po ztrátě odezvy zopakovat totéž ID. Po vypršení historie obnovit snímek z konzistentního řezu s kurzorem a přehrát čekající příkazy. Dobu držení logu a tombstones vázat na povolené offline okno. Starší zařízení musí obnovit snímek. Smazání účtu zneplatní epochu a přístup zařízení.

### Navržené interní kontrakty

Tyto cesty zatím nejsou nasazeny. Veřejné endpointy a živé výsledky jsou v [rešerši](01-research.md).

| Operace | Smlouva |
|---|---|
| `GET /v1/ingredients?q=…`, `GET /v1/ingredients/{fdcId}` | M2 server filtruje a omezuje dotazy, cache podle zdroje, verze a jazyka. Do FDC pouze dotaz nebo ID, klíč z tajemství serveru. Bez hostingu funguje přibalený katalog |
| `POST /v1/sync/push` | `{datasetId,deviceId,epoch,mutations:[{id,kind,entityId,baseVersion,op,v,body}]}`. Každý atomický příkaz má výsledek `applied`, `duplicate`, `conflict` či `invalid`, verzi a případná data pro řešení. Závislé příkazy při konfliktu pozastavit |
| `GET /v1/sync/pull?after=…&limit=…` | `{changes,nextCursor,hasMore}`, pevný maximální limit. HTTP 410 pro propadlý kurzor. `GET /v1/sync/snapshot` dodá konzistentní snímek s výchozím kurzorem |
| Společné | Autorizace u privátních dat, verze schématu, ověření povolených polí, vlastníka, jednotek a velikosti. 401 vyžaduje obnovu účtu, 403 zastaví přenos, 429/5xx zpožděný pokus s rozptylem. Odmítnutou změnu ponechat s důvodem |

### Soukromí jako součást datového modelu

- Mobilní soukromá DB přes `expo-sqlite` s `useSQLCipher: true` v nativním buildu. [Prebuild a SQLCipher](https://docs.expo.dev/versions/v57.0.0/sdk/sqlite/#sqlcipher), případně cílený [build modulu ze zdroje](https://docs.expo.dev/guides/prebuilt-expo-modules/). Otestovat `PRAGMA cipher_version` a neúspěšné čtení bez klíče. Klíč z bezpečných náhodných bajtů držet v [SecureStore](https://docs.expo.dev/versions/v57.0.0/sdk/securestore/) chráněném Android Keystore. Při ztrátě klíče nabídnout obnovu z exportu, žádný tichý reset. Z [automatických záloh a přenosu zařízení](https://developer.android.com/identity/data/autobackup) vyloučit DB, WAL, SHM, cache a tajemství. Před používáním skutečných dat prověřit šifrovaný export a import i důsledky odinstalace.
- Supabase Auth a PostgreSQL v [regionu EU](https://supabase.com/docs/guides/platform/regions). Privátní tabulky mimo přímo zapisovatelné API. Privilegované [klíče](https://supabase.com/docs/guides/api/api-keys) nepatří do klienta. Pro zápis jen transakční RPC s identitou ověřenou z JWT. Použít zvláštní roli bez vlastnictví tabulek a bez BYPASSRLS, omezená oprávnění, fixní `search_path` a kvalifikovaná jména. U [funkcí](https://supabase.com/docs/guides/database/functions) odebrat výchozí EXECUTE veřejnosti. [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) na tabulkách, pro čtení a existující řádky `USING ((select auth.uid()) = owner_id)`, pro nové hodnoty `WITH CHECK ((select auth.uid()) = owner_id)`. U profilu porovnat `id`. Vlastníka určuje autentizace. Testovat i podvržený cizí klíč, log změn a snapshot.
- Vyhodnotit [právní titul a zvláštní kategorie dat](https://www.edpb.europa.eu/sme/be-compliant/process-personal-data-lawfully_en), režim nezletilých, zpracovatele a přenosy před poskytováním služby. Oddělit volby pro synchronizaci, externí katalogy, senzory a AI. Nastavit export, dobu uchování a mazání včetně logů, záloh a zařízení. Diagnostika bez deníku, fotografií, měření, sériových čísel a URL s klíči.


## Design systém a navigace

**Dnes · Strava · Trénink · Pokrok** jsou čtyři spodní záložky. V dosahu palce nad nimi je kontextová akce a stálá možnost skenu. Rozpracovaný trénink má kompaktní pruh s časem pauzy i při přechodu jinam. Současně zobrazit nejvýše jedno hlavní potvrzení. Datum sdílejí přehledy, probíhající trénink má vlastní skutečný čas.

| Cesta | Obsah a hlavní interakce |
|---|---|
| První spuštění / Nastavení | Lokální profil, jednotky, přístupnost, věkový režim, filtr a výjimky, cíle, zdroje, export, obnova, později účet a konflikty |
| Dnes → rychlý zápis | Návrat do série nebo šablona, příjem a odhad výdeje, makra, tři připnuté živiny s pokrytím, dnešní náklady, položky bez ceny |
| Strava → položka → živina | Deník, opakování jídla, hledání, oblíbené, porce, vlastní etiketa, příspěvky a úplnost živin |
| Sken → potvrzení | Svítilna, ruční EAN, název a balení, 100 g/ml, poslední aktualizace, NOVA a důvody, oprava, množství, přidat |
| Strava → recepty a nákup | Volba surovin, gramáž, výtěžek, varianty cen, obchod, porce, plán, seznam balení a souhrny den/týden/měsíc |
| Trénink → aktivní → cvik | Šablony, knihovna, historie, pracovní série, minulý výkon, kg/opakování/RPE nebo čas, pauza, vrátit akci, souhrn |
| Trénink → mapa | Vlastní vektorové oblasti zepředu/zezadu, období a legenda, primární a pomocné série odděleně, detail cviků a textový ekvivalent |
| Pokrok → metrika | Výška ráno/večer, hmotnost, DXA, postura, spánek, únava, výkony, náklady. Skutečné hodnoty plnou čarou, ověřený odhad přerušovaně s důvodem nejistoty |

**Vzhled na S22+.** Pozadí `#000000`, karta `#111417`, vyvýšená plocha `#1A1F24`. Text `#F4F7FA`, vedlejší `#AAB4BC`. Limetková `#AEF45D` s černým popisem pro potvrzení, modrá `#7BCBFF` pro informaci, oranžová `#FFC063` pro neúplnost, červená `#FF8989` pro chybu. Spočtený [kontrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) na kartě je 17,2 ∶ 1 pro text a 8,8 ∶ 1 pro vedlejší text. Ikona i slovo doplňují barvu. Systémové písmo, hlavní čísla 32 sp s tabulkovými číslicemi, nadpisy 22 sp, text 16 sp, popis 14 sp, mřížka 4 dp, okraje 16 dp, radius 16 dp. [Dotykové cíle](https://developer.android.com/guide/topics/ui/accessibility/apps) alespoň 48 dp, primární potvrzení 56 dp. Rozvržení v dp respektuje výřez, One UI, systémová gesta, klávesnici, zvětšení písma a českou desetinnou čárku. Vstupní rozlišení 1080 × 2340 z briefu není pevná velikost plátna.

Sdílené vzory `SetRow`, `RestBar`, `PortionSheet`, `NutrientRow`, `SourceBadge`, `IngredientFlag`, `PriceCompare`, `MuscleMap` a `TrendChart`. Každý tok potřebuje stav prázdný, lokální, čekající, neúplný, chyba a opakování dle situace. Jídlo bez údajů má „Neznámé“, uložená offline série „Uloženo v telefonu“.

### Sken a výkon na skutečném zařízení

- Použít [CameraView](https://docs.expo.dev/versions/v57.0.0/sdk/camera/) jen při aktivní obrazovce, zadní kameru a `onBarcodeScanned` pro `ean13, ean8, upc_a, upc_e`. Nastavit `recordAudioAndroid: false` a `barcodeScannerEnabled: true`. Zkontrolovat finální manifest i [přibalenou závislost](https://raw.githubusercontent.com/expo/expo/sdk-57/packages/expo-camera/android/build.gradle) `com.google.mlkit:barcode-scanning:17.3.0`. [Lokální detekce](https://developers.google.com/ml-kit/vision/barcode-scanning/android) je důvod vyhnout se závislosti na prvním stažení modulu. Neukládat snímky. Zamknout opakované výsledky, oddělit kontrolu kódu od síťového načtení.
- Odpočet je odvozený z `deadline_utc`, lokální [upozornění](https://docs.expo.dev/versions/v57.0.0/sdk/notifications/) je doplněk. Při zamítnutí oprávnění zůstává čas v aplikaci správný. Při návratu z pozadí nebo změně hodin přepočítat stav a nehlásit pauzu dvakrát.
- Při [120 Hz](https://developer.android.com/media/optimize/performance/frame-rate) připadá na snímek 8,33 ms. One UI může režim změnit. Krátké nativní přechody, virtualizované seznamy, animace na UI vlákně, izolovaný timer, žádné přepočítávání celé historie s každou číslicí. Začít obrazovkou z SQLite bez čekání na síť, těžké agregace dávkovat, grafům posílat předpočítané body.
- Režim release/profileable, na S22+ doložit skutečnou frekvenci, teplotu a firmware. [Macrobenchmark](https://developer.android.com/topic/performance/benchmarking/macrobenchmark-metrics) pro StartupTimingMetric a FrameTimingMetric, trasování nejhorších snímků. Měřit i při 60 Hz. Kritéria a rozhodnutí při nesplnění jsou v [roadmapě](05-roadmap.md). Výkon na S22+ zatím není změřen.
