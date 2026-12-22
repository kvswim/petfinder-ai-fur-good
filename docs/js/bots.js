// Simulated traffic generator + safety panel renderer.
// Pure logic: deterministic (fixed seed LCG), no Math.random, DOM-safe in Node.

// Deterministic PRNG (LCG) so the demo panel is reproducible run to run.
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const HUMAN_EVENTS = ["page_view", "scroll_depth", "photo_zoom", "fill_form", "pledge_click", "share"];
const BOT_EVENTS = ["page_view", "fill_form", "pledge_click"];
const FORM_FILL_MIN_MS = 1500; // no human fills a multi-field form faster than this

// Generate `count` mixed events starting at `startTs`. ~30% of sessions are bot-like.
export function generateTrafficEvents(count = 48, startTs = Date.UTC(2026, 0, 1, 12, 0, 0)) {
  const rng = makeRng(0xc0ffee);
  const events = [];
  let ts = startTs;

  for (let i = 0; i < count; i++) {
    const isBot = rng() < 0.3;
    const session = "s" + Math.floor(rng() * 900 + 100).toString(36);
    const flags = [];

    if (isBot) {
      // Bots: sub-human intervals, bursts, impossible form-fill timings.
      const gapMs = Math.floor(rng() * 400); // < 0.4s between events
      ts += gapMs;
      if (gapMs < 250) flags.push("sub-human inter-event interval (" + gapMs + " ms)");

      const roll = rng();
      let event;
      if (roll < 0.35) {
        event = "page_view";
        if (i > 0 && events[i - 1].session === session && gapMs < 250) {
          flags.push("burst of requests from same session");
        }
      } else if (roll < 0.7) {
        event = "fill_form";
        const fillMs = Math.floor(rng() * FORM_FILL_MIN_MS * 0.4); // impossible speed
        ts += fillMs;
        flags.push("form filled in " + fillMs + " ms (below " + FORM_FILL_MIN_MS + " ms human floor)");
      } else {
        event = BOT_EVENTS[Math.floor(rng() * BOT_EVENTS.length)];
      }
      events.push({ event, ts, session, flags });
    } else {
      // Humans: plausible gaps and form-fill timings.
      const gapMs = Math.floor(2000 + rng() * 28000); // 2-30 s
      ts += gapMs;
      const event = HUMAN_EVENTS[Math.floor(rng() * HUMAN_EVENTS.length)];
      if (event === "fill_form") {
        ts += Math.floor(FORM_FILL_MIN_MS + rng() * 90000); // 1.5s - 90s to fill
      }
      events.push({ event, ts, session, flags });
    }
  }
  return events;
}

export function flaggedEvents(events) {
  return events.filter((e) => Array.isArray(e.flags) && e.flags.length > 0);
}

// Deterministic burst injection for the "Simulate bot burst" demo button.
// Same sessionId/startTs/count -> identical events; all are flagged with reasons.
export function makeBotBurst(sessionId = "s-burst-demo", startTs = Date.UTC(2026, 0, 1, 18, 30, 0), count = 12) {
  const rng = makeRng(hashSeed(String(sessionId) + ":" + startTs + ":" + count));
  const events = [];
  let ts = startTs;
  for (let i = 0; i < count; i++) {
    const gapMs = 80 + Math.floor(rng() * 170); // sub-human: always < 250 ms
    ts += gapMs;
    const event = i === 3 || i === 4 ? "fill_form" : i % 3 === 0 ? "page_view" : "pledge_click";
    const flags = ["sub-human inter-event interval (" + gapMs + " ms)", "burst of requests from same session"];
    if (event === "fill_form") {
      const fillMs = 50 + Math.floor(rng() * 400); // impossible form-fill timing
      ts += fillMs;
      flags.push("form filled in " + fillMs + " ms (below " + FORM_FILL_MIN_MS + " ms human floor)");
    }
    events.push({ event, ts, session: sessionId, flags });
  }
  return events;
}

function hashSeed(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Render the safety panel into container element `el` (id defined in dashboard.html).
// Returns a small summary object. Pure aside from writing el.innerHTML/textContent.
export function renderSafetyPanel(events, el) {
  if (!el) return { flagged: 0, total: events.length };
  const flagged = flaggedEvents(events);

  const heading = document.createElement("h2");
  heading.textContent = "Traffic safety panel (simulated)";
  el.textContent = "";
  el.appendChild(heading);

  const summary = document.createElement("p");
  const summaryStrong = document.createElement("span");
  summaryStrong.className = flagged.length ? "flag" : "ok-text";
  summaryStrong.textContent = String(flagged.length) + " of " + events.length + " events flagged";
  summary.appendChild(summaryStrong);
  summary.appendChild(document.createTextNode(" — bot-like traffic is filtered out before scoring, so demo metrics stay honest."));
  el.appendChild(summary);

  if (!flagged.length) {
    const ok = document.createElement("p");
    ok.className = "ok-text";
    ok.textContent = "No suspicious activity in this window.";
    el.appendChild(ok);
    return { flagged: 0, total: events.length };
  }

  const table = document.createElement("table");
  table.className = "log";
  const thead = document.createElement("thead");
  thead.innerHTML = "<tr><th scope='col'>Time (UTC)</th><th scope='col'>Session</th><th scope='col'>Event</th><th scope='col'>Flag reasons</th></tr>";
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const e of flagged) {
    const tr = document.createElement("tr");
    const time = new Date(e.ts).toISOString().replace("T", " ").slice(0, 19);
    const tdTime = document.createElement("td");
    tdTime.textContent = time;
    const tdSess = document.createElement("td");
    tdSess.textContent = e.session;
    const tdEvent = document.createElement("td");
    tdEvent.textContent = e.event;
    const tdFlags = document.createElement("td");
    tdFlags.className = "flag";
    tdFlags.textContent = e.flags.join("; ");
    tr.append(tdTime, tdSess, tdEvent, tdFlags);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  el.appendChild(table);

  return { flagged: flagged.length, total: events.length };
}
