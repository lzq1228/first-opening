
// Main desk actions. Only names in agent-manifest.json actions.agentTools
// become website_* model tools. Effects per spec: reads read, reversible
// local writes write, nothing irreversible on the coordination desk.
import { App } from "./app.js";

const S = (props, required) => ({ type: "object", additionalProperties: false,
  properties: props, ...(required ? { required } : {}) });
const str = (description, extra = {}) => ({ type: "string", description, ...extra });

// Every action: never throws to the model, never returns undefined,
// result JSON capped well under the 64KB spec limit.
const guard = (fn) => async (a) => {
  try {
    const result = await fn(a ?? {});
    if (result === undefined) return { ok: false, reason: "Action returned nothing.", field: "result" };
    if (JSON.stringify(result).length > 60000) {
      return { ok: false, reason: "Result too large; ask for a narrower slice.", field: "result" };
    }
    return result;
  } catch (error) {
    return { ok: false, reason: "Action failed: " + (error?.message || "unknown"), field: "action" };
  }
};

class SiteActions {
  static registerActions(actions) {
    const defs = [
      { name: "get_search_state", effect: "read", inputSchema: S({}),
        description: "Read the current search criteria, answer board summary, plan and disclosure ledger balance. Call before answering about openings or the plan.",
        execute: () => App.page.getState() },
      { name: "compute_age_band", effect: "read",
        inputSchema: S({ months: { type: "integer", minimum: 0, maximum: 71, description: "Child age in whole months." },
          start_date: str("Start date YYYY-MM-DD, optional.") }, ["months"]),
        description: "Convert an age in months to an age band with cutoff warnings. Never ask for a birthdate; months or band only.",
        execute: (a) => App.page.computeAgeBand(a) },
      { name: "set_search_criteria", effect: "write",
        inputSchema: S({ age_band: str("Age band code.", { enum: ["infant", "toddler", "twos", "preschool", "pre_k"] }),
          start_date: str("Start date YYYY-MM-DD."), zone: str("Coarse zone.", { enum: ["north", "central", "south", "east", "west"] }),
          language: str("Language code such as es, or empty for any."),
          days: { type: "array", items: { type: "string", enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] },
            description: "Days needed." },
          flexible_days: { type: "boolean", description: "True if days are flexible." },
          budget_band: str("Fee band the family can manage.", { enum: ["$", "$$", "$$$"] }),
          needs_subsidy: { type: "boolean", description: "Whether a subsidy spot is needed." } }),
        description: "Update the parent's local search criteria; the page refreshes. Reversible. Follow with website_search_openings.",
        execute: (a) => App.page.setCriteria(a) },
      { name: "search_openings", effect: "read", inputSchema: S({}),
        description: "Fetch every provider's published openings and match locally. Returns fit, waitlist and near-miss groups with reasons, cautions and expiry. Call after setting criteria.",
        execute: () => App.page.search() },
      { name: "explain_match", effect: "read",
        inputSchema: S({ vacancy_id: str("Vacancy id from website_search_openings.") }, ["vacancy_id"]),
        description: "Explain one board result: score, reasons, cautions, and what would have to change for a near miss.",
        execute: (a) => App.page.explain(a.vacancy_id) },
      { name: "save_to_plan", effect: "write",
        inputSchema: S({ note: str("What to save, in plain words."), reference_code: str("Tour or waitlist reference code, if any.") }, ["note"]),
        description: "Save a result or reference code to the parent's local plan board.",
        execute: (a) => App.page.saveToPlan(a) },
      { name: "get_document_checklist", effect: "read",
        inputSchema: S({ employed: { type: "boolean" }, job_seeking: { type: "boolean" },
          in_school: { type: "boolean" }, single_parent: { type: "boolean" }, has_approval_letter: { type: "boolean" } }),
        description: "Subsidy document preparation checklist from situation categories only. Never ask for income figures.",
        execute: (a) => App.page.checklist(a) },
      { name: "get_plan", effect: "read", inputSchema: S({}),
        description: "Read the saved plan and disclosure ledger.",
        execute: () => App.page.getPlan() },
      { name: "prepare_tour_request", effect: "write",
        inputSchema: S({ provider_id: str("Provider id from the board."), vacancy_id: str("Vacancy id, optional.") }, ["provider_id"]),
        description: "Prepare a tour request link to the provider's own site. Contact details are entered there, never here. Give the parent the link.",
        execute: (a) => App.page.prepareTour(a) },
      { name: "get_network_info", effect: "read", inputSchema: S({}),
        description: "List the providers in this demo network and their desk origins.",
        execute: () => App.page.networkInfo() },
    ];
    for (const d of defs) actions.register({ ...d, execute: guard(d.execute) });
  }
}
export const registerActions = SiteActions.registerActions;
