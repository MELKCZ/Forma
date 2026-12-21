# Changelog

Všechny významné změny v aplikaci **Forma** jsou zaznamenávány v tomto souboru.

## [0.6.1] - 2026-12-21

### Přidáno
- **7 nových 3D náhledů cviků ve stylu Lyfta (celkem 21/40, 512×512 q84)**:
  - `Seated Cable Row`, `Seated Machine Row`, `Dumbbell Shrug`, `Back Extension`, `EZ-Bar Curl`, `Dumbbell Hammer Curl`, `Rope Triceps Pushdown`.
  - Zbývajících 19 cviků čeká na obnovení kvóty generátoru obrázků (~4 h 54 min) a mezitím používá čistou vektorovou siluetu `Pose`.

### Opraveno
- **Zachování pozice scrollu v knihovně cviků (`Library.tsx`)**:
  - Seznam katalogu cviků zůstává při otevření detailu cviku namountovaný pod překryvnou vrstvou (`detailOverlay`) s `removeClippedSubviews={false}`.
  - Návrat z detailu tlačítkem `< Knihovna` i gestem zpět (`Modal.onRequestClose` / `BackHandler`) tak nyní vrátí uživatele přesně na místo v katalogu, odkud cvik otevřel, včetně zachovaného hledání a filtrů.

## [0.6.0] - 2026-12-21

### Přidáno
- **Kompletní backend na Cloudflare Workers + D1 + R2 (`services/cf-api/`)**:
  - Přihlášení (e-mail + heslo přes PBKDF2-SHA256 / HS256 JWT + Google OAuth2 callback) plně bez Supabase.
  - **Cloudflare R2 (`forma-media`, 10 GB zdarma)** pro všechny fotky (tréninky, profilovky, galerie pokroku, jídla) s HMAC capability tokenem (`?k=`) a bezpečnostním stropem 9,5 GB / 4 MB na fotku.
  - **Cloudflare D1 (`forma-db`)** pro obousměrnou synchronizaci celého deníku (`/v1/journal/pull`, `/v1/journal/push` s LWW řešením konfliktů) i sociální vrstvu (profily, přátelé, feed, komentáře, lajky, živé společné tréninky).
- **Nový čistý modul `packages/domain/cloudSync.ts`** + testy `tests/cloud_sync.test.mjs` (`mergeJournalRows`, `isAllowedCloudMediaUrl`, `extractCloudMediaId`, `formatStorageBytes`).
- **Správa účtu a úložiště v `Settings.tsx`**: přímé přihlášení/registrace e-mailem i Googlem, stav D1 synchronizace + tlačítko *Synchronizovat vše teď* a ukazatel využití R2 úložiště z 10 GB.

### Změněno
- `apps/mobile/src/cloud.ts` kompletně převeden ze Supabase na `EXPO_PUBLIC_CLOUDFLARE_API_URL`.
- `Social.tsx`, `Profile.tsx`, `Editor.tsx`, `FoodIllustration.tsx`, `Friends.tsx`, `Gym.tsx` a `Shell.tsx` ukládají a načítají fotky přímo z Cloudflare R2 (v telefonu zůstává jen lehká offline záchrana pro posilovnu bez signálu).

## [0.5.2] - 2026-12-20

### Přidáno
- **Automatická synchronizace cviků ve společném tréninku (`packages/domain/liveSession.ts`, `ActiveWorkoutModal.tsx`)**:
  - Nové cviky přidané hostitelem nebo připojeným parťákem se každých ~3,5 s automaticky přidají přímo do tvého probíhajícího tréninku bez nutnosti otevírat menu `Parťáci` a ručně klikat `+ Přidat mně`.
  - Na kartě cviku se zobrazí štítek `Přidal <jméno>` a při synchronizaci krátké potvrzovací upozornění.
  - Pokud cvik ručně odebereš, zapamatuje se v `liveDismissedMoves` a sám se znovu nevrátí (z `Parťáci` ho lze vrátit tlačítkem `+ Znovu přidat`).

### Opraveno
- **Zobrazování tréninků z druhého mobilu ve feedu (`cloud.ts`, `Social.tsx`, `Gym.tsx`, `Shell.tsx`)**:
  - Přidán `authedRestFetch` s automatickým obnovením session při `401`, sanitizací hodnot před zápisem do `public_workouts` (např. `duration_min` v limitu 1–720) a auto-opravou FK chyby `23503`.
  - Dotazy `fetchCloudFeed` a `listOwnCloudWorkouts` správně filtrují `LIVE` řádky přímo v PostgREST (`or=(category.is.null,category.neq.LIVE)`).
  - Volba **Kdo uvidí tento trénink?** (`Jen v telefonu` / `Přátelé` / `Veřejné`) přesunuta hned nahoru v okně `Dokončit trénink`, živé společné tréninky výchoze volí `Přátelé`, aplikace si pamatuje poslední volbu a tlačítko uložení jasně ukazuje cílovou viditelnost.
  - Automatické dosynchronizování dosud nenahraných tréninků označených `Přátelé` / `Veřejné`, 2min ochranná lhůta před čištěním a 1-klikové tlačítko **Sdílet přátelům** na vlastních kartách ve feedu.
  - Feed se obnovuje při přepnutí na záložku `Přátelé` i návratu do aplikace a při chybě sítě zobrazí čitelnou hlášku s tlačítkem **Zkusit**.

### Testy
- Doplněny unit testy v `tests/live_session.test.mjs` pro `mergeAutoSyncedPartnerMoves`.

## [0.5.1] - 2026-12-20

### Opraveno
- **Okamžitý pád při startu na Android 15 / Xiaomi HyperOS (`ForegroundServiceDidNotStartInTimeException`)**:
  - `Shell.tsx` nyní nevolá `syncWorkoutNotification()` dříve, než se dokončí načtení lokální SQLite databáze (`if (!loaded) return;`).
  - `WorkoutNotificationModule.kt` při startu/aktualizaci oznámení z běžící aplikace používá `reactContext.startService(...)` s bezpečnou promocí uvnitř `WorkoutForegroundService` (`START_NOT_STICKY`), místo rizikového `startForegroundService()` + `startService(ACTION_STOP)`, které mohly spustit Android 15 FGS timeout crash při souběžném startu.
  - `WorkoutNotificationModule.stop()` korektně volá `stopService(...)` a ruší notifikaci přímo přes `NotificationManager`.
  - Přidán neexportovaný `WorkoutNotificationReceiver.kt` (`PendingIntent.getBroadcast`) pro bezpečné obnovení neodstranitelného oznámení bez volání služby na pozadí.

## [0.5.0] - 2026-12-20

### Přidáno
- **Menu Oznámení (`NotificationsModal.tsx`, ikona zvonku v horní liště `Shell.tsx`)**:
  - Sjednocená schránka s živým odznakem počtu nepřečtených položek (poll každých 15 s + obnova při návratu do aplikace).
  - **Pozvánky do společného tréninku** s náhledem hostitele i cviků a tlačítky **Připojit se k tréninku** / **Odmítnout**.
  - **Žádosti o přátelství** s tlačítky **Přijmout** / **Odmítnout** na jedno klepnutí.
  - Výrazný banner **Pozvánka do tréninku** v záložce **Trénink**, když tě přítel právě zve.
- **Skutečné obousměrné sdílené tréninky (`packages/domain/liveSession.ts`, `ActiveWorkoutModal.tsx`)**:
  - Protokol místností a stavových signálů (`join` / `decline` / `leave`) přes Supabase.
  - Nové čitelné tlačítko **Parťáci** (s počtem připojených a živou zelenou/oranžovou tečkou) místo nejasné ikonky dvou postav.
  - Přehled **Účastníci tohoto tréninku** ukazuje reálné stavy (`Hostitel`, `Připojen · živě` se sériemi a objemem, `Čeká na přijetí`, `Odmítl`, `Odpojil se`) a sdílení cviků jen od skutečně připojených parťáků.
  - Možnost zrušit pozvánku, opustit společný trénink (host) nebo ukončit sdílení bez ztráty lokálních dat.
- **Neodstranitelné OS oznámení probíhajícího tréninku (`WorkoutForegroundService.kt`, `WorkoutNotificationModule.kt`, `AndroidManifest.xml`)**:
  - Android Foreground Service (`specialUse`) s `FLAG_ONGOING_EVENT | FLAG_NO_CLEAR`, živým časovačem a automatickým obnovením přes `setDeleteIntent` při pokusu o swipnutí pryč na Android 14+.
  - Oznámení zmizí až po skutečném dokončení nebo zrušení tréninku.

### Změněno
- Z `ActiveWorkoutModal.tsx` odstraněny matoucí staré prvky (ruční lokální přidávání neexistujících jmen, tlačítko `Série parťáka` na starý `Party` modal a seznam nesouvisejících cvičících přátel).

### Testy
- Přidány unit testy `tests/live_session.test.mjs` pokrývající kódování metadat/signálů, přechody stavů účastníků a filtrování pozvánek.

## [0.4.0] - 2026-12-20

### Přidáno
- **Barevné a ikonové kategorie jídel** (`packages/domain/mealCategories.ts`, `Editor.tsx`, `Food.tsx`):
  - Výchozí kategorie **Snídaně**, **Oběd**, **Večeře**, **Svačina** s odlišnými barvami a vektorovými SVG ikonami.
  - Automatické předvybrání kategorie podle denní doby při přidávání nového jídla.
  - Možnost vytvářet a mazat **vlastní kategorie** (název, výběr z 8 SVG ikon a 8 barev), ukládané v šifrovaném `forma.db` (`Nastavení v1`).
  - Rychlý horizontální pruh pro přidání jídla rovnou do kategorie a seskupený deníček v záložce **Strava** se součtem kcal a bílkovin za každou kategorii.
- **GitHub dokumentace pro spolupráci**: aktualizováno `README.md`, přidány `CHANGELOG.md`, `CONTRIBUTING.md` a `apps/mobile/.env.example`.

### Opraveno
- **Fotky přátel na feedu + úsporná lokální cache**:
  - Přidáno přímé zobrazení `data:image/jpeg;base64,...` zálohy pro okamžité vykreslení fotek i avatarů na všech zařízeních, souběžně s lokální cache `cacheDir/forma_friend_photos/` a okamžitým mazáním nepoužívaných souborů.
  - Opraveno opětovné načítání cloud feedu po načtení lokálního deníku.
  - Nativní JPEG komprese fotek (`ShareCardModule.kt`: max `640 px` / q68 pro tréninky, `160 px` / q65 pro avatary) s ošetřením Exif rotace a `inSampleSize`.
- **Supabase synchronizace profilů a chyba `HTTP 409` při přidávání přátel**:
  - Automatická registrace a synchronizace přihlášeného účtu do `public_profiles` ihned po přihlášení (nečeká na dokončení celého dotazníku).
  - Vynucené obnovení tokenu (`refreshCloudSession(true)`) při `HTTP 401`.
  - V `sendFriendRequest` ošetřeno `HTTP 409`: rozlišení duplicitní žádosti (`23505`) vs. chybějícího vlastního profilu (`23503`) s automatickým dosynchronizováním a zopakováním.
  - Viditelný stav synchronizace veřejného profilu + tlačítko pro okamžité zveřejnění/synchronizaci v **Přátelé** i **Nastavení → Účet**.
- **Smazané tréninky ze Samsungu na feedu Xiaomi**:
  - `publishWorkoutToCloud` vrací a ukládá `cloudId`, mazání tréninku maže i cloudový záznam (s offline frontou `forma_cloud_pending_deletes_v1`) a při obnovení feedu se automaticky odstraňují osiřelé vlastní záznamy.
- **Sjednocené menu spánku a stav hodinek**:
  - Stav hodinek a Health Connect přesunut do sdíleného `AppContext.tsx` a `SleepOverviewPanel` sjednocen napříč **Dnes / Hodinky**, **Pokrok → Spánek** a **Růst**.

### Testy
- Přidány testy `tests/cloud_media.test.mjs` a `tests/meal_categories.test.mjs` (`88/88 PASS` po dokončení).
