// Builds one transport partner's website from its folder in partners/ and the shared files.
// build-all.mjs runs this for every partner. By hand:
//   node partner-kit/build.mjs southline --callers https://my-marketplace.example
// --callers lists the websites that may start a booking. --helper is the address of the
// helper that pays for visitors' AI use: without it, each visitor adds a key.
// --database is a file with the database's addresses: without it, bookings
// stay in the browser.
// --out and --toolkit are optional.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const kit = dirname(fileURLToPath(import.meta.url));
const [partner, ...rest] = process.argv.slice(2);
const option = (name, fallback) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : fallback);
const own = join(kit, "partners", partner || "");
if (!partner || !existsSync(join(own, "partner.json"))) {
  console.error("Name a partner folder, such as: node partner-kit/build.mjs southline");
  process.exit(1);
}
const skill = resolve(option("--toolkit", join(kit, "../toolkit")));
const callers = option("--callers", "http://127.0.0.1:8080").split(",");
const helper = option("--helper", "");
const database = option("--database", "");
const p = JSON.parse(readFileSync(join(own, "partner.json"), "utf8"));
const out = resolve(option("--out", join(kit, "../dist", partner)));
const shared = join(kit, "shared");
const read = (path) => readFileSync(path, "utf8");
const fill = (text, values) => text.replace(/\{\{([A-Z_]+)\}\}/g, (all, key) => (key in values ? values[key] : all));

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "bridge"), { recursive: true });
cpSync(join(shared, "js"), join(out, "js"), { recursive: true });
writeFileSync(join(out, "js/database-config.js"), `// Written by build.mjs. The address is public: the database's own rules protect the data.\nexport const DATABASE = ${database ? JSON.stringify({ rows: JSON.parse(readFileSync(database, "utf8")).rows }) : "null"};\nexport const COMPANY = ${JSON.stringify(partner)};\n`);
cpSync(join(own, "fonts"), join(out, "fonts"), { recursive: true });
cpSync(join(own, "carrier.js"), join(out, "js/carrier.js"));
cpSync(join(own, "favicon.svg"), join(out, "favicon.svg"));
cpSync(join(skill, "runtime"), join(out, "runtime"), { recursive: true });
// Suggest a current Claude model when a visitor pastes a Claude key.
const panel = join(out, "runtime/ui.js");
const panelCode = read(panel);
if (!panelCode.includes('model: "claude-sonnet-4-6"')) {
  console.warn("The runtime's suggested Claude model has changed. Check it in runtime/ui.js.");
}
writeFileSync(panel, panelCode.replace('model: "claude-sonnet-4-6"', 'model: "claude-sonnet-5-6"'));
for (const file of ["site-actions.js", "chat-follow.js"]) {
  cpSync(join(shared, file), join(out, file));
}
for (const file of ["bridge-actions.js", "book-window.js"]) {
  cpSync(join(shared, "bridge", file), join(out, "bridge", file));
}
writeFileSync(join(out, "bridge/callers.js"), `// The websites whose agents may start a booking here, as exact origins.\nexport const BOOKING_CALLERS = ${JSON.stringify(callers)};\n`);

const values = {
  NAME: p.name, NETWORK: p.network, AGENT: p.agent, DESCRIPTION: p.description, OPENING: p.opening, WORK: p.work,
  SAMPLES: JSON.stringify(p.samples), GREETING: p.greeting,
};
const assistant = read(join(skill, "templates/assistant-section.html")).replace(/<!--[\s\S]*?-->\s*/, "")
  .replace("Ask <Site name>", `Ask ${p.name}'s agent`).replace(/<p>TODO:[^<]*<\/p>/, `<p>${p.greeting}</p>`)
  .replace("go to the LLM provider you choose in the settings below.", helper ? "go to Claude, an AI model, through Delivered's server. With your own key, they go to the provider you choose below." : "$&");
writeFileSync(join(out, "index.html"), fill(read(join(own, "index.html")), { ASSISTANT: assistant, BOOK_FORM: read(join(shared, "book-form.html")) }));
writeFileSync(join(out, "desk.html"), fill(read(join(shared, "desk.html")), values));
writeFileSync(join(out, "site.js"), fill(read(join(shared, "site.js")), values));
const theme = read(join(shared, "assistant.css"))
  .replace(/--ns-font: [^;]+/, "--ns-font: inherit")
  .replace(/--ns-primary: [^;]+/, `--ns-primary: ${p.primary}`).replace(/--ns-accent: [^;]+/, `--ns-accent: ${p.accent}`)
  .replace(/--ns-border: [^;]+/, `--ns-border: ${p.border}`).replace("height: 720px", "height: 560px");
writeFileSync(join(out, "styles.css"), `${read(join(own, "styles.css"))}\n${read(join(shared, "desk.css"))}\n${theme}`);
writeFileSync(join(out, `${p.network}.hocon`), fill(read(join(shared, "network.hocon")), values));

const manifest = JSON.parse(read(join(skill, "templates/agent-manifest.json"))
  .replaceAll("<Site name> Assistant", `${p.name} agent`).replaceAll("<network_name>", p.network)
  .replaceAll("<front_agent_name>", p.agent).replaceAll("<protocol_name>", "nsdeploy"));
Object.assign(manifest.networks[0], { description: p.description, sample_queries: p.samples, tags: ["transport", "delivered-partner"] });
manifest.theme.primary = p.primary;
if (helper) {
  Object.assign(manifest.llm_router, { base_url: helper, publisher_funded: true });
}
manifest.actions.agentTools = ["get_service_info", "quote_load", "find_options", "place_booking", "book_load"];
writeFileSync(join(out, "agent-manifest.json"), JSON.stringify(manifest, null, 2));
writeFileSync(join(out, "links.json"), JSON.stringify({ version: 1, networks: { [p.network]: {} } }, null, 2));

// Headers for Netlify and compatible hosts: other sites must be able to read the public files.
const open = ["agent-manifest.json", `${p.network}.network.json`, "links.json", "agent-mcp.json", ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];
writeFileSync(join(out, "_headers"), `${open.map((f) => `/${f}\n  Access-Control-Allow-Origin: *`).join("\n")}\n/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n`);

if (database) {
  writeFileSync(join(out, "_redirects"), `/account-api/* ${JSON.parse(readFileSync(database, "utf8")).accounts}/:splat 200\n`);
}
const built = spawnSync(process.execPath, [join(skill, "scripts/build_network.mjs"), join(out, `${p.network}.hocon`), "--manifest", join(out, "agent-manifest.json")], { stdio: "inherit" });
process.exit(built.status ?? 1);
