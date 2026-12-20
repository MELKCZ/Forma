# Changelog

Všechny významné změny v aplikaci **Forma** jsou zaznamenávány v tomto souboru.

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
