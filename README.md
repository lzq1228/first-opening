# First Opening

**Childcare openings that expire — queried across independent providers,
without a child's details ever leaving the parent's browser.**

Live demo network (fictional providers, seeded vacancies):

- Coordination desk: https://lzq1228.github.io/first-opening/
- Sunrise Child Care Center: https://sunrise-center-desk.github.io
- Little Acorns Family Child Care: https://little-acorns-desk.github.io
- Northside Head Start & Preschool Co-op: https://northside-headstart-desk.github.io

46% of US children under six live in licensed child-care deserts
([Center for American Progress, 2025](https://www.americanprogress.org/article/americas-licensed-child-care-deserts/)),
and 72% of parents who searched for care in 2023 reported at least some
difficulty, mainly cost and lack of openings
([Roosevelt Institute, 2025](https://rooseveltinstitute.org/wp-content/uploads/2025/07/RI_Building-Universal-Public-Childcare-Workers-Families_Report_072025.pdf)).
Openings are perishable and fragmented across centers, family providers and
Head Start programs; today a parent phones provider after provider and
repeats the child's birthdate, income and subsidy situation to each one.

First Opening is a bounded-network relay instead. Each provider publishes
expiring openings on **its own site**. A parent describes the need once on
the coordination desk; the birthdate is converted to an age band locally and
never sent. Cross-site questions carry exactly six narrow fields — age
band, start window (week granularity), days needed, subsidy need, language,
coarse zone — behind a consent card, recorded in a visible disclosure
ledger with a session budget. Tours are reserved on the provider's own
origin, where contact details stay; the desk receives only a reference
code.

This is not the first childcare search, and does not claim to be:
centralized directories exist (Winnie, Care.com, state CCR&R listings).
The claim here is narrower — no central platform holds the inventory or
the family profile, and every opening carries an expiry so stale listings
remove themselves.

## What works with zero AI key

Everything a parent or provider needs: the answer board (fit / waitlist /
near-miss with per-item reasons and freshness countdowns), age-band and
cutoff warnings, the "What will be sent" preview, tour reservation and
waitlist joins with reference codes, the subsidy documents checklist
(preparation checklist, not an eligibility determination), the disclosure
ledger, .ics/JSON/CSV export, and the full provider desk (publish, renew,
mark filled, inbox, export). Facts are decided by deterministic code; the
optional assistant only orchestrates and explains.

The assistant is bring-your-own-key (free OpenRouter/Otari connect or a
pasted key). There is no mock chat: `llm_router.mock` is `false`, and
without a key the chat explains how to connect one while the page keeps
working. Messages go to the LLM provider the visitor chooses; that
provider's retention terms apply.

## Architecture

Four truly distinct origins, each a static site publishing the open
agentic-web conformance set: `agent-manifest.json`,
`<network>.network.json` (+ authored `.hocon`), the browser `runtime/`,
`site.js` / `site-actions.js`, `links.json`, `agent-mcp.json`
(`available: false` — static hosting), and `bridge/` with a shared
read-only `check_openings` action. Providers additionally publish
`vacancies.json` (CORS `*`).

- **Deterministic core** (`core.js`): age bands, freshness state machine
  (fresh → aging → expiring → expired), hard filters + scored matching
  with reasons/cautions, near-miss single-cause explanations, reference
  codes with check digits, the six-field payload whitelist, coarsening
  (spots `1/2/3+`, subsidy `available/waitlist/none`, waitlist band), the
  disclosure ledger, and the documents checklist. Page buttons and agent
  actions call the same operations — one shared state, no dual track.
- **Agents**: `opening_guide` + `paperwork_coach` on the desk, one
  `provider_desk` per provider. Instructions forbid inventing openings,
  prices or license status; fees are bands, license numbers are
  provider-reported, never verified. Consequential writes are classified
  `irreversible` so the runtime asks for confirmation.
- **Peer policy** is `closed` with exact `allowed_peers` origins.
  Partner fetches are parallel with a 4-second timeout: a hung or broken
  provider degrades to "did not answer" on the board, never a frozen page.
- **Hosting**: GitHub Pages (main site + three free organization Pages
  sites). GitHub Pages cannot set custom headers, so the sandbox-worker
  CSP hardening is not applied — an accepted gap; `_headers` files are
  included for hosts that support them. No analytics, no third-party
  scripts, system font stack.

### Privacy model

- Birthdate, name, address, income, employer, phone and chat history are
  never in a cross-site payload; the whitelist is enforced in code and a
  payload with one extra field is rejected by field name.
- Contact details exist only on the provider origin the parent chose.
- Plan, checklist and ledger live only in the parent's `localStorage`,
  with one-tap wipe. Provider edits are a local overlay until exported
  and redeployed — static hosting has no server state, and the UI says so.
- Bridge answers are coarsened so the agent surface cannot be used as an
  inventory-probing oracle; expired openings never answer queries.

### Honest limits

- The demo network is seeded: fictional providers, vacancies anchored to
  your visit so expiry works whenever you open the page.
- Fit results are a pre-check against published rules, not an admission
  promise. Nothing here guarantees a spot, takes a deposit, or decides
  subsidy eligibility.
- Adoption is the hard part: small providers have little technical
  capacity and often fill spots by word of mouth. The realistic path is a
  Child Care Resource & Referral agency or provider association running a
  desk and offering the free kit — not provider-by-provider sales.

## Provider Desk Kit

`kit/` in this repo generates a complete provider desk from one config
file (name, network name, origin, zone, languages, fee band, license
number, first openings) in under a minute; see `kit/README.md` for
generation, deployment (GitHub Pages / Cloudflare Pages / Netlify),
self-checks, the joining process and operating discipline. A generated
fourth desk was verified locally against the coordination desk
(`build_network --check` and `check_partner` pass; the board finds it).
One desk serves a small bounded network well — the runtime allows up to
4 partner calls per visitor message — so larger regions run several
desks, e.g. one per CCR&R catchment.

## Checks

With the official spec repo cloned alongside
(`git clone https://github.com/cognizant-ai-labs/agentic-web`):

```sh
# conformance: network parses, manifest matches, published files current
node agentic-web/skills/agentify-website/scripts/build_network.mjs --check <site-dir>
# cross-site callability from another origin (consent + bridge)
node agentic-web/skills/agentify-website/scripts/check_partner.mjs <partner-url> --origin <caller-origin>
```

Both pass for all four live sites (known warnings: providers list
non-calling origins in the closed peer list, and `partner_rules` is the
stricter six-field whitelist version). The deterministic core, action
hardening and adversarial suites (payload smuggling, probing scans,
forged reference codes, ledger exhaustion, expired-vacancy leakage) run
as 41 unit tests in the development workspace.

Spec profile: built against the stable core shared by MVP Profile 0.2/0.3
(the challenge FAQ states either is used); re-checked against the repo
before submission.

## License

First Opening code (core, page apps, actions, kit) is Apache-2.0; see
`LICENSE`. The `runtime/` directory is the official open agentic-web
runtime by Cognizant AI Labs, Apache-2.0, copied unmodified with its
`runtime/LICENSE.txt` retained. No example branding, data or font assets
are used.
