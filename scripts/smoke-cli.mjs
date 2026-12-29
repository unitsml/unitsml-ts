#!/usr/bin/env node
// Smoke test for bin/unitsml.mjs: spawns the CLI and runs parse, convert
// and lookup round trips (unitsml-ts#58). `runCli` is also used by
// test/cli.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

export function runCli(...args) {
  const result = spawnSync(process.execPath, [join(root, "bin", "unitsml.mjs"), ...args], {
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

async function main() {
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

  const help = runCli("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: unitsml COMMAND \[options\]/);
  assert.match(help.stdout, /parse EXPRESSION/);

  const commandHelp = runCli("help", "convert");
  assert.equal(commandHelp.status, 0);
  assert.match(commandHelp.stdout, /Usage: unitsml convert VALUE UNIT --to TARGET/);

  const versionRun = runCli("version");
  assert.equal(versionRun.status, 0);
  assert.equal(versionRun.stdout.trim(), version);

  const parsed = JSON.parse(runCli("parse", "unitsml(degK)", "--json").stdout);
  assert.equal(parsed.norm_text, "degK");
  assert.equal(parsed.dimension_id, "NISTd5");
  assert.deepEqual(parsed.dimension_vector, { ThermodynamicTemperature: 1 });
  assert.equal(parsed.quantity_kind, "ITS-90 temperature (K)");

  const latex = runCli("parse", "unitsml(m/s)", "--format", "latex", "--json");
  assert.equal(latex.status, 0);
  const latexJson = JSON.parse(latex.stdout);
  assert.equal(latexJson.format, "latex");
  assert.match(latexJson.render, /\\cdot/);

  const converted = runCli("convert", "100", "km/h", "--to", "m/s");
  assert.equal(converted.status, 0);
  assert.equal(converted.stdout.trim(), "250/9 m/s");

  const decimal = runCli("convert", "100", "km/h", "--to", "m/s", "--decimal");
  assert.equal(decimal.stdout.trim(), "27.77777777777778 m/s");

  const spectral = runCli("convert", "500", "nm", "--to", "THz", "--equivalence", "spectral");
  assert.equal(spectral.status, 0);
  assert.equal(spectral.stdout.trim(), "149896229/250000 THz");

  const lookup = runCli("lookup", "degK");
  assert.equal(lookup.status, 0);
  assert.match(lookup.stdout, /unit:      kelvin/);
  assert.match(lookup.stdout, /symbols:   K, degK/);
  assert.match(lookup.stdout, /root:      true/);

  const failed = runCli("convert", "1", "m", "--to", "s");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /unitsml: .*dimension mismatch/);

  const usage = runCli("bogus");
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /unknown command "bogus"/);

  console.log("unitsml CLI smoke: ok");
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
