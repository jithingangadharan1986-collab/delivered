// Builds all three websites into dist/.
//   node build-all.mjs          for this computer, with the addresses in sites.local.json
//   node build-all.mjs --live   for the web, with the addresses in sites.live.json
// Netlify sets NETLIFY, so its builds always use the live addresses.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const skill = join(root, "toolkit");
const live = process.argv.includes("--live") || Boolean(process.env.NETLIFY);
const read = (path) => readFileSync(path, "utf8");
const sites = JSON.parse(read(join(root, live ? "sites.live.json" : "sites.local.json")));
for (const [folder, address] of Object.entries(sites)) {
  if (!URL.canParse(address) || (live && !address.startsWith("https://"))) {
    console.error(`sites.live.json: the address for ${folder} must be a full https address, such as https://my-site.netlify.app/`);
    process.exit(1);
  }
}
// On Netlify, say so clearly when this site's real address is not in the list: the three
// sites could not find each other.
if (process.env.NETLIFY && process.env.URL && !Object.values(sites).some((address) => new URL(address).origin === new URL(process.env.URL).origin)) {
  console.warn(`\nCHECK THIS: this site is at ${process.env.URL}, but sites.live.json does not list that address. Correct sites.live.json in GitHub, or rename the site in Netlify.\n`);
}
const run = (args) => {
  const done = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (done.status !== 0) {
    process.exit(done.status ?? 1);
  }
};

const partners = Object.entries(sites).filter(([folder]) => folder !== "marketplace").map(([folder, address]) => {
  const own = JSON.parse(read(join(root, "partner-kit/partners", folder, "partner.json")));
  const url = new URL(address).href;
  return { folder, name: own.name, url, origin: new URL(url).origin, agent: `${url}${own.network}` };
});
const callers = new URL(sites.marketplace).origin;
// On the web, helper/ai.mjs pays for visitors' AI use. On this computer, add your own key.
const helper = live ? new URL("api/ai/v1", sites.marketplace).href : process.env.DELIVERED_HELPER || "";
// Accounts and bookings use the shared database on the web. On this computer they stay in
// the browser, unless DELIVERED_DATABASE is set, so that tests do not fill the real one.
const database = live || process.env.DELIVERED_DATABASE ? join(root, "database/database.json") : "";
for (const partner of partners) {
  run([join(root, "partner-kit/build.mjs"), partner.folder, "--toolkit", skill, "--out", join(root, "dist", partner.folder), "--callers", callers, ...(helper ? ["--helper", helper] : []), ...(database ? ["--database", database] : [])]);
}

// The marketplace
const from = join(root, "marketplace-src");
const out = join(root, "dist/marketplace");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const item of ["js", "fonts", "favicon.svg", "site.js", "site-actions.js"]) {
  cpSync(join(from, item), join(out, item), { recursive: true });
}
cpSync(join(root, "partner-kit/shared/chat-follow.js"), join(out, "chat-follow.js"));
writeFileSync(join(out, "js/database-config.js"), `// Written by build-all.mjs. The address is public: the database's own rules protect the data.\nexport const DATABASE = ${database ? JSON.stringify({ rows: JSON.parse(read(database)).rows }) : "null"};\nexport const COMPANY = "delivered";\n`);
for (const file of ["contact.js", "key-check.js", "ai-retry.js", "database.js"]) {
  cpSync(join(root, "partner-kit/shared/js", file), join(out, "js", file));
}
cpSync(join(skill, "runtime"), join(out, "runtime"), { recursive: true });
const panel = join(out, "runtime/ui.js");
writeFileSync(panel, read(panel).replace('model: "claude-sonnet-4-6"', 'model: "claude-sonnet-5-6"'));

const cities = read(join(root, "partner-kit/shared/js/cities.js")).match(/export const CITIES = (\[[^\]]+\]);/)[1];
writeFileSync(join(out, "js/network.js"), `// Written by build-all.mjs from the address list.\nexport const CITIES = ${cities};\nexport const PARTNERS = ${JSON.stringify(partners.map(({ name, url }) => ({ name, url })), null, 2)};\n`);

const samples = [
  "Move 1,500 kg of auto parts from Bengaluru to Chennai, ready next Wednesday and there by Friday.",
  "Can you find something cheaper if Saturday is fine?",
  "Will you take 40 cartons of perfume to Hyderabad?",
  "Send 300 kg of cotton sarees from Chennai to Mumbai within a week, under ₹12,000.",
];
const assistant = read(join(skill, "templates/assistant-section.html")).replace(/<!--[\s\S]*?-->\s*/, "")
  .replace("Ask <Site name>", "Plan it with our agent")
  .replace(/<p>TODO:[^<]*<\/p>/, "<p>Our agent asks only the partners you allow, and you confirm every booking yourself.</p>")
  .replace("go to the LLM provider you choose in the settings below.", helper ? "go to Claude, an AI model, through our server. With your own key, they go to the provider you choose below." : "$&")
  .replace('<div data-ns-slot="settings"></div>', '<div id="plans" role="region" aria-label="Your plans" hidden></div>\n    <div data-ns-slot="settings"></div>');
writeFileSync(join(out, "index.html"), read(join(from, "index.html")).replace("{{ASSISTANT}}", () => assistant));
const theme = read(join(root, "partner-kit/shared/assistant.css"))
  .replace(/--ns-font: [^;]+/, "--ns-font: inherit").replace(/--ns-primary: [^;]+/, "--ns-primary: #0B5D3F")
  .replace(/--ns-accent: [^;]+/, "--ns-accent: #0B5D3F").replace(/--ns-border: [^;]+/, "--ns-border: #CBD4CF").replace("height: 720px", "height: 560px");
writeFileSync(join(out, "styles.css"), `${read(join(from, "styles.css"))}\n${theme}`);

const tools = ["cargo_checker", "website_get_shipping_rules", "website_make_plans", "website_use_contact_details", "website_save_booking", ...partners.map((partner) => partner.agent)];
writeFileSync(join(out, "delivered.hocon"), read(join(from, "network.hocon"))
  .replace("{{SAMPLES}}", () => JSON.stringify(samples))
  .replace("{{LABELS}}", () => JSON.stringify(Object.fromEntries(partners.map((partner) => [partner.agent, partner.name]))))
  .replace("{{PARTNERS}}", () => partners.map((partner) => partner.agent.split("/").at(-1)).join(" and "))
  .replace("{{TOOLS}}", () => JSON.stringify(tools)));

const manifest = JSON.parse(read(join(skill, "templates/agent-manifest.json")).replaceAll("<Site name> Assistant", "Delivered")
  .replaceAll("<network_name>", "delivered").replaceAll("<front_agent_name>", "delivered_planner").replaceAll("<protocol_name>", "nsdeploy"));
Object.assign(manifest.networks[0], { description: "Plan a shipment with independent transport companies, and book it when you approve.", sample_queries: samples, tags: ["logistics", "marketplace"] });
manifest.theme.primary = "#0B5D3F";
if (helper) {
  Object.assign(manifest.llm_router, { base_url: helper, publisher_funded: true });
}
manifest.allowed_peers = [...new Set(partners.map((partner) => partner.origin))];
manifest.peer_policy.note = "Calls the transport partners in allowed_peers after the visitor agrees.";
manifest.actions.agentTools = ["get_shipping_rules", "make_plans", "use_contact_details", "save_booking"];
writeFileSync(join(out, "agent-manifest.json"), JSON.stringify(manifest, null, 2));
writeFileSync(join(out, "links.json"), JSON.stringify({ version: 1, networks: { delivered: {} } }, null, 2));
const open = ["agent-manifest.json", "delivered.network.json", "links.json", "agent-mcp.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];
writeFileSync(join(out, "_headers"), `${open.map((file) => `/${file}\n  Access-Control-Allow-Origin: *`).join("\n")}\n/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n`);
if (database) {
  writeFileSync(join(out, "_redirects"), `/account-api/* ${JSON.parse(read(database)).accounts}/:splat 200\n`);
}
run([join(skill, "scripts/build_network.mjs"), join(out, "delivered.hocon"), "--manifest", join(out, "agent-manifest.json")]);

// The helper goes only to the marketplace's site. The other two get an empty folder.
const functions = join(root, "dist/functions");
rmSync(functions, { recursive: true, force: true });
mkdirSync(functions, { recursive: true });
const here = process.env.NETLIFY ? process.env.URL : sites.marketplace;
if (helper && here && new URL(here).origin === callers) {
  const agents = ["You are the shipment planner for Delivered", "You check cargo for Delivered.",
    ...partners.map(({ folder }) => JSON.parse(read(join(root, "partner-kit/partners", folder, "partner.json"))).opening)];
  writeFileSync(join(functions, "ai.mjs"), read(join(root, "helper/ai.mjs"))
    .replace("const SITES = [];", () => `const SITES = ${JSON.stringify(Object.values(sites).map((address) => new URL(address).origin))};`)
    .replace("const AGENTS = [];", () => `const AGENTS = ${JSON.stringify(agents)};`));
}
console.log(`\nBuilt the three websites in dist/ for ${live ? "the web" : "this computer"}.`);
