
// First Opening coordination desk page object. Buttons and agent actions call
// the same methods; facts come from core.js only. The child's birthdate is
// converted to an age band in this browser and never stored or sent.
import { judgeCriteria, matchOpenings, narrowPayload, seedProviders, ageBandForMonths,
  monthsBetween, cutoffWarnings, documentChecklist, verifyReferenceCode,
  formatCountdown, postedAgo, reanchorSeed, validateProviderData, sanitizeCriteria,
  recordLedger, ledgerSpent, NARROW_FIELDS } from "./core.js";
import { PEERS } from "./peers.js";

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
};
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const LANG = { en: "English", es: "Spanish" };
const BAND = { infant: "Infant", toddler: "Toddler", twos: "Twos", preschool: "Preschool", pre_k: "Pre-K" };
const TYPE = { center: "Child care center", family: "Family child care", head_start: "Head Start", co_op: "Co-op" };

export class App {
  static page = {
    criteria: judgeCriteria(),
    providers: [],
    board: { fit: [], waitlist: [], nearMiss: [] },
    version: 0,
    sourceNote: "",

    async loadProviders() {
      // Parallel with a hard per-provider timeout: a hanging or broken
      // partner desk must never freeze the answer board (Phase 3).
      const results = await Promise.all(PEERS.providers.map(async (peer) => {
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 4000);
          let res;
          try {
            res = await fetch(peer.origin + "/vacancies.json",
              { mode: "cors", signal: ctl.signal });
          } finally { clearTimeout(timer); }
          if (!res.ok) throw new Error("HTTP " + res.status);
          const data = reanchorSeed(await res.json());
          if (!validateProviderData(data).ok) throw new Error("invalid provider data");
          return { data, live: true };
        } catch {
          const seed = seedProviders().find((s) => s.provider.id === peer.id);
          return seed
            ? { data: { ...seed, demo_seed: true, fallback: true }, live: false }
            : null;
        }
      }));
      const loaded = results.filter(Boolean).map((r) => r.data);
      const live = results.filter((r) => r && r.live).length;
      App.page.providers = loaded;
      App.page.sourceNote = live === PEERS.providers.length
        ? "Live from each provider's own site."
        : "Some provider sites did not answer; showing their last published demo openings with expiry.";
      return loaded;
    },

    getState() {
      return {
        criteria: App.page.criteria,
        board: summarize(App.page.board),
        plan: store.get("fo_plan", []),
        ledger: App.page.ledgerSummary(),
        version: App.page.version,
      };
    },

    ledger() {
      return store.get("fo_ledger", { budget: 12, entries: [] });
    },

    ledgerSummary() {
      const ledger = App.page.ledger();
      return { budget: ledger.budget, spent: ledgerSpent(ledger),
        remaining: Math.max(0, ledger.budget - ledgerSpent(ledger)),
        entries: ledger.entries.slice(-12).map((e) => ({ at: e.at, peer: e.peer, fields: e.fields, cached: !!e.cached })) };
    },

    recordCrossSite(peerName, payload, key) {
      const fields = Object.keys(payload).filter((k) => NARROW_FIELDS.includes(k));
      const result = recordLedger(App.page.ledger(), { peer: peerName, fields, key });
      if (result.ok) { store.set("fo_ledger", result.ledger); renderLedger(); }
      return result;
    },

    computeAgeBand(args) {
      if (!Number.isInteger(args.months)) return { ok: false, reason: "months must be a whole number.", field: "months" };
      if (args.start_date && Number.isNaN(+new Date(args.start_date))) {
        return { ok: false, reason: "start_date must be YYYY-MM-DD.", field: "start_date" };
      }
      const band = ageBandForMonths(args.months);
      if (!band) return { ok: false, reason: "Age in months is outside the served bands (0-71).", field: "months" };
      return { ok: true, age_band: band.code, label: band.label,
        warnings: cutoffWarnings(args.months, args.start_date || App.page.criteria.start_date) };
    },

    setCriteria(args) {
      const checked = sanitizeCriteria(args);
      if (!checked.ok) return checked;
      App.page.criteria = { ...App.page.criteria, ...checked.criteria };
      App.page.version += 1;
      syncForm(); renderPreview(); renderAgeNote();
      return { ok: true, criteria: App.page.criteria, version: App.page.version };
    },

    async search() {
      if (!App.page.providers.length) await App.page.loadProviders();
      App.page.board = matchOpenings(App.page.criteria, App.page.providers);
      App.page.version += 1;
      renderBoard();
      return { ok: true, ...summarize(App.page.board), version: App.page.version };
    },

    explain(vacancyId) {
      for (const group of ["fit", "waitlist", "nearMiss"]) {
        const row = App.page.board[group].find((r) => r.vacancy.id === vacancyId);
        if (row) return { ok: true, group, provider: row.provider.name, score: row.score,
          reasons: row.reasons, cautions: row.cautions, fails: row.fails,
          whatWouldChange: row.whatWouldChange || null };
      }
      return { ok: false, reason: "No such opening on the current board; run search first.", field: "vacancy_id" };
    },

    saveToPlan(args) {
      const plan = store.get("fo_plan", []);
      if (args.reference_code && !verifyReferenceCode(args.reference_code)) {
        return { ok: false, reason: "That reference code does not check out; re-read it and retry.", field: "reference_code" };
      }
      const entry = { saved_at: new Date().toISOString() };
      for (const k of ["note", "kind", "provider", "reference_code", "tour_at", "vacancy_id"]) {
        if (typeof args[k] === "string" && args[k]) entry[k] = args[k].slice(0, 200);
      }
      if (!entry.note && !entry.reference_code) {
        return { ok: false, reason: "Nothing to save: give a note or a reference code.", field: "note" };
      }
      plan.push(entry);
      while (plan.length > 50) plan.shift();
      store.set("fo_plan", plan);
      renderPlan();
      return { ok: true, plan };
    },

    checklist(args) {
      const situation = {};
      for (const k of ["employed", "job_seeking", "in_school", "single_parent", "has_approval_letter"]) {
        if (args && args[k] !== undefined) {
          if (typeof args[k] !== "boolean") return { ok: false, reason: k + " must be true or false.", field: k };
          situation[k] = args[k];
        }
      }
      return { ok: true, ...documentChecklist(situation) };
    },

    getPlan() {
      return { ok: true, plan: store.get("fo_plan", []).slice(-20), ledger: App.page.ledgerSummary(),
        checklist_progress: store.get("fo_checklist", {}) };
    },

    prepareTour(args) {
      const peer = PEERS.providers.find((p) => p.id === args.provider_id);
      if (!peer) return { ok: false, reason: "Unknown provider.", field: "provider_id" };
      const { request_id: _drop, ...narrow } = narrowPayload(App.page.criteria, "preview");
      const logged = App.page.recordCrossSite(peer.name, narrow,
        "tour:" + peer.id + ":" + JSON.stringify(narrow));
      if (!logged.ok) return { ok: false, reason: logged.reason, field: "disclosure_budget" };
      const requestId = "req-" + Math.random().toString(36).slice(2, 10);
      const payload = narrowPayload(App.page.criteria, requestId);
      const url = peer.origin + "/?tour=" + encodeURIComponent(args.vacancy_id || "")
        + "&age_band=" + payload.age_band + "&request_id=" + requestId + "#reserve";
      return { ok: true, request_id: requestId, provider: peer.name, url, payload: narrow,
        disclosure: { cached: logged.cached, remaining: logged.remaining },
        note: "Contact details are entered only on the provider site; this desk receives a reference code." };
    },

    networkInfo() {
      return { ok: true, network: "First Opening demo network",
        providers: PEERS.providers.map((p) => ({ name: p.name, network: p.network, origin: p.origin })) };
    },
  };
}

function summarize(board) {
  const row = (r) => ({ provider: r.provider.name, provider_id: r.provider.id,
    vacancy_id: r.vacancy.id, age_band: r.vacancy.age_band, spots: r.vacancy.spots,
    subsidy_spots: r.vacancy.subsidy_spots, fee_band: r.provider.fee_band,
    zone: r.provider.zone, languages: r.provider.languages,
    freshness: r.freshness.state, expires_at: r.vacancy.expires_at,
    score: r.score, reasons: r.reasons, cautions: r.cautions,
    whatWouldChange: r.whatWouldChange || null });
  return { fit: board.fit.map(row), waitlist: board.waitlist.map(row), nearMiss: board.nearMiss.map(row) };
}

function card(r, group) {
  const now = Date.now();
  const p = r.provider, v = r.vacancy;
  const chips = [
    '<span class="chip">' + esc(TYPE[p.type] || p.type) + "</span>",
    '<span class="chip">' + esc(p.zone) + " zone</span>",
    '<span class="chip">fee band ' + esc(p.fee_band) + "</span>",
    ...p.languages.map((l) => '<span class="chip lang">' + esc(LANG[l] || l) + "</span>"),
    v.subsidy_spots > 0 ? '<span class="chip subsidy">subsidy spot open</span>' : "",
  ].join("");
  const spotsLine = group === "waitlist"
    ? "Waitlist open · about " + v.waitlist_length + " ahead (as of joining; provider confirms changes)"
    : v.spots + " spot(s)" + (v.subsidy_spots ? " · " + v.subsidy_spots + " subsidy" : "");
  return '<article class="card"><h3>' + esc(p.name) + " — " + esc(BAND[v.age_band] || v.age_band) + "</h3>"
    + "<p>" + chips + "</p>"
    + "<p>" + esc(spotsLine) + " · available from " + esc(v.available_from) + "</p>"
    + '<p class="' + r.freshness.state + '">' + esc(postedAgo(v.published_at, now))
    + " · expires in " + formatCountdown(r.freshness.remainMs) + "</p>"
    + '<p class="reasons">' + r.reasons.map(esc).join(" · ") + "</p>"
    + (r.cautions.length ? '<p class="caution">' + r.cautions.map(esc).join(" · ") + "</p>" : "")
    + (r.whatWouldChange ? "<p><strong>What would have to change:</strong> " + esc(r.whatWouldChange) + "</p>" : "")
    + (v.notes ? '<p class="meta">' + esc(v.notes) + "</p>" : "")
    + '<div class="spacer"></div><p>'
    + '<button data-tour="' + esc(p.id) + '" data-vacancy="' + esc(v.id) + '">'
    + (group === "waitlist" ? "Join waitlist at provider" : "Reserve a tour") + "</button> "
    + '<button class="secondary" data-save="' + esc(p.name) + " — " + esc(BAND[v.age_band] || v.age_band) + '">Save</button>'
    + "</p></article>";
}

function groupHtml(title, rows, group, emptyText) {
  return '<h3 class="group">' + title + " (" + rows.length + ")</h3>"
    + (rows.length ? '<div class="grid">' + rows.map((r) => card(r, group)).join("") + "</div>"
      : '<p class="empty">' + emptyText + "</p>");
}

function renderBoard() {
  const b = App.page.board;
  document.querySelector("#board").innerHTML =
    groupHtml("Fits your search", b.fit, "fit", "No fit right now — check near misses, or widen the search.")
    + groupHtml("Waitlist", b.waitlist, "waitlist", "No waitlist rows for this search.")
    + groupHtml("Near miss — off by one thing", b.nearMiss, "nearMiss", "Nothing is off by just one thing.");
  document.querySelectorAll("[data-tour]").forEach((btn) => btn.addEventListener("click", () => {
    const prep = App.page.prepareTour({ provider_id: btn.dataset.tour, vacancy_id: btn.dataset.vacancy });
    // No noopener: the provider window returns the reference code via
    // postMessage to its opener (origin-checked on receipt, Phase 3 fix).
    if (prep.ok) window.open(prep.url, "_blank");
  }));
  document.querySelectorAll("[data-save]").forEach((btn) => btn.addEventListener("click", () => {
    App.page.saveToPlan({ note: btn.dataset.save, kind: "saved_result" });
    document.querySelector("#board-status").textContent = "Saved to your plan below.";
  }));
}

function renderPreview() {
  const payload = narrowPayload(App.page.criteria, "preview");
  const { request_id, ...fields } = payload;
  document.querySelector("#preview").innerHTML =
    "<strong>What will be sent</strong> if you ask a provider desk (nothing else, ever): <code>"
    + esc(JSON.stringify(fields)) + "</code>";
}

function renderAgeNote() {
  const el = document.querySelector("#age-note");
  const birth = document.querySelector("#birthdate").value;
  if (!birth) { el.innerHTML = ""; return; }
  const months = monthsBetween(birth, App.page.criteria.start_date);
  if (months === null) {
    el.innerHTML = '<p class="warn">That birthdate is after the start date — check the dates. Nothing was sent anywhere.</p>';
    return;
  }
  const band = ageBandForMonths(months);
  if (!band) {
    el.innerHTML = '<p class="warn">Age at start date is outside the served bands (0–71 months).</p>';
    return;
  }
  const warnings = cutoffWarnings(months, App.page.criteria.start_date);
  el.innerHTML = "<p>Age band at start date: <strong>" + esc(band.label) + "</strong> (" + months
    + " months). Birthdate converted locally; only the band can be sent.</p>"
    + warnings.map((w) => '<p class="warn">' + esc(w) + "</p>").join("");
}

function icsFor(entry) {
  const dt = (iso) => iso.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const start = entry.tour_at || entry.saved_at;
  const end = new Date(+new Date(start) + 3600000).toISOString();
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//First Opening//EN", "BEGIN:VEVENT",
    "UID:" + (entry.reference_code || "saved") + "@first-opening",
    "DTSTAMP:" + dt(new Date().toISOString()), "DTSTART:" + dt(start), "DTEND:" + dt(end),
    "SUMMARY:Childcare tour — " + (entry.provider || entry.note || "provider"),
    "DESCRIPTION:Reference code " + (entry.reference_code || "n/a"),
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}

function renderPlan() {
  const plan = store.get("fo_plan", []);
  const el = document.querySelector("#plan");
  if (!plan.length) {
    el.innerHTML = '<p class="empty">Nothing saved yet. Reserve a tour, join a waitlist, or save a result — reference codes land here.</p>';
    return;
  }
  el.innerHTML = "<table><thead><tr><th>What</th><th>Provider</th><th>Reference</th><th>When</th><th></th></tr></thead><tbody>"
    + plan.map((p, i) => "<tr><td>" + esc(p.note || p.kind || "Saved") + "</td><td>" + esc(p.provider || "")
      + "</td><td>" + esc(p.reference_code || "") + "</td><td>"
      + esc(p.tour_at ? new Date(p.tour_at).toLocaleString() : (p.saved_at || "").slice(0, 10))
      + '</td><td>' + (p.reference_code
        ? '<button class="secondary small" data-ics="' + i + '">.ics</button> ' : "")
      + '<button class="secondary small" data-remove="' + i + '">Remove</button></td></tr>').join("")
    + "</tbody></table>";
  el.querySelectorAll("[data-ics]").forEach((b) => b.addEventListener("click", () => {
    const entry = store.get("fo_plan", [])[Number(b.dataset.ics)];
    const blob = new Blob([icsFor(entry)], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "tour-" + entry.reference_code + ".ics"; a.click();
    URL.revokeObjectURL(a.href);
  }));
  el.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => {
    const plan2 = store.get("fo_plan", []);
    plan2.splice(Number(b.dataset.remove), 1);
    store.set("fo_plan", plan2); renderPlan();
  }));
}

function renderChecklist() {
  const situation = {};
  document.querySelectorAll(".situation").forEach((c) => { situation[c.value] = c.checked; });
  const { framing, items } = documentChecklist(situation);
  const progress = store.get("fo_checklist", {});
  document.querySelector("#checklist").innerHTML =
    '<p class="meta">' + esc(framing) + '</p><ul class="checklist">'
    + items.map((i) => '<li><label><input type="checkbox" data-check="' + esc(i.id) + '"'
      + (progress[i.id] ? " checked" : "") + "> <strong>" + esc(i.title) + "</strong></label>"
      + '<br><span class="meta">Where: ' + esc(i.where) + " · Alternative: " + esc(i.alternative) + "</span></li>").join("")
    + "</ul>";
  document.querySelectorAll("[data-check]").forEach((c) => c.addEventListener("change", () => {
    const p = store.get("fo_checklist", {});
    p[c.dataset.check] = c.checked;
    store.set("fo_checklist", p);
  }));
}

function renderLedger() {
  const ledger = App.page.ledger();
  const remaining = Math.max(0, ledger.budget - ledger.entries.filter((e) => !e.cached).length);
  document.querySelector("#ledger").innerHTML =
    '<p><span class="ledger-num">' + remaining + "</span> of " + ledger.budget
    + " cross-site checks left this session. Every check is recorded here with the exact fields sent.</p>"
    + (ledger.entries.length
      ? "<table><thead><tr><th>When</th><th>Provider desk</th><th>Fields sent</th></tr></thead><tbody>"
        + ledger.entries.map((e) => "<tr><td>" + esc(e.at.slice(0, 16).replace("T", " ")) + "</td><td>"
          + esc(e.peer) + "</td><td>" + esc(e.fields.join(", ")) + (e.cached ? " (cached, free)" : "") + "</td></tr>").join("") + "</tbody></table>"
      : '<p class="empty">No cross-site checks yet. Searching the board above reads published openings and sends nothing about your family.</p>');
}

function syncForm() {
  const c = App.page.criteria;
  document.querySelector("#age_band").value = c.age_band;
  document.querySelector("#start_date").value = c.start_date;
  document.querySelector("#zone").value = c.zone;
  document.querySelector("#language").value = c.language || "";
  document.querySelector("#budget_band").value = c.budget_band || "";
  document.querySelector("#needs_subsidy").checked = !!c.needs_subsidy;
  document.querySelector("#flexible_days").checked = !!c.flexible_days;
  document.querySelectorAll(".day").forEach((d) => { d.checked = c.days.includes(d.value); });
}

function readForm() {
  const birth = document.querySelector("#birthdate").value;
  let band = document.querySelector("#age_band").value;
  if (birth) {
    const months = monthsBetween(birth, document.querySelector("#start_date").value || App.page.criteria.start_date);
    const computed = months === null ? null : ageBandForMonths(months);
    if (computed) band = computed.code;
  }
  App.page.criteria = { ...App.page.criteria,
    age_band: band,
    start_date: document.querySelector("#start_date").value || App.page.criteria.start_date,
    zone: document.querySelector("#zone").value,
    language: document.querySelector("#language").value || null,
    budget_band: document.querySelector("#budget_band").value || null,
    needs_subsidy: document.querySelector("#needs_subsidy").checked,
    flexible_days: document.querySelector("#flexible_days").checked,
    days: [...document.querySelectorAll(".day")].filter((d) => d.checked).map((d) => d.value) };
  document.querySelector("#age_band").value = band;
}

if (typeof window !== "undefined") {
  syncForm(); renderPreview(); renderPlan(); renderLedger(); renderChecklist();
  document.querySelector("#manual-provider").innerHTML =
    PEERS.providers.map((p) => '<option value="' + esc(p.name) + '">' + esc(p.name) + "</option>").join("");
  const refresh = () => { readForm(); renderPreview(); renderAgeNote(); };
  document.querySelectorAll("#birthdate,#age_band,#start_date,#zone,#language,#budget_band,#needs_subsidy,#flexible_days,.day")
    .forEach((el) => el.addEventListener("change", refresh));
  document.querySelectorAll(".situation").forEach((c) => c.addEventListener("change", renderChecklist));
  document.querySelector("#print-checklist").addEventListener("click", () => window.print());
  document.querySelector("#ask").addEventListener("click", async () => {
    refresh();
    document.querySelector("#board-status").textContent = "Asking the network…";
    await App.page.loadProviders();
    await App.page.search();
    document.querySelector("#board-status").textContent =
      "Answer board updated. " + App.page.sourceNote;
  });
  document.querySelector("#manual-add").addEventListener("click", () => {
    const code = document.querySelector("#manual-code").value.trim().toUpperCase();
    const result = App.page.saveToPlan({ note: "Tour / waitlist", kind: "manual_code",
      provider: document.querySelector("#manual-provider").value, reference_code: code });
    document.querySelector("#manual-note").textContent = result.ok
      ? "Added to your plan." : result.reason;
  });
  document.querySelector("#wipe").addEventListener("click", () => {
    for (const k of ["fo_plan", "fo_ledger", "fo_checklist"]) localStorage.removeItem(k);
    renderPlan(); renderLedger(); renderChecklist();
    document.querySelector("#board-status").textContent = "Local data cleared.";
  });
  window.addEventListener("fo-ledger", renderLedger);
  // Reference-code return from a provider window. Origin must be a known
  // provider origin; anything else is ignored.
  window.addEventListener("message", (event) => {
    const peer = PEERS.providers.find((p) => new URL(p.origin).origin === event.origin);
    if (!peer || !event.data || event.data.type !== "first-opening:reference") return;
    const { reference_code, kind, tour_at, vacancy_id } = event.data;
    if (!verifyReferenceCode(reference_code)) return;
    App.page.saveToPlan({ note: kind === "waitlist" ? "Waitlist joined" : "Tour reserved",
      kind: kind || "tour", provider: peer.name, reference_code, tour_at, vacancy_id });
    document.querySelector("#board-status").textContent =
      "Reference code received from " + peer.name + " and saved to your plan.";
  });
  App.page.search().then(() => {
    document.querySelector("#board-status").textContent =
      "Example search shown. " + App.page.sourceNote;
  });
}
