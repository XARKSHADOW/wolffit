/* =====================================================================
   WolfFit — app.js  (Phase 2: workout features on top of the Phase 1 shell)
   ---------------------------------------------------------------------
   Sections in this file:
     1. Constants, seed data (your equipment, exercise library, 4-day split)
     2. Database layer (IndexedDB open, migrations, helpers)
     3. UI helpers (toast, confirm, sheet, download, dates)
     4. Navigation + tap handling (data-act buttons)
     5. Equipment maths (which weights you can actually load)
     6. Progression, stalls, deloads, personal records
     7. Workout tab: Today / Program builder / Exercise library
     8. Active Workout Mode (logging, rest timer, wake lock, swap/skip, finish)
     9. History tab: Calendar / Progress charts / Weekly volume / Body metrics
    10. Charts (drawn on <canvas>, no libraries)
    11. Storage persistence status
    12. Export (JSON + CSV) and backup reminder
    13. Import with validation + preview
    14. Delete-all
    15. Service worker registration + "update ready" bar
    16. Settings screen + startup
   No frameworks, no build step. Plain browser JavaScript.
   ===================================================================== */
"use strict";

/* ---------------------------------------------------------------------
   1. CONSTANTS + SEED DATA
   --------------------------------------------------------------------- */

// Shown in Settings > About. Keep in step with VERSION in sw.js.
const APP_VERSION = "4.1.0";

// DATA SCHEMA VERSION = IndexedDB version number.
// Rule: when a future phase changes how data is stored, bump this by 1 and
// add a matching entry in MIGRATIONS (and EXPORT_MIGRATIONS for old backup
// files). Never edit an old migration.
const SCHEMA_VERSION = 5;

const DB_NAME = "wolffit";

// Every object store (think: table). "meta" uses key "key"; others use "id".
const STORES = {
  meta:        { keyPath: "key" },                             // settings, equipment, rotation, activeSession …
  exercises:   { keyPath: "id" },                              // exercise library
  programs:    { keyPath: "id" },                              // splits / days
  sessions:    { keyPath: "id", indexes: ["date"] },           // finished workouts
  bodyMetrics: { keyPath: "id", indexes: ["date"] },           // weight / waist
  habits:      { keyPath: "id" },                              // habit definitions   (Phase 3)
  habitLogs:   { keyPath: "id", indexes: ["date", "habitId"] } // daily habit entries (Phase 3)
};
const STORE_NAMES = Object.keys(STORES);

/* YOUR EQUIPMENT (from the box: 20 kg chrome spinlock set).
   handleKg = one handle WITH its two collars. The box says the 20 kg total
   includes bars and collars: 20 − 17 kg of plates = 3 kg for 2 handles + 4
   collars ≈ 1.5 kg each. connectorKg is a guess (not on the box) — weigh it
   and fix it in Settings > Equipment. */
const DEFAULT_EQUIPMENT = {
  handleKg: 1.5,
  connectorKg: 0.5,
  plates: [ { kg: 2.5, count: 4 }, { kg: 1.25, count: 4 }, { kg: 0.5, count: 4 } ],
  bench: false,
  convertsToBarbell: true
};

const DEFAULT_SETTINGS = {
  stallSessions: 3,   // flag a stall after this many sessions with no progress
  sound: true,        // beep when rest is over
  vibrate: true       // vibrate when rest is over / on PRs
};

// How an exercise is loaded. Weight you log means:
//   dbPair   -> weight of ONE dumbbell (you hold two)
//   dbSingle -> weight of the one dumbbell
//   barbell  -> whole bar incl. plates
//   bodyweight -> no weight, reps (or seconds) only
const EQUIP_LABEL = { dbPair: "Dumbbells (pair)", dbSingle: "One dumbbell", barbell: "Barbell", bodyweight: "Bodyweight" };
const MUSCLES = ["Chest", "Back", "Shoulders", "Biceps", "Triceps", "Quads", "Glutes", "Hamstrings", "Calves", "Core"];

/* EXERCISE LIBRARY — chosen for: no bench, max ~10 kg per dumbbell as a
   pair, ~20 kg barbell. Format: [id, name, muscle, equipment, compound, cues, notes] */
const SEED_EXERCISES = [
  ["ex-floor-press", "Dumbbell floor press", "Chest", "dbPair", true, "Lie on floor, knees bent. Elbows ~45° from body, pause when upper arms touch floor, press up.", "Bench press replacement."],
  ["ex-bb-floor-press", "Barbell floor press", "Chest", "barbell", true, "Grip just wider than shoulders. Lower to chest height until triceps touch floor.", "Heavier option once dumbbells max out."],
  ["ex-pushup", "Push-up", "Chest", "bodyweight", true, "Body in one straight line, chest to fist height, full lockout.", "Make harder: feet on a chair, or 3 s lowering."],
  ["ex-floor-fly", "Floor fly", "Chest", "dbPair", false, "Slight bend in elbows, open arms until they touch floor, squeeze up.", ""],
  ["ex-pullover", "Floor pullover", "Back", "dbSingle", false, "Hold one dumbbell with both hands over chest, lower behind head with slightly bent arms.", ""],
  ["ex-1arm-row", "One-arm row", "Back", "dbSingle", true, "Hand and knee on a chair or sofa, back flat. Pull dumbbell to hip, not chest.", "Reps are per arm. Uses all plates on one handle = heavier than pair moves."],
  ["ex-bo-row", "Bent-over row", "Back", "dbPair", true, "Hinge to ~45°, flat back, pull both dumbbells to lower ribs.", ""],
  ["ex-bb-row", "Barbell bent-over row", "Back", "barbell", true, "Hinge, flat back, pull bar to belly button.", ""],
  ["ex-ohp", "Standing overhead press", "Shoulders", "dbPair", true, "Squeeze glutes, press straight up, biceps by ears at top.", ""],
  ["ex-arnold", "Arnold press", "Shoulders", "dbPair", true, "Start palms facing you, rotate out as you press.", ""],
  ["ex-lateral", "Lateral raise", "Shoulders", "dbPair", false, "Lead with elbows, raise to shoulder height, slow down.", "Light weights are normal here."],
  ["ex-rear-fly", "Rear delt fly", "Shoulders", "dbPair", false, "Hinge forward, arms slightly bent, open to the sides.", ""],
  ["ex-curl", "Biceps curl", "Biceps", "dbPair", false, "Elbows pinned to sides, no swinging, slow lowering.", ""],
  ["ex-hammer", "Hammer curl", "Biceps", "dbPair", false, "Palms facing each other.", ""],
  ["ex-skull", "Floor skull crusher", "Triceps", "dbPair", false, "Lie on floor, upper arms still, lower dumbbells beside head.", ""],
  ["ex-oh-ext", "Overhead triceps extension", "Triceps", "dbSingle", false, "One dumbbell in both hands behind head, elbows point up.", ""],
  ["ex-goblet", "Goblet squat", "Quads", "dbSingle", true, "Hold one dumbbell at chest, sit between heels, chest up.", "Uses all plates on one handle."],
  ["ex-bss", "Bulgarian split squat", "Quads", "dbPair", true, "Rear foot on a chair/sofa, front shin near vertical, drop back knee straight down.", "Reps are per leg. Best leg builder with light weights."],
  ["ex-rev-lunge", "Reverse lunge", "Quads", "dbPair", true, "Step back, both knees ~90°, push through front heel.", "Reps per leg."],
  ["ex-stepup", "Step-up", "Quads", "dbPair", true, "Sturdy chair or step, drive through the top foot, control down.", "Reps per leg."],
  ["ex-bb-front-squat", "Barbell front squat", "Quads", "barbell", true, "Bar on front of shoulders, elbows high, sit down between heels.", ""],
  ["ex-rdl", "Romanian deadlift", "Hamstrings", "dbPair", true, "Soft knees, push hips back, dumbbells slide down thighs, flat back.", ""],
  ["ex-bb-rdl", "Barbell Romanian deadlift", "Hamstrings", "barbell", true, "Same as dumbbell RDL, bar close to legs.", ""],
  ["ex-sl-rdl", "Single-leg RDL", "Hamstrings", "dbSingle", true, "Dumbbell in opposite hand to standing leg, hinge, hips square.", "Reps per leg."],
  ["ex-hip-thrust", "Hip thrust", "Glutes", "dbSingle", true, "Upper back on sofa edge, dumbbell on hips, drive up, squeeze 1 s.", ""],
  ["ex-glute-bridge", "Glute bridge", "Glutes", "dbSingle", false, "Back on floor, dumbbell on hips, drive through heels.", ""],
  ["ex-calf", "Single-leg calf raise", "Calves", "dbSingle", false, "Ball of foot on a step, full stretch at bottom, pause at top.", "Reps per leg."],
  ["ex-plank", "Plank", "Core", "bodyweight", false, "Elbows under shoulders, squeeze glutes, don't sag.", "Log SECONDS in the reps box."],
  ["ex-deadbug", "Dead bug", "Core", "bodyweight", false, "Low back pressed into floor, opposite arm and leg extend slowly.", "Reps per side."]
];

/* YOUR 4-DAY UPPER/LOWER SPLIT. busy:true = kept in Busy Day Mode.
   Item: [exerciseId, sets, repMin, repMax, restSec, busy] */
const SEED_PROGRAM_DAYS = [
  ["Upper A", [["ex-floor-press", 4, 8, 12, 90, true], ["ex-1arm-row", 4, 8, 12, 75, true], ["ex-ohp", 3, 8, 12, 90, true],
               ["ex-floor-fly", 3, 10, 15, 60, false], ["ex-lateral", 3, 12, 20, 45, false], ["ex-curl", 2, 10, 15, 45, false], ["ex-skull", 2, 10, 15, 45, false]]],
  ["Lower A", [["ex-goblet", 4, 10, 15, 90, true], ["ex-rdl", 4, 10, 15, 90, true], ["ex-bss", 3, 8, 12, 75, true],
               ["ex-hip-thrust", 3, 12, 20, 60, false], ["ex-calf", 3, 12, 20, 45, false], ["ex-plank", 3, 30, 60, 45, false]]],
  ["Upper B", [["ex-bo-row", 4, 8, 12, 90, true], ["ex-pushup", 3, 8, 20, 75, true], ["ex-arnold", 3, 8, 12, 90, true],
               ["ex-pullover", 3, 10, 15, 60, false], ["ex-rear-fly", 3, 12, 20, 45, false], ["ex-hammer", 2, 10, 15, 45, false], ["ex-oh-ext", 2, 10, 15, 45, false]]],
  ["Lower B", [["ex-bb-rdl", 4, 8, 12, 90, true], ["ex-rev-lunge", 3, 8, 12, 75, true], ["ex-sl-rdl", 3, 8, 12, 60, true],
               ["ex-stepup", 3, 10, 15, 60, false], ["ex-glute-bridge", 3, 12, 20, 60, false], ["ex-deadbug", 3, 8, 12, 45, false]]]
];
const SEED_PROGRAM_ID = "prog-upper-lower";
// Fresh installs get the same barbell-first layout that migration 5 gives existing phones.
SEED_PROGRAM_DAYS.forEach((d) => {
  const eqOf = (id) => (SEED_EXERCISES.find((r) => r[0] === id) || [])[3];
  const swapped = d[1].map((it) => [{ "ex-floor-press": "ex-bb-floor-press", "ex-goblet": "ex-bb-front-squat", "ex-bo-row": "ex-bb-row" }[it[0]] || it[0], ...it.slice(1)]);
  d[1] = swapped.filter((it) => eqOf(it[0]) === "barbell").concat(swapped.filter((it) => eqOf(it[0]) !== "barbell"));
});

/* WEEKLY SCHEDULE. week[0] = Monday … week[6] = Sunday; each slot holds a
   day id from the program, or null for a rest day.
   Default for 4 days: Mon Upper A, Tue Lower A, Wed rest, Thu Upper B,
   Fri Lower B, Sat + Sun rest. Upper and lower alternate so the same
   muscles get ~48 h to recover. */
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOT_ORDER = [0, 1, 3, 4, 2, 5, 6];   // where day 1, 2, 3 … go when building a default week

/** A sensible default schedule for any program. */
function defaultSchedule(program) {
  const week = [null, null, null, null, null, null, null];
  program.days.slice(0, 7).forEach((d, i) => { week[SLOT_ORDER[i]] = d.id; });
  return { mode: "weekly", week };
}

/* STARTER HABITS (all editable/removable). Days: 0 = Monday. */
function seedHabits() {
  const created = today();
  return [
    { id: "h-workout", name: "Workout done", type: "yesno", freq: { kind: "days", days: [0, 1, 3, 4], times: 4 }, grace: true, autoKey: "workout", syncSchedule: true },
    { id: "h-water", name: "Water", type: "number", target: 2.5, unit: "L", step: 0.25, freq: { kind: "daily", days: [], times: 7 }, grace: true },
    { id: "h-protein", name: "Protein", type: "number", target: 135, unit: "g", step: 10, freq: { kind: "daily", days: [], times: 7 }, grace: true, autoKey: "protein" },
    { id: "h-sleep", name: "Sleep", type: "number", target: 7, unit: "h", step: 0.5, freq: { kind: "daily", days: [], times: 7 }, grace: true },
    { id: "h-steps", name: "Steps", type: "number", target: 8000, unit: "steps", step: 1000, freq: { kind: "daily", days: [], times: 7 }, grace: true },
    { id: "h-nolate", name: "No late-night eating", type: "yesno", freq: { kind: "daily", days: [], times: 7 }, grace: true, reminder: "21:00" }
  ].map((h, i) => ({ ...h, order: i, createdAt: created, reminder: h.reminder || null }));
}

/** Build the seed records (used by migration 2, delete-all and old-backup import). */
function seedRecords() {
  const exercises = SEED_EXERCISES.map(([id, name, muscle, equipment, compound, cues, notes]) =>
    ({ id, name, muscle, equipment, compound, cues, notes }));
  const program = {
    id: SEED_PROGRAM_ID,
    name: "4-day Upper/Lower (dumbbells, no bench)",
    days: SEED_PROGRAM_DAYS.map(([name, items], i) => ({
      id: "day-" + (i + 1),
      name,
      items: items.map(([exerciseId, sets, repMin, repMax, restSec, busy]) => ({ exerciseId, sets, repMin, repMax, restSec, busy }))
    }))
  };
  program.schedule = defaultSchedule(program);
  const meta = [
    { key: "equipment", value: DEFAULT_EQUIPMENT },
    { key: "settings", value: DEFAULT_SETTINGS },
    { key: "rotation", value: { programId: SEED_PROGRAM_ID, nextIndex: 0 } }
  ];
  return { exercises, programs: [program], meta };
}

/* ---------------------------------------------------------------------
   EXERCISE PICTURES — simple drawn figures, START → END position.
   Drawn as SVG from joint coordinates (100×100 box per panel, floor at
   y=94), so they work offline and weigh almost nothing.
   Joints (side view, figure faces right): H head, N neck/shoulder,
   E elbow, W hand, P hip, K knee, A ankle, T toe; E2/W2/K2/A2 = the
   far-side arm/leg (drawn fainter). Front/top view: S1/S2 shoulders,
   E1/E2 elbows, W1/W2 hands, H1/H2 hips, K1/K2 knees, A1/A2 ankles.
   To change a picture, edit the numbers below.
   --------------------------------------------------------------------- */
const FIG_BASE = {
  stand: { H: [50, 18], N: [50, 28], P: [50, 56], K: [50, 75], A: [50, 94], E: [50, 42], W: [50, 56] },
  lie:   { H: [16, 84], N: [25, 86], P: [55, 87], K: [68, 70], A: [80, 93], E: [29, 93], W: [29, 79] },
  hinge: { H: [74, 30], N: [66, 36], P: [44, 54], K: [50, 74], A: [46, 94], E: [67, 50], W: [68, 64] },
  front: { H: [50, 18], N: [50, 27], S1: [41, 29], S2: [59, 29], P: [50, 56], H1: [45, 56], H2: [55, 56],
           K1: [44, 75], K2: [56, 75], A1: [43, 94], A2: [57, 94], E1: [39, 43], W1: [38, 57], E2: [61, 43], W2: [62, 57] },
  top:   { H: [50, 12], N: [50, 21], S1: [40, 23], S2: [60, 23], P: [50, 52], H1: [45, 52], H2: [55, 52],
           K1: [44, 72], K2: [56, 72], A1: [43, 92], A2: [57, 92] }
};
// v = view, base = starting joints, a = start overrides, b = end overrides,
// db = dumbbell in hand(s), bar = barbell, box = [x,y,w,h] chair/sofa/step, note = caption
const FIGS = {
  "ex-floor-press":   { v: "side", base: "lie", db: 1, a: {}, b: { E: [26, 74], W: [25, 61] }, note: "Lying on floor" },
  "ex-bb-floor-press":{ v: "side", base: "lie", bar: 1, a: {}, b: { E: [26, 74], W: [25, 61] }, note: "Lying on floor" },
  "ex-pushup":        { v: "side", base: "lie", a: { H: [21, 78], N: [30, 82], E: [40, 86], W: [30, 94], P: [59, 86], K: [74, 89], A: [88, 93] },
                        b: { H: [22, 56], N: [30, 61], E: [30, 77], W: [30, 94], P: [59, 72], K: [74, 82], A: [88, 93] }, note: "Down → up" },
  "ex-floor-fly":     { v: "top", base: "top", db: 2, a: { E1: [44, 28], W1: [47, 33], E2: [56, 28], W2: [53, 33] },
                        b: { E1: [28, 25], W1: [15, 29], E2: [72, 25], W2: [85, 29] }, note: "Seen from above, lying on floor" },
  "ex-pullover":      { v: "side", base: "lie", db: 1, a: { E: [26, 74], W: [25, 61] }, b: { E: [12, 79], W: [2, 85] }, note: "Lying, both hands on one dumbbell" },
  "ex-1arm-row":      { v: "side", base: "stand", db: 1, box: [60, 66, 36, 6],
                        a: { H: [92, 40], N: [84, 44], P: [56, 50], K: [52, 72], A: [50, 94], K2: [64, 66], A2: [80, 66], E2: [86, 55], W2: [88, 66], E: [82, 58], W: [80, 72] },
                        b: { H: [92, 40], N: [84, 44], P: [56, 50], K: [52, 72], A: [50, 94], K2: [64, 66], A2: [80, 66], E2: [86, 55], W2: [88, 66], E: [68, 38], W: [70, 52] }, note: "Knee + hand on a chair" },
  "ex-bo-row":        { v: "side", base: "hinge", db: 1, a: {}, b: { E: [52, 36], W: [56, 50] }, note: "Bent ~45°, flat back" },
  "ex-bb-row":        { v: "side", base: "hinge", bar: 1, a: {}, b: { E: [52, 36], W: [56, 50] }, note: "Bent ~45°, flat back" },
  "ex-ohp":           { v: "side", base: "stand", db: 1, a: { E: [60, 40], W: [57, 28] }, b: { E: [51, 14], W: [51, 1] }, note: "Standing" },
  "ex-arnold":        { v: "side", base: "stand", db: 1, a: { E: [56, 42], W: [54, 28] }, b: { E: [51, 14], W: [51, 1] }, note: "Palms to you → rotate out" },
  "ex-lateral":       { v: "front", base: "front", db: 2, a: {}, b: { E1: [27, 30], W1: [14, 31], E2: [73, 30], W2: [86, 31] }, note: "Front view" },
  "ex-rear-fly":      { v: "front", base: "front", db: 2,
                        a: { H: [50, 34], N: [50, 39], S1: [41, 40], S2: [59, 40], P: [50, 52], E1: [41, 53], W1: [42, 65], E2: [59, 53], W2: [58, 65] },
                        b: { H: [50, 34], N: [50, 39], S1: [41, 40], S2: [59, 40], P: [50, 52], E1: [29, 41], W1: [17, 43], E2: [71, 41], W2: [83, 43] }, note: "Front view, bent forward" },
  "ex-curl":          { v: "side", base: "stand", db: 1, a: { E: [52, 42], W: [54, 56] }, b: { E: [52, 42], W: [58, 29] }, note: "Elbows stay at your sides" },
  "ex-hammer":        { v: "side", base: "stand", db: 1, a: { E: [52, 42], W: [54, 56] }, b: { E: [52, 42], W: [58, 29] }, note: "Palms facing each other" },
  "ex-skull":         { v: "side", base: "lie", db: 1, a: { E: [25, 72], W: [25, 58] }, b: { E: [25, 72], W: [13, 78] }, note: "Lying, upper arms still" },
  "ex-oh-ext":        { v: "side", base: "stand", db: 1, a: { E: [51, 14], W: [51, 1] }, b: { E: [51, 14], W: [42, 26] }, note: "Elbows point up" },
  "ex-goblet":        { v: "side", base: "stand", db: 1, a: { E: [56, 42], W: [56, 33] },
                        b: { H: [53, 46], N: [51, 55], P: [36, 72], K: [56, 74], A: [50, 94], E: [57, 66], W: [57, 58] }, note: "Dumbbell at chest" },
  "ex-bss":           { v: "side", base: "stand", db: 1, box: [4, 72, 26, 22],
                        a: { H: [52, 18], N: [52, 28], P: [52, 56], K: [62, 75], A: [62, 94], K2: [42, 76], A2: [26, 72], E: [52, 42], W: [52, 56] },
                        b: { H: [53, 34], N: [52, 44], P: [50, 72], K: [66, 73], A: [64, 94], K2: [44, 88], A2: [26, 72], E: [52, 58], W: [52, 72] }, note: "Rear foot on a chair" },
  "ex-rev-lunge":     { v: "side", base: "stand", db: 1, a: { K2: [50, 75], A2: [50, 94] },
                        b: { H: [50, 34], N: [50, 44], P: [50, 72], K: [64, 73], A: [62, 94], K2: [42, 89], A2: [24, 92], E: [50, 58], W: [50, 72] }, note: "Step back" },
  "ex-stepup":        { v: "side", base: "stand", db: 1, box: [52, 82, 30, 12],
                        a: { H: [46, 18], N: [46, 28], P: [46, 56], K2: [46, 75], A2: [46, 94], K: [60, 62], A: [64, 82], E: [46, 42], W: [46, 56] },
                        b: { H: [64, 8], N: [64, 18], P: [64, 46], K: [64, 64], A: [64, 82], K2: [60, 64], A2: [56, 80], E: [64, 32], W: [64, 46] }, note: "Onto a sturdy step/chair" },
  "ex-bb-front-squat":{ v: "side", base: "stand", bar: 1, a: { E: [62, 32], W: [55, 29] },
                        b: { H: [53, 46], N: [51, 55], P: [36, 72], K: [56, 74], A: [50, 94], E: [62, 58], W: [55, 56] }, note: "Bar on front of shoulders" },
  "ex-rdl":           { v: "side", base: "stand", db: 1, a: { E: [50, 42], W: [52, 56] },
                        b: { H: [76, 40], N: [68, 44], P: [44, 54], K: [48, 74], A: [46, 94], E: [68, 58], W: [68, 72] }, note: "Hips back, flat back" },
  "ex-bb-rdl":        { v: "side", base: "stand", bar: 1, a: { E: [50, 42], W: [52, 56] },
                        b: { H: [76, 40], N: [68, 44], P: [44, 54], K: [48, 74], A: [46, 94], E: [68, 58], W: [68, 72] }, note: "Hips back, bar close to legs" },
  "ex-sl-rdl":        { v: "side", base: "stand", db: 1, a: { K2: [50, 75], A2: [50, 94] },
                        b: { H: [78, 44], N: [70, 46], P: [48, 52], K: [49, 73], A: [48, 94], K2: [30, 52], A2: [12, 54], E: [70, 60], W: [70, 74] }, note: "Balance on one leg" },
  "ex-hip-thrust":    { v: "side", base: "lie", db: 1, box: [2, 60, 22, 34],
                        a: { H: [16, 56], N: [24, 60], P: [44, 82], K: [60, 70], A: [64, 94], E: [34, 72], W: [44, 78] },
                        b: { H: [16, 56], N: [24, 60], P: [46, 62], K: [64, 64], A: [64, 94], E: [35, 62], W: [46, 58] }, note: "Upper back on sofa edge" },
  "ex-glute-bridge":  { v: "side", base: "lie", db: 1,
                        a: { H: [14, 87], N: [22, 88], P: [46, 90], K: [60, 74], A: [68, 93], E: [34, 88], W: [46, 86] },
                        b: { H: [14, 87], N: [22, 88], P: [46, 72], K: [62, 72], A: [68, 93], E: [34, 78], W: [46, 68] }, note: "Lying on floor" },
  "ex-calf":          { v: "side", base: "stand", db: 1, box: [40, 84, 30, 10],
                        a: { H: [50, 12], N: [50, 22], P: [50, 50], K: [50, 68], A: [48, 88], T: [58, 84], E: [50, 36], W: [50, 50] },
                        b: { H: [52, 4], N: [52, 14], P: [52, 42], K: [52, 60], A: [53, 78], T: [58, 84], E: [52, 28], W: [52, 42] }, note: "Ball of foot on step edge" },
  "ex-plank":         { v: "side", base: "lie", a: { H: [22, 70], N: [30, 75], E: [30, 93], W: [42, 93], P: [58, 79], K: [73, 85], A: [88, 92] },
                        b: { H: [22, 70], N: [30, 75], E: [30, 93], W: [42, 93], P: [58, 79], K: [73, 85], A: [88, 92] }, note: "Hold a straight line" },
  "ex-deadbug":       { v: "side", base: "lie",
                        a: { H: [22, 85], N: [30, 86], P: [58, 88], K: [58, 68], A: [74, 68], E: [30, 72], W: [30, 58], K2: [58, 68], A2: [74, 68], E2: [30, 72], W2: [30, 58] },
                        b: { H: [22, 85], N: [30, 86], P: [58, 88], K: [74, 82], A: [92, 86], E: [18, 82], W: [6, 86], K2: [58, 68], A2: [74, 68], E2: [30, 72], W2: [30, 58] }, note: "Opposite arm + leg" }
};

/** Picture block for an exercise: your own photo (if added) and/or the drawing. */
function exercisePicture(ex) {
  if (!ex) return "";
  const photo = ex.photo ? `<img class="exphoto" src="${ex.photo}" alt="Your photo of ${esc(ex.name)}">` : "";
  return photo + exerciseFigure(ex.id);
}

/** One panel of a figure as SVG (dx = horizontal offset). */
function poseSVG(j, v, def, dx) {
  const L = (a, b, faint) => j[a] && j[b] ? `<line x1="${j[a][0] + dx}" y1="${j[a][1]}" x2="${j[b][0] + dx}" y2="${j[b][1]}" ${faint ? 'opacity=".4"' : ""}/>` : "";
  let out = "";
  if (v === "side") {
    out += L("N", "E2", 1) + L("E2", "W2", 1) + L("P", "K2", 1) + L("K2", "A2", 1);
    out += L("N", "P") + L("N", "E") + L("E", "W") + L("P", "K") + L("K", "A") + L("A", "T");
  } else {
    out += L("N", "P") + L("S1", "S2") + L("S1", "E1") + L("E1", "W1") + L("S2", "E2") + L("E2", "W2") +
           L("H1", "H2") + L("H1", "K1") + L("K1", "A1") + L("H2", "K2") + L("K2", "A2");
  }
  const dumbbell = (p) => p ? `<g class="fx"><rect x="${p[0] + dx - 5}" y="${p[1] - 1}" width="10" height="2"/><rect x="${p[0] + dx - 6.5}" y="${p[1] - 3.5}" width="2.5" height="7" rx=".6"/><rect x="${p[0] + dx + 4}" y="${p[1] - 3.5}" width="2.5" height="7" rx=".6"/></g>` : "";
  if (def.db) out += v === "side" ? dumbbell(j.W) : dumbbell(j.W1) + dumbbell(j.W2);
  if (def.bar && j.W) out += `<circle class="fx" cx="${j.W[0] + dx}" cy="${j.W[1]}" r="6.5"/><circle cx="${j.W[0] + dx}" cy="${j.W[1]}" r="1.5" fill="#121418" stroke="none"/>`;
  out += `<circle cx="${j.H[0] + dx}" cy="${j.H[1]}" r="6.5" class="head"/>`;
  return out;
}

/** Full START → END picture for an exercise ("" if none). */
function exerciseFigure(exId) {
  const def = FIGS[exId];
  if (!def) return "";
  const base = FIG_BASE[def.base];
  const a = { ...base, ...def.a }, b = { ...base, ...def.b };
  const box = def.box ? (dx) => `<rect class="box" x="${def.box[0] + dx}" y="${def.box[1]}" width="${def.box[2]}" height="${def.box[3]}" rx="1.5"/>` : () => "";
  const floor = def.v === "top" ? "" : `<line class="floor" x1="0" y1="94.5" x2="215" y2="94.5"/>`;
  return `<figure class="exfig"><svg viewBox="0 0 215 100" role="img" aria-label="Start and end position">
    ${floor}${box(0)}${box(115)}
    <g class="body">${poseSVG(a, def.v, def, 0)}${poseSVG(b, def.v, def, 115)}</g>
    <text x="2" y="8" class="lbl">START</text><text x="117" y="8" class="lbl">END</text>
    <path d="M102 50 l8 0 m-3 -3 l3 3 l-3 3" class="arrow"/>
  </svg><figcaption>${esc(def.note || "")}</figcaption></figure>`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_REMINDER_DAYS = 7;

/* ---------------------------------------------------------------------
   2. DATABASE LAYER
   --------------------------------------------------------------------- */

/* MIGRATIONS run inside IndexedDB's "upgrade" step, in order, from the
   version on the phone up to SCHEMA_VERSION. Data already stored is kept. */
const MIGRATIONS = {
  1(db, tx) {
    // First install: create every store + index.
    for (const [name, def] of Object.entries(STORES)) {
      const store = db.createObjectStore(name, { keyPath: def.keyPath });
      (def.indexes || []).forEach((ix) => store.createIndex(ix, ix));
    }
    const meta = tx.objectStore("meta");
    meta.put({ key: "installedAt", value: new Date().toISOString() });
    meta.put({ key: "equipment", value: { dumbbellSetTotalKg: 20, adjustable: true, convertsToBarbell: true, bench: false, smallestJumpKg: null } });
  },
  2(db, tx) {
    // Phase 2: add exercise library, your program, detailed equipment, settings.
    // put() with fixed ids = safe to run on a phone that already has data.
    const seed = seedRecords();
    seed.exercises.forEach((r) => tx.objectStore("exercises").put(r));
    seed.programs.forEach((r) => tx.objectStore("programs").put(r));
    seed.meta.forEach((r) => tx.objectStore("meta").put(r));
  },
  3(db, tx) {
    // Phase 2.1: every program gets a weekly schedule with rest days.
    tx.objectStore("programs").openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      if (!c.value.schedule) { const p = c.value; p.schedule = defaultSchedule(p); c.update(p); }
      c.continue();
    };
  },
  4(db, tx) {
    // Phase 3: starter habits (only if you have none yet).
    const st = tx.objectStore("habits");
    st.count().onsuccess = (e) => { if (!e.target.result) seedHabits().forEach((h) => st.put(h)); };
  },
  5(db, tx) {
    // v4.1: barbell exercises first in every day (+ starter swaps). History untouched.
    const exStore = tx.objectStore("exercises"), progStore = tx.objectStore("programs");
    exStore.getAll().onsuccess = (e) => {
      const eq = Object.fromEntries(e.target.result.map((x) => [x.id, x.equipment]));
      progStore.openCursor().onsuccess = (ev) => {
        const c = ev.target.result; if (!c) return;
        c.update(groupProgram(c.value, (id) => eq[id] || EQUIP_OF[id]));
        c.continue();
      };
    };
  }
  // 6(db, tx) { … future change goes here … }
};

/* BACKUP FILES from older versions are upgraded step by step before import. */
/* v4.1: group by equipment so the bar is converted only once per session.
   SWAPS: dumbbell compound -> barbell version, applied only where the day
   still uses the ORIGINAL starter exercise (your own edits are left alone). */
const BARBELL_SWAPS = { "ex-floor-press": "ex-bb-floor-press", "ex-goblet": "ex-bb-front-squat", "ex-bo-row": "ex-bb-row" };
const EQUIP_OF = Object.fromEntries(SEED_EXERCISES.map((r) => [r[0], r[3]]));
/** Barbell exercises first, everything else keeps its order (stable). */
function barbellFirst(items, equipOf) {
  const isBar = (it) => equipOf(it.exerciseId) === "barbell";
  return items.filter(isBar).concat(items.filter((it) => !isBar(it)));
}
function groupProgram(p, equipOf) {
  if (!p || !Array.isArray(p.days)) return p;
  for (const d of p.days) {
    if (!Array.isArray(d.items)) continue;
    if (p.id === SEED_PROGRAM_ID) d.items.forEach((it) => { if (BARBELL_SWAPS[it.exerciseId]) it.exerciseId = BARBELL_SWAPS[it.exerciseId]; });
    d.items = barbellFirst(d.items, equipOf);
  }
  return p;
}

const EXPORT_MIGRATIONS = {
  2(data) {
    const seed = seedRecords();
    if (!data.exercises || !data.exercises.length) data.exercises = seed.exercises;
    if (!data.programs || !data.programs.length) data.programs = seed.programs;
    const meta = (data.meta || []).filter((m) => !["equipment", "settings", "rotation"].includes(m.key));
    data.meta = meta.concat(seed.meta);
    return data;
  },
  3(data) {
    (data.programs || []).forEach((p) => { if (!p.schedule && Array.isArray(p.days)) p.schedule = defaultSchedule(p); });
    return data;
  },
  4(data) {
    if (!data.habits || !data.habits.length) data.habits = seedHabits();
    return data;
  },
  5(data) {
    const eq = Object.fromEntries((data.exercises || []).map((e) => [e.id, e.equipment]));
    (data.programs || []).forEach((p) => groupProgram(p, (id) => eq[id] || EQUIP_OF[id]));
    return data;
  }
};

let dbPromise = null;

/** Open (and if needed create/upgrade) the database. Returns Promise<IDBDatabase>. */
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    req.onupgradeneeded = (e) => {
      const d = req.result, tx = req.transaction;
      for (let v = e.oldVersion + 1; v <= SCHEMA_VERSION; v++) if (MIGRATIONS[v]) MIGRATIONS[v](d, tx);
    };
    req.onsuccess = () => {
      const d = req.result;
      d.onversionchange = () => { d.close(); toast("App updated in another tab. Reloading…"); setTimeout(() => location.reload(), 1200); };
      resolve(d);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => toast("Close other WolfFit tabs to finish updating.");
  });
  return dbPromise;
}

function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function txDone(tx) { return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error("Transaction aborted")); }); }

/* Small helpers used everywhere. */
const db = {
  async getAll(store)       { const d = await openDB(); return reqP(d.transaction(store).objectStore(store).getAll()); },
  async get(store, key)     { const d = await openDB(); return reqP(d.transaction(store).objectStore(store).get(key)); },
  async count(store)        { const d = await openDB(); return reqP(d.transaction(store).objectStore(store).count()); },
  async put(store, value)   { const d = await openDB(); const tx = d.transaction(store, "readwrite"); tx.objectStore(store).put(value); return txDone(tx); },
  async del(store, key)     { const d = await openDB(); const tx = d.transaction(store, "readwrite"); tx.objectStore(store).delete(key); return txDone(tx); },
  async getMeta(key, fallback = null) { const r = await db.get("meta", key); return r ? r.value : fallback; },
  async setMeta(key, value) { return db.put("meta", { key, value }); },
  async delMeta(key)        { return db.del("meta", key); }
};

function newId() {
  return (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

async function dumpAll() {
  const d = await openDB();
  const tx = d.transaction(STORE_NAMES);
  const out = {};
  await Promise.all(STORE_NAMES.map(async (n) => { out[n] = await reqP(tx.objectStore(n).getAll()); }));
  return out;
}
async function countAll() { const out = {}; for (const n of STORE_NAMES) out[n] = await db.count(n); return out; }

/* In-memory copy of the data the screens need. Reloaded after every save
   with loadState(), so screens never show stale numbers. */
const S = {
  exercises: [], exById: {}, programs: [], sessions: [], metrics: [],
  equipment: DEFAULT_EQUIPMENT, settings: DEFAULT_SETTINGS, rotation: null, active: null,
  // UI state
  workoutTab: "today", historyTab: "calendar", calMonth: null, calSel: null,
  progressEx: null, progView: "overview", volWeek: 0, editProgramId: null, draft: {}
};

async function loadState() {
  const [ex, progs, sess, mets, habits, hlogs] = await Promise.all([db.getAll("exercises"), db.getAll("programs"), db.getAll("sessions"), db.getAll("bodyMetrics"), db.getAll("habits"), db.getAll("habitLogs")]);
  S.habits = habits.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  S.hlogs = Object.fromEntries(hlogs.map((l) => [l.id, l.value]));
  S.exercises = ex.sort((a, b) => a.name.localeCompare(b.name));
  S.exById = Object.fromEntries(ex.map((e) => [e.id, e]));
  S.programs = progs;
  S.sessions = sess.sort((a, b) => (b.date + (b.startedAt || "")).localeCompare(a.date + (a.startedAt || ""))); // newest first
  S.metrics = mets.sort((a, b) => a.date.localeCompare(b.date));                                               // oldest first
  S.equipment = { ...DEFAULT_EQUIPMENT, ...(await db.getMeta("equipment", {})) };
  if (!Array.isArray(S.equipment.plates)) S.equipment = DEFAULT_EQUIPMENT;
  S.settings = { ...DEFAULT_SETTINGS, ...(await db.getMeta("settings", {})) };
  S.rotation = await db.getMeta("rotation", null);
  S.active = await db.getMeta("activeSession", null);
  S.bodyGoal = await db.getMeta("bodyGoal", null);   // v3.2: { waistCm, weightKg, byDate, start:{date,waistCm,weightKg} }
}

const activeProgram = () => S.programs.find((p) => S.rotation && p.id === S.rotation.programId) || S.programs[0] || null;

/* ---------------------------------------------------------------------
   3. UI HELPERS
   --------------------------------------------------------------------- */
const $ = (sel) => document.querySelector(sel);

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

/** In-app confirm dialog. Resolves true if the user tapped OK. */
function confirmDialog({ title = "Are you sure?", text = "", okText = "Delete", danger = true } = {}) {
  const dlg = $("#confirm-dialog");
  $("#confirm-title").textContent = title;
  $("#confirm-text").textContent = text;
  const ok = $("#confirm-ok");
  ok.textContent = okText;
  ok.className = "btn " + (danger ? "btn-danger" : "btn-primary");
  return new Promise((resolve) => {
    dlg.addEventListener("close", () => resolve(dlg.returnValue === "ok"), { once: true });
    dlg.returnValue = "";
    dlg.showModal();
  });
}

/** Reusable pop-up sheet for forms/pickers. html = inner content. */
function openSheet(html) { $("#sheet-body").innerHTML = html; const d = $("#sheet"); if (!d.open) d.showModal(); d.scrollTop = 0; }
function closeSheet() { const d = $("#sheet"); if (d.open) d.close(); }

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* Dates. All workout dates are stored as local "YYYY-MM-DD" strings. */
function ymd(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
const today = () => ymd();
function parseYmd(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function weekStart(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); } // Monday
function fmtDate(iso) { if (!iso) return "never"; return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); }
function fmtDay(s) { return parseYmd(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }); }
function fmtKg(w) { return w === null || w === undefined ? "" : String(+(+w).toFixed(2)); }
function mmss(sec) { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; }
const round2 = (x) => Math.round(x * 100) / 100;

function renderKV(el, rows) {
  el.innerHTML = rows.map(([k, v, cls]) => `<span class="k">${esc(k)}</span><span class="v ${cls || ""}">${esc(v)}</span>`).join("");
}

/* ---------------------------------------------------------------------
   4. NAVIGATION + TAP HANDLING
   --------------------------------------------------------------------- */
const VIEWS = ["home", "workout", "habits", "history", "settings"];
let currentView = "home";

function showView() {
  const name = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home";
  currentView = name;
  for (const v of VIEWS) $("#view-" + v).hidden = v !== name;
  document.querySelectorAll(".bottomnav a").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
  $("#view-title").textContent = name === "workout" && S.active ? "Workout · live" : $("#view-" + name).dataset.title;
  window.scrollTo(0, 0);
  renderCurrent();
}

function renderCurrent() {
  if (currentView === "home") renderHome();
  if (currentView === "workout") renderWorkout();
  if (currentView === "history") renderHistory();
  if (currentView === "habits") renderHabits();
  if (currentView === "settings") refreshSettings();
}

/* Every tappable element with data-act="name" calls ACT.name(dataset, element).
   This keeps all the button wiring in one place. */
const ACT = {};
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); Promise.resolve(fn(el.dataset, el)).catch((err) => { console.error(err); toast("Error: " + err.message, 5000); }); }
});
ACT.go = (d) => { location.hash = d.arg; };
ACT.closeSheet = () => closeSheet();

/* ---------------------------------------------------------------------
   5. EQUIPMENT MATHS
   --------------------------------------------------------------------- */

/** Every weight you can actually build for this kind of exercise.
 *  dbPair: both dumbbells loaded the same, so each plate type is split over
 *  4 sleeves (2 dumbbells × 2 sides). dbSingle/barbell: 2 sleeves. */
function loadOptions(equip, eq = S.equipment) {
  if (equip === "bodyweight") return [];
  const sleeves = equip === "dbPair" ? 4 : 2;
  const base = equip === "barbell" ? eq.handleKg * 2 + eq.connectorKg : eq.handleKg;
  let sums = [0];
  for (const p of eq.plates) {
    const max = Math.floor(p.count / sleeves);
    const next = [];
    for (const s of sums) for (let n = 0; n <= max; n++) next.push(round2(s + n * p.kg));
    sums = next;
  }
  return [...new Set(sums.map((s) => round2(base + 2 * s)))].sort((a, b) => a - b);
}

/** Plates to put on EACH SIDE to make `weight` (fewest plates). Returns text. */
function platesFor(weight, equip, eq = S.equipment) {
  if (equip === "bodyweight" || weight == null) return "";
  const sleeves = equip === "dbPair" ? 4 : 2;
  const base = equip === "barbell" ? eq.handleKg * 2 + eq.connectorKg : eq.handleKg;
  const perSide = round2((weight - base) / 2);
  if (perSide < 0) return "";
  if (perSide === 0) return equip === "barbell" ? "Empty bar" : "Empty handle";
  let best = null;
  (function walk(i, sum, used) {
    if (sum > perSide + 1e-9) return;
    if (i === eq.plates.length) {
      if (Math.abs(sum - perSide) < 1e-9 && (!best || used.length < best.length)) best = used.slice();
      return;
    }
    const p = eq.plates[i], max = Math.floor(p.count / sleeves);
    for (let n = 0; n <= max; n++) walk(i + 1, round2(sum + n * p.kg), used.concat(Array(n).fill(p.kg)));
  })(0, 0, []);
  const what = equip === "barbell" ? "Bar" : "Handle";
  return best ? `${what} ${fmtKg(base)} kg + each side: ${best.map(fmtKg).join(" + ")}` : "Can't build exactly — check Equipment";
}

function equipSummary(eq = S.equipment) {
  const plates = eq.plates.map((p) => `${p.count}×${fmtKg(p.kg)}`).join(", ");
  const pair = loadOptions("dbPair", eq), single = loadOptions("dbSingle", eq), bar = loadOptions("barbell", eq);
  return { plates, pairMax: pair[pair.length - 1], singleMax: single[single.length - 1], barMax: bar[bar.length - 1], pair };
}

/* ---------------------------------------------------------------------
   6. PROGRESSION, STALLS, DELOADS, PRs
   --------------------------------------------------------------------- */

/** All past entries for one exercise, newest first: [{date, sets:[{weight,reps,rpe}]}] */
function historyFor(exId) {
  const out = [];
  for (const s of S.sessions) for (const e of s.exercises || []) {
    // Skipped exercises (no sets) are left out entirely: they don't count as a stall.
    if (e.exerciseId === exId && e.sets && e.sets.length) out.push({ date: s.date, sets: e.sets, missed: e.missedSets || 0 });
  }
  return out;
}

const e1rm = (w, r) => (w > 0 && r > 0 ? w * (1 + Math.min(r, 15) / 30) : 0);   // Epley estimate
const workingWeight = (sets) => Math.max(0, ...sets.map((s) => s.weight || 0));
const workScore = (sets) => { const w = workingWeight(sets); return sets.filter((s) => (s.weight || 0) === w).reduce((t, s) => t + (s.reps || 0), 0); };

/** Harder versions to move to once a lift is at the heaviest load you own.
 *  Text only (no data change); ids in brackets are in your Library. */
const HARDER = {
  "ex-floor-press": "pause 2 s with elbows on the floor, or one-arm floor press",
  "ex-1arm-row": "3-second pause at the top, or a slower 4-second lowering",
  "ex-bo-row": "switch to One-arm row (all plates on one handle)",
  "ex-ohp": "one-arm overhead press, or seated on the floor (no leg drive)",
  "ex-arnold": "one-arm Arnold press, or 4-second lowering",
  "ex-goblet": "Bulgarian split squat, or 1½-rep goblet squats",
  "ex-bss": "rear foot higher, 3-second lowering, pause at the bottom",
  "ex-rdl": "Single-leg RDL",
  "ex-bb-rdl": "Single-leg RDL with all plates on one dumbbell",
  "ex-stepup": "higher step, or a slower 3-second lowering",
  "ex-rev-lunge": "deficit reverse lunge (front foot on a book/step)",
  "ex-hip-thrust": "single-leg hip thrust, 2-second squeeze at the top",
  "ex-calf": "2-second pause at the bottom stretch",
  "ex-curl": "one arm at a time, 3-second lowering",
};
const ceilingTips = (ex) => `More reps (up to ~20), 3–4 s lowering, 1–2 s pauses${HARDER[ex.id] ? `, or a harder version: ${HARDER[ex.id]}` : ", or the one-arm/one-leg version"}.`;

/** Double progression: work inside a rep range (e.g. 8–12). When EVERY
 *  target set reaches the top of the range, go up one loadable step and
 *  restart at the bottom of the range. Otherwise keep the weight and add reps.
 *  Returns { weight, reps, note, stall, deloadTo, maxed } */
function suggest(item, ex) {
  const hist = historyFor(ex.id);
  const bw = ex.equipment === "bodyweight";
  const loads = loadOptions(ex.equipment);
  if (!hist.length) {
    const start = bw ? null : (loads[Math.min(2, loads.length - 1)] ?? null);
    return { weight: start, reps: item.repMin, note: bw ? "First time: find your level." : `First time: pick a weight you could lift about ${item.repMax + 2} times.` };
  }
  const last = hist[0].sets;
  const w = workingWeight(last);
  const work = last.filter((s) => (s.weight || 0) === w);
  const allTop = work.length >= item.sets && work.slice(0, item.sets).every((s) => s.reps >= item.repMax);
  // EQUIPMENT CEILING: already at the heaviest load your plates allow.
  // Weight can't go up, so progress = reps/tempo/pause/harder version, and it is
  // never called a "stall" or "deload" just because the weight is stuck.
  const atMax = !bw && loads.length && !loads.some((x) => x > w + 1e-9);
  if (atMax) {
    const minReps = Math.min(...work.slice(0, item.sets).map((s) => s.reps || 0));
    const capReps = item.repMax + 8;
    if (minReps >= capReps || (allTop && minReps >= item.repMax + 4))
      return { weight: w, reps: minReps, maxed: true, atMax: true, note: `At your max load (${fmtKg(w)} kg). Time to make it harder: ${ceilingTips(ex)}` };
    return { weight: w, reps: Math.min(capReps, minReps + 1), maxed: allTop, atMax: true,
      note: `Max load for your plates (${fmtKg(w)} kg): beat last time with +1 rep on your weakest set${allTop ? ", or slow the lowering to 3 s" : ""}.` };
  }
  let res;
  if (allTop && !bw) {
    const up = loads.find((x) => x > w + 1e-9);
    res = up
      ? { weight: up, reps: item.repMin, note: `All sets hit ${item.repMax} last time → go up to ${fmtKg(up)} kg, aim for ${item.repMin}+ reps.`, up: true }
      : { weight: w, reps: item.repMax + 2, maxed: true, note: "Max load for this setup. Progress by: +2 reps, 3-second lowering, pauses, or switch to the one-arm/one-leg version." };
  } else if (allTop && bw) {
    res = { weight: null, reps: item.repMax + 1, note: "Top of range reached. Add reps, slow the lowering to 3 s, or use a harder variation." };
  } else {
    const minReps = Math.min(...work.map((s) => s.reps || 0));
    res = { weight: bw ? null : w, reps: Math.min(item.repMax, minReps + 1), note: `Same weight. Beat last time: add 1 rep to your weakest set.` };
  }
  // Stall check: last N COMPLETE sessions at the same weight with no more total reps.
  // A session where you skipped sets isn't a stall (you didn't fail, you ran out
  // of time), so it's ignored here. It still never moves the weight up, because
  // "all target sets at the top of the range" (allTop above) needs every set.
  const n = S.settings.stallSessions;
  const full = hist.filter((h) => !h.missed && h.sets.length >= item.sets);
  if (full.length >= n && full[0] === hist[0]) {
    const recent = full.slice(0, n);
    const sameW = recent.every((h) => workingWeight(h.sets) === w);
    if (sameW && workScore(recent[0].sets) <= workScore(recent[n - 1].sets)) {
      res.stall = true;
      const down = [...loads].reverse().find((x) => x < w - 1e-9);
      res.deloadTo = bw ? null : (down ?? w);
      res.note = bw
        ? `Stalled for ${n} sessions. Deload: do 2 sets instead of ${item.sets} this time, then build back up.`
        : `Stalled for ${n} sessions. Deload: use ${fmtKg(res.deloadTo)} kg and only ${Math.max(2, item.sets - 1)} sets today, then build back up. Check sleep and food too.`;
      res.weight = res.deloadTo;
    }
  }
  return res;
}

/** Best numbers so far for one exercise (history + sets already done today). */
function bestsFor(exId, extraSets = []) {
  const b = { weight: 0, e1rm: 0, repsAt: {}, reps: 0 };
  const all = historyFor(exId).flatMap((h) => h.sets).concat(extraSets);
  for (const s of all) {
    const w = s.weight || 0;
    b.weight = Math.max(b.weight, w);
    b.e1rm = Math.max(b.e1rm, e1rm(w, s.reps));
    b.repsAt[w] = Math.max(b.repsAt[w] || 0, s.reps || 0);
    b.reps = Math.max(b.reps, s.reps || 0);
  }
  b.count = all.length;
  return b;
}

/** Which PRs does this set beat? Returns list of short strings. */
function checkPRs(set, ex, earlierToday) {
  const b = bestsFor(ex.id, earlierToday);
  if (!b.count) return [];            // first ever set isn't a "record"
  const prs = [];
  const w = set.weight || 0;
  if (ex.equipment === "bodyweight") {
    if (set.reps > b.reps) prs.push(`Most reps: ${set.reps}`);
    return prs;
  }
  if (w > b.weight) prs.push(`Heaviest: ${fmtKg(w)} kg`);
  else if (b.repsAt[w] !== undefined && set.reps > b.repsAt[w]) prs.push(`Most reps at ${fmtKg(w)} kg: ${set.reps}`);
  const est = e1rm(w, set.reps);
  if (est > b.e1rm + 0.01) prs.push(`Best est. 1RM: ${fmtKg(round2(est))} kg`);
  return prs;
}

/* ---------------------------------------------------------------------
   7. WORKOUT TAB (Today / Program / Library)
   --------------------------------------------------------------------- */

function nextDay() {
  const p = activeProgram();
  if (!p || !p.days.length) return null;
  const i = ((S.rotation && S.rotation.nextIndex) || 0) % p.days.length;
  return { program: p, day: p.days[i], index: i };
}

function dayMinutes(day, busy) {
  const items = busyItems(day, busy);
  // ~40 s per set + rest between sets
  return Math.round(items.reduce((t, it) => t + it.sets * (40 + it.restSec), 0) / 60);
}

/** Busy Day Mode: only the items marked busy (or first 3), max 3 sets, max 60 s rest. */
function busyItems(day, busy) {
  if (!busy) return day.items;
  let items = day.items.filter((i) => i.busy);
  if (!items.length) items = day.items.slice(0, 3);
  return items.map((i) => ({ ...i, sets: Math.min(i.sets, 3), restSec: Math.min(i.restSec, 60) }));
}

function renderWorkout() {
  const el = $("#view-workout");
  if (S.active) { renderActive(); return; }
  const tabs = [["today", "Today"], ["program", "Program"], ["library", "Library"]];
  let html = `<div class="seg">${tabs.map(([k, l]) => `<button data-act="wTab" data-arg="${k}" class="${S.workoutTab === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
  if (S.workoutTab === "today") html += todayHTML();
  if (S.workoutTab === "program") html += programHTML();
  if (S.workoutTab === "library") html += libraryHTML();
  el.innerHTML = html;
}
ACT.wTab = (d) => { S.workoutTab = d.arg; renderWorkout(); };

/** What should happen today? Works for both schedule modes.
 *  Weekly mode: this week's planned sessions form a queue in order. A
 *  missed session slides to the next training day (or can be caught up on a
 *  rest day). The queue starts fresh every Monday.
 *  Returns { program, mode, status: "train"|"rest"|"done"|"weekdone"|"none",
 *            day, index, doneToday, nextText, week:[…] } */
function planToday() {
  const program = activeProgram();
  if (!program || !program.days.length) return { status: "none" };
  const sched = program.schedule || defaultSchedule(program);
  const doneToday = S.sessions.filter((s) => s.date === today());
  const idxOf = (dayId) => program.days.findIndex((d) => d.id === dayId);

  if (sched.mode === "rotation") {
    const n = nextDay();
    return { program, mode: "rotation", status: doneToday.length ? "done" : "train", day: n.day, index: n.index, doneToday,
             nextText: `Next in rotation: ${n.day.name}` };
  }

  const ws = weekStart(new Date());
  const todayIdx = (new Date().getDay() + 6) % 7;
  const week = sched.week.map((id) => (id && idxOf(id) !== -1 ? id : null));
  const thisWeek = S.sessions.filter((s) => s.programId === program.id && s.date >= ymd(ws) && s.date <= ymd(addDays(ws, 6)));
  // Queue = planned day ids (Mon→Sun) minus the ones already done this week.
  const doneIds = thisWeek.map((s) => s.dayId);
  const queue = week.filter(Boolean).filter((id) => { const k = doneIds.indexOf(id); if (k >= 0) { doneIds.splice(k, 1); return false; } return true; });
  const strip = week.map((id, i) => {
    const date = ymd(addDays(ws, i));
    return { label: WEEKDAYS[i], date, planned: id ? program.days[idxOf(id)].name : null,
             done: S.sessions.filter((s) => s.date === date).map((s) => s.dayName), isToday: i === todayIdx };
  });
  const dayFor = (id) => ({ day: program.days[idxOf(id)], index: idxOf(id) });
  // Rule (chosen by you): a training day offers ITS OWN planned session.
  // Sessions missed earlier this week become optional catch-ups on rest days.
  const missedIds = week.slice(0, todayIdx).filter((id) => id && queue.includes(id));
  // Next planned slot after today that still needs doing.
  const slot = week.findIndex((id, i) => i > todayIdx && id && queue.includes(id));
  const first = week.find(Boolean);
  const nextText = slot !== -1
    ? `Next: ${dayFor(week[slot]).day.name} on ${WEEKDAYS[slot]}`
    : first ? `Next: ${dayFor(first).day.name} on ${WEEKDAYS[week.indexOf(first)]} (new week)` : "";
  const base = { program, mode: "weekly", week: strip, doneToday, queue, nextText };
  if (doneToday.length) return { ...base, status: "done", ...dayFor(week[slot] || first) };
  if (!queue.length) return { ...base, status: "weekdone", ...dayFor(first) };
  const planned = week[todayIdx];
  if (planned && queue.includes(planned)) return { ...base, status: "train", ...dayFor(planned) };
  if (planned) return { ...base, status: "train", alreadyDone: planned, ...dayFor(queue[0]) };   // today's was done early as a catch-up
  return { ...base, status: "rest", catchUp: missedIds.length > 0, ...dayFor(missedIds[0] || queue[0]) };
}

/** Start buttons + "different day" picker. */
function startButtonsHTML(plan, primary = true) {
  const { day, index, program } = plan;
  const others = program.days.map((d, i) => `<option value="${i}" ${i === index ? "selected" : ""}>${esc(d.name)}</option>`).join("");
  return `<button class="btn ${primary ? "btn-primary btn-xl" : ""} btn-block" data-act="startWorkout" data-arg="full">Start ${esc(day.name)} (~${dayMinutes(day, false)} min)</button>
    <button class="btn btn-block" data-act="startWorkout" data-arg="busy">Busy Day Mode (~${dayMinutes(day, true)} min)</button>
    <label class="f"><span>Or pick a different session</span><select id="pick-day">${others}</select></label>`;
}

function todayHTML() {
  const plan = planToday();
  if (plan.status === "none") return `<div class="card"><p>No program yet. Create one in the Program tab.</p></div>`;
  const { day, program } = plan;
  let main;
  const anyway = (label) => `<details><summary class="muted">${label}</summary>${startButtonsHTML(plan, false)}</details>`;
  if (plan.status === "done") {
    main = `<h2 style="font-size:1.4rem">✓ Done for today</h2>
      <p>${plan.doneToday.map((s) => esc(s.dayName)).join(" + ")} logged. Recover: eat protein, sleep, walk.</p>
      <p class="muted">${esc(plan.nextText)}</p>${anyway("Train again anyway")}`;
  } else if (plan.status === "rest") {
    main = `<h2 style="font-size:1.4rem">Rest day</h2>
      <p class="muted">Muscles grow while you recover. A walk or your step goal still counts.</p>
      ${plan.catchUp ? `<p class="warn">You missed ${esc(day.name)} this week. Catch it up today?</p>${startButtonsHTML(plan, false)}` : anyway("Train anyway")}`;
  } else if (plan.status === "weekdone") {
    main = `<h2 style="font-size:1.4rem">Week complete 💪</h2><p class="muted">All planned sessions done. ${esc(plan.nextText)}</p>${anyway("Train anyway")}`;
  } else {
    main = `<div class="muted small">${plan.mode === "weekly" ? "Today" : "Next in rotation"} · ${esc(program.name)}</div>
      <h2 style="font-size:1.4rem">${esc(day.name)}</h2>
      ${plan.alreadyDone ? `<p class="muted small">Today's planned ${esc(program.days.find((d) => d.id === plan.alreadyDone).name)} is already done this week, so here's the next one still to do.</p>` : ""}
      ${plan.mode === "weekly" && plan.status === "train" && !plan.alreadyDone && plan.week.slice(0, (new Date().getDay() + 6) % 7).some((w) => w.planned && !w.done.length) ? `<p class="muted small">Missed a session earlier this week? Catch it up on a rest day (${plan.week.filter((w) => !w.planned).map((w) => w.label).join("/") || "any free day"}).</p>` : ""}
      ${startButtonsHTML(plan)}`;
  }
  const strip = plan.week ? `<div class="card"><div class="week">${plan.week.map((w) => `<div class="wd ${w.isToday ? "today" : ""} ${w.done.length ? "done" : ""}">
      <div class="muted small">${w.label}</div><div class="wn">${w.done.length ? "✓" : w.planned ? esc(w.planned.replace(/^(Upper|Lower)\s*/, (m) => m[0])) : "–"}</div></div>`).join("")}</div>
      <p class="muted small" style="margin:6px 0 0">${plan.queue.length} of ${plan.week.filter((w) => w.planned).length} sessions left this week</p></div>` : "";
  const items = day.items.map((it) => {
    const ex = S.exById[it.exerciseId];
    if (!ex) return "";
    return `<li><div class="grow"><div class="title">${esc(ex.name)} ${it.busy ? '<span class="tag acc">busy</span>' : ""}</div>
      <div class="sub">${it.sets} × ${it.repMin}–${it.repMax} · rest ${it.restSec}s</div></div></li>`;
  }).join("");
  return `${strip}<div class="card">${main}</div>
    <div class="card"><h2>${plan.status === "train" ? "Plan" : "Next session: " + esc(day.name)}</h2><ul class="list">${items}</ul></div>`;
}

ACT.startWorkout = async (d, el) => {
  const n = planToday();
  // Use the picker next to the button that was tapped (if any).
  const sel = el && el.parentElement ? el.parentElement.querySelector("#pick-day") : null;
  const index = sel ? +sel.value : n.index;
  const day = n.program.days[index];
  const busy = d.arg === "busy";
  const items = busyItems(day, busy);
  const s = {
    id: newId(), programId: n.program.id, dayId: day.id, dayIndex: index, dayName: day.name, busy,
    date: today(), startedAt: new Date().toISOString(), current: 0,
    exercises: items.filter((it) => S.exById[it.exerciseId]).map((it) => {
      const ex = S.exById[it.exerciseId];
      return { exerciseId: ex.id, name: ex.name, muscle: ex.muscle, equipment: ex.equipment,
               sets: it.sets, repMin: it.repMin, repMax: it.repMax, restSec: it.restSec, logged: [], skipped: false };
    })
  };
  S.active = s; S.draft = {};
  await db.setMeta("activeSession", s);
  unlockAudio();
  keepAwake(true);
  location.hash = "workout";
  showView();
};

/* ---------- Program builder ---------- */
function programHTML() {
  const p = S.programs.find((x) => x.id === S.editProgramId) || activeProgram();
  if (!p) return `<div class="card"><button class="btn btn-primary btn-block" data-act="newProgram">Create a program</button></div>`;
  S.editProgramId = p.id;
  const isActive = activeProgram() && activeProgram().id === p.id;
  const progOpts = S.programs.map((x) => `<option value="${x.id}" ${x.id === p.id ? "selected" : ""}>${esc(x.name)}</option>`).join("");
  const days = p.days.map((day, di) => `
    <div class="card">
      <div class="row"><h2 class="grow">${esc(day.name)}</h2>
        <button class="btn btn-sm btn-ghost" data-act="renameDay" data-arg="${di}">Rename</button>
        <button class="btn btn-sm btn-ghost" data-act="delDay" data-arg="${di}">✕</button></div>
      <ul class="list">${day.items.map((it, ii) => {
        const ex = S.exById[it.exerciseId];
        return `<li><div class="grow"><div class="title">${esc(ex ? ex.name : "(deleted exercise)")} ${it.busy ? '<span class="tag acc">busy</span>' : ""}</div>
          <div class="sub">${it.sets} × ${it.repMin}–${it.repMax} · rest ${it.restSec}s</div></div>
          <button class="btn btn-sm btn-ghost" data-act="moveItem" data-arg="${di},${ii},-1" ${ii === 0 ? "disabled" : ""}>↑</button>
          <button class="btn btn-sm btn-ghost" data-act="editItem" data-arg="${di},${ii}">Edit</button></li>`;
      }).join("")}</ul>
      <button class="btn btn-block" data-act="addItem" data-arg="${di}">+ Add exercise</button>
    </div>`).join("");
  return `
    <div class="card">
      <label class="f"><span>Program</span><select id="prog-pick" data-change="pickProgram">${progOpts}</select></label>
      ${isActive ? '<span class="tag ok">Active program</span>' : `<button class="btn btn-block btn-primary" data-act="activateProgram">Make this the active program</button>`}
      <div class="grid2">
        <button class="btn" data-act="renameProgram">Rename</button>
        <button class="btn" data-act="newProgram">New / copy</button>
      </div>
      ${S.programs.length > 1 ? `<button class="btn btn-block btn-ghost" data-act="delProgram">Delete this program</button>` : ""}
    </div>
    ${scheduleHTML(p)}
    ${days}
    <button class="btn btn-block" data-act="addDay">+ Add day</button>`;
}

/** Schedule editor: weekly (fixed weekdays + rest days) or rotation. */
function scheduleHTML(p) {
  const sc = p.schedule || defaultSchedule(p);
  const rows = sc.mode === "weekly" ? WEEKDAYS.map((wd, i) => `<label class="row f"><span style="width:44px">${wd}</span>
      <select class="grow" data-wd="${i}" id="wd-${i}"><option value="">Rest</option>${p.days.map((d) => `<option value="${d.id}" ${sc.week[i] === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select></label>`).join("") : "";
  const n = sc.mode === "weekly" ? sc.week.filter(Boolean).length : p.days.length;
  return `<div class="card"><h2>Schedule</h2>
    <label class="f"><span>How sessions are planned</span><select id="sched-mode">
      <option value="weekly" ${sc.mode === "weekly" ? "selected" : ""}>Weekly: fixed days + rest days</option>
      <option value="rotation" ${sc.mode === "rotation" ? "selected" : ""}>Rotation: next session whenever you train</option></select></label>
    ${rows}
    <p class="muted small">${sc.mode === "weekly" ? `${n} training day(s) a week. Each training day offers its own planned session. Missed ones can be caught up on a rest day. Each Monday starts fresh.` : "No fixed days: the app always offers the next session in order. Good for very unpredictable weeks."}</p></div>`;
}

async function saveProgram(p) { await db.put("programs", p); await loadState(); renderWorkout(); }
const editingProgram = () => S.programs.find((x) => x.id === S.editProgramId);

document.addEventListener("change", (e) => {
  if (e.target.id === "prog-pick") { S.editProgramId = e.target.value; renderWorkout(); }
  if (e.target.id === "hist-ex") { S.progressEx = e.target.value; renderHistory(); }
  if (e.target.id === "sched-mode" || e.target.dataset.wd !== undefined) {
    const p = editingProgram(); const sc = p.schedule || defaultSchedule(p);
    if (e.target.id === "sched-mode") sc.mode = e.target.value;
    else sc.week[+e.target.dataset.wd] = e.target.value || null;
    p.schedule = sc; saveProgram(p).then(syncWorkoutHabit).then(loadState).then(() => toast("Schedule saved"));
  }
});

ACT.activateProgram = async () => {
  await db.setMeta("rotation", { programId: S.editProgramId, nextIndex: 0 });
  await loadState(); await syncWorkoutHabit(); await loadState(); renderWorkout(); toast("Active program changed");
};

function textSheet(title, label, value, act, arg = "") {
  openSheet(`<h2>${esc(title)}</h2>
    <label class="f"><span>${esc(label)}</span><input type="text" id="sheet-text" value="${esc(value)}" maxlength="60"></label>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button>
    <button class="btn btn-primary" data-act="${act}" data-arg="${esc(arg)}">Save</button></div>`);
}
const sheetText = () => ($("#sheet-text").value || "").trim();

ACT.renameProgram = () => textSheet("Rename program", "Name", editingProgram().name, "saveProgramName");
ACT.saveProgramName = async () => { const p = editingProgram(); if (!sheetText()) return; p.name = sheetText(); closeSheet(); await saveProgram(p); };

ACT.newProgram = () => openSheet(`<h2>New program</h2>
  <label class="f"><span>Name</span><input type="text" id="sheet-text" value="My program" maxlength="60"></label>
  <label class="chk"><input type="checkbox" id="np-copy" checked> Copy days from the current program</label>
  <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="createProgram">Create</button></div>`);
ACT.createProgram = async () => {
  const src = editingProgram();
  const copy = $("#np-copy").checked && src;
  const p = { id: newId(), name: sheetText() || "My program",
    days: copy ? JSON.parse(JSON.stringify(src.days)).map((d) => ({ ...d, id: newId() })) : [{ id: newId(), name: "Day 1", items: [] }] };
  p.schedule = defaultSchedule(p);
  S.editProgramId = p.id; closeSheet(); await saveProgram(p);
};
ACT.delProgram = async () => {
  const p = editingProgram();
  if (!(await confirmDialog({ title: "Delete program?", text: `"${p.name}" will be deleted. Your logged workouts are kept.` }))) return;
  await db.del("programs", p.id);
  if (S.rotation && S.rotation.programId === p.id) {
    const other = S.programs.find((x) => x.id !== p.id);
    await db.setMeta("rotation", { programId: other ? other.id : null, nextIndex: 0 });
  }
  S.editProgramId = null; await loadState(); renderWorkout();
};
ACT.addDay = async () => { const p = editingProgram(); p.days.push({ id: newId(), name: "Day " + (p.days.length + 1), items: [] }); await saveProgram(p); };
ACT.renameDay = (d) => textSheet("Rename day", "Name", editingProgram().days[+d.arg].name, "saveDayName", d.arg);
ACT.saveDayName = async (d) => { const p = editingProgram(); if (!sheetText()) return; p.days[+d.arg].name = sheetText(); closeSheet(); await saveProgram(p); };
ACT.delDay = async (d) => {
  const p = editingProgram(); const day = p.days[+d.arg];
  if (!(await confirmDialog({ title: "Delete day?", text: `"${day.name}" and its exercise list will be removed from this program.` }))) return;
  p.days.splice(+d.arg, 1);
  if (p.schedule) p.schedule.week = p.schedule.week.map((id) => (id === day.id ? null : id));
  if (S.rotation && S.rotation.programId === p.id) await db.setMeta("rotation", { ...S.rotation, nextIndex: 0 });
  await saveProgram(p);
};
ACT.moveItem = async (d) => {
  const [di, ii, dir] = d.arg.split(",").map(Number); const p = editingProgram(); const items = p.days[di].items;
  const j = ii + dir; if (j < 0 || j >= items.length) return;
  [items[ii], items[j]] = [items[j], items[ii]]; await saveProgram(p);
};

/** Exercise picker (used for "add to day" and "swap during workout"). */
function pickerHTML(title, act, arg, preferMuscle) {
  const groups = MUSCLES.map((m) => {
    const list = S.exercises.filter((e) => e.muscle === m);
    if (!list.length) return "";
    return `<h3>${m}${m === preferMuscle ? " · same muscle" : ""}</h3><ul class="list">${list.map((e) =>
      `<li data-name="${esc(e.name.toLowerCase())}"><div class="grow"><div class="title">${esc(e.name)}</div><div class="sub">${EQUIP_LABEL[e.equipment]}</div></div>
       <button class="btn btn-sm btn-primary" data-act="${act}" data-arg="${esc(arg)}|${e.id}">Pick</button></li>`).join("")}</ul>`;
  });
  if (preferMuscle) { const i = MUSCLES.indexOf(preferMuscle); const [g] = groups.splice(i, 1); groups.unshift(g); }
  return `<h2>${esc(title)}</h2>
    <input type="search" id="pick-search" placeholder="Search…" oninput="filterPicker(this.value)">
    <div id="pick-list">${groups.join("")}</div>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><span></span></div>`;
}
window.filterPicker = (q) => {
  q = q.toLowerCase();
  document.querySelectorAll("#pick-list li").forEach((li) => { li.hidden = q && !li.dataset.name.includes(q); });
};

ACT.addItem = (d) => openSheet(pickerHTML("Add exercise", "addItemPick", d.arg));
ACT.addItemPick = async (d) => {
  const [di, exId] = d.arg.split("|"); const p = editingProgram();
  const ex = S.exById[exId];
  p.days[+di].items.push({ exerciseId: exId, sets: 3, repMin: 8, repMax: 12, restSec: ex.compound ? 90 : 60, busy: false });
  closeSheet(); await saveProgram(p);
};

ACT.editItem = (d) => {
  const [di, ii] = d.arg.split(",").map(Number); const it = editingProgram().days[di].items[ii];
  const ex = S.exById[it.exerciseId];
  openSheet(`<h2>${esc(ex ? ex.name : "Exercise")}</h2>
    <div class="grid3">
      <label class="f"><span>Sets</span><input type="number" id="it-sets" min="1" max="10" value="${it.sets}" inputmode="numeric"></label>
      <label class="f"><span>Min reps</span><input type="number" id="it-min" min="1" max="100" value="${it.repMin}" inputmode="numeric"></label>
      <label class="f"><span>Max reps</span><input type="number" id="it-max" min="1" max="100" value="${it.repMax}" inputmode="numeric"></label>
    </div>
    <label class="f"><span>Rest between sets (seconds)</span><input type="number" id="it-rest" min="0" max="600" step="15" value="${it.restSec}" inputmode="numeric"></label>
    <label class="chk"><input type="checkbox" id="it-busy" ${it.busy ? "checked" : ""}> Keep in Busy Day Mode</label>
    <button class="btn btn-block btn-ghost" data-act="removeItem" data-arg="${di},${ii}">Remove from day</button>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="saveItem" data-arg="${di},${ii}">Save</button></div>`);
};
ACT.saveItem = async (d) => {
  const [di, ii] = d.arg.split(",").map(Number); const p = editingProgram(); const it = p.days[di].items[ii];
  const num = (id, lo, hi, def) => { const v = parseInt($(id).value, 10); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def; };
  it.sets = num("#it-sets", 1, 10, it.sets);
  it.repMin = num("#it-min", 1, 100, it.repMin);
  it.repMax = Math.max(it.repMin, num("#it-max", 1, 100, it.repMax));
  it.restSec = num("#it-rest", 0, 600, it.restSec);
  it.busy = $("#it-busy").checked;
  closeSheet(); await saveProgram(p);
};
ACT.removeItem = async (d) => {
  const [di, ii] = d.arg.split(",").map(Number);
  closeSheet();
  if (!(await confirmDialog({ title: "Remove exercise?", text: "It will be removed from this day. Logged history is kept.", okText: "Remove" }))) return;
  const p = editingProgram(); p.days[di].items.splice(ii, 1); await saveProgram(p);
};

/* ---------- Exercise library ---------- */
function libraryHTML() {
  return `<button class="btn btn-primary btn-block" data-act="editExercise" data-arg="">+ New exercise</button>` +
    MUSCLES.map((m) => {
      const list = S.exercises.filter((e) => e.muscle === m);
      if (!list.length) return "";
      return `<h3>${m}</h3><div class="card"><ul class="list">${list.map((e) =>
        `<li><div class="grow"><div class="title">${esc(e.name)}</div><div class="sub">${EQUIP_LABEL[e.equipment]}${e.compound ? " · compound" : ""}${e.photo ? " · 📷" : ""}</div></div>
         <button class="btn btn-sm btn-ghost" data-act="showExercise" data-arg="${e.id}">View</button>
         <button class="btn btn-sm btn-ghost" data-act="editExercise" data-arg="${e.id}">Edit</button></li>`).join("")}</ul></div>`;
    }).join("");
}

ACT.editExercise = (d) => {
  pendingPhoto = undefined;
  const e = S.exById[d.arg] || { id: "", name: "", muscle: "Chest", equipment: "dbPair", compound: false, cues: "", notes: "" };
  const opt = (arr, cur, labels) => arr.map((v) => `<option value="${v}" ${v === cur ? "selected" : ""}>${labels ? labels[v] : v}</option>`).join("");
  openSheet(`<h2>${e.id ? "Edit exercise" : "New exercise"}</h2>
    <label class="f"><span>Name</span><input type="text" id="ex-name" value="${esc(e.name)}" maxlength="60"></label>
    <div class="grid2">
      <label class="f"><span>Muscle group</span><select id="ex-muscle">${opt(MUSCLES, e.muscle)}</select></label>
      <label class="f"><span>Equipment</span><select id="ex-equip">${opt(Object.keys(EQUIP_LABEL), e.equipment, EQUIP_LABEL)}</select></label>
    </div>
    <label class="chk"><input type="checkbox" id="ex-compound" ${e.compound ? "checked" : ""}> Compound (multi-joint) move</label>
    ${e.id ? exercisePicture(e) : ""}
    <div class="row"><button class="btn btn-sm grow" data-act="pickPhoto">${e.photo ? "Change my photo" : "Add my own photo"}</button>
      ${e.photo ? `<button class="btn btn-sm btn-ghost" data-act="removePhoto">Remove photo</button>` : ""}</div>
    <input type="file" id="ex-photo" accept="image/*" hidden>
    <p class="muted small" id="ex-photo-msg">${e.photo ? "Your photo is saved on this phone." : "Optional: a photo or screenshot of the movement, kept only on this phone."}</p>
    <label class="f"><span>Form cues</span><textarea id="ex-cues">${esc(e.cues)}</textarea></label>
    <label class="f"><span>Notes</span><textarea id="ex-notes">${esc(e.notes)}</textarea></label>
    ${e.id ? `<button class="btn btn-block btn-ghost" data-act="delExercise" data-arg="${e.id}">Delete exercise</button>` : ""}
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="saveExercise" data-arg="${e.id}">Save</button></div>`);
};
ACT.showExercise = (d) => {
  const e = S.exById[d.arg]; if (!e) return;
  openSheet(`<h2>${esc(e.name)}</h2><p class="muted small">${esc(e.muscle)} · ${EQUIP_LABEL[e.equipment]}</p>
    ${exercisePicture(e)}${e.cues ? `<p>${esc(e.cues)}</p>` : ""}${e.notes ? `<p class="muted small">${esc(e.notes)}</p>` : ""}
    <div class="sheet-actions"><button class="btn" data-act="editExercise" data-arg="${e.id}">Edit</button><button class="btn btn-primary" data-act="closeSheet">Close</button></div>`);
};

/* Own photo per exercise: resized to max 640 px JPEG so storage stays small. */
let pendingPhoto;   // undefined = unchanged, null = remove, string = new data URL
ACT.pickPhoto = () => { const inp = $("#ex-photo"); inp.onchange = async () => {
  const f = inp.files[0]; if (!f) return;
  try { pendingPhoto = await resizeImage(f, 640); $("#ex-photo-msg").innerHTML = `<img class="exphoto" src="${pendingPhoto}" alt="">New photo — tap Save to keep it.`; }
  catch { toast("Couldn't read that image"); }
}; inp.click(); };
ACT.removePhoto = () => { pendingPhoto = null; $("#ex-photo-msg").textContent = "Photo will be removed when you tap Save."; };
function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.75));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

ACT.saveExercise = async (d) => {
  const name = $("#ex-name").value.trim();
  if (!name) { toast("Give it a name"); return; }
  const old = S.exById[d.arg] || {};
  const rec = { id: d.arg || newId(), name, muscle: $("#ex-muscle").value, equipment: $("#ex-equip").value,
    compound: $("#ex-compound").checked, cues: $("#ex-cues").value.trim(), notes: $("#ex-notes").value.trim() };
  const photo = pendingPhoto === undefined ? old.photo : pendingPhoto;
  if (photo) rec.photo = photo;
  pendingPhoto = undefined;
  await db.put("exercises", rec); closeSheet(); await loadState(); renderWorkout(); toast("Saved");
};
ACT.delExercise = async (d) => {
  const used = S.programs.some((p) => p.days.some((day) => day.items.some((i) => i.exerciseId === d.arg)));
  closeSheet();
  if (!(await confirmDialog({ title: "Delete exercise?", text: (used ? "It's used in a program and will be removed from those days. " : "") + "Logged history is kept." }))) return;
  for (const p of S.programs) {
    let changed = false;
    p.days.forEach((day) => { const n = day.items.length; day.items = day.items.filter((i) => i.exerciseId !== d.arg); changed = changed || n !== day.items.length; });
    if (changed) await db.put("programs", p);
  }
  await db.del("exercises", d.arg); await loadState(); renderWorkout();
};

/* ---------------------------------------------------------------------
   8. ACTIVE WORKOUT MODE
   --------------------------------------------------------------------- */
let elapsedTimer = null;

function curEx() { return S.active.exercises[S.active.current]; }

/** The numbers in the weight/reps steppers for the current exercise. */
function draftFor(idx) {
  if (!S.draft[idx]) {
    const e = S.active.exercises[idx];
    const ex = S.exById[e.exerciseId] || { id: e.exerciseId, equipment: e.equipment };
    const sug = suggest(e, ex);
    const lastLogged = e.logged[e.logged.length - 1];
    S.draft[idx] = { weight: lastLogged ? lastLogged.weight : sug.weight, reps: lastLogged ? lastLogged.reps : sug.reps, rpe: "" };
  }
  return S.draft[idx];
}

/** Equipment switch hint: shown on the first exercise after the barbell block
 *  ("take the bar apart now") or when a barbell lift follows dumbbell work. */
function switchHintHTML(s, i) {
  if (i === 0) return s.exercises[0].equipment === "barbell" ? `<div class="hint">🏋️ Barbell first: build the bar now (2 handles + connector).</div>` : "";
  const prev = s.exercises.slice(0, i).reverse().find((x) => x.equipment !== "bodyweight");
  const cur = s.exercises[i].equipment;
  if (!prev || cur === "bodyweight") return "";
  const nextBar = s.exercises.slice(i + 1).some((x) => x.equipment === "barbell");
  if (prev.equipment === "barbell" && cur !== "barbell")
    return `<div class="hint">🔧 Switch now: take the bar apart into dumbbells.${nextBar ? " (There's another barbell lift later. Consider moving it up.)" : " No more barbell today."}</div>`;
  if (prev.equipment !== "barbell" && cur === "barbell")
    return `<div class="hint">🔧 Switch: build the barbell (2 handles + connector).</div>`;
  return "";
}

function renderActive() {
  const s = S.active;
  const e = curEx();
  const ex = S.exById[e.exerciseId] || { id: e.exerciseId, name: e.name, equipment: e.equipment, cues: "", notes: "" };
  const bw = e.equipment === "bodyweight";
  const sug = suggest(e, ex);
  const hist = historyFor(e.exerciseId);
  const dr = draftFor(s.current);
  const loads = loadOptions(e.equipment);
  const doneSets = e.logged.length;
  const chips = s.exercises.map((x, i) => {
    const cls = [i === s.current ? "on" : "", x.logged.length >= x.sets ? "done" : "", x.skipped ? "skip" : ""].join(" ");
    return `<button class="${cls}" data-act="goEx" data-arg="${i}">${i + 1}. ${esc(x.name.split(" ").slice(-2).join(" "))}${x.logged.length >= x.sets ? " ✓" : ""}</button>`;
  }).join("");
  const lastTxt = hist.length
    ? `<b>Last time</b> (${fmtDay(hist[0].date)}): ${hist[0].sets.map((st) => (bw ? "" : fmtKg(st.weight) + "×") + st.reps).join(", ")}`
    : "<b>Last time:</b> never done — this session sets your baseline.";
  const logged = e.logged.map((st, i) => `<div class="s"><span>Set ${i + 1}: <b>${bw ? "" : fmtKg(st.weight) + " kg × "}${st.reps}</b>${st.rpe ? ` · RPE ${st.rpe}` : ""}
    ${st.pr && st.pr.length ? `<span class="pr"> 🏆 ${esc(st.pr[0])}</span>` : ""}</span>
    <span><button class="btn btn-sm btn-ghost" data-act="editSet" data-arg="${i}">Edit</button>
    <button class="btn btn-sm btn-ghost" data-act="delSet" data-arg="${i}">✕</button></span></div>`).join("");
  const unitNote = e.equipment === "dbPair" ? "per dumbbell" : e.equipment === "barbell" ? "whole bar" : "kg";

  $("#view-workout").innerHTML = `
    <div class="wo-head"><div><b>${esc(s.dayName)}</b>${s.busy ? ' <span class="tag acc">Busy Day</span>' : ""}</div>
      <div class="elapsed" id="elapsed">0:00</div></div>
    <div class="chips">${chips}</div>
    <div class="card">
      <div class="muted small">${esc(e.muscle)} · ${EQUIP_LABEL[e.equipment]} · exercise ${s.current + 1} of ${s.exercises.length}</div>
      <h2 class="ex-name">${esc(e.name)}</h2>
      ${switchHintHTML(s, s.current)}
      <div class="muted small">Target: ${e.sets} sets × ${e.repMin}–${e.repMax} reps · rest ${e.restSec}s · done ${doneSets}/${e.sets}</div>
      <div class="lasttime">${lastTxt}</div>
      <div class="suggest ${sug.stall ? "stall" : ""}">${sug.stall ? "⚠️ " : "→ "}${esc(sug.note)}</div>
      <details ${hist.length < 3 ? "open" : ""}><summary class="muted small">How to do it</summary>
        ${exercisePicture(S.exById[e.exerciseId])}
        ${ex.cues ? `<p class="small">${esc(ex.cues)}</p>` : ""}${ex.notes ? `<p class="small muted">${esc(ex.notes)}</p>` : ""}</details>
      ${warmupHTML(e, dr)}
      <div class="setlog">${logged}</div>

      ${bw ? "" : `
      <div class="stepper">
        <button class="btn" data-act="stepW" data-arg="-1">−</button>
        <div class="val"><b id="d-w">${fmtKg(dr.weight)}</b><small>kg ${unitNote}</small></div>
        <button class="btn" data-act="stepW" data-arg="1">+</button>
      </div>
      <div class="plates" id="d-plates">${esc(platesFor(dr.weight, e.equipment))}</div>`}
      <div class="stepper">
        <button class="btn" data-act="stepR" data-arg="-1">−</button>
        <div class="val"><b id="d-r">${dr.reps}</b><small>${e.exerciseId === "ex-plank" ? "seconds" : "reps"}</small></div>
        <button class="btn" data-act="stepR" data-arg="1">+</button>
      </div>
      <label class="f"><span>RPE (optional: 10 = nothing left)</span>
        <select id="d-rpe"><option value="">—</option>${[6, 7, 7.5, 8, 8.5, 9, 9.5, 10].map((r) => `<option ${String(dr.rpe) === String(r) ? "selected" : ""}>${r}</option>`).join("")}</select></label>
      <div id="rest-bar" ${rest ? "" : "hidden"}>
        <button class="btn" data-act="restAdd" data-arg="-15">−15</button>
        <div class="rest-mid"><div class="rest-label">Rest</div><div id="rest-time">0:00</div></div>
        <button class="btn" data-act="restAdd" data-arg="15">+15</button>
        <button class="btn btn-primary" data-act="restSkip">Skip</button>
      </div>
      ${doneSets >= e.sets && !dr.extra
        ? `<button class="btn btn-block btn-xl" disabled>All ${e.sets} sets done ✓</button>
           <button class="btn btn-block btn-ghost" data-act="extraSet">+ Add an extra set</button>`
        : `<button class="btn btn-primary btn-block btn-xl" data-act="logSet">${dr.extra ? "Log extra set" : `Log set ${doneSets + 1} of ${e.sets}`}</button>`}
      <div class="grid3">
        <button class="btn" data-act="goEx" data-arg="${s.current - 1}" ${s.current === 0 ? "disabled" : ""}>‹ Prev</button>
        <button class="btn" data-act="swapEx">Swap</button>
        <button class="btn" data-act="skipEx">${e.skipped ? "Unskip" : "Skip"}</button>
      </div>
      <button class="btn btn-block" data-act="goEx" data-arg="${s.current + 1}" ${s.current >= s.exercises.length - 1 ? "disabled" : ""}>Next exercise ›</button>
    </div>
    <div class="card">
      <div class="muted small" id="wake-status">${wakeText()}</div>
      <button class="btn btn-primary btn-block" data-act="finishWorkout">Finish workout</button>
      <button class="btn btn-block btn-ghost" data-act="discardWorkout">Discard workout</button>
    </div>`;
  // live clock
  clearInterval(elapsedTimer);
  const tick = () => { const el = $("#elapsed"); if (!el || !S.active) return clearInterval(elapsedTimer); el.textContent = mmss((Date.now() - new Date(S.active.startedAt)) / 1000); };
  tick(); elapsedTimer = setInterval(tick, 1000);
  // keep the RPE choice when re-rendering
  $("#d-rpe").onchange = (ev) => { dr.rpe = ev.target.value; };
  tickRest();
  if (!wakeLock && document.visibilityState === "visible") keepAwake(true);
}

async function saveActive() { await db.setMeta("activeSession", S.active); }

/* ---------- Warm-up sets ----------
   Shown before the first sets of the first two compound exercises in a
   session. They are NOT logged as sets, so they never affect progression or PRs. */
function warmupSets(e, workWeight) {
  if (e.equipment === "bodyweight") return [{ text: "1 easy set of 8–10 reps, slower than normal" }];
  const loads = loadOptions(e.equipment);
  const snap = (x) => [...loads].reverse().find((w) => w <= x + 1e-9) ?? loads[0];
  const w = workWeight || loads[Math.min(2, loads.length - 1)];
  if (w <= loads[1]) return [{ text: `10 reps with ${fmtKg(loads[0])} kg (just the handle${e.equipment === "barbell" ? "s + bar" : ""})` }];
  const w1 = snap(w * 0.5), w2 = snap(w * 0.75);
  const out = [{ text: `10 reps × ${fmtKg(w1)} kg` }];
  if (w2 > w1 && w2 < w) out.push({ text: `5 reps × ${fmtKg(w2)} kg` });
  return out;
}
function warmupHTML(e, dr) {
  const s = S.active, idx = s.exercises.indexOf(e);
  const compoundIdx = s.exercises.map((x, i) => ((S.exById[x.exerciseId] || {}).compound ? i : -1)).filter((i) => i >= 0).slice(0, 2);
  if (!compoundIdx.includes(idx) || e.logged.length) return "";
  e.warm = e.warm || [];
  const sets = warmupSets(e, dr.weight);
  return `<div class="warm"><div class="small"><b>Warm-up first</b> <span class="muted">(not counted)</span></div>
    ${sets.map((w, i) => `<div class="row"><span class="grow small">${e.warm[i] ? "✓ " : ""}${esc(w.text)}</span>
      <button class="btn btn-sm ${e.warm[i] ? "btn-ghost" : ""}" data-act="warmDone" data-arg="${i}">${e.warm[i] ? "Done" : "Tick"}</button></div>`).join("")}</div>`;
}
ACT.warmDone = async (d) => { const e = curEx(); e.warm = e.warm || []; e.warm[+d.arg] = !e.warm[+d.arg]; await saveActive(); renderActive(); };

ACT.goEx = (d) => { const i = +d.arg; if (i < 0 || i >= S.active.exercises.length) return; S.active.current = i; saveActive(); renderActive(); window.scrollTo(0, 0); };

ACT.stepW = (d) => {
  const e = curEx(); const dr = draftFor(S.active.current);
  const loads = loadOptions(e.equipment);
  if (!loads.length) return;
  const cur = dr.weight ?? loads[0];
  if (+d.arg > 0) dr.weight = loads.find((x) => x > cur + 1e-9) ?? loads[loads.length - 1];
  else dr.weight = [...loads].reverse().find((x) => x < cur - 1e-9) ?? loads[0];
  $("#d-w").textContent = fmtKg(dr.weight);
  $("#d-plates").textContent = platesFor(dr.weight, e.equipment);
};
ACT.stepR = (d) => { const dr = draftFor(S.active.current); const step = curEx().exerciseId === "ex-plank" ? 5 : 1; dr.reps = Math.max(0, (dr.reps || 0) + step * +d.arg); $("#d-r").textContent = dr.reps; };

ACT.logSet = async () => {
  const e = curEx(); const ex = S.exById[e.exerciseId] || { id: e.exerciseId, equipment: e.equipment };
  const dr = draftFor(S.active.current);
  if (!dr.reps) { toast("Set reps first"); return; }
  if (e.logged.length >= e.sets && !dr.extra) return;   // target reached: use "Add an extra set"
  dr.extra = false;
  const set = { weight: e.equipment === "bodyweight" ? null : dr.weight, reps: dr.reps, rpe: dr.rpe ? +dr.rpe : null };
  set.pr = checkPRs(set, ex, e.logged);
  e.logged.push(set);
  e.skipped = false;
  await saveActive();
  if (set.pr.length) celebrate(set.pr);
  // auto-advance to the next unfinished exercise when this one is done
  if (e.logged.length >= e.sets) {
    const next = S.active.exercises.findIndex((x, i) => i > S.active.current && !x.skipped && x.logged.length < x.sets);
    if (next !== -1) { toast(`${e.name} done ✓ — next: ${S.active.exercises[next].name}`); S.active.current = next; await saveActive(); }
    else toast(`${e.name} done ✓`);
  }
  startRest(e.restSec);
  renderActive();
};

ACT.extraSet = () => { draftFor(S.active.current).extra = true; renderActive(); };

/** Edit a set you already logged (e.g. forgot the RPE). */
ACT.editSet = (d) => {
  const e = curEx(), st = e.logged[+d.arg], bw = e.equipment === "bodyweight";
  const loads = loadOptions(e.equipment);
  if (!bw && st.weight != null && !loads.includes(st.weight)) loads.push(st.weight);
  openSheet(`<h2>Edit set ${+d.arg + 1}</h2><p class="muted small">${esc(e.name)}</p>
    ${bw ? "" : `<label class="f"><span>Weight (kg${e.equipment === "dbPair" ? " per dumbbell" : ""})</span><select id="es-w">${loads.sort((a, b) => a - b).map((w) => `<option value="${w}" ${w === st.weight ? "selected" : ""}>${fmtKg(w)} kg</option>`).join("")}</select></label>`}
    <label class="f"><span>${e.exerciseId === "ex-plank" ? "Seconds" : "Reps"}</span><input type="number" id="es-r" min="1" max="300" value="${st.reps}" inputmode="numeric"></label>
    <label class="f"><span>RPE (optional)</span><select id="es-rpe"><option value="">—</option>${[6, 7, 7.5, 8, 8.5, 9, 9.5, 10].map((r) => `<option ${st.rpe === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="saveSet" data-arg="${d.arg}">Save</button></div>`);
};
ACT.saveSet = async (d) => {
  const i = +d.arg, e = curEx(), st = e.logged[i];
  const reps = parseInt($("#es-r").value, 10);
  if (!(reps > 0)) { toast("Enter reps"); return; }
  if ($("#es-w")) st.weight = parseFloat($("#es-w").value);
  st.reps = reps;
  st.rpe = $("#es-rpe").value ? +$("#es-rpe").value : null;
  const ex = S.exById[e.exerciseId] || { id: e.exerciseId, equipment: e.equipment };
  st.pr = checkPRs(st, ex, e.logged.slice(0, i));          // re-check records with the new numbers
  closeSheet(); await saveActive(); renderActive(); toast("Set updated");
};

ACT.delSet = async (d) => {
  if (!(await confirmDialog({ title: "Delete this set?", text: "The logged set will be removed from this workout.", okText: "Delete" }))) return;
  curEx().logged.splice(+d.arg, 1); await saveActive(); renderActive();
};

ACT.skipEx = async () => {
  const e = curEx(); e.skipped = !e.skipped; await saveActive();
  if (e.skipped) { const next = S.active.exercises.findIndex((x, i) => i > S.active.current && !x.skipped); if (next !== -1) S.active.current = next; await saveActive(); }
  renderActive();
};

ACT.swapEx = () => openSheet(pickerHTML("Swap exercise (this workout only)", "swapPick", String(S.active.current), curEx().muscle));
ACT.swapPick = async (d) => {
  const [i, exId] = d.arg.split("|"); const ex = S.exById[exId]; const e = S.active.exercises[+i];
  if (e.logged.length && !(await confirmDialog({ title: "Swap exercise?", text: "Sets already logged for this exercise stay under its original name.", okText: "Swap", danger: false }))) return;
  if (e.logged.length) { // keep logged sets as their own entry, insert the new one after it
    S.active.exercises.splice(+i + 1, 0, { ...e, exerciseId: ex.id, name: ex.name, muscle: ex.muscle, equipment: ex.equipment, logged: [], skipped: false });
    S.active.current = +i + 1;
  } else Object.assign(e, { exerciseId: ex.id, name: ex.name, muscle: ex.muscle, equipment: ex.equipment });
  delete S.draft[S.active.current];
  closeSheet(); await saveActive(); renderActive();
};

ACT.discardWorkout = async () => {
  if (!(await confirmDialog({ title: "Discard workout?", text: "Everything logged in this workout will be thrown away.", okText: "Discard" }))) return;
  await endActive(); toast("Workout discarded"); showView();
};

async function endActive() {
  S.active = null; S.draft = {}; await db.delMeta("activeSession");
  stopRest(); keepAwake(false); clearInterval(elapsedTimer);
}

ACT.finishWorkout = async () => {
  const s = S.active;
  const done = s.exercises.filter((e) => e.logged.length);
  if (!done.length) { ACT.discardWorkout(); return; }
  const missing = s.exercises.filter((e) => !e.skipped && e.logged.length < e.sets).length;
  if (missing && !(await confirmDialog({ title: "Finish now?", text: `${missing} exercise(s) aren't complete. Finish and save what you've done?`, okText: "Finish", danger: false }))) return;
  const endedAt = new Date().toISOString();
  const rec = {
    id: s.id, date: s.date, startedAt: s.startedAt, endedAt,
    durationMin: Math.round((new Date(endedAt) - new Date(s.startedAt)) / 60000),
    programId: s.programId, dayId: s.dayId, dayName: s.dayName, busy: s.busy,
    // Every planned exercise is saved. Not done at all -> skipped:true, sets:[].
    // Fewer sets than planned -> missedSets = how many weren't logged.
    exercises: s.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, muscle: e.muscle, equipment: e.equipment,
      target: { sets: e.sets, repMin: e.repMin, repMax: e.repMax },
      sets: e.logged.map(({ weight, reps, rpe, pr }) => ({ weight, reps, rpe, pr: pr || [] })),
      ...(e.logged.length ? {} : { skipped: true }),
      ...(e.logged.length && e.logged.length < e.sets ? { missedSets: e.sets - e.logged.length } : {}) })),
  };
  rec.prs = rec.exercises.flatMap((e) => e.sets.flatMap((st) => (st.pr || []).map((p) => `${e.name}: ${p}`)));
  await db.put("sessions", rec);
  // Rotation: the day after the one you just did is next (missed days don't matter).
  const prog = S.programs.find((p) => p.id === s.programId);
  if (prog && S.rotation && S.rotation.programId === prog.id) await db.setMeta("rotation", { programId: prog.id, nextIndex: (s.dayIndex + 1) % prog.days.length });
  await loadState();
  await autoTickWorkout(rec.date);   // Phase 3: tick "Workout done" automatically
  await endActive();
  await loadState();
  showSummary(rec);
  showView();
};

function sessionVolume(rec) {
  let sets = 0, kg = 0;
  for (const e of rec.exercises) for (const st of e.sets) { sets++; kg += (st.weight || 0) * (st.reps || 0) * (e.equipment === "dbPair" ? 2 : 1); }
  return { sets, kg: Math.round(kg) };
}

/** "3/4 sets · 1 skipped" style note for one saved exercise. */
function skipNote(e) {
  if (e.skipped) return `<span class="tag warn">skipped</span>`;
  if (e.missedSets) return `<span class="tag warn">${e.sets.length}/${e.sets.length + e.missedSets} sets · ${e.missedSets} skipped</span>`;
  return "";
}
function showSummary(rec) {
  const v = sessionVolume(rec);
  openSheet(`<h2>Workout saved ✓</h2>
    <div class="grid3">
      <div class="stat"><div class="big">${rec.durationMin}</div><div class="muted">minutes</div></div>
      <div class="stat"><div class="big">${v.sets}</div><div class="muted">sets</div></div>
      <div class="stat"><div class="big">${v.kg}</div><div class="muted">kg lifted</div></div>
    </div>
    ${rec.prs.length ? `<h3>🏆 Personal records</h3><ul>${rec.prs.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : `<p class="muted">No PRs this time. Consistency is what builds muscle.</p>`}
    <h3>Logged</h3><ul class="list">${rec.exercises.map((e) => `<li><div class="grow"><div class="title">${esc(e.name)} ${skipNote(e)}</div>
      <div class="sub">${e.sets.map((st) => (st.weight != null ? fmtKg(st.weight) + "×" : "") + st.reps).join(", ")}</div></div></li>`).join("")}</ul>
    ${rec.exercises.some((e) => e.skipped || e.missedSets) ? `<p class="muted small">Skipped work is saved so your history is honest. It never raises the suggested weight, and it doesn't count as a stall.</p>` : ""}
    <p class="muted small">${esc(planToday().nextText || "")}</p>
    <div class="sheet-actions"><span></span><button class="btn btn-primary" data-act="closeSheet">Done</button></div>`);
}

/* ---------- PR celebration ---------- */
function celebrate(prs) {
  toast("🏆 PR! " + prs.join(" · "), 4000);
  if (S.settings.vibrate && navigator.vibrate) navigator.vibrate([80, 60, 80, 60, 200]);
  beep([660, 880, 1100], 0.12);
}

/* ---------- Rest timer ----------
   Uses an end time (not a countdown) so it stays correct even if the phone
   throttles the page. Alarm = vibration + beeps generated by Web Audio
   (no sound files needed). */
let rest = null, restTimer = null, audioCtx = null;

function unlockAudio() {
  // Browsers only allow sound after a tap, so we create the audio engine on "Start".
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch { audioCtx = null; }
}
function beep(freqs = [880, 880, 880], len = 0.18) {
  if (!S.settings.sound || !audioCtx) return;
  try {
    audioCtx.resume();
    freqs.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = f; o.type = "sine";
      const t = audioCtx.currentTime + i * (len + 0.08);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + len + 0.02);
    });
  } catch { /* sound not available */ }
}

function startRest(sec) {
  if (!sec) return;
  rest = { endAt: Date.now() + sec * 1000, alarmed: false };
  clearInterval(restTimer); restTimer = setInterval(tickRest, 250); tickRest();
}
/** The timer keeps running (and alarms) even if you leave the Workout tab;
 *  the bar is just hidden when it isn't on screen. */
function restBar() { return $("#rest-bar"); }
function tickRest() {
  if (!rest) return;
  const left = (rest.endAt - Date.now()) / 1000;
  const bar = restBar();
  if (bar) { bar.hidden = false; bar.classList.toggle("done", left <= 0); $("#rest-time").textContent = left > 0 ? mmss(left) : "GO"; }
  if (left <= 0 && !rest.alarmed) {
    rest.alarmed = true;
    if (S.settings.vibrate && navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]);
    beep();
    setTimeout(stopRest, 4000);
  }
}
function stopRest() { rest = null; clearInterval(restTimer); const bar = restBar(); if (bar) bar.hidden = true; }
ACT.restAdd = (d) => { if (!rest) return; rest.endAt += +d.arg * 1000; rest.alarmed = false; tickRest(); };
ACT.restSkip = () => stopRest();

/* ---------- Screen Wake Lock (keeps the screen on during a workout) ---------- */
let wakeLock = null, wakeState = "off";
async function keepAwake(on) {
  if (!("wakeLock" in navigator)) { wakeState = "unsupported"; return updateWake(); }
  if (on) {
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeState = "on";
      wakeLock.addEventListener("release", () => { wakeLock = null; wakeState = "off"; updateWake(); });
    } catch { wakeState = "denied"; }
  } else if (wakeLock) { await wakeLock.release().catch(() => {}); wakeLock = null; wakeState = "off"; }
  updateWake();
}
function wakeText() {
  return { on: "🔆 Screen stays on during this workout.", off: "Screen may turn off.", denied: "Couldn't keep the screen on (battery saver?). Set screen timeout to 10 min while training.",
    unsupported: "This browser can't keep the screen on. Set screen timeout to 10 min while training." }[wakeState];
}
function updateWake() { const el = $("#wake-status"); if (el) el.textContent = wakeText(); }
// The browser drops the wake lock when you switch apps; take it back on return.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && S.active) { keepAwake(true); tickRest(); }
});

/* ---------------------------------------------------------------------
   8b. HABIT TRACKER (Phase 3)
   Habit: { id, name, type: "yesno"|"number", target, unit, step,
            freq: { kind: "daily"|"days"|"weekly", days:[0..6 Mon=0], times },
            grace, reminder:"HH:MM"|null, autoKey: "workout"|"protein"|null,
            syncSchedule, order, createdAt }
   Log:   { id: "habitId|YYYY-MM-DD", habitId, date, value }  (yes/no → 1 or 0)
   --------------------------------------------------------------------- */
const DOW = (d) => (d.getDay() + 6) % 7;     // Monday = 0 … Sunday = 6

function habitTarget(h) {
  if (h.autoKey === "protein") { const p = proteinTarget(); if (p) return p.grams; }
  return h.type === "yesno" ? 1 : (h.target || 1);
}
const logVal = (h, date) => S.hlogs[h.id + "|" + date] || 0;
const isDone = (h, date) => logVal(h, date) >= habitTarget(h) - 1e-9;
function isDue(h, d) {
  const f = h.freq || { kind: "daily" };
  if (f.kind === "days") return (f.days || []).includes(DOW(d));
  return true;   // daily, and weekly-X (any day counts toward the week)
}
function weekCount(h, anyDate) {
  const ws = weekStart(anyDate); let n = 0;
  for (let i = 0; i < 7; i++) if (isDone(h, ymd(addDays(ws, i)))) n++;
  return n;
}
function freqText(h) {
  const f = h.freq || { kind: "daily" };
  if (f.kind === "days") return (f.days || []).slice().sort().map((i) => WEEKDAYS[i]).join(" ") || "no days";
  if (f.kind === "weekly") return `${f.times}× a week`;
  return "Every day";
}
function habitStart(h) {
  let start = (h.createdAt || today()).slice(0, 10);
  for (const k in S.hlogs) if (k.startsWith(h.id + "|")) { const d = k.split("|")[1]; if (d < start) start = d; }
  return parseYmd(start);
}

/** Current + best streak. Days for daily/specific-days habits, weeks for X-per-week.
 *  Grace (if on): one miss is forgiven per 7 due days (or per 4 weeks) without
 *  resetting the streak — it just doesn't add to it. Today never breaks a streak. */
function streaks(h) {
  const now = new Date(), todayS = today();
  let run = 0, best = 0, lastGrace = -99, idx = 0, graceToday = false;
  if ((h.freq || {}).kind === "weekly") {
    for (let w = weekStart(habitStart(h)); w <= now; w = addDays(w, 7), idx++) {
      const met = weekCount(h, w) >= h.freq.times;
      const current = ymd(w) === ymd(weekStart(now));
      if (met) run++;
      else if (current) { /* week not over yet */ }
      else if (h.grace && idx - lastGrace >= 4) lastGrace = idx;
      else run = 0;
      best = Math.max(best, run);
    }
    return { current: run, best, unit: "wk" };
  }
  for (let d = habitStart(h); ymd(d) <= todayS; d = addDays(d, 1)) {
    if (!isDue(h, d)) continue;
    const ds = ymd(d);
    if (isDone(h, ds)) run++;
    else if (ds === todayS) { /* still time today */ }
    else if (h.grace && idx - lastGrace >= 7) { lastGrace = idx; graceToday = true; }
    else run = 0;
    idx++;
    best = Math.max(best, run);
  }
  return { current: run, best, unit: "d", graceUsed: idx - lastGrace < 7 };
}

/** Share of due habit-days completed in the week starting `ws` (up to today). */
function weekCompletion(ws) {
  let due = 0, done = 0;
  const end = Math.min(6, Math.floor((new Date() - ws) / DAY_MS));
  if (end < 0) return null;
  for (const h of S.habits) {
    if ((h.freq || {}).kind === "weekly") { if (addDays(ws, 6) < habitStart(h)) continue; due += 1; done += Math.min(1, weekCount(h, ws) / h.freq.times); continue; }
    for (let i = 0; i <= end; i++) { const d = addDays(ws, i), ds = ymd(d); if ((ds === today() || d < habitStart(h)) && !isDone(h, ds)) continue; /* today still open / before the habit existed: not a miss */ if (isDue(h, d)) { due++; if (isDone(h, ds)) done++; } }
  }
  return due ? Math.round((done / due) * 100) : null;
}

async function setHabit(h, date, value) {
  value = Math.max(0, round2(value));
  const id = h.id + "|" + date;
  if (value === 0) await db.del("habitLogs", id); else await db.put("habitLogs", { id, habitId: h.id, date, value });
  if (value === 0) delete S.hlogs[id]; else S.hlogs[id] = value;
}

/** Called when a workout is saved: tick "Workout done" for that day. */
async function autoTickWorkout(date) {
  for (const h of S.habits.filter((x) => x.autoKey === "workout")) await setHabit(h, date, 1);
}
/** Keep "Workout done" days in step with the active program's schedule. */
async function syncWorkoutHabit() {
  const p = activeProgram(); if (!p) return;
  for (const h of S.habits.filter((x) => x.autoKey === "workout" && x.syncSchedule)) {
    const sc = p.schedule || defaultSchedule(p);
    h.freq = sc.mode === "weekly"
      ? { kind: "days", days: sc.week.map((id, i) => (id ? i : -1)).filter((i) => i >= 0), times: sc.week.filter(Boolean).length }
      : { kind: "weekly", times: Math.min(7, p.days.length), days: [] };
    await db.put("habits", h);
  }
}

/* ---------- One habit row (used on Habits tab and Home) ---------- */
function habitRowHTML(h, date, compact) {
  const v = logVal(h, date), t = habitTarget(h), done = isDone(h, date);
  const st = streaks(h);
  const streak = st.current ? `<span class="tag ${done ? "ok" : ""}">🔥 ${st.current}${st.unit === "wk" ? " wk" : ""}</span>` : "";
  const wk = (h.freq || {}).kind === "weekly" ? `<span class="tag">${weekCount(h, parseYmd(date))}/${h.freq.times} this week</span>` : "";
  const auto = h.autoKey === "workout" ? `<span class="tag acc">auto</span>` : "";
  if (h.type === "yesno") {
    return `<li class="habit ${done ? "hdone" : ""}">
      <button class="hcheck" data-act="hToggle" data-arg="${h.id}" aria-label="Toggle ${esc(h.name)}">${done ? "✓" : ""}</button>
      <div class="grow" data-act="hDetail" data-arg="${h.id}"><div class="title">${esc(h.name)}</div><div class="sub">${streak}${wk}${auto}</div></div></li>`;
  }
  const pct = Math.min(100, (v / t) * 100);
  return `<li class="habit ${done ? "hdone" : ""}">
    <div class="grow"><div class="row"><div class="grow title" data-act="hDetail" data-arg="${h.id}">${esc(h.name)}</div>
      <button class="hval" data-act="hSet" data-arg="${h.id}" aria-label="Type an exact amount">${fmtKg(v)} / ${fmtKg(t)} ${esc(h.unit || "")} ✎</button></div>
      <div class="track"><div class="fill ${done ? "okfill" : ""}" style="width:${pct}%"></div></div>
      <div class="sub">${streak}${wk}${h.autoKey === "protein" ? '<span class="tag">target from your weight</span>' : ""}</div></div>
    <div class="hbtns"><button class="btn btn-sm" data-act="hStep" data-arg="${h.id}|-1">−</button>
      <button class="btn btn-sm btn-primary" data-act="hStep" data-arg="${h.id}|1">+${fmtKg(h.step || 1)}</button>
      ${compact ? "" : `<button class="btn btn-sm btn-ghost" data-act="hSet" data-arg="${h.id}">Type</button>`}</div></li>`;
}

/* ---------- Habits tab ---------- */
S.habitDate = null;
function renderHabits() {
  const date = S.habitDate || today();
  const d = parseYmd(date);
  const due = S.habits.filter((h) => isDue(h, d));
  const notDue = S.habits.filter((h) => !isDue(h, d));
  const wPct = weekCompletion(weekStart(new Date()));
  const lastPct = weekCompletion(addDays(weekStart(new Date()), -7));
  const doneN = due.filter((h) => isDone(h, date)).length;
  $("#view-habits").innerHTML = `
    <div class="card"><div class="row">
      <button class="btn btn-sm" data-act="hDay" data-arg="-1" ${date <= ymd(addDays(new Date(), -30)) ? "disabled" : ""}>‹</button>
      <div class="grow" style="text-align:center"><b>${date === today() ? "Today" : fmtDay(date)}</b><div class="muted small">${doneN} of ${due.length} done</div></div>
      <button class="btn btn-sm" data-act="hDay" data-arg="1" ${date >= today() ? "disabled" : ""}>›</button></div>
      <div class="grid2" style="margin-top:10px">
        <div class="stat"><div class="big">${wPct ?? "—"}%</div><div class="muted">this week</div></div>
        <div class="stat"><div class="big">${lastPct ?? "—"}${lastPct != null ? "%" : ""}</div><div class="muted">last week</div></div></div></div>
    <div class="card"><ul class="list">${due.map((h) => habitRowHTML(h, date)).join("") || `<li class="muted">Nothing scheduled.</li>`}</ul></div>
    ${notDue.length ? `<details class="card"><summary class="muted">Not scheduled ${date === today() ? "today" : "this day"} (${notDue.length})</summary><ul class="list">${notDue.map((h) => habitRowHTML(h, date)).join("")}</ul></details>` : ""}
    <button class="btn btn-primary btn-block" data-act="hEdit" data-arg="">+ New habit</button>
    <div class="card"><h2>Reminders</h2><p class="muted small">Honest limit: this app has no server, so it <b>can't send reliable notifications</b> when it's closed. Reminder times you set show as a banner when you open WolfFit. For anything that must ping you (water, bedtime), set a repeating <b>phone alarm</b> in the Clock app.</p></div>`;
}
ACT.hDay = (d) => { const cur = parseYmd(S.habitDate || today()); const n = ymd(addDays(cur, +d.arg)); S.habitDate = n > today() ? today() : n; renderHabits(); };
const habitById = (id) => S.habits.find((h) => h.id === id);
const habitDateFor = (el) => (el && el.closest("#view-home") ? today() : S.habitDate || today());
function rerenderHabitsEverywhere() { if (currentView === "habits") renderHabits(); if (currentView === "home") renderHome(); }

ACT.hToggle = async (d, el) => {
  const h = habitById(d.arg), date = habitDateFor(el);
  await setHabit(h, date, isDone(h, date) ? 0 : 1);
  if (navigator.vibrate && isDone(h, date)) navigator.vibrate(30);
  rerenderHabitsEverywhere();
};
ACT.hStep = async (d, el) => {
  const [id, dir] = d.arg.split("|"); const h = habitById(id), date = habitDateFor(el);
  const was = isDone(h, date);
  const v = logVal(h, date), t = habitTarget(h), step = (h.step || 1) * (+dir);
  // If one more tap would jump past the target, land exactly on it instead
  // (e.g. 130 g + 10 with a 135 g target -> 135). Taps after that add normally.
  let next = v + step;
  if (step > 0 && v < t - 1e-9 && next > t + 1e-9) next = t;
  await setHabit(h, date, next);
  if (!was && isDone(h, date)) { toast(`✓ ${h.name} target hit`); if (navigator.vibrate) navigator.vibrate(30); }
  rerenderHabitsEverywhere();
};
ACT.hSet = (d, el) => {
  const h = habitById(d.arg), date = habitDateFor(el);
  S.hSetDate = date;
  openSheet(`<h2>${esc(h.name)}</h2><p class="muted small">${date === today() ? "Today" : fmtDay(date)} · target ${fmtKg(habitTarget(h))} ${esc(h.unit || "")}</p>
    <label class="f"><span>Amount (${esc(h.unit || "")})</span><input type="number" id="hs-v" step="any" min="0" value="${logVal(h, date) || ""}" inputmode="decimal"></label>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="hSetSave" data-arg="${h.id}">Save</button></div>`);
  setTimeout(() => $("#hs-v") && $("#hs-v").focus(), 50);
};
ACT.hSetSave = async (d) => {
  const h = habitById(d.arg); const v = parseFloat($("#hs-v").value) || 0;
  await setHabit(h, S.hSetDate || today(), v); closeSheet(); rerenderHabitsEverywhere();
};

/* Detail sheet: streaks, weekly %, monthly heatmap. */
S.heatMonth = null;
ACT.hDetail = (d) => { S.heatMonth = null; habitDetail(d.arg); };
function habitDetail(id) {
  const h = habitById(id); if (!h) return;
  const st = streaks(h);
  const m = S.heatMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const daysIn = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), lead = DOW(m);
  let cells = WEEKDAYS.map((w) => `<div class="dow">${w[0]}</div>`).join("");
  for (let i = 0; i < lead; i++) cells += `<div></div>`;
  let dueN = 0, doneN = 0;
  for (let i = 1; i <= daysIn; i++) {
    const dt = new Date(m.getFullYear(), m.getMonth(), i), ds = ymd(dt);
    const future = ds > today(), due = isDue(h, dt);
    const p = Math.min(1, logVal(h, ds) / habitTarget(h));
    if (due && !future) { dueN++; if (p >= 1) doneN++; }
    const bg = p >= 1 ? "var(--ok)" : p > 0 ? `rgba(48,164,108,${0.25 + p * 0.5})` : "var(--card-2)";
    cells += `<div class="hm ${due ? "" : "nd"} ${future ? "fut" : ""} ${ds === today() ? "today" : ""}" style="background:${bg}">${i}</div>`;
  }
  const wk = [0, -1, -2, -3].map((k) => { const ws = addDays(weekStart(new Date()), 7 * k); return { label: ws.toLocaleDateString(undefined, { day: "numeric", month: "short" }), pct: habitWeekPct(h, ws) }; });
  openSheet(`<h2>${esc(h.name)}</h2><p class="muted small">${freqText(h)} · target ${fmtKg(habitTarget(h))} ${esc(h.unit || "")}${h.grace ? " · grace day on" : ""}${h.reminder ? ` · reminder ${h.reminder}` : ""}</p>
    <div class="grid3">
      <div class="stat"><div class="big">${st.current}</div><div class="muted">current ${st.unit === "wk" ? "weeks" : "streak"}</div></div>
      <div class="stat"><div class="big">${st.best}</div><div class="muted">best</div></div>
      <div class="stat"><div class="big">${dueN ? Math.round((doneN / dueN) * 100) : "—"}%</div><div class="muted">this month</div></div></div>
    ${st.graceUsed ? `<p class="small warn">Grace day used recently: the next miss within a week resets the streak.</p>` : ""}
    <div class="row" style="margin-top:10px"><button class="btn btn-sm" data-act="heatMove" data-arg="${h.id}|-1">‹</button>
      <div class="grow" style="text-align:center"><b>${m.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</b></div>
      <button class="btn btn-sm" data-act="heatMove" data-arg="${h.id}|1">›</button></div>
    <div class="heat">${cells}</div>
    <p class="muted small">Green = target hit, pale = partly, faded number = not scheduled that day.</p>
    <h3>Weekly completion</h3>${wk.map((w) => `<div class="bar"><span>${w.label}</span><div class="track"><div class="fill" style="width:${w.pct ?? 0}%"></div></div><span class="n">${w.pct ?? "—"}${w.pct != null ? "%" : ""}</span></div>`).join("")}
    <div class="sheet-actions"><button class="btn" data-act="hEdit" data-arg="${h.id}">Edit</button><button class="btn btn-primary" data-act="closeSheet">Close</button></div>`);
}
function habitWeekPct(h, ws) {
  if (ws > new Date()) return null;
  if ((h.freq || {}).kind === "weekly") return Math.round(Math.min(1, weekCount(h, ws) / h.freq.times) * 100);
  const end = Math.min(6, Math.floor((new Date() - ws) / DAY_MS));
  let due = 0, done = 0;
  for (let i = 0; i <= end; i++) { const d = addDays(ws, i); if ((d < habitStart(h) || ymd(d) === today()) && !isDone(h, ymd(d))) continue; if (isDue(h, d)) { due++; if (isDone(h, ymd(d))) done++; } }
  return due ? Math.round((done / due) * 100) : null;
}
ACT.heatMove = (d) => { const [id, k] = d.arg.split("|"); const m = S.heatMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1); S.heatMonth = new Date(m.getFullYear(), m.getMonth() + +k, 1); habitDetail(id); };

/* Create / edit habit */
ACT.hEdit = (d) => {
  const h = habitById(d.arg) || { id: "", name: "", type: "yesno", target: 1, unit: "", step: 1, freq: { kind: "daily", days: [0, 1, 2, 3, 4, 5, 6], times: 3 }, grace: true, reminder: "" };
  const f = h.freq || { kind: "daily" };
  openSheet(`<h2>${h.id ? "Edit habit" : "New habit"}</h2>
    <label class="f"><span>Name</span><input type="text" id="he-name" value="${esc(h.name)}" maxlength="40" placeholder="e.g. No sugary drinks"></label>
    <label class="f"><span>Type</span><select id="he-type" onchange="document.getElementById('he-num').hidden=this.value!=='number'">
      <option value="yesno" ${h.type === "yesno" ? "selected" : ""}>Yes / no</option><option value="number" ${h.type === "number" ? "selected" : ""}>Number with a target</option></select></label>
    <div id="he-num" ${h.type === "number" ? "" : "hidden"}><div class="grid3">
      <label class="f"><span>Daily target</span><input type="number" id="he-target" step="any" min="0" value="${h.target ?? ""}" inputmode="decimal" ${h.autoKey === "protein" ? "disabled" : ""}></label>
      <label class="f"><span>Unit</span><input type="text" id="he-unit" value="${esc(h.unit || "")}" maxlength="10" placeholder="L, g, h…"></label>
      <label class="f"><span>Each + tap adds</span><input type="number" id="he-step" step="any" min="0" value="${h.step ?? 1}" inputmode="decimal"></label></div>
      ${h.autoKey === "protein" ? `<p class="muted small">Target is set automatically from your weight (1.6 g/kg).</p>` : ""}</div>
    <label class="f"><span>How often</span><select id="he-freq" onchange="document.getElementById('he-days').hidden=this.value!=='days';document.getElementById('he-times-w').hidden=this.value!=='weekly'">
      <option value="daily" ${f.kind === "daily" ? "selected" : ""}>Every day</option>
      <option value="days" ${f.kind === "days" ? "selected" : ""}>Specific days</option>
      <option value="weekly" ${f.kind === "weekly" ? "selected" : ""}>X times per week (any days)</option></select></label>
    <div id="he-days" class="daychips" ${f.kind === "days" ? "" : "hidden"}>${WEEKDAYS.map((w, i) => `<label><input type="checkbox" value="${i}" ${(f.days || []).includes(i) ? "checked" : ""}><span>${w}</span></label>`).join("")}</div>
    <label class="f" id="he-times-w" ${f.kind === "weekly" ? "" : "hidden"}><span>Times per week</span><input type="number" id="he-times" min="1" max="7" value="${f.times || 3}" inputmode="numeric"></label>
    ${h.autoKey === "workout" ? `<label class="chk"><input type="checkbox" id="he-sync" ${h.syncSchedule ? "checked" : ""}> Follow my workout schedule automatically</label>` : ""}
    <label class="chk"><input type="checkbox" id="he-grace" ${h.grace ? "checked" : ""}> Grace day: one miss a week doesn't reset the streak</label>
    <label class="f"><span>In-app reminder time (optional)</span><input type="time" id="he-rem" value="${esc(h.reminder || "")}"></label>
    ${h.id ? `<button class="btn btn-block btn-ghost" data-act="hDelete" data-arg="${h.id}">Delete habit</button>` : ""}
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="hSave" data-arg="${h.id}">Save</button></div>`);
};
ACT.hSave = async (d) => {
  const name = $("#he-name").value.trim(); if (!name) { toast("Give it a name"); return; }
  const old = habitById(d.arg) || { id: newId(), createdAt: today(), order: S.habits.length };
  const kind = $("#he-freq").value;
  const days = [...document.querySelectorAll("#he-days input:checked")].map((i) => +i.value);
  if (kind === "days" && !days.length) { toast("Pick at least one day"); return; }
  const h = { ...old, name, type: $("#he-type").value, grace: $("#he-grace").checked, reminder: $("#he-rem").value || null,
    freq: { kind, days: kind === "days" ? days : [], times: Math.min(7, Math.max(1, parseInt($("#he-times").value, 10) || 3)) } };
  if (h.type === "number") { h.target = parseFloat($("#he-target").value) || old.target || 1; h.unit = $("#he-unit").value.trim(); h.step = parseFloat($("#he-step").value) || 1; }
  if ($("#he-sync")) h.syncSchedule = $("#he-sync").checked;
  await db.put("habits", h); closeSheet(); await loadState(); if (h.syncSchedule) { await syncWorkoutHabit(); await loadState(); }
  rerenderHabitsEverywhere(); toast("Habit saved");
};
ACT.hDelete = async (d) => {
  const h = habitById(d.arg); closeSheet();
  if (!(await confirmDialog({ title: "Delete habit?", text: `"${h.name}" and all its history will be deleted.` }))) return;
  const d2 = await openDB(); const tx = d2.transaction(["habits", "habitLogs"], "readwrite");
  tx.objectStore("habits").delete(h.id);
  Object.keys(S.hlogs).filter((k) => k.startsWith(h.id + "|")).forEach((k) => tx.objectStore("habitLogs").delete(k));
  await txDone(tx); await loadState(); rerenderHabitsEverywhere(); toast("Habit deleted");
};

/* In-app reminders: shown when the app is opened/resumed (no push possible offline). */
async function checkReminders() {
  const box = $("#banners"); box.querySelectorAll(".banner.remind").forEach((b) => b.remove());
  if ((await db.getMeta("reminderDismissed")) === today()) return;
  const now = new Date(), hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const due = S.habits.filter((h) => h.reminder && h.reminder <= hm && isDue(h, now) && !isDone(h, today()));
  if (!due.length) return;
  const b = document.createElement("div"); b.className = "banner info remind";
  b.innerHTML = `<span>⏰ Still to do: ${due.map((h) => esc(h.name)).join(", ")}</span>`;
  const open = document.createElement("button"); open.className = "btn btn-primary"; open.textContent = "Open";
  open.onclick = () => { location.hash = "habits"; };
  const x = document.createElement("button"); x.className = "btn btn-ghost"; x.textContent = "✕";
  x.onclick = async () => { await db.setMeta("reminderDismissed", today()); b.remove(); };
  b.append(open, x); box.appendChild(b);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.habits) { checkReminders(); rerenderHabitsEverywhere(); } });

/* Home: compact today checklist + top streaks. */
function homeHabitsHTML() {
  const d = new Date(), date = today();
  const due = S.habits.filter((h) => isDue(h, d));
  if (!S.habits.length) return `<div class="card"><h2>Today's habits</h2><p class="muted">No habits yet.</p><button class="btn btn-block" data-act="go" data-arg="habits">Add habits</button></div>`;
  const doneN = due.filter((h) => isDone(h, date)).length;
  return `<div class="card"><div class="row"><h2 class="grow">Today's habits</h2><span class="muted small">${doneN}/${due.length}</span></div>
    <ul class="list">${due.map((h) => habitRowHTML(h, date, true)).join("")}</ul>
    <button class="btn btn-block btn-ghost" data-act="go" data-arg="habits">All habits</button></div>`;
}

/* ---------------------------------------------------------------------
   9. HISTORY TAB
   --------------------------------------------------------------------- */
function renderHistory() {
  const tabs = [["calendar", "Calendar"], ["progress", "Progress"], ["volume", "Volume"], ["body", "Body"]];
  let html = `<div class="seg">${tabs.map(([k, l]) => `<button data-act="hTab" data-arg="${k}" class="${S.historyTab === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
  if (S.historyTab === "calendar") html += calendarHTML();
  if (S.historyTab === "progress") html += progressHTML();
  if (S.historyTab === "volume") html += volumeHTML();
  if (S.historyTab === "body") html += bodyHTML();
  $("#view-history").innerHTML = html;
  if (S.historyTab === "progress") drawProgress();
  if (S.historyTab === "body") drawBody();
}
ACT.hTab = (d) => { S.historyTab = d.arg; renderHistory(); };

/* ---------- Calendar ---------- */
function calendarHTML() {
  const m = S.calMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  S.calMonth = m;
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const daysIn = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const byDate = {};
  S.sessions.forEach((s) => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  let cells = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<div class="dow">${d}</div>`).join("");
  for (let i = 0; i < lead; i++) cells += `<button class="empty" tabindex="-1"></button>`;
  for (let d = 1; d <= daysIn; d++) {
    const key = ymd(new Date(m.getFullYear(), m.getMonth(), d));
    const cls = [byDate[key] ? "has" : "", key === today() ? "today" : "", key === S.calSel ? "sel" : ""].join(" ");
    cells += `<button class="${cls}" data-act="calDay" data-arg="${key}">${d}</button>`;
  }
  const monthCount = S.sessions.filter((s) => s.date.startsWith(ymd(first).slice(0, 7))).length;
  const sel = S.calSel ? (byDate[S.calSel] || []) : S.sessions.slice(0, 5);
  const list = sel.map((s) => { const v = sessionVolume(s); return `<li><div class="grow"><div class="title">${esc(s.dayName)}${s.busy ? ' <span class="tag acc">busy</span>' : ""}</div>
      <div class="sub">${fmtDay(s.date)} · ${s.durationMin ?? "?"} min · ${v.sets} sets · ${v.kg} kg${s.prs && s.prs.length ? ` · 🏆 ${s.prs.length}` : ""}</div></div>
      <button class="btn btn-sm btn-ghost" data-act="viewSession" data-arg="${s.id}">View</button></li>`; }).join("");
  return `<div class="card">
      <div class="row"><button class="btn btn-sm" data-act="calMove" data-arg="-1">‹</button>
        <div class="grow" style="text-align:center"><b>${first.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</b><div class="muted small">${monthCount} workout(s)</div></div>
        <button class="btn btn-sm" data-act="calMove" data-arg="1">›</button></div>
      <div class="cal" style="margin-top:10px">${cells}</div></div>
    <div class="card"><h2>${S.calSel ? fmtDay(S.calSel) : "Recent workouts"}</h2>
      ${list ? `<ul class="list">${list}</ul>` : `<p class="muted">No workouts${S.calSel ? " on this day" : " yet"}.</p>`}</div>`;
}
ACT.calMove = (d) => { const m = S.calMonth; S.calMonth = new Date(m.getFullYear(), m.getMonth() + +d.arg, 1); S.calSel = null; renderHistory(); };
ACT.calDay = (d) => { S.calSel = S.calSel === d.arg ? null : d.arg; renderHistory(); };
ACT.viewSession = (d) => {
  const s = S.sessions.find((x) => x.id === d.arg); if (!s) return;
  openSheet(`<h2>${esc(s.dayName)}</h2><p class="muted small">${fmtDay(s.date)} · ${s.durationMin ?? "?"} min${s.busy ? " · Busy Day" : ""}</p>
    ${s.exercises.map((e, ei) => `<h3>${esc(e.name)} ${skipNote(e)}</h3><ul class="list">${e.sets.map((st, si) => `<li><div class="grow">Set ${si + 1}: <b>${st.weight != null ? fmtKg(st.weight) + " kg × " : ""}${st.reps}</b>${st.rpe ? ` · RPE ${st.rpe}` : ""}</div>
      <button class="btn btn-sm btn-ghost" data-act="editPastSet" data-arg="${s.id}|${ei}|${si}">Edit</button></li>`).join("")}</ul>`).join("")}
    ${s.prs && s.prs.length ? `<h3>🏆 PRs</h3><ul>${s.prs.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
    <button class="btn btn-block btn-ghost" data-act="delSession" data-arg="${s.id}">Delete this workout</button>
    <div class="sheet-actions"><span></span><button class="btn btn-primary" data-act="closeSheet">Close</button></div>`);
};
/** Edit a set inside a finished workout. */
ACT.editPastSet = (d) => {
  const [sid, ei, si] = d.arg.split("|"); const s = S.sessions.find((x) => x.id === sid); const e = s.exercises[+ei]; const st = e.sets[+si];
  const bw = e.equipment === "bodyweight" || st.weight == null;
  const loads = loadOptions(e.equipment); if (!bw && !loads.includes(st.weight)) loads.push(st.weight);
  openSheet(`<h2>Edit set ${+si + 1}</h2><p class="muted small">${esc(e.name)} · ${fmtDay(s.date)}</p>
    ${bw ? "" : `<label class="f"><span>Weight (kg)</span><select id="ps-w">${loads.sort((a, b) => a - b).map((w) => `<option value="${w}" ${w === st.weight ? "selected" : ""}>${fmtKg(w)} kg</option>`).join("")}</select></label>`}
    <label class="f"><span>Reps</span><input type="number" id="ps-r" min="1" max="300" value="${st.reps}" inputmode="numeric"></label>
    <label class="f"><span>RPE (optional)</span><select id="ps-rpe"><option value="">—</option>${[6, 7, 7.5, 8, 8.5, 9, 9.5, 10].map((r) => `<option ${st.rpe === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
    <button class="btn btn-block btn-ghost" data-act="delPastSet" data-arg="${d.arg}">Delete this set</button>
    <div class="sheet-actions"><button class="btn" data-act="viewSession" data-arg="${sid}">Back</button><button class="btn btn-primary" data-act="savePastSet" data-arg="${d.arg}">Save</button></div>`);
};
async function savePastSession(s) {
  s.prs = s.exercises.flatMap((e) => e.sets.flatMap((st) => (st.pr || []).map((p) => `${e.name}: ${p}`)));
  await db.put("sessions", s); await loadState();
}
ACT.savePastSet = async (d) => {
  const [sid, ei, si] = d.arg.split("|"); const s = S.sessions.find((x) => x.id === sid); const st = s.exercises[+ei].sets[+si];
  const reps = parseInt($("#ps-r").value, 10); if (!(reps > 0)) { toast("Enter reps"); return; }
  if ($("#ps-w")) st.weight = parseFloat($("#ps-w").value);
  st.reps = reps; st.rpe = $("#ps-rpe").value ? +$("#ps-rpe").value : null;
  st.pr = [];   // record flags on edited sets are cleared (records are re-detected on future sets)
  await savePastSession(s); toast("Workout updated"); ACT.viewSession({ arg: sid }); renderHistory();
};
ACT.delPastSet = async (d) => {
  const [sid, ei, si] = d.arg.split("|");
  closeSheet();
  if (!(await confirmDialog({ title: "Delete set?", text: "This set will be removed from the finished workout." }))) return;
  const s = S.sessions.find((x) => x.id === sid); s.exercises[+ei].sets.splice(+si, 1);
  s.exercises = s.exercises.filter((e) => e.sets.length || e.skipped);
  if (!s.exercises.some((e) => e.sets.length)) { await db.del("sessions", sid); await loadState(); renderHistory(); toast("Workout had no sets left, so it was deleted"); return; }
  await savePastSession(s); renderHistory(); ACT.viewSession({ arg: sid });
};

ACT.delSession = async (d) => {
  closeSheet();
  if (!(await confirmDialog({ title: "Delete workout?", text: "This workout and its sets will be removed from your history." }))) return;
  await db.del("sessions", d.arg); await loadState(); renderHistory(); toast("Workout deleted");
};

/* ---------- Progress per exercise ---------- */
function progressHTML() {
  const seg = `<div class="seg">${[["overview", "Overview"], ["exercise", "One exercise"]].map(([k, l]) => `<button data-act="progView" data-arg="${k}" class="${S.progView === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
  return seg + (S.progView === "overview" ? progressOverviewHTML() : exerciseProgressHTML());
}
ACT.progView = (d) => { S.progView = d.arg; renderHistory(); };
ACT.openExProgress = (d) => { S.progressEx = d.arg; S.progView = "exercise"; renderHistory(); };

function exerciseProgressHTML() {
  const done = [...new Set(S.sessions.flatMap((s) => s.exercises.filter((e) => e.sets.length).map((e) => e.exerciseId)))];
  if (!done.length) return `<div class="card"><p class="muted">Log a workout to see progress charts.</p></div>`;
  if (!S.progressEx || !done.includes(S.progressEx)) S.progressEx = done[0];
  const opts = done.map((id) => `<option value="${id}" ${id === S.progressEx ? "selected" : ""}>${esc((S.exById[id] || {}).name || historyName(id))}</option>`).join("");
  const ex = S.exById[S.progressEx] || { equipment: "dbPair" };
  const b = bestsFor(S.progressEx);
  const bw = ex.equipment === "bodyweight";
  const hist = historyFor(S.progressEx);
  return `<div class="card"><label class="f"><span>Exercise</span><select id="hist-ex">${opts}</select></label>
    <div class="grid3">
      ${bw ? `<div class="stat"><div class="big">${b.reps}</div><div class="muted">best reps</div></div>`
           : `<div class="stat"><div class="big">${fmtKg(b.weight)}</div><div class="muted">heaviest kg</div></div>
              <div class="stat"><div class="big">${fmtKg(round2(b.e1rm))}</div><div class="muted">best est. 1RM</div></div>`}
      <div class="stat"><div class="big">${hist.length}</div><div class="muted">sessions</div></div>
    </div>
    <canvas class="chart" id="chart-progress"></canvas>
    <p class="muted small">${bw ? "Line: best reps per session." : "Orange: estimated 1RM per session (strength trend). Grey: heaviest weight used."}</p>
    ${trendText(hist, bw)}</div>
    <div class="card"><h2>Sessions</h2><ul class="list">${hist.slice(0, 12).map((h) => `<li><div class="grow"><div class="title">${fmtDay(h.date)}</div>
      <div class="sub">${h.sets.map((st) => (st.weight != null ? fmtKg(st.weight) + "×" : "") + st.reps).join(", ")}</div></div></li>`).join("")}</ul></div>`;
}
function historyName(id) { for (const s of S.sessions) for (const e of s.exercises) if (e.exerciseId === id) return e.name; return id; }

/** One-line strength trend: best e1RM (or reps) of the last 3 sessions vs the 3 before. */
function trendText(hist, bw) {
  if (hist.length < 4) return `<p class="small muted">Trend appears after 4 sessions of this exercise.</p>`;
  const score = (h) => (bw ? Math.max(...h.sets.map((s) => s.reps || 0)) : Math.max(...h.sets.map((s) => e1rm(s.weight || 0, s.reps))));
  const a = Math.max(...hist.slice(0, 3).map(score)), b = Math.max(...hist.slice(3, 6).map(score));
  const pct = b ? Math.round(((a - b) / b) * 100) : 0;
  const cls = pct > 0 ? "ok" : pct < 0 ? "warn" : "";
  return `<p class="small"><span class="tag ${cls}">${pct > 0 ? "+" : ""}${pct}%</span> ${bw ? "best reps" : "est. 1RM"}, last 3 sessions vs the 3 before.</p>`;
}

/* ---------- Progress overview: consistency, status per exercise, PR board ---------- */
/** Sessions planned per week by the active program (weekly schedule days, or all days in rotation mode). */
function plannedPerWeek() {
  const p = activeProgram(); if (!p) return 0;
  const sc = p.schedule || defaultSchedule(p);
  return sc.mode === "weekly" ? sc.week.filter(Boolean).length : p.days.length;
}
/** Last 8 weeks (oldest first, only since your first workout): { ws, done, planned, current } */
function consistencyWeeks() {
  if (!S.sessions.length) return [];
  const first = weekStart(parseYmd(S.sessions[S.sessions.length - 1].date)), thisW = weekStart(new Date());
  const planned = plannedPerWeek(), out = [];
  for (let k = 7; k >= 0; k--) {
    const ws = addDays(thisW, -7 * k); if (ws < first) continue;
    const a = ymd(ws), b = ymd(addDays(ws, 6));
    const days = new Set(S.sessions.filter((s) => s.date >= a && s.date <= b).map((s) => s.date));  // one per day counts
    out.push({ ws, done: days.size, planned, current: k === 0 });
  }
  return out;
}
/** Status of one program exercise: up / deload / stalling / progressing / new. */
function exerciseStatus(item) {
  const ex = S.exById[item.exerciseId]; if (!ex) return null;
  const hist = historyFor(ex.id);
  if (!hist.length) return { ex, key: "new", label: "Not done yet", cls: "" };
  const res = suggest(item, ex);
  if (res.stall) return { ex, key: "deload", label: "Deload due", cls: "warn", note: res.note };
  if (res.up) return { ex, key: "up", label: `Ready: go up to ${fmtKg(res.weight)} kg`, cls: "ok" };
  if (res.atMax || res.maxed) return { ex, key: "maxed", label: "At max load: reps/tempo", cls: "acc", note: res.note };
  // Count recent COMPLETE sessions in a row with no gain (same weight, no more reps).
  const full = hist.filter((h) => !h.missed && h.sets.length >= item.sets);
  let flat = 0;
  for (let i = 0; i + 1 < full.length; i++) {
    if (workingWeight(full[i].sets) === workingWeight(full[i + 1].sets) && workScore(full[i].sets) <= workScore(full[i + 1].sets)) flat++; else break;
  }
  if (flat >= 1) return { ex, key: "stalling", label: `Stalling (${flat + 1} of ${S.settings.stallSessions} flat)`, cls: "warn" };
  return { ex, key: "prog", label: hist.length === 1 ? "Started" : "Progressing", cls: "ok" };
}
/** Best result per exercise with the date it happened. */
function prBoard() {
  const best = {};
  // Oldest first, so a tie keeps the date you FIRST hit it.
  for (const s of S.sessions.slice().reverse()) for (const e of s.exercises || []) for (const st of e.sets || []) {
    const b = best[e.exerciseId] || (best[e.exerciseId] = { name: e.name, bw: e.equipment === "bodyweight", w: -1, wReps: 0, wDate: "", e: 0, eDate: "", r: 0, rDate: "" });
    const w = st.weight || 0;
    if (w > b.w || (w === b.w && st.reps > b.wReps)) { b.w = w; b.wReps = st.reps; b.wDate = s.date; }
    const est = e1rm(w, st.reps); if (est > b.e) { b.e = est; b.eDate = s.date; }
    if (st.reps > b.r) { b.r = st.reps; b.rDate = s.date; }
  }
  return Object.entries(best).map(([id, b]) => ({ id, ...b })).sort((a, b) => a.name.localeCompare(b.name));
}
const shortDay = (ds) => parseYmd(ds).toLocaleDateString(undefined, { day: "numeric", month: "short" });
function progressOverviewHTML() {
  if (!S.sessions.length) return `<div class="card"><p class="muted">Log a workout to see your progress overview.</p></div>`;
  const wk = consistencyWeeks();
  const past = wk.filter((w) => !w.current), dn = past.reduce((t, w) => t + Math.min(w.done, w.planned), 0), pl = past.reduce((t, w) => t + w.planned, 0);
  const cons = `<div class="card"><h2>Consistency</h2>
    ${wk.map((w) => `<div class="bar"><span>${shortDay(ymd(w.ws))}${w.current ? " ·now" : ""}</span><div class="track"><div class="fill ${w.done >= w.planned ? "okfill" : ""}" style="width:${w.planned ? Math.min(100, (w.done / w.planned) * 100) : 0}%"></div></div><span class="n">${w.done}/${w.planned}</span></div>`).join("")}
    <p class="small muted">${pl ? `Finished weeks: <b>${Math.round((dn / pl) * 100)}%</b> of planned sessions. ` : ""}Weeks of 3 out of 4 still build muscle. Just don't let 2 weeks in a row drop to 1.</p></div>`;
  const p = activeProgram();
  const seen = new Set(), items = [];
  if (p) for (const d of p.days) for (const it of d.items) if (!seen.has(it.exerciseId)) { seen.add(it.exerciseId); items.push({ ...it, day: d.name }); }
  const order = { deload: 0, stalling: 1, up: 2, maxed: 3, prog: 4, new: 5 };
  const st = items.map((it) => ({ ...exerciseStatus(it), day: it.day })).filter((x) => x.ex).sort((a, b) => order[a.key] - order[b.key]);
  const counts = ["up", "prog", "stalling", "deload", "maxed"].map((k) => st.filter((x) => x.key === k).length);
  const status = `<div class="card"><h2>Exercise status</h2>
    <p class="small muted">${counts[0]} ready to go up · ${counts[1]} progressing · ${counts[2]} stalling · ${counts[3]} deload due${counts[4] ? ` · ${counts[4]} at max load` : ""}</p>
    <ul class="list">${st.filter((x) => x.key !== "new").map((x) => `<li data-act="openExProgress" data-arg="${x.ex.id}"><div class="grow"><div class="title">${esc(x.ex.name)}</div><div class="sub">${esc(x.day)}</div></div><span class="tag ${x.cls}">${esc(x.label)}</span></li>`).join("")}</ul>
    ${st.some((x) => x.key === "new") ? `<details><summary class="small muted">Not done yet (${st.filter((x) => x.key === "new").length})</summary><p class="small muted">${st.filter((x) => x.key === "new").map((x) => esc(x.ex.name)).join(", ")}</p></details>` : ""}
    <p class="small muted">Tap an exercise for its chart. "Stalling" = same weight, no extra reps in complete sessions; at ${S.settings.stallSessions} the app suggests a deload. Sessions with skipped sets don't count.</p></div>`;
  const prs = prBoard();
  const board = `<div class="card"><h2>🏆 PR board</h2><ul class="list">${prs.map((b) => `<li data-act="openExProgress" data-arg="${b.id}"><div class="grow"><div class="title">${esc(b.name)}</div>
      <div class="sub">${b.bw ? `Most: <b>${b.r}</b> · ${shortDay(b.rDate)}`
        : `Heaviest: <b>${fmtKg(b.w)} kg × ${b.wReps}</b> · ${shortDay(b.wDate)}<br>Best est. 1RM: <b>${fmtKg(round2(b.e))} kg</b> · ${shortDay(b.eDate)}`}</div></div></li>`).join("")}</ul></div>`;
  return cons + status + board;
}

function drawProgress() {
  if (S.progView !== "exercise") return;
  const ex = S.exById[S.progressEx] || { equipment: "dbPair" };
  const hist = historyFor(S.progressEx).slice().reverse();
  const x = (h) => parseYmd(h.date).getTime();
  const series = ex.equipment === "bodyweight"
    ? [{ color: "#ff7a1a", points: hist.map((h) => ({ x: x(h), y: Math.max(...h.sets.map((s) => s.reps || 0)) })) }]
    : [{ color: "#ff7a1a", points: hist.map((h) => ({ x: x(h), y: round2(Math.max(...h.sets.map((s) => e1rm(s.weight || 0, s.reps)))) })) },
       { color: "#9aa3b2", points: hist.map((h) => ({ x: x(h), y: workingWeight(h.sets) })) }];
  lineChart($("#chart-progress"), series);
}

/* ---------- Weekly volume per muscle ---------- */
function volumeHTML() {
  const start = addDays(weekStart(new Date()), S.volWeek * 7);
  const end = addDays(start, 6);
  const inWeek = S.sessions.filter((s) => s.date >= ymd(start) && s.date <= ymd(end));
  const sets = {}, kg = {};
  for (const s of inWeek) for (const e of s.exercises) {
    sets[e.muscle] = (sets[e.muscle] || 0) + e.sets.length;
    kg[e.muscle] = (kg[e.muscle] || 0) + e.sets.reduce((t, st) => t + (st.weight || 0) * (st.reps || 0) * (e.equipment === "dbPair" ? 2 : 1), 0);
  }
  const max = Math.max(10, ...Object.values(sets));
  const bars = MUSCLES.map((m) => `<div class="bar"><span>${m}</span><div class="track"><div class="fill" style="width:${((sets[m] || 0) / max) * 100}%"></div></div>
    <span class="n">${sets[m] || 0}</span></div>`).join("");
  const totalKg = Math.round(Object.values(kg).reduce((a, b) => a + b, 0));
  return `<div class="card">
      <div class="row"><button class="btn btn-sm" data-act="volMove" data-arg="-1">‹</button>
        <div class="grow" style="text-align:center"><b>${start.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${end.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</b>
        <div class="muted small">${inWeek.length} workout(s) · ${totalKg} kg total</div></div>
        <button class="btn btn-sm" data-act="volMove" data-arg="1" ${S.volWeek >= 0 ? "disabled" : ""}>›</button></div>
      <h3>Hard sets per muscle</h3>${bars}
      <p class="muted small">For muscle growth, roughly 10–20 hard sets per muscle per week is a common target. With light weights, sets taken close to failure count most.</p></div>`;
}
ACT.volMove = (d) => { S.volWeek = Math.min(0, S.volWeek + +d.arg); renderHistory(); };

/* ---------- Body metrics ---------- */
/** 7-day moving average: for each entry, the mean of all weigh-ins in the 7 days ending that day. */
function movingAvg(entries) {
  return entries.map((e) => {
    const end = parseYmd(e.date).getTime(), startT = end - 6 * DAY_MS;
    const win = entries.filter((x) => { const t = parseYmd(x.date).getTime(); return t >= startT && t <= end; });
    return { x: end, y: round2(win.reduce((a, b) => a + b.weightKg, 0) / win.length) };
  });
}
/** Protein target: ~1.6 g per kg bodyweight a day (common evidence-based
 *  figure for building muscle while losing fat). Uses your 7-day average. */
function proteinTarget() {
  const w = S.metrics.filter((m) => m.weightKg);
  if (!w.length) return null;
  const kg = movingAvg(w).pop().y;
  return { kg, grams: Math.round((kg * 1.6) / 5) * 5 };
}

function bodyHTML() {
  const w = S.metrics.filter((m) => m.weightKg);
  const waist = S.metrics.filter((m) => m.waistCm);
  const ma = movingAvg(w);
  const lastMA = ma.length ? ma[ma.length - 1].y : null;
  const weekAgo = ma.filter((p) => p.x <= Date.now() - 7 * DAY_MS).pop();
  const trend = lastMA != null && weekAgo ? round2(lastMA - weekAgo.y) : null;
  const rows = S.metrics.slice().reverse().slice(0, 15).map((m) => `<li><div class="grow"><div class="title">${fmtDay(m.date)}</div>
      <div class="sub">${m.weightKg ? fmtKg(m.weightKg) + " kg" : ""}${m.weightKg && m.waistCm ? " · " : ""}${m.waistCm ? fmtKg(m.waistCm) + " cm waist" : ""}</div></div>
      <button class="btn btn-sm" data-act="addMetric" data-arg="${m.id}">Edit</button>
      <button class="btn btn-sm btn-ghost" data-act="delMetric" data-arg="${m.id}" aria-label="Delete">✕</button></li>`).join("");
  return `<button class="btn btn-primary btn-block" data-act="addMetric">+ Log weight / waist</button>
    ${goalCardHTML(lastMA, waist)}${paceWarningHTML(w)}
    <div class="card"><div class="grid3">
      <div class="stat"><div class="big">${lastMA != null ? fmtKg(lastMA) : "—"}</div><div class="muted">7-day avg kg</div></div>
      <div class="stat"><div class="big">${trend != null ? (trend > 0 ? "+" : "") + fmtKg(trend) : "—"}</div><div class="muted">vs last week</div></div>
      <div class="stat"><div class="big">${waist.length ? fmtKg(waist[waist.length - 1].waistCm) : "—"}</div><div class="muted">waist cm</div></div></div>
      <h3>Weight</h3><canvas class="chart" id="chart-weight"></canvas>
      <p class="muted small">Dots: daily weigh-ins. Orange line: 7-day average (ignore day-to-day water swings).</p>
      <h3>Waist</h3><canvas class="chart" id="chart-waist"></canvas>
      <p class="muted small">Waist is your best belly-fat signal: measure at the navel, same time of day, once a week.</p></div>
    <div class="card"><h2>Protein target</h2>${proteinTarget() ? `<div class="big">${proteinTarget().grams} g / day</div>
      <p class="muted small">1.6 g × ${fmtKg(proteinTarget().kg)} kg (your 7-day average). Updates as your weight changes. The Protein habit uses this number.</p>`
      : `<p class="muted">Log your weight to get a daily protein target.</p>`}</div>
    <div class="card"><h2>Entries</h2>${rows ? `<ul class="list">${rows}</ul>` : `<p class="muted">Nothing logged yet.</p>`}</div>`;
}
/* ---------- Body goal (v3.2) ----------
   Stored in meta "bodyGoal". Waist is the main target (best belly-fat signal);
   weight is optional. The start values are frozen when you save the goal so
   progress is measured from where you began. */
const latestWaist = () => { const w = S.metrics.filter((m) => m.waistCm); return w.length ? w[w.length - 1] : null; };
const avgWeightNow = () => { const w = S.metrics.filter((m) => m.weightKg); return w.length ? movingAvg(w).pop().y : null; };
/** Change per week over (up to) the last 28 days: [{x,y}] points -> units/week, or null. */
function ratePerWeek(points) {
  if (points.length < 2) return null;
  const last = points[points.length - 1], recent = points.filter((p) => p.x >= last.x - 28 * DAY_MS);
  const first = recent.length >= 2 ? recent[0] : points[points.length - 2];
  const weeks = (last.x - first.x) / (7 * DAY_MS);
  return weeks >= 0.5 ? (last.y - first.y) / weeks : null;
}
function goalRow(label, unit, start, now, target, rate, byDate, maxSafeRate) {
  if (target == null) return "";
  const r1 = (x) => (x == null ? x : Math.round(x * 10) / 10);
  start = r1(start); now = r1(now);
  if (now == null) return `<p class="small muted">${label}: target ${fmtKg(target)} ${unit}. Log it to track.</p>`;
  const span = start - target, pct = span ? Math.max(0, Math.min(100, ((start - now) / span) * 100)) : 100;
  const left = round2(now - target), dir = Math.sign(span) || 1;
  const reached = (now - target) * dir <= 0;
  let pace = "";
  if (reached) pace = `<span class="tag ok">Goal reached 🎉</span>`;
  else if (rate != null && rate * dir < 0) {
    const weeks = Math.abs(left / rate), eta = addDays(new Date(), Math.round(weeks * 7));
    pace = `At ${fmtKg(round2(Math.abs(rate)))} ${unit}/week → about <b>${eta.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</b>`;
    if (maxSafeRate && Math.abs(rate) > maxSafeRate) pace += ` <span class="tag warn">faster than safe</span>`;
    else if (byDate) pace += eta <= parseYmd(byDate) ? ` <span class="tag ok">on track</span>` : ` <span class="tag warn">behind</span>`;
  } else if (rate != null) pace = `<span class="tag warn">Moving the wrong way lately</span>`;
  else pace = `<span class="muted">Need 2+ entries a week apart for a trend.</span>`;
  let need = "";
  if (byDate && !reached) { const wks = (parseYmd(byDate) - new Date()) / (7 * DAY_MS); if (wks > 0) need = ` · needs ${fmtKg(round2(Math.abs(left) / wks))} ${unit}/week to hit ${shortDay(byDate)}`; }
  return `<div style="margin:10px 0"><div class="row"><b class="grow">${label}</b><span class="small">${fmtKg(now)} → ${fmtKg(target)} ${unit}</span></div>
    <div class="track"><div class="fill ${reached ? "okfill" : ""}" style="width:${pct}%"></div></div>
    <div class="small">${Math.round(pct)}% of the way · ${reached ? "done" : `${fmtKg(Math.abs(left))} ${unit} to go`}${need}</div><div class="small">${pace}</div></div>`;
}
function goalCardHTML(lastMA, waistEntries) {
  const g = S.bodyGoal;
  if (!g) return `<div class="card"><h2>Goal</h2><p class="muted small">Set a waist target (and optionally a weight target and date) to see progress and whether you're on pace.</p>
    <button class="btn btn-block" data-act="editGoal">Set goal</button></div>`;
  const wPts = movingAvg(S.metrics.filter((m) => m.weightKg));
  const cPts = waistEntries.map((m) => ({ x: parseYmd(m.date).getTime(), y: m.waistCm }));
  const lw = latestWaist();
  return `<div class="card"><div class="row"><h2 class="grow">Goal</h2><button class="btn btn-sm btn-ghost" data-act="editGoal">Edit</button></div>
    ${goalRow("Waist", "cm", g.start.waistCm ?? (lw && lw.waistCm), lw ? lw.waistCm : null, g.waistCm, ratePerWeek(cPts), g.byDate)}
    ${goalRow("Weight (7-day avg)", "kg", g.start.weightKg ?? lastMA, lastMA, g.weightKg, ratePerWeek(wPts), g.byDate, lastMA ? lastMA * 0.01 : null)}
    <p class="small muted">Started ${shortDay(g.start.date)}${g.byDate ? ` · target date ${fmtDay(g.byDate)}` : ""}. Waist matters more than weight: lifting can add muscle while fat drops.</p></div>`;
}
/** Warn if the 7-day average is dropping faster than ~1% of bodyweight a week (muscle-loss risk). */
function paceWarningHTML(wEntries) {
  const pts = movingAvg(wEntries); if (pts.length < 2) return "";
  const r = ratePerWeek(pts), now = pts[pts.length - 1].y;
  if (r == null || r >= 0 || -r <= now * 0.01) return "";
  return `<div class="card" style="border:1px solid var(--warn)"><p class="small warn"><b>Losing fast:</b> about ${fmtKg(round2(-r))} kg/week (over 1% of your weight). That risks losing muscle. Eat a bit more, keep protein at target, and keep lifting heavy. A first week of fast loss is often just water. Watch the trend.</p></div>`;
}
ACT.editGoal = () => {
  const g = S.bodyGoal || {}, lw = latestWaist(), aw = avgWeightNow();
  openSheet(`<h2>Body goal</h2>
    <p class="muted small">Now: ${lw ? `waist ${fmtKg(lw.waistCm)} cm` : "no waist logged"} · ${aw != null ? `weight ${fmtKg(aw)} kg (7-day avg)` : "no weight logged"}</p>
    <div class="grid2">
      <label class="f"><span>Target waist (cm)</span><input type="number" id="g-waist" step="0.5" min="40" max="200" inputmode="decimal" value="${g.waistCm ?? ""}"></label>
      <label class="f"><span>Target weight (kg, optional)</span><input type="number" id="g-w" step="0.1" min="30" max="300" inputmode="decimal" value="${g.weightKg ?? ""}"></label></div>
    <label class="f"><span>Target date (optional)</span><input type="date" id="g-date" min="${today()}" value="${g.byDate || ""}"></label>
    <p class="muted small">Realistic fat loss while building muscle: about 0.25–0.5 kg a week, and waist around 0.5–1 cm a month. ${aw ? `For you, the 1%/week safety line is ${fmtKg(round2(aw * 0.01))} kg/week.` : ""}</p>
    ${S.bodyGoal ? `<label class="chk"><input type="checkbox" id="g-restart"> Restart progress from today's numbers</label>
    <button class="btn btn-block btn-ghost" data-act="clearGoal">Remove goal</button>` : ""}
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="saveGoal">Save</button></div>`);
};
ACT.saveGoal = async () => {
  const waist = parseFloat($("#g-waist").value), w = parseFloat($("#g-w").value), date = $("#g-date").value || null;
  if (!(waist > 0) && !(w > 0)) { toast("Enter a waist or weight target"); return; }
  const lw = latestWaist(), aw = avgWeightNow();
  const restart = !S.bodyGoal || ($("#g-restart") && $("#g-restart").checked);
  const start = restart ? { date: today(), waistCm: lw ? lw.waistCm : null, weightKg: aw } : { ...S.bodyGoal.start };
  // Fill a start value that was missing when the goal was first set.
  if (start.waistCm == null && lw) start.waistCm = lw.waistCm;
  if (start.weightKg == null && aw != null) start.weightKg = aw;
  const goal = { waistCm: waist > 0 ? round2(waist) : null, weightKg: w > 0 ? round2(w) : null, byDate: date, start };
  await db.setMeta("bodyGoal", goal); closeSheet(); await loadState(); renderHistory(); toast("Goal saved");
};
ACT.clearGoal = async () => {
  closeSheet();
  if (!(await confirmDialog({ title: "Remove goal?", text: "Your weigh-ins stay. Only the target is removed." }))) return;
  await db.delMeta("bodyGoal"); await loadState(); renderHistory();
};

function drawBody() {
  const w = S.metrics.filter((m) => m.weightKg);
  lineChart($("#chart-weight"), [
    { color: "#9aa3b2", dotsOnly: true, points: w.map((m) => ({ x: parseYmd(m.date).getTime(), y: m.weightKg })) },
    { color: "#ff7a1a", points: movingAvg(w) }]);
  lineChart($("#chart-waist"), [{ color: "#30a46c", points: S.metrics.filter((m) => m.waistCm).map((m) => ({ x: parseYmd(m.date).getTime(), y: m.waistCm })) }]);
}
/* Add a new entry (no arg) or edit an existing one (arg = entry id). */
ACT.addMetric = (d = {}) => {
  const m = d.arg ? S.metrics.find((x) => x.id === d.arg) : null;
  const lastW = S.metrics.filter((x) => x.weightKg).pop();
  openSheet(`<h2>${m ? "Edit entry" : "Log body metrics"}</h2>
    <label class="f"><span>Date</span><input type="date" id="bm-date" value="${m ? m.date : today()}" max="${today()}"></label>
    <div class="grid2">
      <label class="f"><span>Weight (kg)</span><input type="number" id="bm-w" step="0.1" min="20" max="300" inputmode="decimal" value="${m && m.weightKg ? m.weightKg : ""}" placeholder="${lastW ? fmtKg(lastW.weightKg) : "e.g. 80.5"}"></label>
      <label class="f"><span>Waist (cm, optional)</span><input type="number" id="bm-waist" step="0.5" min="40" max="200" inputmode="decimal" value="${m && m.waistCm ? m.waistCm : ""}"></label>
    </div>
    <p class="muted small">${m ? "Clear a box to remove that value." : "Weigh in the morning, after the toilet, before food. Same conditions every time."}</p>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="saveMetric" data-arg="${m ? m.id : ""}">Save</button></div>`);
};
ACT.saveMetric = async (d = {}) => {
  const date = $("#bm-date").value || today();
  const w = parseFloat($("#bm-w").value), waist = parseFloat($("#bm-waist").value);
  if (!(w > 0) && !(waist > 0)) { toast("Enter a weight or waist"); return; }
  const editing = d.arg ? S.metrics.find((x) => x.id === d.arg) : null;
  if (editing) {
    // Edit: the boxes are the truth (an empty box removes that value).
    // If the date changed onto a day that already has an entry, merge into it.
    const other = S.metrics.find((x) => x.date === date && x.id !== editing.id);
    const rec = other ? { ...other } : { id: editing.id, date };
    if (w > 0) rec.weightKg = round2(w); else if (!other) delete rec.weightKg;
    if (waist > 0) rec.waistCm = round2(waist); else if (!other) delete rec.waistCm;
    if (other) await db.del("bodyMetrics", editing.id);
    await db.put("bodyMetrics", rec);
  } else {
    // New: one entry per day, so update that day's entry if it exists.
    const existing = S.metrics.find((x) => x.date === date);
    const rec = existing ? { ...existing } : { id: newId(), date };
    if (w > 0) rec.weightKg = round2(w);
    if (waist > 0) rec.waistCm = round2(waist);
    await db.put("bodyMetrics", rec);
  }
  closeSheet(); await loadState(); renderHistory(); toast("Saved");
};
ACT.delMetric = async (d) => {
  if (!(await confirmDialog({ title: "Delete entry?", text: "This weigh-in will be removed." }))) return;
  await db.del("bodyMetrics", d.arg); await loadState(); renderHistory();
};

/* ---------------------------------------------------------------------
   10. CHARTS — simple line chart on <canvas>
   series: [{ points:[{x,y}], color, dotsOnly }]  (x = timestamp)
   --------------------------------------------------------------------- */
function lineChart(canvas, series) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const c = canvas.getContext("2d");
  c.scale(dpr, dpr);
  c.clearRect(0, 0, W, H);
  const pts = series.flatMap((s) => s.points);
  c.fillStyle = "#9aa3b2"; c.font = "12px system-ui, sans-serif";
  if (pts.length < 1) { c.fillText("No data yet", 10, H / 2); return; }
  let minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  let minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
  if (maxX === minX) { minX -= DAY_MS; maxX += DAY_MS; }
  const padY = (maxY - minY) * 0.1 || 1; minY -= padY; maxY += padY;
  const L = 40, R = 10, T = 10, B = 24;
  const px = (x) => L + ((x - minX) / (maxX - minX)) * (W - L - R);
  const py = (y) => T + (1 - (y - minY) / (maxY - minY)) * (H - T - B);
  // grid + y labels
  c.strokeStyle = "#ffffff14"; c.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = minY + ((maxY - minY) * i) / 3, yy = py(y);
    c.beginPath(); c.moveTo(L, yy); c.lineTo(W - R, yy); c.stroke();
    c.fillText(fmtKg(Math.round(y * 10) / 10), 4, yy + 4);
  }
  // x labels (first / last date)
  const dl = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  c.fillText(dl(minX), L, H - 6);
  const lastLbl = dl(maxX); c.fillText(lastLbl, W - R - c.measureText(lastLbl).width, H - 6);
  // series
  for (const s of series) {
    const p = s.points.slice().sort((a, b) => a.x - b.x);
    c.strokeStyle = s.color; c.fillStyle = s.color; c.lineWidth = 2.5;
    if (!s.dotsOnly && p.length > 1) { c.beginPath(); p.forEach((q, i) => (i ? c.lineTo(px(q.x), py(q.y)) : c.moveTo(px(q.x), py(q.y)))); c.stroke(); }
    p.forEach((q) => { c.beginPath(); c.arc(px(q.x), py(q.y), s.dotsOnly ? 3 : 3.5, 0, Math.PI * 2); c.fill(); });
  }
}

/* ---------------------------------------------------------------------
   11. STORAGE PERSISTENCE
   --------------------------------------------------------------------- */
let persistState = "unknown";
async function requestPersistence() {
  if (!navigator.storage || !navigator.storage.persist) { persistState = "unsupported"; return; }
  let granted = await navigator.storage.persisted();
  if (!granted) granted = await navigator.storage.persist();
  persistState = granted ? "granted" : "denied";
}
async function storageRows() {
  const rows = [];
  const label = { granted: ["Granted ✓", "good"], denied: ["Not granted", "warn"], unsupported: ["Not supported", "bad"], unknown: ["Checking…", ""] }[persistState];
  rows.push(["Persistent storage", label[0], label[1]]);
  if (navigator.storage && navigator.storage.estimate) {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    rows.push(["Space used", `${(usage / 1024).toFixed(0)} KB of ${(quota / 1024 / 1024 / 1024).toFixed(1)} GB`]);
  }
  const standalone = matchMedia("(display-mode: standalone)").matches;
  rows.push(["Running as", standalone ? "Installed app" : "Browser tab", standalone ? "good" : "warn"]);
  rows.push(["Address (origin)", location.origin]);
  return rows;
}

/* ---------------------------------------------------------------------
   12. EXPORT + BACKUP REMINDER
   --------------------------------------------------------------------- */
async function buildBackup() {
  const exportedAt = new Date().toISOString();
  const data = await dumpAll();
  // Stamp the export time inside the file too, so a restored phone knows when its last backup was.
  data.meta = data.meta.filter((m) => m.key !== "lastExportAt").concat({ key: "lastExportAt", value: exportedAt });
  return { app: "wolffit", schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, exportedAt, data };
}
function backupBlob(backup) { return new Blob([JSON.stringify(backup, null, 1)], { type: "application/json" }); }
const backupName = () => `wolffit-backup-${today()}.json`;

async function markExported() {
  await db.setMeta("lastExportAt", new Date().toISOString());
  refreshBanners();
  if (currentView === "settings") refreshSettings();
}
async function exportJSON() {
  try { downloadBlob(backupBlob(await buildBackup()), backupName()); await markExported(); toast("Backup saved to Downloads"); }
  catch (err) { console.error(err); toast("Export failed: " + err.message, 5000); }
}
/* Share the backup (Drive, Gmail…).
   Why it failed before: Chrome/Brave on Android only allow sharing certain
   file types, and .json / application/json is NOT on that list, so share()
   was rejected even though canShare() said yes. The same JSON content is now
   shared as a .txt (text/plain) file, which is allowed. Import accepts it.
   If sharing still fails, we fall back to a normal download plus steps. */
let shareFile = null;
async function prepareShareFile() {
  // Built in advance so the share call happens straight from your tap
  // (browsers block share() if too much waiting happens after the tap).
  shareFile = new File([JSON.stringify(await buildBackup(), null, 1)], backupName().replace(/\.json$/, ".txt"), { type: "text/plain" });
}
async function shareBackup() {
  try {
    if (!shareFile) await prepareShareFile();
    const file = shareFile; shareFile = null;
    if (navigator.canShare && !navigator.canShare({ files: [file] })) throw Object.assign(new Error("Files can't be shared here"), { name: "NotAllowedError" });
    await navigator.share({ files: [file], title: "WolfFit backup" });
    await markExported(); toast("Backup shared");
  } catch (err) {
    if (err.name === "AbortError") return;     // you closed the share sheet
    console.warn("share failed:", err.name, err.message); await shareFallback(err);
  }
}
async function shareFallback(err) {
  try { downloadBlob(backupBlob(await buildBackup()), backupName()); await markExported(); } catch { /* shown below */ }
  openSheet(`<h2>Sharing didn't work</h2>
    <p class="muted small">Your browser refused the share (${esc(err.name || "error")}). The backup was saved to <b>Downloads</b> instead.</p>
    <h3>Send it to Drive or email</h3>
    <ol class="small"><li>Open the <b>Files</b> app (or Brave menu → <b>Downloads</b>).</li>
      <li>Find <b>${esc(backupName())}</b>, long-press it.</li>
      <li>Tap <b>Share</b> → Drive (or Gmail) → Save/Send.</li></ol>
    <p class="muted small">Or open the Drive app → <b>+</b> → Upload → pick the file from Downloads.</p>
    <div class="sheet-actions"><span></span><button class="btn btn-primary" data-act="closeSheet">OK</button></div>`);
}

function csvCell(v) { if (v === null || v === undefined) return ""; const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");

/** CSV: one row per logged set + one row per body-metric entry. */
async function exportCSV() {
  const [sessions, metrics] = await Promise.all([db.getAll("sessions"), db.getAll("bodyMetrics")]);
  if (!sessions.length && !metrics.length) { toast("Nothing to export yet — log a workout or weigh-in first"); return; }
  if (sessions.length) {
    const rows = [["date", "day", "busy", "exercise", "muscle", "set", "weight_kg", "reps", "rpe"]];
    for (const s of sessions.sort((a, b) => (a.date > b.date ? 1 : -1)))
      for (const ex of s.exercises || [])
        if (ex.skipped) rows.push([s.date, s.dayName, s.busy ? "yes" : "", ex.name, ex.muscle, "skipped", "", "", ""]);
        else (ex.sets || []).forEach((set, i) => rows.push([s.date, s.dayName, s.busy ? "yes" : "", ex.name, ex.muscle, i + 1, set.weight, set.reps, set.rpe]));
    downloadBlob(new Blob([toCSV(rows)], { type: "text/csv" }), `wolffit-workouts-${today()}.csv`);
  }
  if (metrics.length) {
    const rows = [["date", "weight_kg", "waist_cm"]];
    metrics.sort((a, b) => (a.date > b.date ? 1 : -1)).forEach((m) => rows.push([m.date, m.weightKg, m.waistCm]));
    downloadBlob(new Blob([toCSV(rows)], { type: "text/csv" }), `wolffit-body-${today()}.csv`);
  }
  toast("CSV saved to Downloads");
}

async function refreshBanners() {
  const box = $("#banners");
  box.querySelectorAll(".banner.backup").forEach((b) => b.remove());
  const last = await db.getMeta("lastExportAt");
  const since = last || (await db.getMeta("installedAt"));
  const days = since ? (Date.now() - new Date(since).getTime()) / DAY_MS : 0;
  if (days < BACKUP_REMINDER_DAYS) return;
  const b = document.createElement("div");
  b.className = "banner backup";
  b.innerHTML = `<span>${last ? `No backup for ${Math.floor(days)} days.` : "You've never backed up."} If Brave's data is cleared, everything is gone.</span>`;
  const btn = document.createElement("button");
  btn.className = "btn btn-primary"; btn.textContent = "Export"; btn.onclick = exportJSON;
  b.appendChild(btn); box.appendChild(b);
}

/* ---------------------------------------------------------------------
   13. IMPORT — validate, preview, then replace
   --------------------------------------------------------------------- */
function validateBackup(obj) {
  const errors = [], warnings = [];
  if (!obj || typeof obj !== "object") return { ok: false, errors: ["File is not a JSON object."], warnings };
  if (obj.app !== "wolffit") errors.push("This isn't a WolfFit backup (missing app: \"wolffit\").");
  const v = obj.schemaVersion;
  if (!Number.isInteger(v) || v < 1) errors.push("Missing or invalid schemaVersion.");
  else if (v > SCHEMA_VERSION) errors.push(`Backup is from a newer app (schema ${v}); this app is schema ${SCHEMA_VERSION}. Update the app first.`);
  if (!obj.data || typeof obj.data !== "object") errors.push("Missing data section.");
  if (errors.length) return { ok: false, errors, warnings };

  let data = JSON.parse(JSON.stringify(obj.data));   // copy, then upgrade old files step by step
  for (let s = v + 1; s <= SCHEMA_VERSION; s++) if (EXPORT_MIGRATIONS[s]) data = EXPORT_MIGRATIONS[s](data);
  if (v < SCHEMA_VERSION) warnings.push(`Older backup (schema ${v}) — it will be upgraded to schema ${SCHEMA_VERSION}.`);

  for (const name of Object.keys(data)) if (!STORES[name]) warnings.push(`Unknown section "${name}" will be ignored.`);
  for (const name of STORE_NAMES) {
    const recs = data[name];
    if (recs === undefined) { warnings.push(`No "${name}" section — it will be empty.`); continue; }
    if (!Array.isArray(recs)) { errors.push(`"${name}" should be a list.`); continue; }
    const key = STORES[name].keyPath;
    const bad = recs.findIndex((r) => !r || typeof r !== "object" || r[key] === undefined || r[key] === null);
    if (bad !== -1) errors.push(`"${name}" item #${bad + 1} has no "${key}".`);
  }
  // Light checks on workout data so a broken file can't crash the screens.
  (data.sessions || []).forEach((s, i) => { if (typeof s.date !== "string" || !Array.isArray(s.exercises)) errors.push(`Workout #${i + 1} is missing its date or exercises.`); });
  (data.bodyMetrics || []).forEach((m, i) => { if (typeof m.date !== "string") errors.push(`Body entry #${i + 1} has no date.`); });
  return { ok: errors.length === 0, errors: errors.slice(0, 8), warnings, backup: { ...obj, data } };
}

async function replaceAllData(data) {
  const d = await openDB();
  const tx = d.transaction(STORE_NAMES, "readwrite");
  for (const name of STORE_NAMES) {
    const store = tx.objectStore(name);
    store.clear();
    (data[name] || []).forEach((rec) => store.put(rec));
  }
  return txDone(tx);
}

async function handleImportFile(file) {
  const box = $("#import-preview");
  box.innerHTML = "";
  let parsed;
  try { parsed = JSON.parse(await file.text()); }
  catch { box.innerHTML = `<div class="preview bad">Couldn't read that file as JSON.</div>`; return; }
  const res = validateBackup(parsed);
  if (!res.ok) {
    box.innerHTML = `<div class="preview"><p class="bad"><strong>Can't import:</strong></p><ul>${res.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></div>`;
    return;
  }
  const current = await countAll();
  const incoming = res.backup.data;
  const rows = STORE_NAMES.map((n) => `<tr><td>${n}</td><td>${(incoming[n] || []).length}</td><td>${current[n]}</td></tr>`).join("");
  box.innerHTML = `
    <div class="preview">
      <p><strong>${esc(file.name)}</strong><br><span class="muted small">Exported ${esc(fmtDate(res.backup.exportedAt))} · app ${esc(res.backup.appVersion || "?")} · schema ${res.backup.schemaVersion}</span></p>
      <table><thead><tr><th>Section</th><th>In file</th><th>On phone now</th></tr></thead><tbody>${rows}</tbody></table>
      ${res.warnings.length ? `<ul class="warn small">${res.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
      <label><input type="checkbox" id="imp-safety" checked> Download a backup of what's on the phone first</label>
      <button class="btn btn-danger btn-block" id="imp-go">Replace all data with this backup</button>
      <button class="btn btn-block" id="imp-cancel">Cancel</button>
    </div>`;
  $("#imp-cancel").onclick = () => { box.innerHTML = ""; };
  $("#imp-go").onclick = async () => {
    const ok = await confirmDialog({ title: "Replace all data?", text: "Everything currently on this phone will be replaced by the backup file. This can't be undone (unless you keep the safety backup).", okText: "Replace" });
    if (!ok) return;
    try {
      if ($("#imp-safety").checked) downloadBlob(backupBlob(await buildBackup()), `wolffit-before-import-${today()}.json`);
      await replaceAllData(incoming);
      box.innerHTML = "";
      await loadState();
      toast("Backup restored ✓");
      refreshSettings(); refreshBanners();
    } catch (err) { console.error(err); toast("Import failed, nothing changed: " + err.message, 6000); }
  };
}

/* ---------------------------------------------------------------------
   14. DELETE ALL DATA
   --------------------------------------------------------------------- */
async function wipeAll() {
  const ok = await confirmDialog({ title: "Delete ALL data?", text: "Every workout, habit and measurement on this phone will be erased. Your program and exercise library go back to the defaults. Export a backup first if you might want it back.", okText: "Delete everything" });
  if (!ok) return;
  const seed = seedRecords();
  await replaceAllData({ meta: [{ key: "installedAt", value: new Date().toISOString() }, ...seed.meta], exercises: seed.exercises, programs: seed.programs, habits: seedHabits() });
  await endActive();
  await loadState();
  toast("All data deleted");
  refreshSettings(); refreshBanners();
}

/* ---------------------------------------------------------------------
   15. SERVICE WORKER + UPDATE BAR
   --------------------------------------------------------------------- */
async function registerSW() {
  if (!("serviceWorker" in navigator)) { toast("This browser can't run offline (no service worker).", 5000); return; }
  try {
    const reg = await navigator.serviceWorker.register("sw.js");
    if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const nw = reg.installing;
      nw.addEventListener("statechange", () => { if (nw.state === "installed" && navigator.serviceWorker.controller) showUpdateBar(nw); });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (reloaded) return; reloaded = true; location.reload(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); });
  } catch (err) { console.error("SW registration failed", err); toast("Offline mode failed to start: " + err.message, 6000); }
}
function showUpdateBar(worker) {
  if ($("#banners .banner.update")) return;
  const b = document.createElement("div");
  b.className = "banner info update";
  b.innerHTML = `<span>Update ready. Your data is kept.${S.active ? " (Your workout in progress is saved too.)" : ""}</span>`;
  const btn = document.createElement("button");
  btn.className = "btn btn-primary"; btn.textContent = "Update";
  btn.onclick = () => worker.postMessage("SKIP_WAITING");
  b.appendChild(btn);
  $("#banners").prepend(b);
}
function getSWVersion() {
  return new Promise((resolve) => {
    const ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!ctrl) return resolve("not active yet (reload once)");
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data);
    ctrl.postMessage("GET_VERSION", [ch.port2]);
    setTimeout(() => resolve("no answer"), 1500);
  });
}

/* ---------------------------------------------------------------------
   16. HOME, SETTINGS + STARTUP
   --------------------------------------------------------------------- */
async function renderHome() {
  const n = planToday();
  let html;
  if (S.active) {
    const done = S.active.exercises.reduce((t, e) => t + e.logged.length, 0);
    html = `<div class="card"><h2>Workout in progress</h2><p class="muted">${esc(S.active.dayName)} · ${done} set(s) logged</p>
      <button class="btn btn-primary btn-block btn-xl" data-act="go" data-arg="workout">Resume workout</button></div>`;
  } else if (n && n.status !== "none") {
    const title = { train: n.day.name, rest: "Rest day", done: "✓ Done for today", weekdone: "Week complete 💪" }[n.status];
    const sub = { train: "Today's workout", rest: n.catchUp ? `Missed ${n.day.name} this week. Catch up?` : "Recover. A walk counts.", done: n.nextText, weekdone: n.nextText }[n.status];
    html = `<div class="card"><div class="muted small">${esc(sub)}</div><h2 style="font-size:1.4rem">${esc(title)}</h2>
      ${n.status === "train" || n.catchUp ? `<button class="btn btn-primary btn-block btn-xl" data-act="startWorkout" data-arg="full">Start ${esc(n.day.name)}</button>
      <button class="btn btn-block" data-act="startWorkout" data-arg="busy">Busy Day Mode (~${dayMinutes(n.day, true)} min)</button>`
      : `<button class="btn btn-block" data-act="go" data-arg="workout">See the week</button>`}</div>`;
  } else html = `<div class="card"><p>No program yet.</p><button class="btn btn-block" data-act="go" data-arg="workout">Set up a program</button></div>`;
  // Phase 4 dashboard order: next workout → today's habits → this week → last-week review (Mon–Wed only)
  $("#home-next").innerHTML = html;
  $("#home-habits").innerHTML = homeHabitsHTML();
  const dow = DOW(new Date());
  $("#home-week").innerHTML = thisWeekHTML() + (dow <= 2 ? weekReviewHTML() : "");
}

/** Phase 4: "This week" summary: workouts, habit %, weight trend, goal, streaks. */
function thisWeekHTML() {
  const ws = weekStart(new Date()), a = ymd(ws), b = ymd(addDays(ws, 6));
  const doneDays = new Set(S.sessions.filter((x) => x.date >= a && x.date <= b).map((x) => x.date));
  const planned = plannedPerWeek();
  const p = activeProgram(), sc = p ? p.schedule || defaultSchedule(p) : null;
  // Mon–Sun dots: filled = trained, ring = planned training day, faint = rest
  const dots = WEEKDAYS.map((wd, i) => {
    const ds = ymd(addDays(ws, i)), trained = doneDays.has(ds), plan = sc && sc.mode === "weekly" && sc.week[i];
    return `<div class="wdot ${trained ? "on" : plan ? "plan" : ""} ${ds === today() ? "today" : ""}"><span>${wd[0]}</span></div>`;
  }).join("");
  const hPct = S.habits.length ? weekCompletion(ws) : null;
  const wts = S.metrics.filter((m) => m.weightKg), ma = movingAvg(wts);
  const now = ma.length ? ma[ma.length - 1] : null;
  const prev = now ? ma.filter((q) => q.x <= now.x - 7 * DAY_MS).pop() : null;
  const d = now && prev ? round2(now.y - prev.y) : null;
  const arrow = d == null ? "" : d < 0 ? "↓" : d > 0 ? "↑" : "→";
  const g = S.bodyGoal, lw = latestWaist();
  let goal = "";
  if (g && g.waistCm != null && lw && g.start && g.start.waistCm != null) {
    const span = g.start.waistCm - g.waistCm, pct = span ? Math.max(0, Math.min(100, ((g.start.waistCm - lw.waistCm) / span) * 100)) : 100;
    goal = `<div class="small" style="margin-top:8px">Waist goal: ${fmtKg(lw.waistCm)} → ${fmtKg(g.waistCm)} cm</div><div class="track"><div class="fill ${pct >= 100 ? "okfill" : ""}" style="width:${pct}%"></div></div>`;
  }
  const top = S.habits.map((h) => ({ h, s: streaks(h) })).filter((x) => x.s.current > 1).sort((x, y) => y.s.current - x.s.current).slice(0, 3);
  return `<div class="card"><div class="row"><h2 class="grow">This week</h2><span class="muted small">${shortDay(a)} – ${shortDay(b)}</span></div>
    <div class="wdots">${dots}</div>
    <div class="grid3" style="margin-top:10px">
      <div class="stat"><div class="big">${doneDays.size}${planned ? "/" + planned : ""}</div><div class="muted">workouts</div></div>
      <div class="stat"><div class="big">${hPct ?? "—"}${hPct != null ? "%" : ""}</div><div class="muted">habits</div></div>
      <div class="stat"><div class="big">${now ? fmtKg(Math.round(now.y * 10) / 10) : "—"}</div><div class="muted">kg avg ${d != null ? `${arrow}${fmtKg(Math.abs(d))}` : ""}</div></div></div>
    ${goal}
    ${top.length ? `<p class="small" style="margin-top:8px">🔥 ${top.map((x) => `${esc(x.h.name)} ${x.s.current}${x.s.unit === "wk" ? " wk" : " d"}`).join(" · ")}</p>` : ""}
    <button class="btn btn-block btn-ghost" data-act="goProgress">Progress & body →</button></div>`;
}
ACT.goProgress = () => { S.historyTab = "progress"; S.progView = "overview"; location.hash = "history"; };

/** Review of last week (Mon–Sun). On Mondays it's titled "Monday review". */
function weekReviewHTML() {
  const ws = addDays(weekStart(new Date()), -7), we = addDays(ws, 6);
  const inWk = S.sessions.filter((s) => s.date >= ymd(ws) && s.date <= ymd(we));
  const p = activeProgram();
  const planned = p && p.schedule && p.schedule.mode === "weekly" ? p.schedule.week.filter(Boolean).length : null;
  const sets = inWk.reduce((t, s) => t + sessionVolume(s).sets, 0);
  const prs = inWk.flatMap((s) => s.prs || []);
  const w = S.metrics.filter((m) => m.weightKg), ma = movingAvg(w);
  const at = (d) => { const pts = ma.filter((q) => q.x <= d.getTime()); return pts.length ? pts[pts.length - 1].y : null; };
  const wEnd = at(we), wPrev = at(addDays(ws, -1));
  const waist = S.metrics.filter((m) => m.waistCm);
  const wa = (d) => { const pts = waist.filter((m) => m.date <= ymd(d)); return pts.length ? pts[pts.length - 1].waistCm : null; };
  const waEnd = wa(we), waPrev = wa(addDays(ws, -1));
  const delta = (a, b, unit) => (a != null && b != null ? `${a - b > 0 ? "+" : ""}${fmtKg(round2(a - b))} ${unit}` : "—");
  if (!inWk.length && !w.length) return "";
  const monday = new Date().getDay() === 1;
  return `<div class="card"><h2>${monday ? "Monday review" : "Last week"} <span class="muted small">${ws.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${we.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span></h2>
    <div class="grid3">
      <div class="stat"><div class="big">${inWk.length}${planned ? "/" + planned : ""}</div><div class="muted">workouts</div></div>
      <div class="stat"><div class="big">${delta(wEnd, wPrev, "")}</div><div class="muted">weight kg</div></div>
      <div class="stat"><div class="big">${delta(waEnd, waPrev, "")}</div><div class="muted">waist cm</div></div>
    </div>
    <p class="small">${sets} hard sets${prs.length ? ` · 🏆 ${prs.length} PR${prs.length > 1 ? "s" : ""}: ${esc(prs.slice(0, 3).join("; "))}${prs.length > 3 ? "…" : ""}` : " · no PRs"}</p>
    <p class="muted small">${planned && inWk.length < planned ? `Missed ${planned - inWk.length}. Busy Day Mode counts — 15 minutes beats zero.` : inWk.length ? "Plan done. Keep the streak going." : ""}</p></div>`;
}

async function refreshSettings() {
  // Fresh share file every time Settings is shown (data can't change while you're on it).
  if (navigator.share) prepareShareFile().catch(() => {});
  // Equipment summary
  const eq = S.equipment, sum = equipSummary(eq);
  $("#equip-card").innerHTML = `<div class="kv">
    <span class="k">Plates</span><span class="v">${esc(sum.plates)} kg</span>
    <span class="k">Handle + collars</span><span class="v">${fmtKg(eq.handleKg)} kg each</span>
    <span class="k">Connector tube</span><span class="v">${fmtKg(eq.connectorKg)} kg</span>
    <span class="k">Bench</span><span class="v">${eq.bench ? "Yes" : "No"}</span>
    <span class="k">Max per dumbbell (pair)</span><span class="v">${fmtKg(sum.pairMax)} kg</span>
    <span class="k">Max one dumbbell</span><span class="v">${fmtKg(sum.singleMax)} kg</span>
    <span class="k">Max barbell</span><span class="v">${fmtKg(sum.barMax)} kg</span></div>
    <p class="muted small">Pair loads: ${sum.pair.map(fmtKg).join(" · ")} kg</p>`;
  // Workout settings
  const st = S.settings;
  $("#workout-settings").innerHTML = `
    <label class="f"><span>Flag a stall after this many sessions without progress</span>
      <select id="set-stall">${[2, 3, 4, 5, 6].map((n) => `<option ${n === st.stallSessions ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="chk"><input type="checkbox" id="set-sound" ${st.sound ? "checked" : ""}> Beep when rest is over</label>
    <label class="chk"><input type="checkbox" id="set-vib" ${st.vibrate ? "checked" : ""}> Vibrate when rest is over</label>
    <p class="muted small">Keep-screen-on (Wake Lock): ${"wakeLock" in navigator ? "supported in this browser" : "not supported — set a long screen timeout while training"}.</p>`;
  const saveSettings = async () => {
    S.settings = { stallSessions: +$("#set-stall").value, sound: $("#set-sound").checked, vibrate: $("#set-vib").checked };
    await db.setMeta("settings", S.settings); toast("Saved");
  };
  ["#set-stall", "#set-sound", "#set-vib"].forEach((id) => { $(id).onchange = saveSettings; });

  renderKV($("#persist-status"), await storageRows());
  $("#btn-persist").hidden = persistState === "granted" || persistState === "unsupported";
  $("#last-export").textContent = "Last export: " + fmtDate(await db.getMeta("lastExportAt"));
  const counts = await countAll();
  renderKV($("#about"), [
    ["App version", APP_VERSION],
    ["Offline cache", await getSWVersion()],
    ["Data schema", "v" + SCHEMA_VERSION],
    ["Workouts logged", String(counts.sessions)],
    ["Records stored", String(Object.entries(counts).filter(([n]) => n !== "meta").reduce((s, [, c]) => s + c, 0))]
  ]);
}

ACT.editEquipment = () => {
  const eq = S.equipment;
  openSheet(`<h2>Equipment</h2>
    <div class="grid2">
      <label class="f"><span>One handle + 2 collars (kg)</span><input type="number" id="eq-handle" step="0.05" min="0" value="${eq.handleKg}" inputmode="decimal"></label>
      <label class="f"><span>Connector tube (kg)</span><input type="number" id="eq-conn" step="0.05" min="0" value="${eq.connectorKg}" inputmode="decimal"></label>
    </div>
    <h3>Plates (weight × how many you own)</h3>
    <div id="eq-plates">${eq.plates.map((p) => plateRow(p.kg, p.count)).join("")}</div>
    <button class="btn btn-block" data-act="addPlateRow">+ Add plate size</button>
    <label class="chk"><input type="checkbox" id="eq-bench" ${eq.bench ? "checked" : ""}> I have a bench</label>
    <p class="muted small">Tip: weigh a handle with its collars on a kitchen or bathroom scale for exact numbers.</p>
    <div class="sheet-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn btn-primary" data-act="saveEquipment">Save</button></div>`);
};
function plateRow(kg = "", count = "") {
  return `<div class="grid3 plate-row"><input type="number" class="pk" step="0.25" min="0" value="${kg}" placeholder="kg" inputmode="decimal">
    <input type="number" class="pc" step="1" min="0" value="${count}" placeholder="count" inputmode="numeric">
    <button class="btn btn-sm btn-ghost" onclick="this.parentElement.remove()">Remove</button></div>`;
}
ACT.addPlateRow = () => $("#eq-plates").insertAdjacentHTML("beforeend", plateRow());
ACT.saveEquipment = async () => {
  const plates = [...document.querySelectorAll(".plate-row")].map((r) => ({ kg: parseFloat(r.querySelector(".pk").value), count: parseInt(r.querySelector(".pc").value, 10) }))
    .filter((p) => p.kg > 0 && p.count > 0).sort((a, b) => b.kg - a.kg);
  const eq = { ...S.equipment, handleKg: Math.max(0, parseFloat($("#eq-handle").value) || 0), connectorKg: Math.max(0, parseFloat($("#eq-conn").value) || 0), plates, bench: $("#eq-bench").checked };
  await db.setMeta("equipment", eq); closeSheet(); await loadState(); refreshSettings(); toast("Equipment saved");
};

function updateOnlinePill() { $("#offline-pill").hidden = navigator.onLine; }

async function start() {
  $("#btn-export").onclick = exportJSON;
  $("#btn-csv").onclick = exportCSV;
  $("#btn-import").onclick = () => $("#file-import").click();
  $("#file-import").onchange = (e) => { const f = e.target.files[0]; if (f) handleImportFile(f); e.target.value = ""; };
  $("#btn-wipe").onclick = wipeAll;
  $("#btn-persist").onclick = async () => { await requestPersistence(); refreshSettings(); toast(persistState === "granted" ? "Persistent storage granted" : "Browser still says no — keep exporting"); };
  try {
    if (navigator.share) {   // show it whenever share exists; failures fall back to a download + steps
      $("#btn-share").hidden = false; $("#btn-share").onclick = shareBackup;
    }
  } catch { /* not supported */ }

  window.addEventListener("online", updateOnlinePill);
  window.addEventListener("offline", updateOnlinePill);
  updateOnlinePill();

  try { await openDB(); await loadState(); }
  catch (err) {
    console.error(err);
    document.body.insertAdjacentHTML("afterbegin", `<div class="banner">Database failed to open: ${esc(err.message)}. Check that Brave isn't in a Private tab.</div>`);
    return;
  }
  await requestPersistence();
  window.addEventListener("hashchange", showView);
  // A workout was in progress when the app closed? Go straight back to it.
  if (S.active && !location.hash) location.hash = "workout";
  showView();
  refreshBanners();
  checkReminders();
  registerSW();
}

start();
