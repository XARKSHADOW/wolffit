# WolfFit — Phase 1 setup guide (Android · Nubia Red Magic 5G · Brave)

**The hard truth first:** your data will live in exactly one place, Brave's storage for one web address on one phone. Clearing Brave's site data, uninstalling Brave, a Brave "clear on exit" setting, or changing the app's web address will make it look like the data is gone. **The export file is your only real backup.** [Confident]

**On losing the old WolfFit:** Netlify Drop is the likely culprit, not your code. Anonymous Drop sites get deleted unless you claim them with an account, and dropping the folder again gives you a *new* random address, which is a new origin with empty storage. [Probable] This guide avoids both problems.

---

## Step 0: Where to host it

Service workers (the offline engine) only run on **HTTPS** or **localhost**. Your data is tied to the exact **origin**, meaning scheme + host + port. `http://localhost:8080`, `http://localhost:8081` and `http://127.0.0.1:8080` are three separate, empty databases. [Confident]

| | A. Termux localhost | **B. GitHub Pages (recommended)** | C. Open file from storage (`file://`) |
|---|---|---|---|
| Works offline after install | Yes. Once cached, it opens with the server stopped (tested). [Confident] | Yes, from cache. [Confident] | No |
| Data stays on phone only | Yes | Yes. GitHub hosts only the code files, never your data. [Confident] | — |
| Origin stays stable | Only if you always use the same host and port | Yes, as long as you keep the same username and repo name | No |
| Updating the app | Copy files, start server, open app | Upload files in the browser | — |
| Effort | High: Termux, command line, server must be running for install and updates | Low: one-time account and upload | — |
| Risks | Android kills Termux in the background; port typo = "missing" data | The code is public (free Pages needs a public repo). Your data is not. | Doesn't work |

**C (`file://`) is not suitable** because there is no service worker (so no offline caching or install), no installable manifest, storage treats the file as an opaque origin that may not persist or may change, and Brave on Android restricts local-file access. [Confident]

**Recommendation: B, GitHub Pages.** You get a stable HTTPS address, a proper install, and updates are a browser upload. After the first load the app never needs the internet. Termux gives you no extra privacy, because your data never leaves the phone with B either, and it adds a fragile moving part (the server and the port) at exactly the moments you install and update. [Confident]

### If you still want A (Termux)
1. Install **Termux from F-Droid**. The Play Store version is outdated. [Confident]
2. In Termux run `pkg install python`, then `termux-setup-storage` and allow access.
3. Put the app files in `Download/wolffit/` on the phone.
4. Run `cd ~/storage/downloads/wolffit && python -m http.server 8080`
5. In Brave open **exactly** `http://localhost:8080`, always this, never `127.0.0.1` or another port. Install it as in Step 3 below.
6. You can stop the server afterwards. Start it again only to install updates.

---

## Brave-specific quirks (read these)

- **"Clear data on exit"**: Brave Settings → Privacy and security → *Clear browsing data* → on exit. If **"Cookies and site data"** is ticked there, Brave wipes WolfFit every time you close it. Make sure it's off. [Confident that the setting exists; exact menu wording varies by version]
- **Never use a Private tab.** It throws everything away on close. [Confident]
- **Install looks different from Chrome.** Google only lets Chrome build a full "WebAPK". Brave installs a home-screen shortcut that opens full-screen. It may carry a small Brave badge and may not show up in Android's app list. It still works offline. [Probable]
- **Shields** block third-party trackers. WolfFit makes no third-party requests, so Shields can stay on. [Probable]
- **Persistent storage** may show "Not granted". Chromium-based browsers decide this with heuristics: installing, bookmarking and regular use help. Brave may simply refuse. It only matters when the phone is very low on space, and the export covers you either way. [Probable]
- **Notifications:** not part of Phase 1. In Phase 3 I'll be honest about what Brave can do offline. Expect phone alarms to be the reliable option. [Probable]

---

## Step 1: Get the files onto your phone

Download every file from this project's `wolffit/app/` folder to your phone's **Download** folder. There should be 10 files:

`index.html, styles.css, app.js, manifest.json, sw.js, icon-192.png, icon-512.png, maskable-192.png, maskable-512.png, apple-touch-icon.png`

All the icons sit next to the other files (no subfolder), so uploading from a phone is a single pick.

## Step 2: Put them on GitHub Pages (from the phone, about 10 minutes)

1. In Brave, go to github.com and create a free account. **Pick a username you'll keep**, because it becomes part of the app's address.
2. Tap **+** → **New repository**. Name: `wolffit`. Set it to **Public**. Tick "Add a README". Tap **Create repository**.
3. In the repo tap **Add file → Upload files**. If the button is missing, turn on Brave's ⋮ → **Desktop site**. Choose all 10 files and tap **Commit changes**.
4. Open **Settings → Pages**. Under *Build and deployment*, set Source to **Deploy from a branch**, Branch to **main**, folder **/ (root)**, then tap **Save**.
5. Wait 1–2 minutes. Your address is `https://YOUR-USERNAME.github.io/wolffit/`. **Bookmark it.**

(If you connect GitHub to Claude, I can create the repo and upload the files for you. You'd still do the install steps yourself.)

## Step 3: Install to the home screen

1. Open your address in Brave and wait for the Home screen to load fully.
2. Tap ⋮ → **Add to Home screen** (it may say **Install app**) → **Install/Add**.
3. Open WolfFit **from the new icon**, go to **Settings** and check:
   - *Running as* = **Installed app**
   - *Offline cache* = **wolffit-v1.0.0** (if it says "not active yet", close and reopen once)
   - *Address (origin)* = your github.io address. Write it down.

## Step 4: The airplane-mode test

1. Open WolfFit once while online, then close it.
2. Turn on **Airplane mode** (Wi-Fi off too).
3. Open WolfFit from the icon. It should load, show an orange **Offline** pill, and every tab should work.
4. Export a backup while offline. It should save to Downloads.

---

## Phase 1 test checklist (on your phone)

- [ ] Installs from Brave and opens full-screen from the icon
- [ ] Airplane-mode test passes
- [ ] Settings shows Persistent storage status (Granted or Not granted, either is OK, just tell me which)
- [ ] **Export all data** saves `wolffit-backup-YYYY-MM-DD.json` to Downloads
- [ ] **Share backup** (if shown) opens Android's share sheet. Try sending it to Google Drive
- [ ] **CSV export** says "Nothing to export yet". That's expected until Phase 2
- [ ] **Import backup** with the file you just exported shows a preview table and does **not** change anything until you confirm
- [ ] Importing a random non-WolfFit JSON file is rejected with a clear reason
- [ ] **Delete all data** shows the in-app confirm box. Cancel works. Delete works
- [ ] Bottom nav switches between all 5 tabs, with no sideways scrolling
- [ ] Workout tab shows: "20 kg adjustable set (converts to barbell), no bench."

Send me what passes or fails, plus the Persistent storage result.

---

## How to update later without losing data

1. I give you new files. Each one has its version bumped (`VERSION` in `sw.js`, `APP_VERSION` in `app.js`).
2. In your GitHub repo use **Add file → Upload files**, upload the changed files (same names overwrite), then **Commit**.
3. Open WolfFit while online. Within a minute an **"Update ready"** bar appears. Tap **Update**.

Your data lives in IndexedDB, which updates never touch. Database changes go through numbered **migrations** in `app.js` that only add or reshape data and never wipe it. [Confident] **Never rename the repo or your GitHub username.** That changes the origin, and the app would open empty. (Your data wouldn't be deleted, but you'd need your export to move it to the new address.)

## Back up and restore (including changing phones)

- **Back up:** Settings → Export (or Share → Google Drive). The app nags you after 7 days without an export. Keep a few dated copies.
- **New phone:** install Brave, open the same github.io address, install it, then Settings → Import backup → pick the file → check the preview → Replace.
- Before any import, the app automatically downloads a safety copy of what's on the phone (tickbox, on by default).

## Common problems

| Problem | Fix |
|---|---|
| No "Install"/"Add to Home screen" option | Make sure the page has fully loaded over **https** (or localhost). Reload once. Check you're not in a Private tab. |
| Blank screen offline | The app was never fully loaded online after installing. Go online, open it, check that Settings → Offline cache shows a version, then retry. |
| "All my data is gone" | Check Settings → Address. Is it the **same origin** as before (same username/repo, or same localhost port)? Did Brave clear site data on exit? If yes, restore from your export. |
| Update bar never appears | Open the app online, close it fully, reopen it. GitHub can take a few minutes to publish new files. |
| Persistent storage "Not granted" | Normal in Brave. Install the app, use it for a few days, and tap "Ask again". Keep exporting either way. |
| Downloads not appearing | Brave ⋮ → Downloads. Check Brave has storage permission in Android Settings → Apps → Brave. |

---

## What's in Phase 1 (files and what each does)

| File | Purpose |
|---|---|
| `index.html` | App shell: top bar, 5 views, bottom nav, in-app confirm dialog |
| `styles.css` | Dark, mobile-first styling. 52 px tap targets, no horizontal scroll |
| `app.js` | IndexedDB layer (schema v1, migrations), navigation, persistence status, JSON/CSV export, validated import with preview, backup banner, delete-all, service worker updates |
| `sw.js` | Offline cache (cache-first), versioned, with a user-triggered update |
| `manifest.json` | Install info: name, icons, standalone, portrait, dark colours |
| `*.png` | Icons (normal + maskable) |

**Backup file format:** `{ app: "wolffit", schemaVersion: 1, appVersion, exportedAt, data: { meta, exercises, programs, sessions, bodyMetrics, habits, habitLogs } }`. Each section is a list of records.

**Dropped from scope:** item 21 (WolfFit importer). There is no old code or data to import from. If an old export file turns up, send it and I'll add an importer.

## Equipment, and what it means for Phase 2

Saved in the app: **20 kg adjustable set, converts to a barbell, no bench.** Phase 2 seeds the exercise library around it: floor press, floor flyes, bent-over and single-arm rows, overhead press, goblet and split squats, Bulgarian split squats (rear foot on a chair or sofa), RDLs, hip thrusts, curls, and skull-crushers on the floor.

**Strategic flag:** 20 kg total runs out fast for legs. Each dumbbell tops out around 10 kg including the handle. [Confident] So Phase 2 will lean on single-leg moves, higher rep ranges (up to around 15–20), and slow tempo as progression tools, not just adding weight. [Probable]

**For Phase 2 I need:** the handle weight, the connector bar weight, and the plate list (e.g. 4×1.25, 4×2.5 kg). That sets the smallest weight jump the progression logic can suggest.

---

# Phase 2: workout features (app v2.0.0, data schema v2)

## How to update
Open WolfFit while online. Within a minute you'll see **"Update ready"**. Tap **Update**. Your Phase 1 data is kept. The upgrade adds the exercise library, your 4-day program and the detailed equipment info (data migration v1 → v2).

## What changed
| File | Change |
|---|---|
| `app.js` | Equipment maths, exercise library (29 no-bench moves), 4-day Upper/Lower program, program builder, Active Workout Mode, double progression, stall/deload, PRs, Busy Day Mode, rotation, history calendar, progress charts, weekly volume, body metrics, equipment editor, migration v2 |
| `index.html` | Workout and History views are now drawn by app.js. Added a pop-up "sheet" for forms. Settings has Equipment and Workout settings |
| `styles.css` | Styles for steppers, rest timer, calendar, charts, forms. Disabled buttons now look disabled |
| `sw.js` | VERSION → wolffit-v2.0.0 (this is what triggers the update) |

## How the key features work
- **Weights:** the + and − buttons only step through weights your plates can actually make. Under the number it shows the plates for **each side**. For pair exercises the weight is **per dumbbell**.
- **Progression (double progression):** stay at a weight until **every** set hits the top of the rep range (e.g. 4×12). Then the app suggests the next weight up and drops you back to the bottom of the range (e.g. 8 reps). When you're at the max your set can load, it tells you to add reps, slow the lowering, or switch to a one-arm/one-leg version.
- **Stall + deload:** if the last 3 sessions of an exercise (changeable in Settings) are at the same weight with no extra reps, it flags a stall and suggests one weight step down with one less set for that day.
- **PRs:** heaviest weight, most reps at a weight, and best estimated 1RM. They're checked as you log each set and listed in the finish summary.
- **Rotation:** "next workout" is simply the day after the last one you did. Miss three days and you still get the right next session.
- **Busy Day Mode:** only exercises marked *busy* (the 3 main compound moves per day), max 3 sets, max 60 s rest. That's about 15–20 minutes. Change which exercises count in Program → Edit.
- **Interrupted workout:** every set is saved instantly. If a guest needs you and the app closes, reopening it goes straight back to your workout.
- **Keep screen on:** the app keeps the screen on during a workout (Wake Lock). If you switch apps, Android releases it and the app takes it back when you return.
- **Rest timer:** beeps and vibrates when rest ends. ⚠️ If the screen is off or you're in another app, Android may delay the alarm, so keep WolfFit on screen while resting. [Probable]

## Phase 2 test checklist (on your phone)
- [ ] Update bar appears and the update keeps your data (Settings → About shows 2.0.0 / wolffit-v2.0.0 / schema v2)
- [ ] Settings → Equipment shows 10 kg max per dumbbell. Edit the handle weight if you've weighed it
- [ ] Workout → Today shows **Upper A** with Start and Busy Day buttons
- [ ] Start a workout: + and − step through 1.5 / 2.5 / 4 / 5 / 6.5 / 7.5 / 9 / 10 and show the plates per side
- [ ] Log a set: the rest timer counts down, then beeps and vibrates at zero (check the media volume is up)
- [ ] Screen stays on during rest
- [ ] Swap an exercise, and skip one
- [ ] Close the app mid-workout and reopen: you're back where you were
- [ ] Finish: the summary shows minutes, sets, kg and PRs. Workout → Today now shows **Lower A**
- [ ] History → Calendar shows the day highlighted. Tap it, then View
- [ ] History → Body: log weight and waist, and the charts draw
- [ ] Do the same exercise again the next time: "Last time" shows your numbers and the suggestion follows the rule above
- [ ] Settings → Export works and the file includes your workout

## Known limits
- The handle and connector weights are estimates (1.5 kg and 0.5 kg). Weigh them for exact numbers.
- "Max one dumbbell 18.5 kg" assumes every plate fits on one 35 cm handle. It may not physically fit. [Speculative]
- The "Workout done" habit gets ticked automatically once Phase 3 adds habits.

---

# Phase 2.1: weekly schedule + set fixes (app v2.1.0, data schema v3)

Update the same way: open the app online, then tap **Update**. Data is kept (migration v2 → v3 adds a schedule to each program).

## What changed
- **Weekly schedule with rest days.** Default: **Mon Upper A · Tue Lower A · Wed rest · Thu Upper B · Fri Lower B · Sat/Sun rest**. Change it in Workout → Program → Schedule, or switch to *Rotation* (no fixed days).
- **One session per day.** After you finish, Today and Home show **"✓ Done for today"** and when the next session is. ("Train again anyway" is hidden under a fold.)
- **Missed sessions (v2.1.1, your choice):** each training day offers its own planned session (Friday is always Lower B). A session you missed earlier in the week is offered as an optional catch-up on rest days. Every Monday starts a fresh week.
- **Log set locks** when the target sets are done ("All 3 sets done ✓"). If you really want another, tap **+ Add an extra set**.
- **Edit a logged set:** the **Edit** button next to each set changes weight, reps or RPE, and PRs are re-checked.

## Phase 2.1 test checklist
- [ ] After updating, Workout → Today shows the Mon–Sun strip. Today (Friday) shows ✓ if you already trained today
- [ ] Program → Schedule: set a day to Rest and back. Switch to Rotation and back to Weekly
- [ ] In a workout, finish all sets of an exercise: Log set greys out, and "+ Add an extra set" works
- [ ] Edit a logged set and add the RPE: the row updates
- [ ] On a rest day (Wed/Sat/Sun), the app says Rest day, or offers a catch-up if you missed one

---

# Phase 2.2: pictures + approved improvements (app v2.2.0, schema v3, no data change)

Update the same way (open online, tap **Update**).

## What's new
- **Exercise pictures:** each of the 29 exercises has a START → END drawing, shown under **"How to do it"** during a workout (open automatically for your first 3 sessions of that exercise) and via **View** in Workout → Library. They're simple stick figures: good for body position, not fine technique. Read the cues too.
- **Your own photo:** Library → Edit → **Add my own photo**. Take a photo or pick a screenshot. It's shrunk to about 10–60 KB and kept only on this phone (it's included in your backup file).
- **Warm-up sets:** before the first two compound exercises of a session, the app suggests 1–2 lighter sets (about 50% and 75% of your working weight, rounded to real plate loads). Tick them off. They're never logged, so they don't affect progression or PRs.
- **Edit past workouts:** History → Calendar → View → **Edit** on any set (weight, reps, RPE, or delete).
- **Protein target:** History → Body shows **1.6 g × your 7-day average weight** per day. Phase 3's protein habit will use it.
- **Last-week review** on Home (titled "Monday review" on Mondays): workouts done vs planned, sets, PRs, and weight and waist change.

## Phase 2.2 test checklist
- [ ] Start a workout: the picture shows under "How to do it" and makes sense for the move
- [ ] The warm-up box appears on exercise 1, Tick works, and it disappears after your first real set
- [ ] Library → View shows the picture. Add your own photo to one exercise and check it appears in the workout
- [ ] History → View a finished workout → Edit a set → Save
- [ ] History → Body shows a protein target once you've logged your weight
- [ ] Home shows the Last week card (needs at least one workout or weigh-in from last week)

---

# Phase 3: habit tracker (app v3.0.0, data schema v4)

## How to update
Open WolfFit while online, then tap **Update** on the bar at the top. If the bar doesn't show, close the app fully and open it again. The upgrade adds 6 starter habits. Your workouts, weigh-ins and settings are kept.

## What changed
- **New Habits tab.** Shows today's checklist. Use ‹ › to fix the last 30 days, so missing a day of logging isn't a problem.
- **Two habit types.**
  - Yes/no habits have a big round tick button.
  - Number habits have − / + buttons and a **Set** button to type an exact amount.
- **Starter habits** (you can edit or delete any of them):
  - Workout done: auto-ticked when you finish a workout, and it follows your Mon/Tue/Thu/Fri schedule.
  - Water: 2.5 L, +0.25 per tap.
  - Protein: the target is 1.6 g × your 7-day average weight, so it changes as your weight does.
  - Sleep: 7 h.
  - Steps: 8,000. Type in the number from your phone's step counter. WolfFit can't read the step sensor.
  - No late-night eating: in-app reminder at 21:00.
- **How often:** every day, specific days, or X times a week on any days.
- **Streaks:** your current and best streak. With **grace day** on, one miss per 7 scheduled days doesn't reset the streak. It just doesn't add a day. Today never breaks a streak.
- **Tap a habit's name** to see its streaks, a monthly heatmap (‹ › changes month) and weekly completion % for the last 4 weeks.
- **Home** shows today's habits, with quick +/− and your top 3 streaks.
- **Polish:** long habit names no longer overlap the numbers. Week % ignores today until you tick it, and ignores days before a habit existed.

## Reminders: the honest version
WolfFit has no server, so it **cannot send reliable notifications while it's closed**. Brave/Android may allow some tricks, but they're unreliable and get killed by battery savers, so I didn't fake it.

What it does: when you open or switch back to the app after a habit's reminder time, a banner lists what's still undone. ✕ hides it for the rest of the day.

For anything that must actually ping you (water through the day, bedtime cutoff), set a **repeating alarm in the phone's Clock app**.

## Phase 3 test checklist
- [ ] Update to v3.0.0 (Settings → About). Your old workouts are still in History.
- [ ] Habits tab shows the starter habits. Workout done sits under "Not scheduled today" on Wed/Sat/Sun.
- [ ] Tick No late-night eating, then tap again to untick.
- [ ] Water: tap +0.25 ten times. It turns green with a "target hit" message.
- [ ] Steps: Set → type a number → Save.
- [ ] Protein target matches History → Body.
- [ ] ‹ to yesterday, log something, then › back to today.
- [ ] Finish a workout. Workout done is ticked automatically.
- [ ] Tap a habit's name to see the heatmap, then use Edit → change frequency → Save.
- [ ] New habit (e.g. "No sugary drinks", 5× a week) → then Delete it. An in-app confirm dialog appears.
- [ ] Set a reminder time a minute from now, leave the app, come back. The banner appears.
- [ ] Settings → Export. The file includes your habits.
- [ ] Airplane mode: the Habits tab still works.

---

# v3.1.0: fixes from your testing (schema v4, no data change)

## What changed
- **History → Body:** every entry now has an **Edit** button. Fix the weight or waist, or clear a box to remove that value. You no longer have to delete and re-enter.
- **Skipped work is saved.**
  - Exercises you skip, or never reach before tapping Finish, are saved and shown as **skipped** in the finish summary, History and the CSV.
  - If you log fewer sets than planned (e.g. 3 of 4), it shows "3/4 sets · 1 skipped".
- **How skipped work affects suggestions:**
  - A skipped set counts as *not* hitting the target, so the weight never goes up after an incomplete session.
  - Skipped exercises and incomplete sessions are left out of stall detection. Running out of time isn't the same as failing to progress, so it won't push you into a deload.
- **Habits:**
  - **The + button stops exactly at your target.** For example, 130 g + 10 with a 135 g target gives 135. Taps after that add normally.
  - **Typing an exact amount:** tap the value (e.g. "2.5 / 2.8 L ✎") or the **Type** button. This works on Home too.
  - **Changing the + step:** Habits → tap the habit name → Edit → "Each + tap adds".

## v3.1 test checklist
- [ ] History → Body → Edit an entry, change the weight, Save
- [ ] Start a workout, log 3 of 4 sets on exercise 1, skip exercise 2, Finish. The summary shows "3/4 sets · 1 skipped" and "skipped"
- [ ] History → open that workout. The skipped labels are there
- [ ] Next time on that exercise, the suggestion keeps the same weight (no jump up)
- [ ] Set the Water target to 2.8, tap + until done. It lands on 2.8 exactly
- [ ] Home → tap a habit's value → type a number → Save

---

# v3.2.0: body goal + Progress overview (schema v4, no data change)

## What's new
- **History → Body → Goal**
  - **Setting it:** tap **Set goal** and enter a target waist, plus an optional target weight and target date. Your current numbers are saved as the starting point.
  - **What it shows:** % of the way, how much is left, your recent pace per week, the date you'll reach the goal at that pace, and "on track / behind" if you set a date.
  - **Losing too fast:** a warning appears if your 7-day average drops more than 1% of your bodyweight in a week, because that risks losing muscle. The weight goal also shows "faster than safe".
  - **Changing it:** Edit → "Restart progress from today's numbers", or Remove goal. The goal is included in your JSON backup.
- **History → Progress → Overview**
  - **Consistency:** sessions done vs planned for the last 8 weeks.
  - **Exercise status:** each exercise shows Ready to go up / Progressing / Stalling (x of 3 flat) / Deload due. Tap one to see its chart.
  - **PR board:** heaviest set and best estimated 1RM per exercise, with the date you first hit it.
- **History → Progress → One exercise:** the chart now has a trend line showing est. 1RM over the last 3 sessions vs the 3 before.

## v3.2 test checklist
- [ ] Body → Set goal (e.g. waist 90, weight 74, a date) → the Goal card shows progress
- [ ] Edit goal → Remove goal → in-app confirm
- [ ] Progress → Overview shows Consistency, Exercise status and PR board
- [ ] Tap an exercise in status → it opens its chart
- [ ] Export a backup after setting a goal (the goal is in the file)

---

# Phase 4 / v4.0.0: dashboard, equipment ceiling, share fix (schema v4, no data change)

## What changed
- **Home dashboard**, top to bottom:
  1. Today's workout.
  2. Today's habits.
  3. **This week:** Mon–Sun dots (green = trained, orange ring = planned), workouts done vs planned, habit %, 7-day average weight with its change, waist-goal bar, top streaks.
  4. **Last week** review (shown Mon–Wed only).
  - Storage details moved off Home; they're in Settings.
- **Equipment ceiling.** Once a lift reaches the heaviest load your plates allow (10 kg per dumbbell in a pair, 18.5 kg single, 20.5 kg barbell), the app stops suggesting more weight.
  - It suggests +1 rep per session up to about 20 reps, then a slower lowering, pauses, or a harder version. Examples: floor press → 2 s pause or one-arm; goblet squat → Bulgarian split squat; RDL → single-leg RDL.
  - A lift at max load is **never** marked stalled or deload due because of it. Progress → Overview shows it as "At max load".
  - Lifts below max still get normal stall/deload advice.
  - If you buy more plates, update Settings → Equipment and the ceiling moves up automatically.
- **Share backup to Drive / email fixed.**
  - **Cause:** Chrome-based browsers on Android (Brave included) refuse to share `.json` files. Only certain file types are allowed, even though the browser says sharing is supported.
  - **Fix:** the backup is now shared as `wolffit-backup-DATE.txt`. It contains the same data, and **Import accepts .txt and .json**.
  - **If sharing is still refused:** the app saves the backup to Downloads and shows the steps: Files app → Downloads → long-press the file → Share → Drive/Gmail.

## Phase 4 test checklist
- [ ] Update to 4.0.0 (Settings → About)
- [ ] Home shows Today's workout, Today's habits and This week (dots, workouts, habits %, weight)
- [ ] Settings → **Share backup to Drive / email** → pick Drive → it saves `wolffit-backup-….txt`
- [ ] Settings → Import → pick that .txt from Drive/Downloads → the preview appears (don't confirm unless you mean to restore)
- [ ] Progress → Overview: any lift you log at 10 kg per dumbbell shows "At max load", not "Deload due"
- [ ] Airplane-mode check one more time (the app opens and works)

---

# v4.1.0: barbell first, convert the bar once (data schema v5)

## What changed
- **Every day now opens with a barbell lift:**
  - Upper A: **Barbell floor press** (was dumbbell floor press)
  - Lower A: **Barbell front squat** (was goblet squat)
  - Upper B: **Barbell bent-over row** (was dumbbell bent-over row)
  - Lower B: Barbell RDL (unchanged)
- **The rest of each day stays in the same order on dumbbells**, so you build the bar once, then take it apart once.
- **Why the barbell:** it goes up in 1 kg steps (pairs jump 2–3 kg), so progress is smoother. Its max is about 20.5 kg, roughly the same as both dumbbells together.
- **Hints in the active workout:**
  - the first exercise says "build the bar now"
  - the first dumbbell exercise says "take the bar apart now"
- **Busy Day Mode** starts with the barbell lift, then 2 dumbbell lifts. A barbell-only Busy Day would be just one exercise, so I kept it at 3.
- **What's kept:** your weekly schedule, history, sets/reps edits and custom programs. Only the 3 starter exercises are swapped, and only where you hadn't already changed them yourself.
- **Old history:** workouts logged under the dumbbell versions stay in History under their old names. The barbell versions start fresh: "First time: pick a weight…".

## v4.1 test checklist
- [ ] Update to 4.1.0 (Settings → About)
- [ ] Workout → Program: each day starts with a barbell exercise and your schedule is unchanged
- [ ] Start a workout. Exercise 1 shows "Barbell first: build the bar now", and exercise 2 shows "Switch now: take the bar apart into dumbbells"
- [ ] Busy Day Mode starts with the barbell lift
- [ ] History still shows your earlier workouts
