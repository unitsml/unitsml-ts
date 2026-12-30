// Reproducible unitsml-ts benchmark: cold start, parse, render (UnitsML XML,
// MathML, LaTeX, AsciiMath, Unicode, HTML), canonical / equivalence /
// logarithmic conversion and UCUM throughput, and memory.
//
//   node scripts/benchmark.mjs [rounds [cold-samples]]
//
// One round is one pass over the 10-expression input corpora, so the default
// 1000 rounds is 10_000 operations per throughput row (8_000 on the 8-pair
// logarithmic row). Cold start is the median of 5 fresh processes. Every run
// prints the versions and hardware it measured with; the numbers quoted in
// README.md come from this script (nightly, informational — never a gate).
//
// Build first: the script imports the compiled runtime from dist/.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { cpus, availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST_URL = pathToFileURL(join(ROOT, "dist", "index.js")).href;
if (!existsSync(join(ROOT, "dist", "index.js"))) {
  console.error("dist/index.js is missing — run `npm run build` first");
  process.exit(2);
}
const { parse, Quantity, toXml, toUcum, fromUcum } = await import(DIST_URL);
const { toMathmlString } = await import(
  pathToFileURL(join(ROOT, "dist", "mathml-serialize.js")).href
);

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const positional = args.filter((flag) => !flag.startsWith("--"));
const rounds = Number(positional[0] ?? (quick ? 10 : 1000));
const coldSamples = Number(positional[1] ?? (quick ? 2 : 5));
if (!Number.isInteger(rounds) || rounds < 1 || !Number.isInteger(coldSamples) || coldSamples < 1) {
  console.error("usage: node scripts/benchmark.mjs [rounds [cold-samples]] [--quick]");
  process.exit(2);
}

const PARSE_CORPUS = ["m", "kg*m/s^2", "degC", "mol/(m^2*s)", "km/h", "nm", "THz", "J", "K", "degK"];
const CONVERSIONS = [
  ["km/h", "m/s"],
  ["nm", "m"],
  ["THz", "Hz"],
  ["J", "N*m"],
  ["kg", "g"],
  ["K", "degC"],
  ["degC", "K"],
  ["m/s", "km/h"],
  ["cm^-1", "m^-1"],
  ["GHz", "Hz"],
];
const EQUIVALENCES = [
  ["nm", "THz", "spectral"],
  ["nm", "J", "spectral"],
  ["cm^-1", "GHz", "spectral"],
  ["THz", "J", "spectral"],
  ["kg", "J", "mass_energy"],
  ["J", "kg", "mass_energy"],
  ["K", "J", "temperature_energy"],
  ["degC", "J", "temperature_energy"],
  ["J", "K", "temperature_energy"],
  ["m", "m", "spectral"],
];
const LOGARITHMIC = [
  ["30", "dBm", "W"],
  ["1", "W", "dBm"],
  ["1000", "mW", "dBm"],
  ["30", "dBm", "mW"],
  ["10", "dB", "m/m"],
  ["10", "m/m", "dB"],
  ["10", "dB", "bel_B"],
  ["1", "bel_B", "m/m"],
];
const UCUM_TO = ["kg*m/s^2", "km/h", "MHz", "um", "degC", "degK", "m^2", "N", "mol/(m^2*s)", "J"];
const UCUM_FROM = ["kg.m.s-2", "km.h-1", "MHz", "Cel", "[degF]", "m2", "um", "min", "K", "N"];

function rssMb() {
  return process.memoryUsage().rss / (1024 * 1024);
}

function probe(args) {
  return execFileSync(process.execPath, args, { encoding: "utf8" });
}

function coldStart(args, samples) {
  const timings = [];
  for (let sample = 0; sample < samples; sample++) {
    const started = process.hrtime.bigint();
    probe(args);
    timings.push(Number(process.hrtime.bigint() - started) / 1e9);
  }
  timings.sort((a, b) => a - b);
  return timings[Math.floor(timings.length / 2)];
}

async function throughput(label, operationsPerRound, rounds, fn) {
  // Warm up the JIT and any lazy engines for this row before timing it.
  const warmup = Math.min(rounds, 10);
  for (let round = 0; round < warmup; round++) {
    const pending = fn();
    if (pending !== undefined) await pending;
  }
  const rss = rssMb();
  const started = process.hrtime.bigint();
  for (let round = 0; round < rounds; round++) {
    const pending = fn();
    if (pending !== undefined) await pending;
  }
  const elapsed = Number(process.hrtime.bigint() - started) / 1e9;
  const operations = operationsPerRound * rounds;
  console.log(
    `${label.padEnd(26)} ${String(operations).padStart(6)} ops ` +
      `${elapsed.toFixed(3).padStart(7)} s ` +
      `${String(Math.round(operations / elapsed)).padStart(9)} ops/s ` +
      `${(elapsed / operations * 1e6).toFixed(1).padStart(8)} us/op ` +
      `${rss.toFixed(1).padStart(8)} MB`,
  );
}

function unitsmlVersion() {
  try {
    return JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function dependencyVersion(name) {
  try {
    return (
      JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")).version ??
      "unknown"
    );
  } catch {
    return "unknown";
  }
}

const cpuModel = cpus()[0]?.model ?? "unknown cpu";

console.log(
  `unitsml ${unitsmlVersion()}, unitsdb ${dependencyVersion("unitsdb")}, ` +
    `asciiunits ${dependencyVersion("asciiunits")}, @plurimath/mml ${dependencyVersion("@plurimath/mml")}, ` +
    `node ${process.version} (${process.platform} ${process.arch}), ${rounds} rounds`,
);
console.log(`hardware: ${cpuModel} x ${availableParallelism()} cores`);
console.log();

const moduleFlag = "--input-type=module";
const load = `const m = await import(${JSON.stringify(DIST_URL)});`;
const importCode = `await import(${JSON.stringify(DIST_URL)})`;
const parseCode = `${load} await m.parse("kg*m/s^2")`;
const xmlCode = `${load} await m.toXml(await m.parse("kg*m/s^2"))`;
const rssCode = `${load} await m.parse("kg*m/s^2"); console.log(process.memoryUsage().rss)`;
const interpreter = coldStart(["-e", ""], coldSamples);
const importing = coldStart([moduleFlag, "-e", importCode], coldSamples);
const firstParse = coldStart([moduleFlag, "-e", parseCode], coldSamples);
const firstXml = coldStart([moduleFlag, "-e", xmlCode], coldSamples);
const loadedRss = Number(probe([moduleFlag, "-e", rssCode])) / (1024 * 1024);
console.log(
  `cold start: interpreter ${interpreter.toFixed(3)} s, import ${importing.toFixed(3)} s, ` +
    `import + first parse (grammar artifact, engine) ${firstParse.toFixed(3)} s, ` +
    `import + first toXml (MathML engines) ${firstXml.toFixed(3)} s, ` +
    `RSS after load ${loadedRss.toFixed(1)} MB`,
);
console.log();

// The conversion rows call the public string-target convertTo, as
// unitsml-ruby's benchmark does, so parsing the target is part of the work.
const formulas = [];
for (const text of PARSE_CORPUS) formulas.push(await parse(text));
const quantities = [];
for (const [from, to] of CONVERSIONS) quantities.push([await Quantity.parse(42, from), to]);
const equivalents = [];
for (const [from, to, equivalence] of EQUIVALENCES) {
  equivalents.push([await Quantity.parse(42, from), to, equivalence]);
}
const levels = [];
for (const [value, from, to] of LOGARITHMIC) {
  levels.push([await Quantity.parse(value, from), to]);
}
const ucumFormulas = [];
for (const text of UCUM_TO) ucumFormulas.push(await parse(text));

await throughput("parse", PARSE_CORPUS.length, rounds, async () => {
  for (const text of PARSE_CORPUS) await parse(text);
});
await throughput("render LaTeX", formulas.length, rounds, () => {
  for (const formula of formulas) formula.toLatex();
});
await throughput("render AsciiMath", formulas.length, rounds, () => {
  for (const formula of formulas) formula.toAsciimath();
});
await throughput("render Unicode", formulas.length, rounds, () => {
  for (const formula of formulas) formula.toUnicode();
});
await throughput("render HTML", formulas.length, rounds, () => {
  for (const formula of formulas) formula.toHtml();
});
await throughput("render MathML", formulas.length, rounds, async () => {
  for (const formula of formulas) await toMathmlString(formula);
});
await throughput("render UnitsML XML", formulas.length, rounds, async () => {
  for (const formula of formulas) await toXml(formula);
});
await throughput("convert (canonical)", quantities.length, rounds, async () => {
  for (const [quantity, target] of quantities) await quantity.convertTo(target);
});
await throughput("convert (equivalence)", equivalents.length, rounds, async () => {
  for (const [quantity, target, equivalence] of equivalents) {
    await quantity.convertTo(target, { equivalence });
  }
});
await throughput("convert (logarithmic)", levels.length, rounds, async () => {
  for (const [quantity, target] of levels) await quantity.convertTo(target);
});
await throughput("toUcum", ucumFormulas.length, rounds, () => {
  for (const formula of ucumFormulas) toUcum(formula);
});
await throughput("fromUcum", UCUM_FROM.length, rounds, async () => {
  for (const code of UCUM_FROM) await fromUcum(code);
});
