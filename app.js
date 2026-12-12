
// First Opening coordination desk page object. Buttons and agent actions call
// the same methods; facts come from core.js only.
import { judgeCriteria, matchOpenings, narrowPayload, seedProviders, ageBandForMonths, cutoffWarnings } from "./core.js";
import { PEERS } from "./peers.js";

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
};

export class App {
  static page = {
    criteria: judgeCriteria(),
    providers: [],
    board: { fit: [], waitlist: [], nearMiss: [] },
    version: 0,

    async loadProviders() {
      const loaded = [];
      for (const peer of PEERS.providers) {
        try {
          const res = await fetch(peer.origin + "/vacancies.json", { mode: "cors" });
          if (!res.ok) throw new Error("HTTP " + res.status);
          loaded.push(await res.json());
        } catch {
          const seed = seedProviders().find((s) => s.provider.id === peer.id);
          if (seed) loaded.push({ ...seed, demo_seed: true, fallback: true });
        }
      }
      App.page.providers = loaded;
      return loaded;
    },

    getState() {
      return {
        criteria: App.page.criteria,
        board: summarize(App.page.board),
        plan: store.get("fo_plan", []),
        ledger: App.page.ledger(),
        version: App.page.version,
      };
    },

    ledger() {
      return store.get("fo_ledger", { budget: 12, entries: [] });
    },

    recordCrossSite(peerName, payload) {
      const ledger = App.page.ledger();
      if (ledger.entries.length >= ledger.budget) {
        return { ok: false, reason: "Disclosure budget for this session is used up; the board still shows published openings." };
      }
      ledger.entries.push({ at: new Date().toISOString(), peer: peerName, fields: Object.keys(payload) });
      store.set("fo_ledger", ledger);
      renderLedger();
      return { ok: true, remaining: ledger.budget - ledger.entries.length };
    },

    computeAgeBand(args) {
      const band = ageBandForMonths(args.months);
      if (!band) return { ok: false, reason: "Age in months is outside the served bands (0-71).", field: "months" };
      return { ok: true, age_band: band.code, label: band.label,
        warnings: cutoffWarnings(args.months, args.start_date || App.page.criteria.start_date) };
    },

    setCriteria(args) {
      App.page.criteria = { ...App.page.criteria, ...args };
      App.page.version += 1;
      syncForm(); renderPreview();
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
      plan.push({ ...args, saved_at: new Date().toISOString() });
      store.set("fo_plan", plan);
      renderPlan();
      return { ok: true, plan };
    },

    checklist(args) {
      const items = [
        "Child birth certificate or hospital record",
        "Proof of address (utility bill or lease)",
        "Photo ID for each parent or guardian",
        "Child immunization record",
      ];
      if (args.employed) items.push("Recent pay stubs or employer letter with schedule");
      if (args.job_seeking) items.push("Job-search log or workforce-center registration");
      if (args.in_school) items.push("School enrollment and class schedule");
      items.push(args.has_approval_letter
        ? "Subsidy approval letter"
        : "Subsidy application receipt, or apply through your local CCR&R");
      return { ok: true, framing: "Preparation checklist, not an eligibility determination.", items };
    },

    getPlan() {
      return { ok: true, plan: store.get("fo_plan", []), ledger: App.page.ledger() };
    },

    prepareTour(args) {
      const peer = PEERS.providers.find((p) => p.id === args.provider_id);
      if (!peer) return { ok: false, reason: "Unknown provider.", field: "provider_id" };
      const requestId = "req-" + Math.random().toString(36).slice(2, 10);
      const payload = narrowPayload(App.page.criteria, requestId);
      const url = peer.origin + "/?tour=" + encodeURIComponent(args.vacancy_id || "")
        + "&age_band=" + payload.age_band + "&request_id=" + requestId;
      return { ok: true, request_id: requestId, provider: peer.name, url,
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

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function card(r) {
  const hours = Math.max(0, Math.round(r.freshness.remainMs / 3600000));
  return '<article class="card"><h3>' + esc(r.provider.name) + " — " + esc(r.vacancy.age_band.replace("_", "-")) + "</h3>"
    + "<p>" + esc(r.provider.type) + " · " + esc(r.provider.zone) + " zone · fee band " + esc(r.provider.fee_band)
    + " · languages " + esc(r.provider.languages.join(", ")) + "</p>"
    + '<p class="' + r.freshness.state + '">' + r.freshness.state + " · expires in " + hours + "h</p>"
    + "<p>" + r.reasons.map(esc).join(" · ") + "</p>"
    + (r.cautions.length ? "<p>" + r.cautions.map(esc).join(" · ") + "</p>" : "")
    + (r.whatWouldChange ? "<p>What would have to change: " + esc(r.whatWouldChange) + "</p>" : "")
    + '<p><button data-tour="' + esc(r.provider.id) + '" data-vacancy="' + esc(r.vacancy.id) + '">Reserve a tour</button></p></article>';
}

function renderBoard() {
  const b = App.page.board;
  document.querySelector("#board").innerHTML =
    "<h3>Fits (" + b.fit.length + ")</h3>" + (b.fit.map(card).join("") || "<p>No fit right now.</p>")
    + "<h3>Waitlist (" + b.waitlist.length + ")</h3>" + (b.waitlist.map(card).join("") || "<p>None.</p>")
    + "<h3>Near miss (" + b.nearMiss.length + ")</h3>" + (b.nearMiss.map(card).join("") || "<p>None.</p>");
  document.querySelectorAll("[data-tour]").forEach((btn) => btn.addEventListener("click", () => {
    const prep = App.page.prepareTour({ provider_id: btn.dataset.tour, vacancy_id: btn.dataset.vacancy });
    if (prep.ok) window.open(prep.url, "_blank");
  }));
}

function renderPreview() {
  const payload = narrowPayload(App.page.criteria, "preview");
  document.querySelector("#preview").textContent =
    "What will be sent: " + JSON.stringify(payload);
}

function renderPlan() {
  const plan = store.get("fo_plan", []);
  document.querySelector("#plan").innerHTML = plan.length
    ? plan.map((p) => "<p>" + esc(JSON.stringify(p)) + "</p>").join("")
    : "<p>Nothing saved yet. Reserve a tour or save a result.</p>";
}

function renderLedger() {
  const ledger = App.page.ledger();
  document.querySelector("#ledger").innerHTML =
    "<p>Cross-site checks this session: " + ledger.entries.length + " / " + ledger.budget + "</p>"
    + ledger.entries.map((e) => "<p>" + esc(e.at) + " · " + esc(e.peer) + " · fields: " + esc(e.fields.join(", ")) + "</p>").join("");
}

function syncForm() {
  const c = App.page.criteria;
  document.querySelector("#age_band").value = c.age_band;
  document.querySelector("#start_date").value = c.start_date;
  document.querySelector("#zone").value = c.zone;
  document.querySelector("#language").value = c.language || "";
  document.querySelector("#needs_subsidy").checked = !!c.needs_subsidy;
}

if (typeof window !== "undefined") {
  syncForm(); renderPreview(); renderPlan(); renderLedger();
  document.querySelector("#ask").addEventListener("click", async () => {
    App.page.criteria = { ...App.page.criteria,
      age_band: document.querySelector("#age_band").value,
      start_date: document.querySelector("#start_date").value || App.page.criteria.start_date,
      zone: document.querySelector("#zone").value,
      language: document.querySelector("#language").value || null,
      needs_subsidy: document.querySelector("#needs_subsidy").checked };
    renderPreview();
    document.querySelector("#board-status").textContent = "Asking the network…";
    await App.page.search();
    document.querySelector("#board-status").textContent = "Answer board updated from published openings.";
  });
  document.querySelector("#wipe").addEventListener("click", () => {
    localStorage.removeItem("fo_plan"); localStorage.removeItem("fo_ledger");
    renderPlan(); renderLedger();
  });
  App.page.search();
}
