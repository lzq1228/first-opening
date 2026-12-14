# Provider Desk Kit

Publish your own childcare openings desk — your inventory stays on your own
site, parents query it through the First Opening coordination desk with a
consent card and six narrow fields (age band, start window, days, subsidy
need, language, zone). No platform holds your inventory, and no family
profile ever reaches you before a parent chooses your desk and enters
contact details on your site.

## Generate your desk (minutes)

1. Clone the official runtime repo (Apache-2.0):
   `git clone https://github.com/cognizant-ai-labs/agentic-web`
2. Copy `kit/example.config.json`, edit: your name, a snake_case network
   name, the origin where you will host, zone, languages, fee band
   (`$`/`$$`/`$$$` — a band, never a quote), your license number
   (shown as provider-reported, not verified), and your first openings.
3. Generate:
   `node kit/generate.mjs my.config.json ./my-desk --spec-repo ./agentic-web`
4. Deploy the `my-desk` folder to any static host at that origin:
   - **GitHub Pages**: push to a repo, enable Pages. `.nojekyll` is included.
   - **Cloudflare Pages / Netlify**: direct-upload the folder. The included
     `_headers` sets CORS on public files and a restrictive CSP on the
     sandbox worker. Never add frame-blocking headers to `bridge/`.
5. Self-check: your `agent-manifest.json`, `<network>.network.json`,
   `links.json` and `vacancies.json` are reachable with
   `Access-Control-Allow-Origin: *`; `bridge/action-bridge.html` loads.
6. Join the network: send the operator your origin + network name. They add
   you to the coordination desk's peer list (`allowed_peers` / `links.json`)
   and you add the desk's origin to yours (regenerate with
   `networkOrigins` set). Joining means accepting the disclosure rules:
   narrow payload whitelist in, coarsened counts out (spots `1/2/3+`,
   subsidy `available/waitlist/none`, waitlist band), expired openings
   never answer queries.

Network size note: the agent runtime allows up to 4 partner calls per
visitor message, so one coordination desk serves a small bounded network
well (the demo runs three providers; a fourth still fits). Larger regions
run several desks, e.g. one per CCR&R catchment.

## Run your desk

- **Expiry discipline is the product.** Every opening carries
  `expires_at` (7/14/21 days). Renew with one tap ("Still open") when it is
  still true; let it expire when it is not. Stale listings remove
  themselves — that is why parents can trust the board.
- Publish/renew/mark-filled and tour requests work in the browser with no
  account and no AI key. Browser edits are a local overlay: use
  **Export vacancies.json + redeploy** to publish changes to the world.
- Tour requests show name/phone only on your origin. Confirm or decline in
  the inbox; the parent keeps a reference code, the coordination desk
  never sees contact details.
- Subsidy spots: label only spots you can actually offer under subsidy.
  Fee band is a band, license number is self-reported — the desk says so.
- Never collect: child birthdates, home addresses, income figures. The
  narrow payload is the whole contract; if a parent volunteers more in
  chat, the assistant is instructed to decline it.

## What you are running

Static files only: `index.html`, your manifest/network definition, the
official Apache-2.0 agent runtime (license retained in `runtime/`), site
actions, a bridge shared-read (`check_openings`), and `vacancies.json`.
The assistant is optional for visitors (bring-your-own key); every page
function works without one. There is no server state and no tracking.

## License

First Opening's own code: Apache-2.0, same as the official runtime it
bundles. Demo providers, names and vacancies in the example config are
fictional.
