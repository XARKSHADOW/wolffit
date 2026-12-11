/* =====================================================================
   WolfFit — app.js  (Phase 1: app shell + data layer + backup/restore)
   ---------------------------------------------------------------------
   Sections in this file:
     1. Constants (versions, store names)
     2. Database layer (IndexedDB open, migrations, small helpers)
     3. UI helpers (toast, confirm dialog, download)
     4. Navigation (bottom nav / hash router)
     5. Storage persistence status
     6. Export (JSON + CSV) and backup reminder
     7. Import with validation + preview
     8. Delete-all
     9. Service worker registration + "update ready" bar
    10. Startup
   No frameworks, no build step. Plain browser JavaScript.
   ===================================================================== */
"use strict";

/* ---------------------------------------------------------------------
   1. CONSTANTS
   --------------------------------------------------------------------- */

// Shown in Settings > About. Keep in step with VERSION in sw.js.
const APP_VERSION = "1.0.0";

// DATA SCHEMA VERSION. This is also the IndexedDB version number.
// Rule: whenever a future phase changes how data is stored, bump this by 1
// and add a matching entry in MIGRATIONS (and EXPORT_MIGRATIONS if old
// backup files need converting). Never edit an old migration.
const SCHEMA_VERSION = 1;

const DB_NAME = "wolffit";

// Every object store (think: table) and what it will hold.
// "meta" uses key "key"; every other store uses key "id".
const STORES = {
  meta:        { keyPath: "key" },                           // settings, equipment, lastExportAt …
  exercises:   { keyPath: "id" },                            // exercise library      (Phase 2)
  programs:    { keyPath: "id" },                            // splits / days          (Phase 2)
  sessions:    { keyPath: "id", indexes: ["date"] },         // finished workouts     (Phase 2)
  bodyMetrics: { keyPath: "id", indexes: ["date"] },         // weight / waist         (Phase 2)
  habits:      { keyPath: "id" },                            // habit definitions     (Phase 3)
  habitLogs:   { keyPath: "id", indexes: ["date", "habitId"] } // daily habit entries (Phase 3)
};
const STORE_NAMES = Object.keys(STORES);

// Your equipment, saved at first run so Phase 2 can build the exercise
// library and weight suggestions around it. Edit later in the app.
const DEFAULT_EQUIPMENT = {
  dumbbellSetTotalKg: 20,       // whole set, all plates + handles
  adjustable: true,             // spin-lock / plate-loaded handles
  convertsToBarbell: true,      // connector bar turns it into a short barbell
  bench: false,                 // no bench -> floor press, no incline work
  smallestJumpKg: null          // unknown yet: smallest plate pair, asked in Phase 2
};

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_REMINDER_DAYS = 7;

/* ---------------------------------------------------------------------
   2. DATABASE LAYER
   --------------------------------------------------------------------- */

/* MIGRATIONS run inside IndexedDB's "upgrade" step, in order, from the
   version on the phone up to SCHEMA_VERSION. Example: a phone on v1
   opening a v3 app runs MIGRATIONS[2] then MIGRATIONS[3].
   Data already stored is kept; a migration only adds/reshapes. */
const MIGRATIONS = {
  1(db, tx) {
    // First install: create every store + index.
    for (const [name, def] of Object.entries(STORES)) {
      const store = db.createObjectStore(name, { keyPath: def.keyPath });
      (def.indexes || []).forEach((ix) => store.createIndex(ix, ix));
    }
    const meta = tx.objectStore("meta");
    meta.put({ key: "installedAt", value: new Date().toISOString() });
    meta.put({ key: "equipment", value: DEFAULT_EQUIPMENT });
  }
  // 2(db, tx) { … future change goes here … }
};

/* Same idea for BACKUP FILES: a file exported by an older version is
   upgraded step by step before import. Each function gets the file's
   `data` object and returns the upgraded one. */
const EXPORT_MIGRATIONS = {
  // 2(data) { … return data; }
};

let dbPromise = null;

/** Open (and if needed create/upgrade) the database. Returns a Promise<IDBDatabase>. */
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result, tx = req.transaction;
      for (let v = e.oldVersion + 1; v <= SCHEMA_VERSION; v++) {
        if (MIGRATIONS[v]) MIGRATIONS[v](db, tx);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // If another tab opens a newer version, close so it can upgrade.
      db.onversionchange = () => { db.close(); toast("App updated in another tab. Reloading…"); setTimeout(() => location.reload(), 1200); };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => toast("Close other WolfFit tabs to finish updating.");
  });
  return dbPromise;
}

/** Wrap an IDBRequest in a Promise. */
function reqP(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
/** Resolve when a transaction finishes (or reject if it fails = nothing saved). */
function txDone(tx) {
  return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error("Transaction aborted")); });
}

/* Small public helpers the later phases will use. */
const db = {
  async getAll(store)       { const d = await openDB(); return reqP(d.transaction(store).objectStore(store).getAll()); },
  async get(store, key)     { const d = await openDB(); return reqP(d.transaction(store).objectStore(store).get(key)); },
  async count(store)        { const d = await openDB(); return reqP(d.transaction(store).objectStore(store).count()); },
  async put(store, value)   { const d = await openDB(); const tx = d.transaction(store, "readwrite"); tx.objectStore(store).put(value); return txDone(tx); },
  async del(store, key)     { const d = await openDB(); const tx = d.transaction(store, "readwrite"); tx.objectStore(store).delete(key); return txDone(tx); },
  async getMeta(key, fallback = null) { const r = await db.get("meta", key); return r ? r.value : fallback; },
  async setMeta(key, value) { return db.put("meta", { key, value }); }
};

/** Unique id for new records (works offline). */
function newId() {
  return (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** Read every store into one plain object: { meta: [...], exercises: [...], ... } */
async function dumpAll() {
  const d = await openDB();
  const tx = d.transaction(STORE_NAMES);
  const out = {};
  await Promise.all(STORE_NAMES.map(async (n) => { out[n] = await reqP(tx.objectStore(n).getAll()); }));
  return out;
}

/** Count records in every store: { meta: 3, exercises: 0, ... } */
async function countAll() {
  const out = {};
  for (const n of STORE_NAMES) out[n] = await db.count(n);
  return out;
}

/* ---------------------------------------------------------------------
   3. UI HELPERS
   --------------------------------------------------------------------- */
const $ = (sel) => document.querySelector(sel);

/** HTML-escape text before putting it into innerHTML (protects against odd file content). */
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let toastTimer;
/** Show a short message at the bottom of the screen. */
function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

/** In-app confirm dialog. Resolves true if the user tapped the OK button.
 *  Usage: if (await confirmDialog({ title, text, okText })) { … } */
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

/** Save a Blob to the phone's Downloads folder. */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Local date as YYYY-MM-DD (used in file names). */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtDate(iso) {
  if (!iso) return "never";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Render rows of [label, value, cssClass] into a .kv grid. */
function renderKV(el, rows) {
  el.innerHTML = rows.map(([k, v, cls]) => `<span class="k">${esc(k)}</span><span class="v ${cls || ""}">${esc(v)}</span>`).join("");
}

/* ---------------------------------------------------------------------
   4. NAVIGATION — the URL hash decides which view is visible
   --------------------------------------------------------------------- */
const VIEWS = ["home", "workout", "habits", "history", "settings"];

function showView() {
  const name = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home";
  for (const v of VIEWS) $("#view-" + v).hidden = v !== name;
  document.querySelectorAll(".bottomnav a").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
  $("#view-title").textContent = $("#view-" + name).dataset.title;
  window.scrollTo(0, 0);
  if (name === "settings") refreshSettings();
  if (name === "home") refreshHome();
}

/* ---------------------------------------------------------------------
   5. STORAGE PERSISTENCE
   --------------------------------------------------------------------- */
let persistState = "unknown";   // "granted" | "denied" | "unsupported"

/** Ask the browser to keep our data even when storage runs low. */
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
   6. EXPORT + BACKUP REMINDER
   --------------------------------------------------------------------- */

/** Build the backup object. Format is documented in SETUP-GUIDE.md. */
async function buildBackup() {
  const exportedAt = new Date().toISOString();
  const data = await dumpAll();
  // Stamp the export time inside the file too, so a restored phone
  // knows when its last backup was (and doesn't nag straight away).
  data.meta = data.meta.filter((m) => m.key !== "lastExportAt").concat({ key: "lastExportAt", value: exportedAt });
  return { app: "wolffit", schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, exportedAt, data };
}

function backupBlob(backup) {
  return new Blob([JSON.stringify(backup, null, 1)], { type: "application/json" });
}
const backupName = () => `wolffit-backup-${today()}.json`;

async function markExported() {
  await db.setMeta("lastExportAt", new Date().toISOString());
  refreshBanners();
  if (!$("#view-settings").hidden) refreshSettings();
}

/** Export everything to a dated JSON file in Downloads. */
async function exportJSON() {
  try {
    downloadBlob(backupBlob(await buildBackup()), backupName());
    await markExported();
    toast("Backup saved to Downloads");
  } catch (err) {
    console.error(err); toast("Export failed: " + err.message, 5000);
  }
}

/** Share the backup file (Google Drive, Gmail, Telegram…) if the browser supports it. */
async function shareBackup() {
  try {
    const file = new File([backupBlob(await buildBackup())], backupName(), { type: "application/json" });
    await navigator.share({ files: [file], title: "WolfFit backup" });
    await markExported();
    toast("Backup shared");
  } catch (err) {
    if (err.name !== "AbortError") { console.error(err); toast("Share failed — use Export instead", 4000); }
  }
}

/** Quote a value for CSV. */
function csvCell(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");

/** CSV export: one row per logged set + one row per body-metric entry.
 *  Session shape (filled in Phase 2):
 *  { id, date, dayName, exercises: [{ name, sets: [{ weight, reps, rpe }] }] } */
async function exportCSV() {
  const [sessions, metrics] = await Promise.all([db.getAll("sessions"), db.getAll("bodyMetrics")]);
  if (!sessions.length && !metrics.length) { toast("Nothing to export yet — log a workout or weigh-in first"); return; }
  if (sessions.length) {
    const rows = [["date", "day", "exercise", "set", "weight_kg", "reps", "rpe"]];
    for (const s of sessions.sort((a, b) => (a.date > b.date ? 1 : -1)))
      for (const ex of s.exercises || [])
        (ex.sets || []).forEach((set, i) => rows.push([s.date, s.dayName, ex.name, i + 1, set.weight, set.reps, set.rpe]));
    downloadBlob(new Blob([toCSV(rows)], { type: "text/csv" }), `wolffit-workouts-${today()}.csv`);
  }
  if (metrics.length) {
    const rows = [["date", "weight_kg", "waist_cm"]];
    metrics.sort((a, b) => (a.date > b.date ? 1 : -1)).forEach((m) => rows.push([m.date, m.weightKg, m.waistCm]));
    downloadBlob(new Blob([toCSV(rows)], { type: "text/csv" }), `wolffit-body-${today()}.csv`);
  }
  toast("CSV saved to Downloads");
}

/** Show a banner if there's been no export in BACKUP_REMINDER_DAYS days
 *  (counted from install day if you've never exported). */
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
  btn.className = "btn btn-primary"; btn.textContent = "Export";
  btn.onclick = exportJSON;
  b.appendChild(btn);
  box.appendChild(b);
}

/* ---------------------------------------------------------------------
   7. IMPORT — validate, preview, then replace
   --------------------------------------------------------------------- */

/** Check a parsed backup file. Returns { ok, errors[], warnings[], backup } */
function validateBackup(obj) {
  const errors = [], warnings = [];
  if (!obj || typeof obj !== "object") return { ok: false, errors: ["File is not a JSON object."], warnings };
  if (obj.app !== "wolffit") errors.push("This isn't a WolfFit backup (missing app: \"wolffit\").");
  const v = obj.schemaVersion;
  if (!Number.isInteger(v) || v < 1) errors.push("Missing or invalid schemaVersion.");
  else if (v > SCHEMA_VERSION) errors.push(`Backup is from a newer app (schema ${v}); this app is schema ${SCHEMA_VERSION}. Update the app first.`);
  if (!obj.data || typeof obj.data !== "object") errors.push("Missing data section.");
  if (errors.length) return { ok: false, errors, warnings };

  // Upgrade old backup files step by step.
  let data = obj.data;
  for (let s = v + 1; s <= SCHEMA_VERSION; s++) if (EXPORT_MIGRATIONS[s]) data = EXPORT_MIGRATIONS[s](data);

  for (const name of Object.keys(data)) if (!STORES[name]) warnings.push(`Unknown section "${name}" will be ignored.`);
  for (const name of STORE_NAMES) {
    const recs = data[name];
    if (recs === undefined) { warnings.push(`No "${name}" section — it will be empty.`); continue; }
    if (!Array.isArray(recs)) { errors.push(`"${name}" should be a list.`); continue; }
    const key = STORES[name].keyPath;
    const bad = recs.findIndex((r) => !r || typeof r !== "object" || r[key] === undefined || r[key] === null);
    if (bad !== -1) errors.push(`"${name}" item #${bad + 1} has no "${key}".`);
  }
  return { ok: errors.length === 0, errors, warnings, backup: { ...obj, data } };
}

/** Wipe every store and write the backup's records — all in ONE transaction,
 *  so if anything fails nothing is changed. */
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
    const ok = await confirmDialog({
      title: "Replace all data?",
      text: "Everything currently on this phone will be replaced by the backup file. This can't be undone (unless you keep the safety backup).",
      okText: "Replace"
    });
    if (!ok) return;
    try {
      if ($("#imp-safety").checked) downloadBlob(backupBlob(await buildBackup()), `wolffit-before-import-${today()}.json`);
      await replaceAllData(incoming);
      box.innerHTML = "";
      toast("Backup restored ✓");
      refreshSettings(); refreshBanners();
    } catch (err) {
      console.error(err); toast("Import failed, nothing changed: " + err.message, 6000);
    }
  };
}

/* ---------------------------------------------------------------------
   8. DELETE ALL DATA
   --------------------------------------------------------------------- */
async function wipeAll() {
  const ok = await confirmDialog({
    title: "Delete ALL data?",
    text: "Every workout, habit and measurement on this phone will be erased. Export a backup first if you might want it back.",
    okText: "Delete everything"
  });
  if (!ok) return;
  // Keep the app usable afterwards: fresh install date + default equipment.
  await replaceAllData({
    meta: [
      { key: "installedAt", value: new Date().toISOString() },
      { key: "equipment", value: DEFAULT_EQUIPMENT }
    ]
  });
  toast("All data deleted");
  refreshSettings(); refreshBanners();
}

/* ---------------------------------------------------------------------
   9. SERVICE WORKER + UPDATE BAR
   --------------------------------------------------------------------- */
async function registerSW() {
  if (!("serviceWorker" in navigator)) { toast("This browser can't run offline (no service worker).", 5000); return; }
  try {
    const reg = await navigator.serviceWorker.register("sw.js");
    // A new version may already be waiting (downloaded on a previous visit).
    if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const nw = reg.installing;
      nw.addEventListener("statechange", () => {
        // "installed" + an existing controller = an update, not the first install.
        if (nw.state === "installed" && navigator.serviceWorker.controller) showUpdateBar(nw);
      });
    });
    // When the new version takes over, reload once to use the new files.
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloaded) return; reloaded = true; location.reload();
    });
    // Check for a new version whenever the app is opened/resumed online.
    document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); });
  } catch (err) {
    console.error("SW registration failed", err);
    toast("Offline mode failed to start: " + err.message, 6000);
  }
}

function showUpdateBar(worker) {
  if ($("#banners .banner.update")) return;
  const b = document.createElement("div");
  b.className = "banner info update";
  b.innerHTML = `<span>Update ready. Your data is kept.</span>`;
  const btn = document.createElement("button");
  btn.className = "btn btn-primary"; btn.textContent = "Update";
  btn.onclick = () => worker.postMessage("SKIP_WAITING");
  b.appendChild(btn);
  $("#banners").prepend(b);
}

/** Ask the running service worker which cache version it is. */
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
   10. SCREEN REFRESHERS + STARTUP
   --------------------------------------------------------------------- */
async function refreshHome() {
  renderKV($("#home-storage"), await storageRows());
}

async function refreshSettings() {
  renderKV($("#persist-status"), await storageRows());
  $("#btn-persist").hidden = persistState === "granted" || persistState === "unsupported";
  $("#last-export").textContent = "Last export: " + fmtDate(await db.getMeta("lastExportAt"));
  const counts = await countAll();
  renderKV($("#about"), [
    ["App version", APP_VERSION],
    ["Offline cache", await getSWVersion()],
    ["Data schema", "v" + SCHEMA_VERSION],
    ["Records stored", String(Object.entries(counts).filter(([n]) => n !== "meta").reduce((s, [, c]) => s + c, 0))]
  ]);
}

function updateOnlinePill() { $("#offline-pill").hidden = navigator.onLine; }

async function start() {
  // Wire up buttons
  $("#btn-export").onclick = exportJSON;
  $("#btn-csv").onclick = exportCSV;
  $("#btn-import").onclick = () => $("#file-import").click();
  $("#file-import").onchange = (e) => { const f = e.target.files[0]; if (f) handleImportFile(f); e.target.value = ""; };
  $("#btn-wipe").onclick = wipeAll;
  $("#btn-persist").onclick = async () => { await requestPersistence(); refreshSettings(); toast(persistState === "granted" ? "Persistent storage granted" : "Browser still says no — see guide"); };

  // Show "Share" only if this browser can share files.
  try {
    if (navigator.canShare && navigator.canShare({ files: [new File(["{}"], "t.json", { type: "application/json" })] })) {
      $("#btn-share").hidden = false;
      $("#btn-share").onclick = shareBackup;
    }
  } catch { /* not supported */ }

  window.addEventListener("online", updateOnlinePill);
  window.addEventListener("offline", updateOnlinePill);
  updateOnlinePill();

  try {
    await openDB();
  } catch (err) {
    console.error(err);
    document.body.insertAdjacentHTML("afterbegin", `<div class="banner">Database failed to open: ${esc(err.message)}. Check that Brave isn't in a Private tab.</div>`);
    return;
  }

  // Equipment summary on the Workout tab
  const eq = await db.getMeta("equipment", DEFAULT_EQUIPMENT);
  $("#equip-summary").textContent = `${eq.dumbbellSetTotalKg} kg adjustable set${eq.convertsToBarbell ? " (converts to barbell)" : ""}, ${eq.bench ? "bench" : "no bench"}.`;

  await requestPersistence();
  window.addEventListener("hashchange", showView);
  showView();
  refreshBanners();
  registerSW();
}

start();
