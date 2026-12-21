// Donor CRM stub backed by localStorage, with an in-memory fallback so the
// module stays import-safe in Node (tools/check_site.mjs) and on file:// pages.

const KEY = "brightpaws.pledges.v1";
const MY_DONOR_KEY = "brightpaws.mydonor.v1";

function storage() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* file:// or privacy mode */
  }
  return null;
}

const memory = new Map(); // fallback store

function readAll() {
  const s = storage();
  if (s) {
    try {
      return JSON.parse(s.getItem(KEY)) || [];
    } catch {
      return [];
    }
  }
  return memory.get(KEY) || [];
}

function writeAll(rows) {
  const s = storage();
  if (s) {
    try {
      s.setItem(KEY, JSON.stringify(rows));
      return;
    } catch {
      /* quota — fall through to memory */
    }
  }
  memory.set(KEY, rows);
}

// Record a pledge. Donor id is derived from the timestamp at pledge time only
// (Date.now here is acceptable per spec; everything downstream is deterministic
// given the stored inputs). Returns the pledge record.
export function recordPledge(petId, amount) {
  const ts = Date.now();
  const donorId = "donor-" + ts.toString(36);
  const row = { donorId, petId: String(petId), amount: Number(amount), ts };
  const rows = readAll();
  rows.push(row);
  writeAll(rows);
  rememberMyDonor(donorId);
  return row;
}

// All pledges (optionally for one pet).
export function listPledges(petId) {
  const rows = readAll();
  return petId ? rows.filter((r) => r.petId === String(petId)) : rows;
}

// Total pledged for a pet (localStorage only; no network).
export function totalForPet(petId) {
  return listPledges(petId).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
}

function rememberMyDonor(donorId) {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(MY_DONOR_KEY, donorId);
  } catch {
    /* ignore */
  }
}

// This browser's persistent donor id (created on first pledge).
export function myDonorId() {
  const s = storage();
  if (!s) return null;
  try {
    return s.getItem(MY_DONOR_KEY);
  } catch {
    return null;
  }
}

// Consecutive-day giving streak for a donor (UTC days, ending today or yesterday).
export function getStreak(donorId) {
  const rows = readAll().filter((r) => r.donorId === donorId);
  if (!rows.length) return 0;
  const days = new Set(rows.map((r) => Math.floor(r.ts / 86400000)));
  const today = Math.floor(Date.now() / 86400000);
  let cursor = days.has(today) ? today : days.has(today - 1) ? today - 1 : null;
  if (cursor === null) return 0; // streak broken
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor--;
  }
  return streak;
}

// Per-donor summary for the demo CRM panel.
export function listDonors() {
  const byId = new Map();
  for (const r of readAll()) {
    const d = byId.get(r.donorId) || { donorId: r.donorId, pledges: 0, total: 0, lastTs: 0 };
    d.pledges++;
    d.total += Number(r.amount) || 0;
    d.lastTs = Math.max(d.lastTs, r.ts || 0);
    byId.set(r.donorId, d);
  }
  return [...byId.values()].sort((a, b) => b.total - a.total);
}