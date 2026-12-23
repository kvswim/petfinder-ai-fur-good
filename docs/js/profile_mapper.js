// App-layer profile mapper: friendly demo-shape profile -> raw dataset-format columns.
//
// The real scorers in docs/js/inference_api.js consume RAW tabular fields keyed like
// the training CSV columns (Type, Age in MONTHS, Breed1 codes, ...). This module is the
// app layer's mapping job (per inference_api's documented contract): it converts
// {species, age_years, breed, colors[], gender, ...} into dataset-format codes using
// models/label_maps.json CONSUMED VERBATIM AT RUNTIME — no codes are hardcoded here.
//
// Semantics mirror src/ml/label_maps.py :: friendly_to_dataset_columns exactly:
//   - only fields the profile actually provides are emitted; everything else is omitted
//     and median-imputed at encode time by each model's frozen impute_values;
//   - color slots are explicit-0 filled (never omitted — omission would median-impute
//     a wrong nonzero code);
//   - unknown species -> declared other-species fallback code (+ honest OOD caveat note);
//   - unknown breed -> declared per-type modal Breed1 fallback (+ honest note);
//   - roster v2 entries already carry feature columns -> passthrough (never re-mapped).
//
// Deterministic + import-safe in Node (tools/check_site.mjs exercises friendlyToRaw and
// the guarded fs loader directly).

let cachedMaps = null;

// Load label_maps.json verbatim. Browser: same-origin fetch relative to the page.
// Node: guarded dynamic fs read of docs/models/label_maps.json (or an explicit basePath).
export async function loadLabelMaps(basePath) {
  if (cachedMaps && !basePath) return cachedMaps;
  let maps;
  const isNode = typeof process !== "undefined" && !!process.versions?.node;
  if (!isNode && typeof location !== "undefined" && /^https?:$/.test(location.protocol)) {
    const res = await fetch(new URL("models/label_maps.json", document.baseURI));
    if (!res.ok) throw new Error(`loadLabelMaps: HTTP ${res.status} for models/label_maps.json`);
    maps = await res.json();
  } else {
    // Node (or file:// fallback): read from disk next to this module (docs/models/).
    const [{ readFile }, { fileURLToPath }] = await Promise.all([
      import("node:fs/promises"),
      import("node:url"),
    ]);
    let dir;
    if (basePath) {
      dir = typeof basePath === "string" && basePath.startsWith("file:")
        ? fileURLToPath(new URL(basePath))
        : String(basePath);
    } else {
      dir = fileURLToPath(new URL("../models/", import.meta.url));
    }
    maps = JSON.parse(await readFile(dir.replace(/[\\/]*$/, "") + "/label_maps.json", "utf8"));
  }
  if (!maps || maps.format !== "label-maps-v1") {
    throw new Error("loadLabelMaps: unexpected label_maps format (expected label-maps-v1)");
  }
  cachedMaps = maps;
  return maps;
}

// Test seam: inject maps directly (e.g. loaded from disk by the checker).
export function setLabelMaps(maps) {
  if (!maps || maps.format !== "label-maps-v1") throw new Error("setLabelMaps: expected label-maps-v1");
  cachedMaps = maps;
}

function norm(s) {
  return String(s).toLowerCase().split(/\s+/).join(" ").trim();
}

// Roster v2 entries (or any profile that already carries dataset columns) skip mapping.
export function isRosterEntry(profile) {
  return !!profile && typeof profile === "object"
    && typeof profile.Type === "number" && typeof profile.Age === "number";
}

// Friendly -> raw dataset-format columns. Returns {raw, notes[]}; notes are honest
// artifact-declared disclosures (fallback fired / unmappable input) for UI surfacing.
// Pure: same inputs -> identical output; consumes maps verbatim, never hardcodes codes.
export function friendlyToRaw(profile, maps) {
  const raw = {};
  const notes = [];
  if (!profile || typeof profile !== "object") return { raw, notes };

  // --- Type (species): mirrors friendly_to_dataset_columns — "Type" passthrough wins;
  //     otherwise title-case species lookup, declared fallback when unmappable ---
  if (profile.Type !== undefined && profile.Type !== null) {
    raw.Type = Math.trunc(Number(profile.Type));
  } else if (profile.species !== undefined && profile.species !== null) {
    const sp = String(profile.species)
      .toLowerCase()
      .replace(/(^|[\s-])(\w)/g, (_, sep, ch) => sep + ch.toUpperCase()); // "Cat"/"Dog"/"Other"
    if (maps.type_map[sp] !== undefined) {
      raw.Type = Math.trunc(maps.type_map[sp]);
    } else {
      const policy = maps.other_species_policy;
      raw.Type = Math.trunc(policy.fallback_type_code);
      notes.push({ kind: "species_out_of_distribution", text: policy.limitation });
    }
  }

  // --- Age (months) ---
  if (profile.Age !== undefined && profile.Age !== null) {
    raw.Age = Math.trunc(Number(profile.Age));
  } else if (profile.age_years !== undefined && profile.age_years !== null) {
    raw.Age = Math.round(Number(profile.age_years) * 12);
  }

  // --- Breed codes (per-type exact-match tables + declared unknown fallbacks) ---
  const typeCode = raw.Type !== undefined ? raw.Type : maps.other_species_policy.fallback_type_code;
  for (const [srcKey, dstCol] of [["breed", "Breed1"], ["breed_secondary", "Breed2"]]) {
    const val = profile[srcKey];
    if (val === undefined || val === null || String(val).trim() === "") continue; // policy: omit
    const table = maps.breed_name_to_code.by_type[String(typeCode)] || {};
    const code = table[norm(val)];
    if (code !== undefined) {
      raw[dstCol] = Math.trunc(code);
    } else {
      raw[dstCol] = Math.trunc(maps.breed_name_to_code.unknown_fallback_by_type[String(typeCode)]);
      notes.push({
        kind: "breed_unknown_fallback",
        text: `Breed "${String(val).trim()}" is not in BreedLabels for this species; the declared unknown-breed fallback code ${raw[dstCol]} was used (modal Breed1 per Type in train.csv).`,
      });
    }
  }

  // --- Gender ---
  if (profile.gender !== undefined && profile.gender !== null) {
    const g = maps.gender_name_to_code[norm(profile.gender)];
    if (g !== undefined) raw.Gender = Math.trunc(g);
    // unmappable gender -> omitted per missing_field_policy (median-imputed downstream)
  }

  // --- Colors: explicit-0 filled slots, never omitted ---
  if (Array.isArray(profile.colors)) {
    for (let i = 0; i < 3; i++) {
      const name = i < profile.colors.length && profile.colors[i] != null ? norm(profile.colors[i]) : null;
      if (name && maps.color_name_to_code[name] !== undefined) {
        raw[`Color${i + 1}`] = Math.trunc(maps.color_name_to_code[name]);
      } else {
        raw[`Color${i + 1}`] = 0; // explicit "none" — omission would median-impute wrongly
        if (name) {
          notes.push({ kind: "color_unmapped", text: `Color "${String(profile.colors[i])}" has no code in ColorLabels; encoded as none (0).` });
        }
      }
    }
  }

  // --- State ---
  if (profile.state !== undefined && profile.state !== null) {
    const st = String(profile.state);
    raw.State = /^\d+$/.test(st) ? Math.trunc(Number(st)) : Math.trunc(maps.state_name_to_code[norm(st)] ?? maps.state_fallback.code);
  }

  // --- Numeric passthroughs ---
  for (const [srcKey, dstCol] of [["fee", "Fee"], ["quantity", "Quantity"], ["photo_amt", "PhotoAmt"], ["video_amt", "VideoAmt"], ["maturity_size", "MaturitySize"], ["fur_length", "FurLength"], ["vaccinated", "Vaccinated"], ["dewormed", "Dewormed"], ["sterilized", "Sterilized"], ["health", "Health"]]) {
    if (profile[srcKey] !== undefined && profile[srcKey] !== null) {
      raw[dstCol] = dstCol === "PhotoAmt" ? Number(profile[srcKey]) : Math.trunc(Number(profile[srcKey]));
    }
  }

  return { raw, notes };
}

// Unified entry point: roster entries (feature columns embedded) skip mapping and are
// returned verbatim; friendly profiles go through the artifact-driven mapper.
export function toModelProfile(profile, maps) {
  if (!maps) throw new Error("toModelProfile: label maps not loaded (await loadLabelMaps first)");
  if (isRosterEntry(profile)) return { raw: profile, notes: [] };
  return friendlyToRaw(profile, maps);
}