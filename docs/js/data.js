// BrightPaws demo data + profile URL helpers. Pure logic; safe to import in Node.

export const FIXTURE_PETS = [
  {
    id: "luna",
    name: "Luna",
    species: "cat",
    age_years: 6,
    breed: "Domestic Shorthair",
    colors: ["brown", "white"],
    gender: "female",
    description: "Luna is a calm 6-year-old Domestic Shorthair...",
    photo: "img/luna.svg"
  },
  {
    id: "mochi",
    name: "Mochi",
    species: "dog",
    age_years: 1,
    breed: "Beagle Mix",
    colors: ["brown", "white", "black"],
    gender: "male",
    description:
      "Mochi is a playful 1-year-old Beagle mix who lights up every room. He loves squeaky toys, short naps, and meeting new people at the adoption fence. His foster family says he walks beautifully on leash and gets along with other dogs.",
    photo: "img/mochi.svg"
  },
  {
    id: "pepper",
    name: "Pepper",
    species: "cat",
    age_years: 11,
    breed: "Tabby",
    colors: ["gray"],
    gender: "female",
    description:
      "Pepper is a gentle 11-year-old Tabby looking for a quiet home. She enjoys window perches, brushed coats, and purring on laps. Senior-friendly adopters preferred; her adoption fee helps cover her yearly bloodwork.",
    photo: "img/pepper.svg"
  },
  {
    id: "nibbles",
    name: "Nibbles",
    species: "other",
    age_years: 2,
    breed: "Holland Lop Rabbit",
    colors: ["white", "gray"],
    gender: "male",
    description: "Nibbles is a curious 2-year-old Holland Lop rabbit.",
    photo: "img/nibbles.svg"
  }
];

export function findPet(id) {
  return FIXTURE_PETS.find((p) => p.id === id) || null;
}

// FNV-1a 32-bit string hash — deterministic, used for seeds and derived ids.
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ---- Profile <-> URL fragment helpers (base64url of UTF-8 JSON) ----

export function encodeProfileBase64Url(profile) {
  const bytes = new TextEncoder().encode(JSON.stringify(profile));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeProfileBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Read a pet profile from the current URL fragment (#p=<base64url>), or null.
export function readProfileFromLocation(loc) {
  const hash = (loc && loc.hash) || "";
  const m = hash.match(/[#&]p=([^&]+)/);
  if (!m) return null;
  try {
    return decodeProfileBase64Url(m[1]);
  } catch {
    return null;
  }
}

// Mirrors the severe adverse vector asserted in tools/check_site.mjs (single source of
// truth for the dashboard demo-corner chip): demographic columns only — no photo flags.
// Scored verbatim (roster passthrough) so the UI shows exactly what the checker verifies.
export const SEVERE_ADVERSE_FIXTURE = {
  Type: 2, Age: 168, Breed1: 266, Gender: 2, Health: 2, Vaccinated: 2,
  Dewormed: 3, Sterilized: 1, Fee: 200, Quantity: 1, PhotoAmt: 0, VideoAmt: 0,
};