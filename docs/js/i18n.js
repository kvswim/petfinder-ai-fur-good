// BrightPaws i18n — dictionary-backed string extraction (EN + Malaysian BM).
// Zero dependencies, no network. Import-safe in Node (tools/check_site.mjs):
// every DOM/localStorage access is guarded; the module never touches `document`
// at import time when there is no browser.
//
// machine-drafted, review before ship  <-- Malay (ms) values below are machine-drafted
// and must be human-reviewed before deploy (plan section 8 / Revision 2 honesty UX).

// ---- Dictionary ------------------------------------------------------------
// Key convention: <area>.<thing> e.g. "triage.visibility_only".
// EN values reproduce the pre-i18n UI copy verbatim so the English experience
// does not shift; ms uses common Malaysian loanword style (campaign, checkout,
// dashboard stay English where that is natural usage).

const en = {
  // common / nav
  "common.home": "Home",
  "common.dashboard": "Rescuer dashboard",
  "common.cancel": "Cancel",
  "common.recommended": "recommended",
  "common.language": "Language",
  "common.main_aria": "Main",
  "common.load_error": "Model bundle or label maps failed to load — scoring is unavailable. Serve the site over HTTP and re-run tools/build_site.mjs.",
  "common.photo_credit": "Demo listings and photos: PetFinder.my legacy adoption dataset via Kaggle; used under a limited attributed subset per competition rules",

  // species (display labels; form values stay cat/dog/other)
  "species.cat": "Cat",
  "species.dog": "Dog",
  "species.other": "Other",

  // index.html
  "home.nav_demo": "Luna demo campaign",
  "home.tagline": "BrightPaws — an AI fundraising copilot for animal shelters",
  "home.pitch":
    'BrightPaws helps shelters raise more for every animal: it scores each pet\u2019s <strong>urgency</strong>, grades listing photos and stories with concrete <strong>photo tips</strong>, recommends <strong>donation tiers</strong> donors are actually likely to pick, keeps a <strong>donor retention loop</strong> going with streaks and follow-ups, and runs <strong>bot filtering</strong> so your metrics stay honest. All inference runs in your browser — zero server cost, works offline.',
  "home.cta_dashboard": "Open the rescuer dashboard",
  "home.cta_demo": "See a demo campaign (Luna)",
  "home.notice":
    'This is a hackathon demo. All payments are <strong>simulated</strong> — no real payment is processed anywhere on this site.',
  "home.flow_h2": "How the demo flows",
  "home.step1_who": "Rescuer",
  "home.step1_a": " creates a pet profile (or loads the Luna demo pet) in the ",
  "home.link_dashboard": "dashboard",
  "home.step1_b": " and gets urgency, appeal, and tier recommendations.",
  "home.step2_who": "Publish",
  "home.step2_a": " turns the profile into a shareable campaign link.",
  "home.step3_who": "Donor",
  "home.step3_a": " opens the ",
  "home.link_campaign": "campaign page",
  "home.step3_b": ", picks a tier, and completes a clearly-labeled simulated checkout.",
  "home.footer":
    "BrightPaws · Kaggle hackathon demo · static site, no build step, no external calls · payments are simulated",

  // dashboard.html static copy
  "dash.notice":
    'Every score on this page is computed in your browser by the shipped models — sha256-pinned files whose dataset, validation scheme and error are cited in each provenance badge. Any checkout remains <strong>simulated</strong> — no real payment is processed.',
  "dash.form_title": "Create a pet profile",
  "dash.legend_basics": "Basics",
  "dash.label_name": "Name",
  "dash.label_species": "Species",
  "dash.label_breed": "Breed",
  "dash.label_age": "Age (years)",
  "dash.label_gender": "Gender",
  "dash.gender.female": "Female",
  "dash.gender.male": "Male",
  "dash.gender.unknown": "Unknown",
  "dash.loading": "Loading simulated traffic…",
  "dash.legend_colors": "Colors (pick all that apply)",
  "dash.color_black": "Black",
  "dash.color_white": "White",
  "dash.color_brown": "Brown",
  "dash.color_gray": "Gray",
  "dash.color_orange": "Orange",
  "dash.color_calico": "Calico",
  "dash.legend_desc": "Description",
  "dash.label_story": "Story (the more detail, the better the appeal score)",
  "dash.legend_photo": "Photo",
  "dash.aria_choose_photo": "Choose a photo",
  "dash.btn_analyze": "Run AI analysis",
  "dash.btn_demo": "Load demo pet (Luna)",
  "dash.publish": "Publish campaign",
  "dash.breed.shorthair": "Domestic Shorthair",
  "dash.breed.tabby": "Tabby",
  "dash.breed.siamese": "Siamese",
  "dash.breed.maine_coon": "Maine Coon",
  "dash.breed.beagle_mix": "Beagle Mix",
  "dash.breed.labrador": "Labrador Retriever",
  "dash.breed.shepherd": "German Shepherd",
  "dash.breed.lop_rabbit": "Holland Lop Rabbit",
  "dash.breed.mixed": "Mixed breed",
  "dash.footer": "BrightPaws rescuer dashboard · all inference in-browser · demo data only",
  "dash.alt_luna": "Luna placeholder photo",
  "dash.alt_mochi": "Mochi placeholder photo",
  "dash.alt_pepper": "Pepper placeholder photo",
  "dash.alt_nibbles": "Nibbles placeholder photo",

  // real starter listings gallery (docs/js/real_listings.js — attributed subset)
  "gallery.title": "Real starter listings",
  "gallery.desc": "Twelve real pets from the PetFinder.my adoption dataset, shown as a limited attributed subset under competition host rulings. Open any card to run its campaign through the same in-browser models.",
  "gallery.open_aria": "Open campaign page for {name}",
  "gallery.unnamed": "Unnamed listing",
  "gallery.breed_unknown": "Breed not in labels",
  "gallery.age_unknown": "Age unknown",
  "gallery.no_desc": "No description provided",

  // dashboard.js injected copy
  "dash.err_no_name": "Please enter at least a pet name before running the analysis.",
  "dash.urgency_title": "Urgency score",
  "dash.urgency_scale": "{pct}% of the way to “act now” (0–1 scale)",
  "dash.appeal_title": "Appeal score",
  "dash.out_of_100": "out of 100",
  "dash.tips_intro": "3 improvement tips:",
  "dash.map_notes_title": "Mapping notes (honest fallbacks):",
  "dash.tiers_title": "Recommended donation tiers",
  "dash.col_tier": "Tier",
  "dash.col_amount": "Amount",
  "dash.col_pdonate": "P(donate)",
  "dash.col_funds": "Predicted funds",

  // triage card + reason codes (photo_lab.triage)
  "triage.title": "Triage decision",
  "triage.rm0_note": "Cost RM0 — visibility boost only. No donor money is spent on this campaign.",
  "triage.int.fundraise": "fundraise",
  "triage.int.photo_help": "photo-help",
  "triage.int.visibility_only": "visibility-only",
  "triage.rc.high_urgency": "high urgency {u} >= {thr} threshold",
  "triage.rc.strong_listing": "strong listing (appeal {a} >= {thr})",
  "triage.rc.calm_urgency": "calm urgency ({u} < {thr})",
  "triage.rc.decline":
    "do not spend donor money here — this campaign already converts; a visibility boost costs RM0",
  "triage.rc.weak_listing": "weak listing (appeal {a} < {thr})",
  "triage.rc.fix_first": "fix photos and story first — asking for donor money now would waste attention",
  "triage.rc.moderate": "moderate urgency {u} with adequate listing (appeal {a})",
  "triage.rc.standard_ask": "standard ask is appropriate",

  // mock inference reason codes / tips (model-side copy, surfaced in UI)
  "urgency.reason.senior": "Senior pet (8+ years): longer average length of stay.",
  "urgency.reason.young": "Very young pet: high veterinary and feeding costs soon.",
  "urgency.reason.adult": "Adult pet past prime adoption age.",
  "urgency.reason.short_desc": "Very short listing description — lower donor engagement expected.",
  "urgency.reason.detailed": "Detailed story already helps adoption odds.",
  "urgency.reason.exotic": "Exotic/smaller pets get fewer inquiries at most shelters.",
  "urgency.reason.cats": "Cats typically wait longer than dogs in intake pools.",
  "appeal.tip.story": "Add 2-3 more sentences about personality and daily routine — stories raise engagement.",
  "appeal.tip.photo": "Upload a clear, well-lit photo; listings without photos get far fewer clicks.",
  "appeal.tip.colors": "List coat colors so donors can filter and match better.",
  "appeal.tip.senior": "Mention senior-care needs up front to attract experienced adopters.",
  "appeal.filler.weekly": "Post a mid-day photo update each week to refresh the campaign.",
  "appeal.filler.expense": "Name the specific expense the funds cover (e.g., 'Luna's dental surgery').",
  "appeal.filler.comments": "Reply to every comment within 24 hours — responsiveness correlates with pledges.",

  // photo lab
  "photo_lab.title": "Photo Lab — counterfactual appeal simulator",
  "photo_lab.legend": "Composition flags (toggle to scrub the prediction)",
  "photo_lab.hint_demo": "Showing Luna's demo profile — fill the form above to scrub your own pet.",
  "photo_lab.band": "band [{lo}, {hi}] · {n} flag(s) pinned",
  "photo_lab.arm_prefix": "appeal arm:",
  "photo.tip.subject_focus":
    "Recapture with the pet's eyes tack-sharp — subject focus is the heaviest positive signal in the flag table.",
  "photo.tip.eyes": "Get eye contact: photos where the animal looks into the lens rate markedly higher.",
  "photo.tip.face": "Show the full face unobstructed; partial-face shots underperform consistently.",
  "photo.tip.near": "Move the camera closer — near-frame shots put the pet, not the background, front and center.",
  "photo.tip.action": "Add one candid action moment (play, stride); static posed frames read flat.",
  "photo.tip.accessory": "Keep accessories minimal — a distracting collar or prop pulls attention off the face.",
  "photo.tip.group": "Feature a single subject; group shots split donor attention and score lower.",
  "photo.tip.collage": "Use single photos, not collages — multi-panel images read as filler and score worse.",
  "photo.tip.human": "Keep hands and people out of frame where possible; they distract from the pet.",
  "photo.tip.occlusion": "Remove obstructions (bars, blankets, shadows) covering the pet's body or face.",
  "photo.tip.info": "Strip overlaid text and watermarks — clean frames photograph better for appeal.",
  "photo.tip.blur": "Replace any blurry frame — motion blur is the single heaviest penalty in the flag table.",
  "photo.filler.weekly": "Add a mid-day photo update each week to refresh the campaign.",
  "photo.filler.expense": "Name the exact expense the funds cover (for example 'Luna's dental surgery').",
  "photo.filler.name": "Lead with the pet's name in the first sentence of the story.",

  // patron match + quiz
  "patron.title": "Patron Match — donor-persona matching",
  "patron.desc":
    "Take the 5-question giving-style quiz to see which pets suit your giving style, with suggested weekly sponsorship amounts. Synthetic-layer demo; provenance is labeled in the results.",
  "patron.start": "Start the quiz",
  "patron.quiz_title": "Giving-style quiz (5 questions)",
  "patron.quiz_note": "Deterministic persona mapping — your answers are not stored or sent anywhere.",
  "patron.submit": "See my matches",
  "patron.retake": "Retake the quiz",
  "patron.persona": "Persona:",
  "patron.weekly": "{n}/week",
  "patron.fit": "You lean {archetype}; {pet}: {phrase} (match {pct}%).",
  "patron.arch.social": "Social Sharer",
  "patron.arch.causal": "Cause Driver",
  "patron.arch.recurring": "Steady Patron",
  "patron.arch.oneoff": "Occasional Booster",
  "patron.phrase.social": "highly shareable, feel-good profile",
  "patron.phrase.causal": "transparent care-cost story with clear outcomes",
  "patron.phrase.recurring": "steady companion suited to weekly micro-sponsorship",
  "patron.phrase.oneoff": "charisma that converts impulse giving",
  "patron.q1": "How do you usually find causes to support?",
  "patron.q1c1": "Friends and social feeds share them with me",
  "patron.q1c2": "I research the cause and its impact myself",
  "patron.q1c3": "A few organizations I follow year after year",
  "patron.q2": "Your ideal giving rhythm is...",
  "patron.q2c1": "One-off gifts when something moves me",
  "patron.q2c2": "Small weekly amounts",
  "patron.q2c3": "Bigger occasional donations",
  "patron.q3": "What makes you pledge?",
  "patron.q3c1": "A heart-melting photo I want to share",
  "patron.q3c2": "A concrete expense with a clear outcome",
  "patron.q3c3": "Trust in an organization I already know",
  "patron.q4": "How do you feel about subscriptions?",
  "patron.q4c1": "Love them — set and forget",
  "patron.q4c2": "Fine for causes I care deeply about",
  "patron.q4c3": "I prefer manual control each time",
  "patron.q5": "After donating, you usually...",
  "patron.q5c1": "Share the campaign with friends",
  "patron.q5c2": "Watch the impact report closely",
  "patron.q5c3": "Come back next month anyway",

  // safety panel (bots.js) + dashboard safety card statics
  "safety.title": "Traffic safety panel (simulated)",
  "safety.flagged": "{n} of {m} events flagged",
  "safety.tail": " — bot-like traffic is filtered out before scoring, so demo metrics stay honest.",
  "safety.none": "No suspicious activity in this window.",
  "safety.th_time": "Time (UTC)",
  "safety.th_session": "Session",
  "safety.th_event": "Event",
  "safety.th_flags": "Flag reasons",
  "bots.flag.subhuman": "sub-human inter-event interval ({ms} ms)",
  "bots.flag.burst": "burst of requests from same session",
  "bots.flag.formfill": "form filled in {ms} ms (below {floor} ms human floor)",
  "safety.burst_btn": "Simulate bot burst",
  "safety.burst_hint": "Injects a deterministic burst of flagged traffic into the panel below.",

  // provenance badges + humility panel
  "prov.badge_missing": "provenance?",
  "prov.lbl_dataset": "dataset",
  "prov.lbl_rows": "rows",
  "prov.lbl_cv": "cv scheme",
  "prov.lbl_tier": "trust tier",
  "prov.humility_title": "Model humility — known blind spots",
  "prov.humility_empty": "No blind-spot statistics shipped with this manifest yet.",
  "prov.humility_note":
    "Reported honestly per plan section 5 trust-tier rules; worst-miss numbers come from training metrics JSON.",

  // checkout modal (simulated) — banner text is the required simulated-payment label
  "checkout.title": "Donate to {pet} — {tier} (RM{amount})",
  "checkout.aria": "Simulated checkout",
  "checkout.banner": "Simulated checkout - Stripe test-mode demo, no real payment is processed",
  "checkout.note":
    "Stripe test mode (plain text; no brand logos in this demo). Fields are validated locally and never sent anywhere.",
  "checkout.card": "Card number",
  "checkout.expiry": "Expiry (MM/YY)",
  "checkout.cvc": "CVC",
  "checkout.pay": "Pay RM{amount} (simulated)",
  "checkout.err_number": "Card number must be 16 digits (demo: try 4242 4242 4242 4242).",
  "checkout.err_expiry_format": "Expiry must be MM/YY.",
  "checkout.err_expiry_month": "Expiry month must be 01-12.",
  "checkout.err_cvc": "CVC must be 3-4 digits.",

  // campaign page (donor view)
  "camp.notice":
    'Hackathon demo: checkout is a <strong>simulated Stripe test-mode demo — no real payment is processed</strong>.',
  "camp.footer":
    "BrightPaws donor campaign · shareable via URL fragment · pledges stored locally in your browser only",
  "camp.empty_title": "No campaign loaded",
  "camp.empty_body":
    'This page shows a pet\u2019s fundraising campaign. Create one from the <a href="dashboard.html">rescuer dashboard</a>, or go back to the <a href="index.html">landing page</a>.',
  "camp.unnamed": "Unnamed pet",
  "camp.photo_alt": "Photo of {name}",
  "camp.age": "{n} yr",
  "camp.ph_title": "Photo health & listing quality",
  "camp.ph_sub": "appeal score, out of 100",
  "camp.ph_tips": "3 tips to improve this campaign:",
  "camp.progress_title": "Campaign progress",
  "camp.raised": "of RM{goal} goal · ",
  "camp.aria_raised": "Funds raised",
  "camp.note_local": "includes RM{n} pledged from this browser",
  "camp.note_seeded": "seeded from campaign hash; pledges from this browser add live",
  "camp.streak_one":
    "Thanks! You are donor {id} — giving streak: {n} day. Come back tomorrow to keep it alive.",
  "camp.streak_many":
    "Thanks! You are donor {id} — giving streak: {n} days. Come back tomorrow to keep it alive.",
  "camp.share": "Share this campaign (copy link)",
  "camp.copied": "Link copied to clipboard!",
  "camp.copy_failed": "Copy failed — share this URL: {url}",
  "camp.tiers_title": "Ways to help (ranked by predicted likelihood)",
  "camp.tier_meta": "~{p}% likely to pledge · funds RM{lo}–RM{hi}",

  // ---- P4-surfaces: demo corner, urgency board, honesty table, donor home ----
  "common.donor_home": "Donor home",
  "demo.title": "Demo corner — quick-load staged profiles",
  "demo.desc": "Chips load a pet's exact staged feature vector (roster passthrough) into the scoring pipeline — the same inputs the parity tests verify. Editing any form field switches back to friendly mapping.",
  "demo.note_roster": "Scores shown come from the staged archetype vector itself, not a re-encoding of the form fields; publishing encodes the roster display profile so the campaign page scores identically.",
  "demo.note_severe": "Checker fixture, demo-only — it has no publishable roster identity, so Publish stays disabled while it is staged.",
  "demo.severe_chip": "Severe adverse vector",
  "triage.route_to_lab": "Route me to the Photo Lab →",
  "board.title": "Urgency board — every listing ranked",
  "board.desc": "All {r} roster pets and {l} real starter listings scored by the shipped m1_urgency model (passthrough coded columns). Click a column header to sort.",
  "board.ctx_label": "Cohort context",
  "board.ctx": "models/triage_policy.json quantiles: calm < {calm}, fundraise ≥ {fund} — cohort cuts, not per-pet judgments.",
  "board.col_pet": "Pet",
  "board.col_source": "Source",
  "board.col_urgency": "Long-stay urgency",
  "board.src_roster": "roster pet",
  "board.src_listing": "starter listing",
  "honesty.section_title": "Real / Simulated / Not claimed",
  "honesty.note": "Verbatim replica of the writeup's Real / Simulated / Not Claimed table. Cells are artifact text shown as-is — not UI chrome — so they stay in the source language.",
  "donor.your_giving": "Your giving (this browser only)",
  "donor.no_pledges": "No pledges recorded in this browser yet — complete a simulated checkout on any campaign to start your streak.",
  "donor.receipts_title": "Pledge receipts",
  "donor.col_date": "Date",
  "donor.col_pet": "Pet",
  "donor.col_amount": "Amount",
  "donor.sim_chip": "simulated pledge — no real payment",
  "donor.resurface_title": "Past donors — resurface panel",
  "donor.resurface_desc": "Top {top} of {n} seeded synthetic donors, ranked by the shipped churn-risk model (weak signal — gentle nudges only). Suggested asks are a documented heuristic, never a model output.",
  "donor.col_donor": "Donor",
  "donor.col_risk": "Churn risk",
  "donor.col_ask": "Suggested ask",
  "donor.col_reason": "Reason (verbatim model string)",
  "donor.ask_heuristic": "heuristic — not a model output",
  "donor.provenance_prefix": "Sample provenance (verbatim):",
  "donor.honesty_prefix": "Attached model honesty note (verbatim, from the churn model's shipped validation block):",
  "donor.resurface_unavailable": "Resurface panel unavailable — demo donor sample or churn model failed to load. Nothing is fabricated here.",
  "camp.view_donor_home": "View your donor home →",
};

const ms = {
  // common / nav
  "common.home": "Utama",
  "common.dashboard": "Dashboard penyelamat",
  "common.cancel": "Batal",
  "common.recommended": "disyorkan",
  "common.language": "Bahasa",
  "common.main_aria": "Utama",
  "common.load_error": "Bundle model atau peta label gagal dimuatkan — pemarkahan tidak tersedia. Sediakan laman melalui HTTP dan jalankan semula tools/build_site.mjs.",
  "common.photo_credit": "Senarai dan foto demo: set data adoption warisan PetFinder.my melalui Kaggle; digunakan di bawah subset terhad berkredit mengikut peraturan pertandingan",

  // species
  "species.cat": "Kucing",
  "species.dog": "Anjing",
  "species.other": "Lain-lain",

  // index.html
  "home.nav_demo": "Campaign demo Luna",
  "home.tagline": "BrightPaws — pembantu AI pengumpul dana untuk rumah perlindungan haiwan",
  "home.pitch":
    'BrightPaws membantu shelter mengumpulkan lebih dana untuk setiap haiwan: ia markah <strong>urgency</strong> setiap haiwan, menilai foto dan cerita senarai dengan <strong>tip foto</strong> yang konkrit, syor <strong>tier sumbangan</strong> yang benar-benar mungkin dipilih penderma, kekalkan <strong>gelung retensi penderma</strong> dengan streak dan susulan, serta jalankan <strong>penapisan bot</strong> supaya metrik anda kekal jujur. Semua inferens berjalan dalam pelayar anda — kos pelayan sifar, berfungsi luar talian.',
  "home.cta_dashboard": "Buka dashboard penyelamat",
  "home.cta_demo": "Lihat campaign demo (Luna)",
  "home.notice":
    'Ini demo hackathon. Semua pembayaran adalah <strong>simulasi</strong> — tiada pembayaran sebenar diproses di mana-mana laman ini.',
  "home.flow_h2": "Bagaimana demo ini berfungsi",
  "home.step1_who": "Penyelamat",
  "home.step1_a": " mencipta profil haiwan (atau memuat haiwan demo Luna) dalam ",
  "home.link_dashboard": "dashboard",
  "home.step1_b": " dan mendapat syor urgency, appeal, dan tier.",
  "home.step2_who": "Terbitkan",
  "home.step2_a": " menukar profil menjadi pautan campaign yang boleh dikongsi.",
  "home.step3_who": "Penderma",
  "home.step3_a": " membuka ",
  "home.link_campaign": "laman campaign",
  "home.step3_b": ", memilih tier, dan melengkapkan checkout simulasi berlabel jelas.",
  "home.footer":
    "BrightPaws · demo hackathon Kaggle · laman statik, tanpa build step, tanpa panggilan luar · pembayaran disimulasikan",

  // dashboard.html static copy
  "dash.notice":
    'Setiap skor pada halaman ini dikira dalam pelayar anda oleh model yang dihantar — fail dipaku sha256 yang dataset, skema validasi dan ralatnya dipetik dalam setiap lencana provenans. Sebarang checkout kekal <strong>simulasi</strong> — tiada pembayaran sebenar diproses.',
  "dash.form_title": "Cipta profil haiwan",
  "dash.legend_basics": "Asas",
  "dash.label_name": "Nama",
  "dash.label_species": "Spesies",
  "dash.label_breed": "Baka",
  "dash.label_age": "Umur (tahun)",
  "dash.label_gender": "Jantina",
  "dash.gender.female": "Betina",
  "dash.gender.male": "Jantan",
  "dash.gender.unknown": "Tidak diketahui",
  "dash.loading": "Memuatkan trafik simulasi…",
  "dash.legend_colors": "Warna (pilih semua yang berkenaan)",
  "dash.color_black": "Hitam",
  "dash.color_white": "Putih",
  "dash.color_brown": "Coklat",
  "dash.color_gray": "Kelabu",
  "dash.color_orange": "Oren",
  "dash.color_calico": "Calico",
  "dash.legend_desc": "Penerangan",
  "dash.label_story": "Cerita (makin banyak perincian, makin baik skor appeal)",
  "dash.legend_photo": "Foto",
  "dash.aria_choose_photo": "Pilih foto",
  "dash.btn_analyze": "Jalankan analisis AI",
  "dash.btn_demo": "Muat haiwan demo (Luna)",
  "dash.publish": "Terbitkan campaign",
  "dash.breed.shorthair": "Domestic Shorthair",
  "dash.breed.tabby": "Tabby",
  "dash.breed.siamese": "Siamese",
  "dash.breed.maine_coon": "Maine Coon",
  "dash.breed.beagle_mix": "Beagle Mix",
  "dash.breed.labrador": "Labrador Retriever",
  "dash.breed.shepherd": "German Shepherd",
  "dash.breed.lop_rabbit": "Arnab Holland Lop",
  "dash.breed.mixed": "Baka campuran",
  "dash.footer": "Dashboard penyelamat BrightPaws · semua inferens dalam pelayar · data demo sahaja",
  "dash.alt_luna": "Foto placeholder Luna",
  "dash.alt_mochi": "Foto placeholder Mochi",
  "dash.alt_pepper": "Foto placeholder Pepper",
  "dash.alt_nibbles": "Foto placeholder Nibbles",

  // galeri senarai pemula sebenar (docs/js/real_listings.js — subset berkcredit)
  "gallery.title": "Senarai permulaan sebenar",
  "gallery.desc": "Dua belas haiwan sebenar daripada set data adoption PetFinder.my, dipaparkan sebagai subset terhad berkcredit di bawah keputusan host pertandingan. Buka mana-mana kad untuk menjalankan kempen melalui model dalam pelayar yang sama.",
  "gallery.open_aria": "Buka halaman kempen untuk {name}",
  "gallery.unnamed": "Senarai tanpa nama",
  "gallery.breed_unknown": "Jenis tidak dalam label",
  "gallery.age_unknown": "Umur tidak diketahui",
  "gallery.no_desc": "Tiada keterangan diberikan",

  // dashboard.js injected copy
  "dash.err_no_name": "Sila masukkan nama haiwan sekurang-kurangnya sebelum menjalankan analisis.",
  "dash.urgency_title": "Skor urgency",
  "dash.urgency_scale": "{pct}% menujukepada “bertindak segera” (skala 0–1)",
  "dash.appeal_title": "Skor appeal",
  "dash.out_of_100": "daripada 100",
  "dash.tips_intro": "3 tip penambahbaikan:",
  "dash.map_notes_title": "Nota pemetaan (fallback jujur):",
  "dash.tiers_title": "Tier sumbangan disyorkan",
  "dash.col_tier": "Tier",
  "dash.col_amount": "Jumlah",
  "dash.col_pdonate": "P(derma)",
  "dash.col_funds": "Angka dana dijangka",

  // triage card + reason codes
  "triage.title": "Keputusan triage",
  "triage.rm0_note": "Kos RM0 — boost keterlihatan sahaja. Tiada wang penderma dibelanjakan untuk campaign ini.",
  "triage.int.fundraise": "kumpul dana",
  "triage.int.photo_help": "bantu foto",
  "triage.int.visibility_only": "keterlihatan sahaja",
  "triage.rc.high_urgency": "urgency tinggi {u} >= ambang {thr}",
  "triage.rc.strong_listing": "senarai kukuh (appeal {a} >= {thr})",
  "triage.rc.calm_urgency": "urgency tenang ({u} < {thr})",
  "triage.rc.decline":
    "jangan belanjakan wang penderma di sini — campaign ini sudah berkesan; boost keterlihatan kosnya RM0",
  "triage.rc.weak_listing": "senarai lemah (appeal {a} < {thr})",
  "triage.rc.fix_first": "baiki foto dan cerita dahulu — meminta wang penderma sekarang akan membazarkan perhatian",
  "triage.rc.moderate": "urgency sederhana {u} dengan senarai memadai (appeal {a})",
  "triage.rc.standard_ask": "permintaan standard sudah sesuai",

  // mock inference reason codes / tips
  "urgency.reason.senior": "Haiwan senior (8+ tahun): purata tempoh tinggal lebih panjang.",
  "urgency.reason.young": "Haiwan terlalu muda: kos veterinar dan makanan meningkat dengan segera.",
  "urgency.reason.adult": "Haiwan dewasa lepas umur adopsi utama.",
  "urgency.reason.short_desc": "Penerangan senarai terlalu pendek — jangkaan libat urus penderma lebih rendah.",
  "urgency.reason.detailed": "Cerita terperinci sudah membantu peluang adopsi.",
  "urgency.reason.exotic": "Haiwan eksotik/lebih kecil kurang pertanyaan di kebanyakan shelter.",
  "urgency.reason.cats": "Kucing biasanya menunggu lebih lama dari anjing dalam kolam intake.",
  "appeal.tip.story": "Tambah 2-3 ayat lagi tentang personaliti dan rutin harian — cerita menaikkan libat urus.",
  "appeal.tip.photo": "Muat naik foto yang jelas dan terang; senarai tanpa foto jauh kurang klik.",
  "appeal.tip.colors": "Senaraikan warna bulu supaya penderma dapat menapis dan padan dengan lebih baik.",
  "appeal.tip.senior": "Nyatakan keperluan jagaan senior di awal untuk menarik adopter berpengalaman.",
  "appeal.filler.weekly": "Siarkan kemas kini foto tengah hari setiap minggu untuk segarukan campaign.",
  "appeal.filler.expense": "Nyatakan perbelanjaan khusus yang dana itu meliputi (cth., 'pembedahan gigi Luna').",
  "appeal.filler.comments": "Balas setiap komen dalam 24 jam — responsiveness berkait dengan janji sumbangan.",

  // photo lab
  "photo_lab.title": "Photo Lab — simulator appeal kontrafaktual",
  "photo_lab.legend": "Flag komposisi (togol untuk imbas ramalan)",
  "photo_lab.hint_demo": "Menunjukkan profil demo Luna — isi borang di atas untuk imbas haiwan anda sendiri.",
  "photo_lab.band": "jalur [{lo}, {hi}] · {n} flag dipatok",
  "photo_lab.arm_prefix": "arm appeal:",
  "photo.tip.subject_focus":
    "Ambil semula foto dengan mata haiwan tajam sempurna — tumpuan subjek isyarat positif paling berat dalam jadual flag.",
  "photo.tip.eyes": "Dapatkan kontak mata: foto haiwan memandang kamera dinilai jauh lebih tinggi.",
  "photo.tip.face": "Tunjukkan seluruh wajah tanpa halangan; separuh wajah kurang berprestasi.",
  "photo.tip.near": "Gerakkan kamera lebih dekat — frame hampir meletakkan haiwan, bukan latar, di tengah perhatian.",
  "photo.tip.action": "Tambah satu detik aksi jujur (bermain, berlari); frame statik terbaca hambar.",
  "photo.tip.accessory": "Kekalkan aksesori minimum — kolar atau props yang menarik boleh mengalih perhatian daripada wajah.",
  "photo.tip.group": "Tonjolkan satu subjek; foto kumpulan membahagi perhatian penderma dan skor lebih rendah.",
  "photo.tip.collage": "Guna foto tunggal, bukan kolaj — gambar berbilang panel terbaca sebagai filler dan skor lebih buruk.",
  "photo.tip.human": "Kekalkan tangan dan orang luar frame jika boleh; mereka mengalihkan perhatian dari haiwan.",
  "photo.tip.occlusion": "Buang halangan (pagar, selimut, bayang) yang menutupi badan atau wajah haiwan.",
  "photo.tip.info": "Kuangkan teks bertindih dan tera air — frame bersih lebih menarik appeal.",
  "photo.tip.blur": "Ganti mana-mana frame kabur — motion blur penalti paling berat dalam jadual flag.",
  "photo.filler.weekly": "Tambah kemas kini foto tengah hari setiap minggu untuk segarukan campaign.",
  "photo.filler.expense": "Nyatakan perbelanjaan tepat yang dana meliputi (contohnya 'pembedahan gigi Luna').",
  "photo.filler.name": "Mulakan dengan nama haiwan dalam ayat pertama cerita.",

  // patron match + quiz
  "patron.title": "Patron Match — padanan persona penderma",
  "patron.desc":
    "Ambil kuiz gaya memberi 5-soalan untuk melihat haiwan yang sesuai dengan gaya memberi anda, dengan cadangan jumlah tajaan mingguan. Demo lapisan sintetik; provenance dilabelkan dalam keputusan.",
  "patron.start": "Mula kuiz",
  "patron.quiz_title": "Kuiz gaya memberi (5 soalan)",
  "patron.quiz_note": "Pemetaan persona deterministik — jawapan anda tidak disimpan atau dihantar ke mana-mana.",
  "patron.submit": "Lihat padanan saya",
  "patron.retake": "Ambil semula kuiz",
  "patron.persona": "Persona:",
  "patron.weekly": "{n}/minggu",
  "patron.fit": "Anda cenderung {archetype}; {pet}: {phrase} (padanan {pct}%).",
  "patron.arch.social": "Pengongsi Sosial",
  "patron.arch.causal": "Pemacu Cause",
  "patron.arch.recurring": "Penderma Tetap",
  "patron.arch.oneoff": "Penyokong Sesekali",
  "patron.phrase.social": "profil yang sangat boleh dikongsi, terasa baik",
  "patron.phrase.causal": "cerita kos penjagaan telus dengan hasil yang jelas",
  "patron.phrase.recurring": "companian stabil sesuai untuk penajaan mikro mingguan",
  "patron.phrase.oneoff": "karisma yang menukar pemberian impulsif",
  "patron.q1": "Bagaimana anda biasanya menemui cause untuk disokong?",
  "patron.q1c1": "Kawan dan suapan sosial berkongsi dengannya",
  "patron.q1c2": "Saya kaji cause dan kesannya sendiri",
  "patron.q1c3": "Beberapa organisasi yang saya ikuti tahun demi tahun",
  "patron.q2": "Irama memberi ideal anda ialah...",
  "patron.q2c1": "Pemberian sekali-sekala apabila ada yang menyentuh hati",
  "patron.q2c2": "Jumlah mingguan yang kecil",
  "patron.q2c3": "Sumbangan besar yang berkala",
  "patron.q3": "Apa yang mendorong anda berjanji?",
  "patron.q3c1": "Foto yang melelehkan hati dan saya mahu kongsi",
  "patron.q3c2": "Perbelanjaan konkrit dengan hasil yang jelas",
  "patron.q3c3": "Kepercayaan kepada organisasi yang sudah saya kenali",
  "patron.q4": "Bagaimana perasaan anda tentang langganan?",
  "patron.q4c1": "Suka — tetapkan dan terlupa",
  "patron.q4c2": "Okay untuk cause yang saya ambil berat",
  "patron.q4c3": "Saya lebih suka kawalan manual setiap kali",
  "patron.q5": "Selepas menyumbang, anda biasanya...",
  "patron.q5c1": "Kongsi campaign dengan kawan",
  "patron.q5c2": "Saksikan laporan impak dengan teliti",
  "patron.q5c3": "Kembali bulan depan juga",

  // safety panel + dashboard safety card statics
  "safety.title": "Panel keselamatan trafik (simulasi)",
  "safety.flagged": "{n} daripada {m} event ditanda",
  "safety.tail": " — trafik seperti bot ditapis sebelum pemarkahan, supaya metrik demo kekal jujur.",
  "safety.none": "Tiada aktiviti mencurigakan dalam tetingkap ini.",
  "safety.th_time": "Masa (UTC)",
  "safety.th_session": "Sesi",
  "safety.th_event": "Event",
  "safety.th_flags": "Sebab penandaan",
  "bots.flag.subhuman": "selang antara event di bawah manusia ({ms} ms)",
  "bots.flag.burst": "burst permintaan dari sesi sama",
  "bots.flag.formfill": "borang diisi dalam {ms} ms (di bawah paras minimum manusia {floor} ms)",
  "safety.burst_btn": "Simulasi burst bot",
  "safety.burst_hint": "Menyuntik burst trafik berflag deterministik ke panel di bawah.",

  // provenance badges + humility panel
  "prov.badge_missing": "provenance?",
  "prov.lbl_dataset": "dataset",
  "prov.lbl_rows": "baris",
  "prov.lbl_cv": "skim CV",
  "prov.lbl_tier": "peringkat kepercayaan",
  "prov.humility_title": "Kerendahan model — titik buta yang diketahui",
  "prov.humility_empty": "Tiada statistik titik buta dihantar bersama manifest ini lagi.",
  "prov.humility_note":
    "Dilaporkan secara jujur mengikut peraturan trust-tier seksyen 5 pelan; angka kesilapan terburuk datang daripada JSON metrik latihan.",

  // checkout modal (simulated)
  "checkout.title": "Derma untuk {pet} — {tier} (RM{amount})",
  "checkout.aria": "Checkout simulasi",
  "checkout.banner": "Checkout simulasi - demo mod ujian Stripe, tiada pembayaran sebenar diproses",
  "checkout.note":
    "Mod ujian Stripe (teks biasa; tiada logo jenama dalam demo ini). Medan divalidasi secara tempatan dan tidak pernah dihantar ke mana-mana.",
  "checkout.card": "Nombor kad",
  "checkout.expiry": "Tamat guna (MM/YY)",
  "checkout.cvc": "CVC",
  "checkout.pay": "Bayar RM{amount} (simulasi)",
  "checkout.err_number": "Nombor kad mesti 16 digit (demo: cuba 4242 4242 4242 4242).",
  "checkout.err_expiry_format": "Tamat guna mesti MM/YY.",
  "checkout.err_expiry_month": "Bulan tamat guna mesti 01-12.",
  "checkout.err_cvc": "CVC mesti 3-4 digit.",

  // campaign page (donor view)
  "camp.notice":
    'Demo hackathon: checkout adalah <strong>demo simulasi mod ujian Stripe — tiada pembayaran sebenar diproses</strong>.',
  "camp.footer":
    "Campaign penderma BrightPaws · boleh dikongsi melalui fragmen URL · janji sumbangan disimpan setempat dalam pelayar anda sahaja",
  "camp.empty_title": "Tiada campaign dimuatkan",
  "camp.empty_body":
    'Laman ini menunjukkan campaign pengumpulan dana haiwan. Cipta satu dari <a href="dashboard.html">dashboard penyelamat</a>, atau kembali ke <a href="index.html">laman utama</a>.',
  "camp.unnamed": "Haiwan tanpa nama",
  "camp.photo_alt": "Foto {name}",
  "camp.age": "{n} thn",
  "camp.ph_title": "Kesihatan foto & kualiti senarai",
  "camp.ph_sub": "skor appeal, daripada 100",
  "camp.ph_tips": "3 tip untuk memperbaiki campaign ini:",
  "camp.progress_title": "Kemajuan campaign",
  "camp.raised": "daripada sasaran RM{goal} · ",
  "camp.aria_raised": "Dana terkumpul",
  "camp.note_local": "termasuk RM{n} dijanjikan dari pelayar ini",
  "camp.note_seeded": "diseedi dari hash campaign; janji dari pelayar ini ditambah secara langsung",
  "camp.streak_one": "Terima kasih! Anda penderma {id} — streak memberi: {n} hari. Kembali esok untuk kekalkannya.",
  "camp.streak_many": "Terima kasih! Anda penderma {id} — streak memberi: {n} hari. Kembali esok untuk kekalkannya.",
  "camp.share": "Kongsi campaign ini (salin pautan)",
  "camp.copied": "Pautan disalin ke clipboard!",
  "camp.copy_failed": "Gagal menyalin — kongsikan URL ini: {url}",
  "camp.tiers_title": "Cara membantu (disusun mengikut kebarangkalian dijangka)",
  "camp.tier_meta": "~{p}% mungkin berjanji · dana RM{lo}–RM{hi}",

  // ---- P4-surfaces (ms = machine-drafted, review before ship) ----
  "common.donor_home": "Rumah penderma",
  "demo.title": "Sudut demo — muat-laju profil berperingkat",
  "demo.desc": "Cip memuatkan vektor ciri berperingkat tepat (luran roster) ke dalam pipeline pemarkahan — input yang sama seperti disahkan ujian parity. Menyunting mana-mana medan borang beralih kembali kepada pemetaan mesra.",
  "demo.note_roster": "Skor datang dari vektor archetype berperingkat itu sendiri, bukan pengekodan semula medan borang; menerbitkan mengekod profil paparan roster supaya halaman campaign markah sama.",
  "demo.note_severe": "Fikstur checker, demo sahaja — tiada identiti roster untuk diterbitkan, jadi Publish kekal dimatikan semasa ia staged.",
  "demo.severe_chip": "Vektor buruk teruk",
  "triage.route_to_lab": "Halakan saya ke Photo Lab →",
  "board.title": "Papan desakan — setiap senarai berperingkat",
  "board.desc": "Semua {r} haiwan roster dan {l} senarai pemula sebenar dipemarkah oleh model m1_urgency yang dihantar (luran lajur berturutan). Klik pengepala lajur untuk menyusun.",
  "board.ctx_label": "Konteks kohort",
  "board.ctx": "kuantil models/triage_policy.json: tenang < {calm}, kumpul dana ≥ {fund} — cuts kohort, bukan penilaian setiap haiwan.",
  "board.col_pet": "Haiwan",
  "board.col_source": "Sumber",
  "board.col_urgency": "Desakan tinggal-lama",
  "board.src_roster": "haiwan roster",
  "board.src_listing": "senarai pemula",
  "honesty.section_title": "Sebenar / Disimulasikan / Tidak dituntut",
  "honesty.note": "Replika verbatim jadual Real / Simulated / Not Claimed daripada writeup. Sel ialah teks artifak dipaparkan apa adanya — bukan api UI — kekal dalam bahasa sumber.",
  "donor.your_giving": "Pendermaan anda (pelayar ini sahaja)",
  "donor.no_pledges": "Belum ada pendermaan direkodkan dalam pelayar ini — selesaikan pembayaran simulasi pada mana-mana campaign untuk mulakan streak.",
  "donor.receipts_title": "Resit pendermaan",
  "donor.col_date": "Tarikh",
  "donor.col_pet": "Haiwan",
  "donor.col_amount": "Jumlah",
  "donor.sim_chip": "janji simulasi — tiada pembayaran sebenar",
  "donor.resurface_title": "Pendonor lepas — panel pengingat semula",
  "donor.resurface_desc": "{top} teratas daripada {n} pendonor sintetik berprobih, diperingkat oleh model risiko churn yang dihantar (isyarat lemah — sentuhan lembut sahaja). Amaun cadangan ialah heuristik berdokumen, bukan output model.",
  "donor.col_donor": "Pendonor",
  "donor.col_risk": "Risiko churn",
  "donor.col_ask": "Cadangan amaun",
  "donor.col_reason": "Sebab (rentetan model verbatim)",
  "donor.ask_heuristic": "heuristik — bukan output model",
  "donor.provenance_prefix": "Provenans sampel (verbatim):",
  "donor.honesty_prefix": "Nota kejujuran model (verbatim, daripada blok pengesahan model churn yang dihantar):",
  "donor.resurface_unavailable": "Panel pengingat semula tidak tersedia — sampel pendonor demo atau model churn gagal dimuatkan. Tiada apa-apa direka cipta di sini.",
  "camp.view_donor_home": "Lihat rumah penderma anda →",
};

export const DICT = Object.freeze({ en: Object.freeze(en), ms: Object.freeze(ms) });
export const LANGS = Object.freeze(["en", "ms"]);

// ---- Engine -----------------------------------------------------------------

let currentLang = "en";
const listeners = [];

function store() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* file:// or privacy mode */
  }
  return null;
}

export function getLang() {
  return currentLang;
}

// Look up `key` in the active language, falling back to EN, then the literal key.
// Optional {placeholder} interpolation via a vars object. Never throws.
export function t(key, vars) {
  let s;
  try {
    const dict = DICT[currentLang] || {};
    s = dict[key];
    if (s === undefined) s = DICT.en[key];
  } catch {
    s = undefined;
  }
  if (s === undefined) return key; // literal-key fallback, never crash
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split("{" + k + "}").join(String(v));
    }
  }
  return s;
}

// Translate every [data-i18n*] node under `root` (default: whole document).
// Supported: data-i18n (textContent), data-i18n-html (innerHTML, trusted dict
// values only), data-i18n-aria (aria-label), data-i18n-ph (placeholder),
// data-i18n-alt (alt).
export function applyI18n(root) {
  if (typeof document === "undefined") return;
  const scope = root || document;
  const nodes = scope.querySelectorAll(
    "[data-i18n],[data-i18n-html],[data-i18n-aria],[data-i18n-ph],[data-i18n-alt]"
  );
  for (const node of nodes) {
    const k = node.getAttribute("data-i18n");
    if (k) node.textContent = t(k);
    const hk = node.getAttribute("data-i18n-html");
    if (hk) node.innerHTML = t(hk);
    const ak = node.getAttribute("data-i18n-aria");
    if (ak) node.setAttribute("aria-label", t(ak));
    const pk = node.getAttribute("data-i18n-ph");
    if (pk) node.setAttribute("placeholder", t(pk));
    const alk = node.getAttribute("data-i18n-alt");
    if (alk) node.setAttribute("alt", t(alk));
  }
}

// Register a callback fired after every language change (for JS-injected UI).
export function onLangChange(fn) {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

let toggleButtons = null; // {en: btn, ms: btn} once mounted

function syncToggle() {
  if (!toggleButtons) return;
  for (const lang of LANGS) {
    const b = toggleButtons[lang];
    if (b) b.setAttribute("aria-pressed", String(lang === currentLang));
  }
}

// Inject the EN | BM header toggle into [data-lang-toggle] hosts (or a fixed
// corner fallback). Idempotent.
export function mountLangToggle() {
  if (typeof document === "undefined") return;
  const hosts = document.querySelectorAll("[data-lang-toggle]");
  for (const host of hosts) {
    if (host.querySelector(".lang-toggle")) continue; // already mounted here
    const wrap = document.createElement("span");
    wrap.className = "lang-toggle";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", t("common.language"));
    toggleButtons = toggleButtons || {};
    for (const lang of LANGS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lang-btn";
      b.textContent = lang === "en" ? "EN" : "BM";
      b.setAttribute("aria-pressed", String(lang === currentLang));
      b.addEventListener("click", () => setLang(lang));
      toggleButtons[lang] = toggleButtons[lang] || b;
      wrap.appendChild(b);
    }
    host.appendChild(wrap);
  }
}

export function setLang(lang) {
  if (!LANGS.includes(lang)) lang = "en";
  currentLang = lang;
  const s = store();
  if (s) {
    try {
      s.setItem("bp_lang", lang);
    } catch {
      /* quota/private mode — session-only is fine */
    }
  }
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = lang;
  }
  syncToggle();
  applyI18n();
  for (const fn of listeners) {
    try {
      fn(lang);
    } catch {
      /* a broken re-render must not block the others */
    }
  }
}

// Boot: restore persisted language, mount toggle, translate static markup.
export function boot() {
  if (typeof document === "undefined") return;
  const s = store();
  let saved = null;
  if (s) {
    try {
      saved = s.getItem("bp_lang");
    } catch {
      saved = null;
    }
  }
  currentLang = LANGS.includes(saved) ? saved : "en";
  if (document.documentElement) document.documentElement.lang = currentLang;
  mountLangToggle();
  applyI18n();
}

// Auto-boot only in a real page context; Node imports stay inert.
if (typeof document !== "undefined" && typeof window !== "undefined") {
  boot();
}