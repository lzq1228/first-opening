#!/usr/bin/env node
// Provider Desk Kit generator (First Opening, Phase 3).
// Builds a complete provider desk site from one config file, using the same
// templates as the demo network's three providers.
//
//   node kit/generate.mjs <config.json> <outDir> [--spec-repo <path>] [--with-main]
//
// config.json fields: brand, network (snake_case), origin (where the desk
// will be hosted), provider {id,type,zone,license_no,languages,
// accepts_subsidy,fee_band}, vacancies[] (age_band, spots, subsidy_spots,
// schedule, day_length, available_in_days, valid_days, waitlist_open,
// waitlist_length, notes), networkOrigins {main, provider-a, provider-b,
// provider-c} for peer lists, color (optional).
// --with-main also emits the coordination desk rebuilt with this provider
// in its peer list (local proof that the main desk can query the new desk;
// production joining is the operator adding the origin, see README).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const args = process.argv.slice(2);
const [configPath, outDir] = args;
const specRepo = resolve(args.includes("--spec-repo")
  ? args[args.indexOf("--spec-repo") + 1] : join(ROOT, "..", "spec-repo"));
const withMain = args.includes("--with-main");
if (!configPath || !outDir) {
  console.error("usage: node kit/generate.mjs <config.json> <outDir> [--spec-repo <path>] [--with-main]");
  process.exit(2);
}
const cfg = JSON.parse(readFileSync(configPath, "utf8"));
for (const k of ["brand", "network", "origin", "provider", "vacancies"])
  if (!cfg[k]) { console.error(`config missing ${k}`); process.exit(2); }
if (!/^[a-z][a-z0-9_]*$/.test(cfg.network)) {
  console.error("network must be snake_case"); process.exit(2);
}
if (!existsSync(join(specRepo, "skills", "agentify-website", "runtime"))) {
  console.error(`official runtime not found under ${specRepo} — clone ` +
    "https://github.com/cognizant-ai-labs/agentic-web and pass --spec-repo");
  process.exit(2);
}

const now = Date.now(), DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const data = {
  provider: cfg.provider,
  vacancies: cfg.vacancies.map((v, i) => ({
    id: v.id || `${cfg.network}-${v.age_band}-${i + 1}`,
    age_band: v.age_band,
    spots: v.spots ?? 1,
    subsidy_spots: v.subsidy_spots ?? 0,
    schedule: v.schedule ?? ["mon", "tue", "wed", "thu", "fri"],
    day_length: v.day_length ?? "full",
    available_from: iso(now + (v.available_in_days ?? 14) * DAY).slice(0, 10),
    published_at: iso(now - DAY),
    expires_at: iso(now + (v.valid_days ?? 14) * DAY),
    waitlist_open: v.waitlist_open ?? true,
    waitlist_length: v.waitlist_length ?? 0,
    tour_slots: [2, 4, 6].map((d, j) => ({
      id: `t${j + 1}`, starts_at: iso(now + d * DAY + 17 * 3600000),
      capacity: 2, booked: 0 })),
    notes: v.notes ?? "",
  })),
  generated_at: iso(now),
  demo_seed: cfg.demo_seed ?? true,
};

const work = join(tmpdir(), `fo-kit-${cfg.network}-${process.pid}`);
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "build"), { recursive: true });
for (const f of ["build-sites.mjs", "core.mjs"])
  cpSync(join(ROOT, f), join(work, "build", f));
symlinkSync(specRepo, join(work, "spec-repo"), "dir");
writeFileSync(join(work, "build", "sites.config.json"),
  JSON.stringify({ origins: cfg.networkOrigins ?? {} }, null, 2));
writeFileSync(join(work, "build", "extra-providers.json"), JSON.stringify([{
  dir: "provider-kit", network: cfg.network, brand: cfg.brand,
  color: cfg.color, origin: cfg.origin, data,
}], null, 2));
execFileSync(process.execPath, ["build-sites.mjs"],
  { cwd: join(work, "build"), stdio: "inherit" });

mkdirSync(outDir, { recursive: true });
cpSync(join(work, "build", "sites", "provider-kit"), outDir, { recursive: true });
if (withMain) {
  const mainOut = join(dirname(resolve(outDir)), "main-with-kit-peer");
  cpSync(join(work, "build", "sites", "main"), mainOut, { recursive: true });
  console.log(`main desk with kit peer -> ${mainOut}`);
}
console.log(`provider desk "${cfg.brand}" (${cfg.network}) -> ${outDir}`);
console.log("Next: deploy the folder to any static host at " + cfg.origin +
  " (see kit/README.md), then ask the network operator to add your origin.");
