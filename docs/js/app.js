// App-level config + re-export of the FROZEN UI-facing inference API.
// Flip USE_MOCK to false once docs/js/inference_api.js (real workstream) lands —
// that is the ONLY edit needed; both modules export exactly:
//   loadBundle, scoreUrgency, scoreAppeal, recommendTiers

export const USE_MOCK = true; // <- single config flag

const impl = USE_MOCK
  ? await import("./mock_inference.js")
  : await import("./inference_api.js"); // owned by the ML workstream

export const loadBundle = impl.loadBundle;
export const scoreUrgency = impl.scoreUrgency;
export const scoreAppeal = impl.scoreAppeal;
export const recommendTiers = impl.recommendTiers;