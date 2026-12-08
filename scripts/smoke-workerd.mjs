// Qualifies the packed package on workerd, the Cloudflare Workers runtime
// (unitsml-ts#19: parse() could not run there while asciiunits read its
// artifact from disk).
//
// 1. packs the package and installs the tarball into a scratch project;
//    asciiunits and unitsdb come from its own declared dependencies
// 2. runs a Worker over the INSTALLED package with `wrangler dev`: wrangler
//    bundles it as `wrangler deploy` would, and its default conditions
//    resolve the bare "unitsml" specifier to unitsml/edge
// 3. bundles a second Worker the way a Vite SSR build does (esbuild, Node
//    conditions, no "workerd"), which selects the Node entry, and runs that
//    bundle with `wrangler dev`
// 4. asserts every check the Workers report
//
// Usage: npm run build && npm run smoke:workerd
// Node only: this is not browser evidence.
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PROBE = join(ROOT, "scripts", "workerd-probe");
// npm is a .cmd shim on Windows; run it through cmd.exe without a shell string.
const run = (args, cwd) =>
  process.platform === "win32"
    ? execFileSync("cmd.exe", ["/d", "/s", "/c", "npm", ...args], { cwd, encoding: "utf8" })
    : execFileSync("npm", args, { cwd, encoding: "utf8" });

// wrangler is a devDependency; the esbuild it depends on is the one its
// bundler uses, so resolve it from wrangler's own location.
const wranglerPackage = createRequire(import.meta.url).resolve("wrangler/package.json");
const wrangler = join(dirname(wranglerPackage), "bin", "wrangler.js");
const wranglerRequire = createRequire(wranglerPackage);
const COMPATIBILITY = {
  // The reporter's settings (asciiunits-ts#15, unitsml-ts#19).
  compatibility_date: "2025-09-06",
  compatibility_flags: ["nodejs_compat"],
};
const env = {
  ...process.env,
  CI: "true",
  WRANGLER_SEND_METRICS: "false",
  XDG_CONFIG_HOME: join(tmpdir(), "unitsml-workerd-xdg"),
};

const scratch = mkdtempSync(join(tmpdir(), "unitsml-workerd-"));
let project;
let failed = 0;
try {
  const [packed] = JSON.parse(run(["pack", "--json", "--pack-destination", scratch], ROOT));
  project = join(scratch, "project");
  mkdirSync(join(project, "src"), { recursive: true });
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({ name: "unitsml-workerd-proof", private: true, type: "module" }),
  );
  run(["install", "--no-audit", "--no-fund", join(scratch, packed.filename)], project);
  for (const name of ["worker.js", "worker-node-entry.js"]) {
    copyFileSync(join(PROBE, name), join(project, "src", name));
  }
  const config = (name, main, extra = {}) =>
    write(`${name}.jsonc`, { name, main, ...COMPATIBILITY, ...extra });

  // 2. What `wrangler deploy` ships.
  const main = config("unitsml-wrangler", "src/worker.js");
  const out = join(scratch, "deploy");
  let size = "";
  try {
    const log = execFileSync(process.execPath, [wrangler, "deploy", "--dry-run", "--outdir", out, "--config", main], {
      cwd: project,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    size = (log.split("\n").find((line) => /Total Upload/.test(line)) ?? "").trim();
  } catch (error) {
    throw new Error(`wrangler deploy --dry-run failed\n${error.stdout}${error.stderr}`);
  }
  const wasmFiles = readdirSync(out).filter((file) => file.endsWith(".wasm")).sort();
  const wasm = wasmFiles.map((file) => readFileSync(join(out, file)));
  // The parsanol engine and the mml stack's two XML engines, all as modules.
  if (wasm.length !== 3 || wasm.some((bytes) => !bytes.subarray(0, 4).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d])))) {
    throw new Error(`the deployable worker does not carry its engines as wasm modules: ${wasmFiles}`);
  }
  failed += await drive("wrangler bundle", main, { mode: "default", checks: 10 });
  console.log(`         ${size}; ${wasm.length} wasm modules uploaded (${wasm.map((bytes) => (bytes.length / 1024).toFixed(0)).join(" + ")} KiB)`);

  // 3. What a Vite SSR build ships: Node conditions, no "workerd".
  const esbuild = await import(pathToFileURL(wranglerRequire.resolve("esbuild")).href);
  const viteLike = join(project, ".vite-like", "worker.js");
  mkdirSync(dirname(viteLike), { recursive: true });
  await esbuild.build({
    entryPoints: [join(project, "src", "worker-node-entry.js")],
    outfile: viteLike,
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    conditions: ["module", "node"],
    // esbuild's neutral platform consults no main fields on its own; a
    // package without an exports map (@xmldom/xmldom) is reached through
    // its main field the way any real bundler reaches it.
    mainFields: ["module", "main"],
    // A Vite SSR build leaves Node builtins and wasm assets to the runtime
    // and the deploy tool; wrangler resolves both (nodejs_compat shims the
    // builtins, and asciiunits/engine.wasm becomes a module).
    external: ["node:*", "*.wasm"],
    logLevel: "silent",
  });
  // Uploaded the way a framework build is: wrangler bundles it again, which
  // is also what turns Node builtins into its compat shims.
  const viteConfig = config("unitsml-vite-like", viteLike);
  failed += await drive("Vite-like bundle", viteConfig, { mode: "node-entry", checks: 7 });
  console.log("         the Node entry selected, engine not embedded");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed === 0 ? 0 : 1);

function write(name, value) {
  const path = join(project, name);
  writeFileSync(path, JSON.stringify(value, null, 2));
  return path;
}

/** Serves a Worker config with `wrangler dev`, fetches it once, checks the report. */
async function drive(label, configPath, expected) {
  const port = await freePort();
  const child = spawn(
    process.execPath,
    [wrangler, "dev", "--config", configPath, "--port", String(port), "--inspector-port", "0"],
    { cwd: project, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" },
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  let report;
  try {
    // wrangler dev listens before the Worker may answer; only the probe's
    // JSON report counts, anything else is kept as the failure text.
    let last = "(no answer)";
    for (let attempt = 0; attempt < 120 && report === undefined; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/`);
        const text = await response.text();
        const candidate = JSON.parse(text);
        if (candidate?.checks) report = candidate;
        else last = `${response.status} ${text.slice(0, 600)}`;
      } catch (error) {
        last = String(error?.cause?.message ?? error?.message).slice(0, 600);
      }
      if (report === undefined) await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (report === undefined) throw new Error(`the Worker never reported: ${last}`);
  } catch (error) {
    console.error(`${label}: ${String(error?.message)}\n${output.split("\n").slice(-25).join("\n")}`);
    return 1;
  } finally {
    // wrangler dev runs workerd as its own child: stop the whole group.
    try {
      process.platform === "win32" ? child.kill() : process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGKILL");
    }
  }
  const passed = report.checks.filter((check) => check.ok).length;
  for (const check of report.checks.filter((c) => !c.ok)) {
    console.error(`  FAIL ${check.name}: ${check.error}`);
  }
  const runtime = report.checks[0]?.detail ?? {};
  const started = report.checks.find((check) => check.detail?.readyMs !== undefined)?.detail;
  console.log(
    `${label}: ${passed}/${expected.checks} checks pass on ${runtime.userAgent}; ` +
      `ready in ${started?.readyMs ?? "-"} ms; import.meta.url ${String(runtime.importMetaUrl).slice(0, 24)}`,
  );
  const shape = report.mode === expected.mode && report.checks.length === expected.checks;
  if (!shape) console.error(`  unexpected report shape: ${JSON.stringify(report).slice(0, 400)}`);
  return passed === expected.checks && shape ? 0 : 1;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}
