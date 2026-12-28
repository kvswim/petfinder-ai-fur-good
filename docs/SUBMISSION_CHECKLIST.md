# Submission checklist: everything that needs Kyle

Single consolidated list of operator actions for the Kaggle entry "PetFinder.my - AI Fur Good".
Everything else is handled by the agents. Generated 2026-12-23 from diary.md reminders,
tools/audit_submission.py conventions, docs/writeup_final.md token state, video/script.md plus
docs/SCREENSHOT_CAPTURE_FOR_OPERATOR.md, README.md, and the live competition Overview and Rules
pages (all fetched and verified 2026-12-23). Deadlines are 11:59 PM UTC per the Overview timeline.

## 1. NOW: GitHub deploy (blocked on your PAT)

1. Create a GitHub personal access token for account `kvswim`. Either option works:
   - classic token with `repo` scope, or
   - fine-grained token scoped to account `kvswim` with Contents read/write and Pages write.
   Expected outcome: you have one token string (starts `ghp_` for classic, `github_pat_` for fine-grained).

2. Paste the token in a chat reply to the agent. The agent records only a pointer in gitignored
   diary.md; the token value is used in memory and is never written into any file, git remote, or commit.
   Expected outcome: a new timestamped diary entry says the token was received (no secret value in it).

3. Then wait. Once the token lands, the agent automatically does all of this without further input:
   creates public repo `kvswim/petfinder-ai-fur-good` (README already carries the MIT code / CC BY 4.0
   documentation line matching winner license rule B(5)(a)); pushes the committed work; enables GitHub
   Pages from the `/docs` folder on branch `main`; verifies https://kvswim.github.io/petfinder-ai-fur-good/
   answers HTTP 200; regenerates `{DEMO_URL}` into docs/writeup_final.md via tools/make_writeup.py;
   re-cuts video end-card scene s11 against the live URL and builds the MP4.
   Expected outcome: diary entry "deploy complete", live URL returns 200, and docs/writeup_final.md no
   longer contains `{DEMO_URL}`.

4. Fallback if no token by Jan 10 (diary contingency): the agent re-requests. Your alternative is to
   create the empty public repo `kvswim/petfinder-ai-fur-good` yourself, and still provide a push token
   as in step 2 so the agent can push and enable Pages.
   Expected outcome: an empty public repo exists under kvswim and the agent finishes steps of item 3.

**Manual fallback if no PAT by Jan 10** — fully operator-driven alternative; no token is handed to anyone:
1. Create an empty PUBLIC repo `kvswim/petfinder-ai-fur-good` on github.com — do NOT initialize with a
   README or license (the local history already carries them).
2. From the project root run `git remote add origin https://github.com/kvswim/petfinder-ai-fur-good.git`
   then `git push -u origin main` (GitHub prompts for credentials; an agent-assisted session can drive it if Kyle is present).
3. Repo Settings → Pages → Source: "Deploy from a branch", Branch: `main`, folder `/docs` → Save.
   `.nojekyll` is already committed, so this step needs no extra repo file.
4. Wait ~1–2 minutes, open https://kvswim.github.io/petfinder-ai-fur-good/ and confirm it loads.
5. Tell the agent session the URL is live: it runs `node tools/check_site.mjs --url https://kvswim.github.io/petfinder-ai-fur-good/`,
   fills `{DEMO_URL}` into docs/writeup_final.md via the scripted replace, and commits.

Note for the deploy executor (no action needed unless something fails): `docs/.nojekyll` is committed
(P4-deploy), so GitHub serves `/docs` assets without Jekyll processing; the agent's dry-run gate verifies it.

**RECOMMENDED (not blocking): ask the host whether repo co-location counts as "offered for download".**
Post this exact text in the competition discussions (the agent never posts; you post, or approve an edit first):

> Follow-up to the pinned FAQ (thread 772118) and your Dec-24 ruling (thread 772183): our demo site is a
> fully static GitHub Pages deployment whose source — including the 12 curated starter photos displayed
> with a per-card PetFinder.my credit line, plus real starter-listing rows shown as attributed in-browser
> demo listings — is committed to the competition-mandated public repository (kvswim/petfinder-ai-fur-good)
> under docs/. We never offer the raw CSVs or any data archive for download, and the site has no
> download/export/share-as-file feature for any PetFinder photo or profile (the only share action copies a
> campaign URL as text). Does keeping these credited display files in the public source repo count as
> "made available for public downloads" under the FAQ, or is repo co-location acceptable given they are
> displayed with credit per 772118? If you prefer stricter separation we will gladly swap the gallery
> assets to public-domain/synthetic photos in the public version — happy to do that on request. Thanks!

Decision-tree note: a RESTRICTIVE answer inside the February window -> execute the pre-scoped swap fallback
(scout Option-2 scoping, recorded in the agent://concept-scout transcript): replace gallery assets with
public-domain/synthetic images, decouple the real_listings display from starter rows, recapture affected
video frames — days of work, not weeks. A permissive answer (or none by mid-February) -> the current build
stands; the per-card credit lines already satisfy 772118's baseline permission.

## 2. FEB 18: Kaggle actions (every click here is yours)

5. Make the notebook public. Open https://www.kaggle.com/code/kvswim/petfinder-fur-good-entry and first
   check diary.md for the agent's re-push note: the plan is an agent re-push with privacy set to false
   around Feb 18, which consumes Kaggle run 3 of the budgeted 6 (quota was 2/6 used at last diary entry).
   If that re-push has not happened, click Share and set the kernel to Public yourself. Do not rely on
   the Overview's "private notebooks attached to your writeup become public after the deadline" behavior:
   eligibility item 2 wants a public notebook that runs end to end at submission time.
   Expected outcome: the kernel page shows the Public badge and the agent's re-push note (or your Share
   click) is logged in diary.md.

6. Submit the DRAFT writeup. On the competition Writeups tab, start a new writeup and paste the contents
   of docs/writeup_final.md only AFTER the agent has filled `{DEMO_URL}` and `{VIDEO_URL}` (check diary
   for the fill confirmation; never paste while those tokens are still visible). Before pasting, confirm
   with the agent that the two remaining design-null tokens (`{ASSUMPTION:cdn_per_gb}`,
   `{ASSUMPTION:cover_image_path}`) are either replaced with final prose or consciously kept, and that a
   cover image asset exists (Media Gallery requires one; the asset decision is still open). Attach the
   notebook `kvswim/petfinder-fur-good-entry` under Project Files per the eligibility rules, paste the
   live demo URL, and add the cover image plus product screenshots to the Media Gallery. Save as an
   unsubmitted draft.
   Expected outcome: the draft is visible to your team only and stays editable until Feb 28; unsubmitted
   drafts are not judged (Overview submission requirements).

7. Upload the video. The file EXISTS: `video/brightpaws_walkthrough.mp4` — 180.0 s of content (exactly
   4320 frames @ 24 fps) with real audio, built from the captured screenshot frames plus generated
   artifact-sourced cost/end cards; the end card carries NO unresolved URLs by design. The YouTube
   upload therefore no longer waits on the deploy — it waits only on your review. Upload it to YouTube.
   The publish setting must allow judges to view it without an account: Public is the safe choice;
   Unlisted also works because the link goes into the writeup, but verify it in a logged-out browser
   first. Copy the watch URL and give it to the agent to fill `{VIDEO_URL}` and re-edit the draft before
   final submission.
   Expected outcome: the video plays while logged out, runtime is within 3 minutes (the content totals
   exactly 3:00), and the URL is recorded in diary.md.
   Operator caveat (honest container note): some platforms display "3:00" while players/containers
   parse the duration as 180.020 s — AAC encoder tail padding that cannot be trimmed losslessly. The
   picture content is exactly 4320 frames @ 24 fps; the extra ~20 ms is expected and harmless.

   Caption sub-step: also upload the caption track video/brightpaws_walkthrough.srt via YouTube
   Studio → Subtitles (single end-to-end file, absolute timestamps, auto-merged by tools/make_video.py);
   verify captions display while logged out.

Dependency note (updated 2026-12): step 7 no longer depends on steps 1–4 — the MP4 already exists with
URL-free artifact-sourced end cards, so the upload waits only on Kyle's review. An optional post-deploy
refresh remains available via item 1 step 3 (re-cut of the s11 end card against the live URL) if desired
before final submission; uploading this current MP4 and filling `{VIDEO_URL}` is acceptable as-is. If
the PAT slips, deploy-dependent items slide into the Feb 20/22/24/26 reminder window already in diary.md.
Step 6 can proceed without the video only if you re-edit before final submission (step 11).

## 3. FEB 24: FINAL submission (mirror of the eligibility rules, with buffer)

Target date Feb 24; hard deadline Feb 28, 11:59 PM UTC. Site freeze happens the same day and the agent
tags `submission-freeze`.

8. Writeup length: confirm the body is at most 1,500 words. The agent's audit enforces this (current
   measured draft is about 1,334 words).
   Expected outcome: audit line "(a) writeup word count" prints PASS.

9. Confirm all four required attachments from the Overview "Required Attachments" list:
   1. Media Gallery: cover image, product screenshots, and a YouTube walkthrough of 3 minutes or less.
   2. Public Kaggle Notebook attached under Project Files that runs end to end (eligibility item 2).
   3. Public project link: the live system online through judging, plus the public GitHub repo since the
      code lives outside the notebook. Gated access is allowed only to protect paid API usage; ours has
      none, so the demo stays fully public.
   4. Writeup content: who pays, how money reaches PetFinder.my/shelters/rescuers, which hooks are
      simulated (Stripe test-mode checkout, synthetic donor logs, fictional sponsor brands), how the
      models were validated, and estimated monthly hosting plus inference cost per 1,000 active users
      versus expected funds raised. The generated cost table carries the host-requested thread-768559
      comparison (third-party API versus own static hosting) with the break-even formula.
   Expected outcome: every item opens correctly in a logged-out browser and each rubric-required element
   is findable by a judge without extra searching.

10. Fresh-input check (eligibility item 1): judges must be able to test the system on new inputs. Walk
    the fresh-listing scoring path yourself once, following docs/TESTING.md.
    Expected outcome: a brand-new pet profile scores live in the browser with provenance badges visible.

11. Click Submit on the writeup before Feb 28, 23:59 UTC, targeting Feb 24. Per the Overview you may
    keep editing and resubmitting until the deadline, so stay alert for fix-ups after this step.
    Expected outcome: the Writeups tab shows the submission as submitted, with edits still possible
    until Feb 28.

12. Final audit, then log it. From the repo root run:
    `.venv/Scripts/python.exe tools/audit_submission.py`
    The full run needs the kaggle CLI authenticated on that machine; if it is not, check (e) degrades to
    WARN instead of verifying privacy. Add `--skip-notebook` only for an offline dry run. Paste the
    closing "== Summary: ... ==" line and any FAIL lines into a new timestamped diary.md entry (the
    diary is append-only).
    Expected outcome: exit code 0 and zero FAIL lines. Acceptable remaining WARNs are only the by-design
    ones (the two design-null tokens, hygiene lines until uncommitted paths get committed) plus a notebook
    WARN if the CLI was unauthenticated.

## 4. THROUGH APRIL: keep the demo alive and answer judges

13. Weekly uptime check every Monday: run
    `curl -I https://kvswim.github.io/petfinder-ai-fur-good/`
    and append the status line to diary.md. Winners announcement is anticipated April 30, 2027, and the
    live link must stay online through judging the whole time.
    Expected outcome: an HTTP 200 logged every Monday until announcements.

14. Judge contact and prize mechanics, stated accurately per the sources fetched 2026-12-23:
    - Rules C(8)(b): if you are nominated as a potential winner, respond to Kaggle's notification within
      one week of the first attempt or you forfeit the prize. Watch email around and after April 30.
    - Judge-contact path if credentials were ever needed (not our case; the demo is fully public static):
      the Overview "Demo Access & Credentials" section allows putting login details in a SEPARATE private
      Kaggle Notebook shared as collaborator with exactly two named accounts, Mongrel Jedi (andykoh) and
      Martyna Plomecka (martynaplomecka). Never attach that private notebook to the writeup; link to it
      from the writeup instead.
    - Do not share code privately with anyone outside the team (rules C(5)(d) and C(6)(a)); the two-judge
      mechanism above is the competition website's explicit permitted exception.
    Expected outcome: any Kaggle notification gets a reply within 7 days, logged in diary.md.

15. Site freeze commitment: after Feb 24 there are no feature changes, only broken-link fixes. February
    slack ideas recorded in diary (for example an urgency-counterfactual mode in the Photo Lab) must not
    be started after the freeze even if time seems available.
    Expected outcome: the repo diff between the `submission-freeze` tag and April contains link or asset
    fixes only, if anything at all.

## 5. Escalation table: what breaks and who acts

| What breaks | Who acts | What happens |
|---|---|---|
| GitHub deploy fails with the PAT | Agent first | Agent retries once; on second failure it asks you for the step-4 fallback (you create the empty public repo, you still supply a push token). |
| Pages build stuck or live URL 404s | Agent | Agent checks that Pages source is `/docs` on branch `main`, checks `.nojekyll` presence (absent today; agent adds an empty file if needed), and re-pushes. You act only if you changed repo or Pages settings by hand. |
| Kaggle kernel still Private near the deadline | Kyle, immediately | Click Share, set Public (step 5). Do not wait for the automatic post-deadline public flip; eligibility wants it public at submission. |
| Final audit prints any FAIL | Agent, then Kyle only if needed | Agent fixes the root cause and re-runs before you submit (step 12). You act only when the fix needs a Kaggle click or a fresh token. |
| YouTube link not viewable logged out | Kyle | Re-publish as Public (step 7), verify logged out, hand the new URL to the agent for `{VIDEO_URL}` regeneration and writeup re-edit before Feb 28. |
| Live demo down during judging | Agent, escalating to Kyle | Agent investigates Pages status first; logs every outage in diary.md (steps 13 to 14). You act only if account settings or billing are involved. |

Status of this document: created 2026-12-23 while all pre-February automation is complete except
deploy-gated items (diary.md). Update the checkbox facts here rather than rewriting history elsewhere;
diary.md stays append-only.
