// App-level config + re-export of the FROZEN UI-facing inference APIs.
// USE_MOCK=false since the P4-integration flip: scoring runs on the real bundle
// (models/*.json copied into docs/models/ by tools/build_site.mjs). The mock modules
// remain in-repo as reference implementations for tests; nothing here imports them
// except the legacy USE_MOCK=true path.
//
// v1 (frozen):  loadBundle, scoreUrgency, scoreAppeal, recommendTiers
// v2 (frozen):  scoreAppealWithBand(profile, overrides), patronMatch(bundle, persona),
//               triage(profile)          -> ALL from inference_api when USE_MOCK=false
// UI-side quiz mapping ALWAYS comes from photo_lab.js regardless of the flag
// (confirmed design: quizArchetype/QUIZ_QUESTIONS are app-layer constants, not model I/O).

export const USE_MOCK = false; // <- single config flag (flipped at P4-integration)

const impl = USE_MOCK
  ? await import("./mock_inference.js")
  : await import("./inference_api.js");

// v2 source: photo_lab mock when mocked, real API otherwise.
const lab = USE_MOCK ? await import("./photo_lab.js") : impl;

// Quiz UI layer is app-side and model-independent — always from photo_lab.js.
import { QUIZ_QUESTIONS, quizArchetype } from "./photo_lab.js";

// v1
export const loadBundle = impl.loadBundle;
export const scoreUrgency = impl.scoreUrgency;
export const scoreAppeal = impl.scoreAppeal;
export const recommendTiers = impl.recommendTiers;

// v2 — signatures match the frozen contract exactly:
export const scoreAppealWithBand = lab.scoreAppealWithBand;
export const patronMatch = lab.patronMatch;
export const triage = lab.triage;

// v3 (M3b, additive): churn risk + resurface ranking — exported by inference_api only.
// Under the legacy USE_MOCK=true path these stay undefined (mock_inference.js has no
// equivalents), so consumers MUST guard with typeof checks and degrade honestly.
export const scoreChurn = impl.scoreChurn;
export const rankResurface = impl.rankResurface;

// Quiz UI layer (app-side constants, model-independent) — always from photo_lab.js.
export { QUIZ_QUESTIONS, quizArchetype };

// Node checker seam: re-export configureInference so tests can point the real API at a
// copied bundle (docs/models/) without importing inference_api directly. No-op when the
// mock is active.
export const configureInference = impl.configureInference ?? null;

// Same-origin fetch of the REAL flat-v2 manifest (models/manifest.json in docs/) for
// provenance badges + humility panel. Returns null when unreachable (file://, offline):
// consumers must degrade gracefully — badges show "provenance?", never fake pedigrees.
export async function loadManifest() {
  try {
    if (typeof location !== "undefined" && /^https?:$/.test(location.protocol)) {
      const res = await fetch(new URL("models/manifest.json", document.baseURI));
      if (res.ok) return await res.json();
    }
  } catch {
    /* offline or file:// — null fallback */
  }
  return null;
}

// Node-side manifest loader for tools/check_site.mjs (guarded fs read of docs/models/).
export async function loadManifestFromDisk(dir) {
  const [{ readFile }, { fileURLToPath }] = await Promise.all([
    import("node:fs/promises"),
    import("node:url"),
  ]);
  const d = typeof dir === "string" && dir.startsWith("file:") ? fileURLToPath(new URL(dir)) : String(dir);
  return JSON.parse(await readFile(d.replace(/[\\/]*$/, "") + "/manifest.json", "utf8"));
}