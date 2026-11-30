# Plan: Camppuccino in the mensa menu

Status: **implemented** on `feat/camppuccino` (not deployed; needs `pnpm db:migrate`)

The Camppuccino (the StuVe's student-run café) publishes its menu and opening times at
<https://cloud.stuve.de/app/venue/public/BDAC4n>. A daily cron copies the menu into the **existing
mensa tables** as meals of its own categories, and stores the opening times. `/mensa` shows the
menu like a mensa menu; the home page shows whether the café is open.

It is the only venue, so nothing is generic: names, ids and the URL are constants.

## 1. Source

The page loads its data from a public JSON endpoint (no auth, ~1 MB, almost all of it base64 images):

```
GET https://cloud.stuve.de/api/venue/public/BDAC4n/status
```

| Field                | Used for                                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sections[]`         | Menu. Each `menu` section (`Kaffee`, `Tee`, `To Go oder vor Ort genießen`) has items with `name`, `price` (text: `1.00 €`, `1.00€`, `0.30 € - 0.50 €`), `description` |
| `venue.openMode`     | `regular` / `staffed` / `combined`: which of the next three fields count                                                                                              |
| `openingRules`       | Weekly hours (`weekday` 0 = Sunday, `HH:MM` local). Only count if `openMode !== "staffed"`                                                                            |
| `upcomingExceptions` | Per date: closed, or open with special hours. Replace the weekly hours of that day                                                                                    |
| `upcomingOpenings`   | Staffed shifts with absolute `startsAt`/`endsAt`. Only count if `openMode !== "regular"`                                                                              |

The Camppuccino is currently **`staffed`**: it is open exactly when a shift is staffed (on 30 Nov 2026:
Wed 2 Dec 12–14, Thu 3 Dec 10–12), and its weekly hours (Wed 10–14, Thu 10–16) don't count. These
shifts are short-notice ("Additionally open"), so the opening times change more often than the menu.

## 2. Menu in the mensa tables

### Mapping

| Café                                                                       | Mensa tables                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sections `Kaffee`, `Tee`                                                   | Raw categories `CAMPPUCCINO KAFFEE`, `CAMPPUCCINO TEE` in `meal_categories` (prefix, so they can't collide with mensa categories)                                                                                               |
| Section `To Go oder vor Ort genießen` (Tassenpfand, ToGo Becher)           | Skipped: no drinks                                                                                                                                                                                                              |
| Each café category                                                         | Its own group, e.g. **"Camppuccino Kaffee"** / "Camppuccino Coffee", in `category_groups`: new kind **`cafe`**, coffee (tea: leaf) icon, brown color, `show_on_home = false`, sorted after the mensa groups in the café's order |
| Item                                                                       | Row in `meals`: name, prices, empty allergens/types, no nutrition, no English name                                                                                                                                              |
| Price `1.00 €`                                                             | `price_student/employee/guest_cents = 100` (the same for everyone)                                                                                                                                                              |
| Price range `0.30 € - 0.50 €` (none left after skipping the to-go section) | Cents of the lower bound, `price_note = "ab"` → shown as "ab 0,30 €"                                                                                                                                                            |
| Description ("Auch mit Hafermilch")                                        | Not stored                                                                                                                                                                                                                      |
| "On the menu" that day                                                     | Rows in `meal_history` with `position` = order on the café's page (see §2.3 for which days)                                                                                                                                     |

Kind `cafe` is the one marker for "this is the Camppuccino". It keeps café items out of
everything that is about the mensa (§2.2). Admins can still rename or recolor the group, or move a
section to its own `cafe` group, in the existing categories admin.

The café sync matches items only within the café categories, by exact `name_key` (no fuzzy
matching). A renamed item becomes a new meal; old ones stay in `meals` and just stop appearing.
A new section becomes a new raw category, which the café sync assigns to the Camppuccino group
itself.

### 2.2 What reads or writes the mensa tables, and what changes

| Place                                                       | Effect of café rows                                                                                                             | Change                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `syncMenu`: removing meals taken off the menu / closed days | **Deletes every `meal_history` row of the day** that isn't on the mensa menu, café rows included (the mensa cron runs at 08:00) | Exclude categories whose group is `cafe` from both deletes             |
| `syncMenu` → `findMeal` (exact + fuzzy match)               | A mensa dish could match a café meal (e.g. "Heiße Schokolade") and move it into a mensa category                                | Only match meals outside `cafe` categories                             |
| `price_history`, `/mensa/prices`                            | Averages only `main` / `side` / `dessert`                                                                                       | None: no price tracking, as wanted                                     |
| Ranking (`/mensa/ranking`)                                  | Only `main`                                                                                                                     | None                                                                   |
| Home page mensa list                                        | Only groups with `show_on_home`                                                                                                 | None (group has it off)                                                |
| `MenuView` (`/mensa`, `/mensa/[date]`, archive)             | Would end up in the "Beilagen, Salate & Desserts" panel (everything not `main`)                                                 | Split off `cafe` into its own panel (§4)                               |
| Mensa guru                                                  | Would offer espresso as a lunch option                                                                                          | Drop `cafe` meals in `guruMeals`                                       |
| Meal page `/mensa/meal/[id]`, ratings                       | Works: prices, "no nutrition", served days, ratings                                                                             | None. Ratings open at 11:30 (mensa time), which is fine for coffee too |
| `getMenuRange`, archive, categories admin                   | Café days count as menu days; café categories show up as assigned                                                               | None                                                                   |
| Admin group form                                            | Kind list is hardcoded (`["main","side","dessert","other"]`)                                                                    | Add `cafe` + label "Café"; add `coffee` to `CATEGORY_ICON_NAMES`       |

Migration: `ALTER TYPE category_kind ADD VALUE 'cafe'` and the openings table (§3).
Drizzle runs all pending migrations in **one transaction**, and Postgres can't _use_ a new enum value
in the transaction that adds it. So the migration doesn't seed the group; the café sync creates it on
its first run (upsert by name).

### 2.3 Which days

The café menu doesn't change per day, but the mensa tables are per day. Two options:

- **A. The days the café is open (proposed).** Each sync replaces the café rows from today on with
  one copy of the menu per day that has an opening (from §3). Past days keep their rows as history.
  `/mensa/2026-12-02` then shows the café on Wednesday, and a day without a café panel means
  "closed that day". Ratings only open on days it was actually open.
- B. Today, every day. Simpler, but café items are "on the menu" on days it is closed, and future
  days never show it.

## 3. Opening times: analysis

The menu fits the mensa tables; opening times don't, because they are times, not dishes. What the
site needs: "open now / until when / next opening" on the home page, and the hours of a day on `/mensa`.

| Option                                                | How                                                                                                                                                       | For                                                                                                                | Against                                                                                                                                                              |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Small table `camppuccino_openings`** (proposed)  | `id`, `starts_at`, `ends_at` (timestamptz). The daily sync computes absolute windows for 14 days from rules/exceptions/shifts (§1) and replaces the table | Fits "cron writes everything to the DB"; pages never call the StuVe server; drives which days get menu rows (§2.3) | One more table. Shifts booked after 06:00 and spontaneous openings show up the next day (Vercel Hobby: one cron run per day; the admin can refresh by hand)          |
| 2. No table, only days                                | Derive "open today" from whether café rows exist in `meal_history` for today                                                                              | No new table                                                                                                       | No times: no "open now", no "until 14:00". Doesn't meet the requirement                                                                                              |
| 3. No table, live with cache                          | Pages read the endpoint through `"use cache: remote"`, revalidated every ~15 min; the cron only syncs the menu                                            | Most up to date: catches short-notice shifts and spontaneous openings (the endpoint's `open` flag)                 | Visitor traffic triggers 1 MB requests to the StuVe server (at most ~100 per day); depends on that server being up; the menu days of §2.3 would still need the times |
| 4. Hide times in existing columns (e.g. `price_note`) | —                                                                                                                                                         | —                                                                                                                  | Misuses columns; not considered                                                                                                                                      |

**Recommendation: option 1.** One table with two time columns is the smallest thing that answers
"open now?". It also keeps the rule "the cron writes, pages read the DB". The staleness of the daily
sync is the trade-off. If it turns out to matter in practice, option 3 can be added later for the
home page badge alone, without changing the tables.

How "open now" is computed: pages are cached, so they send the upcoming windows to the browser. A
small client component compares them with the current time every 10 s (the `useNow` pattern from
`rating-form.tsx`). The server render shows a placeholder, so a cached page is never wrong about
the time.

## 4. UI

**Home page:** a small card of its own directly below the mensa card (same column), linking to
`/mensa` (or to the next open day):

```
┌────────────────────────────────────────────────┐
│ ☕  Camppuccino                               › │
│     ● Geschlossen · öffnet Mi., 2. Dez. um 12:00 │
└────────────────────────────────────────────────┘
```

`CamppuccinoCard` is cached on its own (mensa tag, 30-minute revalidation), separate from
`MensaSection`.

**`/mensa`, `/mensa/[date]`, archive:** below the two mensa panels, a third panel "Camppuccino" whenever
the day has café rows. It shows the status badge and that day's hours in its header. Sections use the
existing `MenuCategoryBlock` / `MealRow` (label per category, rows with price, linking to the meal page).
The panel ends with a link to the café's own page.

**Admin `/admin/mensa`:** a "Camppuccino" refresh button next to the mensa ones (same pattern as
`RefreshButton`), showing items and opening count.

## 5. New and changed files

| File                                                   | What                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `src/lib/db/schema/mensa.ts`                           | `cafe` kind, `camppuccinoOpenings` table                                           |
| migration `0006_camppuccino.sql`                       | Enum value, column, table                                                          |
| `src/features/mensa/camppuccino/fetch.ts`              | Fetch + zod schema                                                                 |
| `src/features/mensa/camppuccino/parse.ts`              | Prices, opening windows (pure, tested)                                             |
| `src/features/mensa/camppuccino/sync.ts`               | Group/categories, meals, `meal_history` rows for open days, openings (PGlite test) |
| `src/features/mensa/camppuccino/opening-state.ts`      | Open now / next opening (pure, runs in the browser)                                |
| `src/features/mensa/sync/sync-menu.ts`                 | The two guards from §2.2                                                           |
| `src/features/mensa/guru-prompt.ts`                    | Drop `cafe` meals                                                                  |
| `src/app/api/cron/camppuccino/route.ts`, `vercel.json` | Daily at 06:00 Berlin; revalidates the mensa tag                                   |
| `src/components/mensa/menu-view.tsx`                   | Café panel                                                                         |
| `src/components/mensa/camppuccino-status.tsx`          | Status row (home) and badge (client)                                               |
| Admin group form, `category-icons.ts`, messages        | `cafe` kind label, `coffee` icon, texts                                            |

Everything reuses the mensa cache tag, so the cron and admin refresh invalidate the menu and the
status together.

## 6. Decisions taken

1. **Days**: A. The café menu is written for every day the café opens, from today on. Rows after
   today are replaced on each sync; today's rows are kept, so the menu and its ratings don't
   disappear once today's shift is over.
2. **Opening times**: table `camppuccino_openings`.
3. **Ratings and meal pages**: like mensa meals.
4. **Labels**: one category per section of the café's page ("CAMPPUCCINO KAFFEE", "CAMPPUCCINO TEE"),
   each in its own group of kind `cafe`, items in the café's order. A new section on the café's page
   becomes a new category and group automatically. The "To Go oder vor Ort genießen" section (cup
   deposit, to-go cups) is skipped (`SKIPPED_SECTIONS` in `parse.ts`). Camppuccino meals are matched
   by name across all `cafe` categories, so an item that moves to another section keeps its ratings.

Implementation notes that differ from the plan above:

- Files live in `src/features/mensa/camppuccino/` (`fetch.ts`, `parse.ts`, `opening-state.ts`,
  `sync.ts`, `refresh.ts`, `queries.ts`) and `src/components/mensa/` (`camppuccino.tsx`,
  `opening-status.tsx`, `use-now.ts`). The migration is `0006_camppuccino.sql`.
- Price ranges store the lower bound and `price_note = "ab"`. Unparseable prices store no cents and
  the raw text as note.
- `getCamppuccinoOpenings()` returns windows from the start of today, so the menu panel can show the
  whole day's hours. The browser drops ended windows.

## 7. Rollout

1. `pnpm db:migrate` (enum value `cafe`, `camppuccino_openings`)
2. Deploy. Run the first sync with "Camppuccino neu laden" on `/admin/mensa` (or
   `curl -H "Authorization: Bearer $CRON_SECRET" https://…/api/cron/camppuccino`). Until then the
   home page row shows "Geschlossen" and `/mensa` has no Camppuccino panel.
