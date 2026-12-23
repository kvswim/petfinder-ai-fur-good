# BrightPaws demo — manual judge click-through checklist

Serve `docs/` over HTTP (modules require it; see note at the end):

```bash
node tools/check_site.mjs          # serves repo root on http://127.0.0.1:8123
# open http://127.0.0.1:8123/docs/index.html
```

Or run any static server rooted at `docs/`. Automated equivalents live in
`tools/check_site.mjs` (`--logic-only` for the fixture test, `--url <base>` for a deployment).

## Click-through (judge persona)

1. **Landing** — Open `index.html`. See the one-paragraph pitch, a "hackathon demo / simulated
   payments" notice, and working links to the dashboard and the Luna demo campaign.
2. **Create Luna via form** — On `dashboard.html`, click **Load demo pet (Luna)** (or type the
   fixture by hand). Click **Run AI analysis**.
   *Expected:* urgency score between 0 and 1 with plain-language reason codes; appeal score
     0–100 with **exactly 3** improvement tips; a 3-row tier table (label, amount, P(donate),
     predicted funds range) with exactly one "recommended" badge.
3. **Determinism spot-check** — Click **Run AI analysis** again with the same profile.
   *Expected:* identical numbers every time (inference is deterministic — same profile in, same scores out; no randomness anywhere).
4. **Publish campaign** — Click **Publish campaign**.
   *Expected:* browser navigates to `campaign.html#p=<base64url JSON>` and renders Luna's story
   card, "Photo health" appeal section with 3 tips, progress bar, share button, and tier buttons
   ranked by P(donate).
5. **Simulated pledge** — Click a tier button, e.g. RM25 Starter (tiers are RM25 / RM50 / RM100). The modal shows the banner
   **"Simulated checkout - Stripe test-mode demo, no real payment is processed"**. Try an empty
   card number first (expect a client-side validation message), then `4242 4242 4242 4242`,
   expiry `12/28`, CVC `123`, and click **Pay**.
   *Expected:* modal closes, progress bar animates up by the pledge amount, a donor id and
   day-streak line appear. No network request is made anywhere (check devtools Network tab).
6. **Revisit for streak** — Reload the campaign URL (or open it in the same browser after
   another session/day boundary is not required for the demo: the pledge persists in
   localStorage). Click another tier.
   *Expected:* progress includes all pledges from this browser; the donor line reports your
   giving streak. Clearing site data resets pledges (progress head start is hash-seeded, so it
   stays stable per profile id).
7. **Share** — Click **Share this campaign (copy link)** and paste.
   *Expected:* the full URL including `#p=` fragment; opening it in a fresh tab renders the same
   campaign with the same seeded progress baseline.
8. **Safety panel** — Back on `dashboard.html`, inspect the "Traffic safety panel (simulated)".
   *Expected:* ~30% of simulated events are bot-like and flagged with reasons (sub-human
   intervals, request bursts, impossible form-fill timings); flagged rows list each reason.
9. **Empty state** — Open bare `campaign.html` with no `#p=` fragment.
   *Expected:* friendly "No campaign loaded" card linking back to the dashboard and landing page.
10. **Demo corner triage branches** — On `dashboard.html`, use the **Demo corner** chips: click
    *Pixel*, then *Kuro*, then *Severe adverse vector*.
    *Expected:* Pixel stages his exact roster vector → triage card shows **visibility-only** with
    the RM0 cost note; Kuro → **photo-help** with a "Route me to the Photo Lab →" button that
    scrolls to the Photo Lab and focuses the first flag checkbox; severe → **fundraise** and
    **Publish disabled** (the fixture has no publishable roster identity). Each staged run shows
    an honesty note explaining passthrough scoring; editing any form field reverts to friendly
    mapping on the next analysis.
11. **Donor home** — After the step-5 pledge, the campaign reveals **View your donor home →**;
    click it (the nav has a Donor home link on every page too).
    *Expected:* your streak line + a receipts table (date, pet, RM amount) labeled simulated;
    below it the resurface panel ranks the top 10 seeded synthetic donors by churn risk —
    every suggested ask carries a "heuristic — not a model output" badge, with the sample's
    verbatim provenance and the churn model's weak-signal honesty line attached. If the sample
    or model fails to load, an honest "panel unavailable" notice appears instead of fake rows.
12. **Urgency board + honesty table** — On `dashboard.html`, inspect the **Urgency board** and
    the **Real / Simulated / Not claimed** section.
    *Expected:* one sortable table ranking all 28 profiles (16 roster + 12 starter listings) by
    m1_urgency, descending by default; clicking a column header re-sorts; the cohort-context line
    quotes `triage_policy.json` quantiles. The honesty section shows the writeup's table verbatim
    (cells stay in the source language — they are artifact text).

## Notes

- `index.html` renders from `file://` directly; `dashboard.html`/`campaign.html` use ES modules
  and therefore require an HTTP origin (GitHub Pages or any static server) — this is a browser
  security rule, not a site bug.
- All state lives in `localStorage` keys `brightpaws.pledges.v1` / `brightpaws.mydonor.v1`;
  nothing leaves the browser.