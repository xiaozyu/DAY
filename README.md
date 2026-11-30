# OurDays — a replacement for The Couple

Vanilla JS PWA + Supabase. No build step; push it straight to GitHub Pages.

## Structure
```
index.html            entry point
config.js             ← Supabase URL / anon key go here (leave empty = demo mode)
css/app.css
js/app.js             UI (Home / Story / Memo / My)
js/backend-supabase.js  cloud backend
js/backend-local.js     demo backend (IndexedDB, single device)
sw.js / manifest.webmanifest / icons/
supabase/schema.sql   tables + RLS + RPC + Storage, run once
```

## Deployment (about 10 minutes)
1. supabase.com → New project (Region: Tokyo `ap-northeast-1` is closest)
2. SQL Editor → paste all of `supabase/schema.sql` → Run
3. Authentication → Sign In / Providers → Email → **turn off Confirm email** (otherwise signing up requires an email verification click)
4. Project Settings → API → copy `Project URL` and the `anon public` key into `config.js`
5. Push to GitHub → Settings → Pages → Branch `main` / root
6. iPhone Safari opens the Pages URL → Share → **Add to Home Screen** → sign up from the home-screen icon
   - The home-screen PWA and Safari have **separate login state**, so sign in inside the PWA
7. Pairing: A My → Connect with partner → Create space (enter the first day together) → get the invite code → B signs up and enters it

## Features (v1)
| The Couple | OurDays |
|---|---|
| Home D+N days, background photo, both avatars + mood weather | ✔ (the start day counts as day 1, can switch to day 0) |
| Story heart calendar / list / search | ✔ swipe left/right to change month, tap the title to pick a month, "First day together" / "Today" jumps |
| Story photos (30 per story for premium) | ✔ 30 photos, auto-compressed to 1600px JPEG |
| Comments | ✔ |
| Memo (wish list / shopping list) | ✔ notes / checklists, pinning, colors, check items off from the card |
| Anniversaries (100-day marks, yearly, birthdays) | ✔ + custom yearly / monthly / one-time |
| Decoration themes | ✔ 6 theme colors (shared by both of you) |
| Lock | ✔ 4-digit PIN (per device) |
| Album | ✔ all photos in a grid, tap to jump to the story |
| Live sync | ✔ Supabase Realtime: the partner's new posts refresh automatically |
| Backup | ✔ JSON export (text only / with photos), JSON import (appends) |

Not built yet (to add later): push notifications (iOS Web Push requires the PWA on the home screen + VAPID + Edge Function), lunar birthdays, home-screen widgets (impossible for a PWA; would need a native app or the Shortcuts app as a workaround), sticker decorations.

## Capacity estimate (Supabase Free)
- Storage 1 GB: about 300 KB per compressed photo → **about 3,000 photos**
- DB 500 MB: text is negligible
- A free project **pauses after 7 days without use** (both of you open it daily, so it won't happen; if it does, restore it with one click in the Dashboard)

## Moving the old diary over
1. **Do this now**: check The Couple's settings (and the 4.2.0 "make an album from records" feature) for anything exportable
2. If there's an export file → hand it over and I'll write a `the-couple → ourdays JSON` converter, then load it through "Data backup → Import"
3. If there's no export → before it shuts down, screenshot the stories day by day / copy the text out, to avoid losing them
4. Import format (`app: "ourdays", version: 1`): `stories[]` = `{story_date, title, body, mood, author_id, photos[], comments[]}`; photos go into `files{path: dataURL}`

## Security
- The anon key is public; security comes from RLS: all tables are restricted to `couple_id = my_couple_id()`
- `profiles.couple_id` can only change through the `create_couple / join_couple / leave_couple` RPCs (a trigger blocks direct changes)
- The Storage bucket is private; photos are read through 24-hour signed URLs
