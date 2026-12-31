// Netlify runs this before each build. It builds this site from the last published commit
// and from the new one, and compares them. Exit code 0 skips the build, 1 goes ahead. Any
// doubt goes ahead.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { CACHED_COMMIT_REF: before, COMMIT_REF: after, URL: address } = process.env;
let skip = false;
const work = mkdtempSync(join(tmpdir(), "compare-"));
try {
  const sites = JSON.parse(readFileSync("sites.live.json", "utf8"));
  const folder = Object.keys(sites).find((name) => new URL(sites[name]).origin === new URL(address).origin);
  // The same commit means someone asked for this build by hand.
  if (folder && before && after && before !== after) {
    const built = [before, after].map((commit, i) => {
      const at = join(work, String(i));
      execFileSync("mkdir", [at]);
      execFileSync("tar", ["-x", "-C", at], { input: execFileSync("git", ["archive", commit], { maxBuffer: 1e9 }) });
      execFileSync(process.execPath, ["build-all.mjs", "--live"], { cwd: at, stdio: "pipe" });
      // Compare the helper too: only the marketplace's build holds it.
      const parts = join(at, "compare");
      execFileSync("mkdir", ["-p", parts, join(at, "dist/functions")]);
      execFileSync("cp", ["-r", join(at, "dist", folder), join(parts, "site")]);
      execFileSync("cp", ["-r", join(at, "dist/functions"), join(parts, "functions")]);
      return parts;
    });
    execFileSync("diff", ["-rq", ...built], { stdio: "inherit" });
    skip = true;
    console.log(`Nothing changed in ${folder}, so this build is skipped.`);
  }
} catch (error) {
  console.log(`Building: ${error.status === 1 ? "this site changed" : error.message}`);
}
rmSync(work, { recursive: true, force: true });
process.exitCode = skip ? 0 : 1;
