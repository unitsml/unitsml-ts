// Emits the runtime's per-case parity record over the SHARED
// unitsml-testsuite render corpus (github.com/unitsml/unitsml-testsuite,
// corpora/renders) for the differential parity workflow: the Ruby and
// TypeScript runtimes replay the same pinned corpus and the parity job
// asserts their records are identical. CORPUS_DIR points at the
// checkout; the newest present generation is preferred.
//   CORPUS_DIR=... node scripts/parity-replay.ts > parity.json
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "../dist/index.js";
import { toXml } from "../dist/render.js";
import { toMathmlString } from "../dist/mathml-serialize.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CORPUS_DIR =
  process.env.CORPUS_DIR ??
  join(ROOT, "..", "unitsml-testsuite", "corpora", "renders");
const OUT = process.argv[2];
if (!OUT) {
  console.error("usage: node scripts/parity-replay.ts <out.json>");
  process.exit(2);
}
const corpusFile = ["v7", "v6", "v5", "v4", "v3", "v2", "v1"]
  .map((generation) => (generation === "v1" ? join(CORPUS_DIR, "expected-renders.json") : join(CORPUS_DIR, generation, "expected-renders.json")))
  .find((path) => existsSync(path));
if (!corpusFile) {
  console.error(`no corpus under ${CORPUS_DIR}`);
  process.exit(2);
}
const corpus = JSON.parse(readFileSync(corpusFile, "utf8"));

// Must stay character-for-character identical to the Ruby parity script's
// normalizer: both sides are compared after this reduction.
const NAMED_ENTITIES = {
  micro: "µ", Omega: "Ω", deg: "°", prime: "′",
  minus: "−", sdot: "⋅", amp: "&", lt: "<", gt: ">",
  quot: '"', apos: "'", nbsp: " ",
};

function normalizeXml(xml) {
  // The xml prefix is predefined by XML, so declaring it is a serializer
  // choice: one runtime emits xmlns:xml on an element, the other does not.
  return decodeEntities(
    xml.replace(/>\s+</g, "><").replace(/\s+/g, " ").replace(/"/g, "'")
      .replace(/ xmlns:xml='[^']*'/g, ""),
  ).trim();
}

function decodeEntities(xml) {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) =>
      String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m);
}

const cases = [];
for (const entry of corpus.cases) {
  const record = { input: entry.input, kind: entry.kind };
  if (entry.kind === "ruby_error") {
    record.status = "skipped";
    cases.push(record);
    continue;
  }
  try {
    const formula = await parse(entry.input);
    record.norm_text = formula.normText;
    record.asciimath = formula.toAsciimath();
    record.xml = normalizeXml(await toXml(formula));
    if (entry.renders.mathml !== undefined) {
      record.mathml = normalizeXml(await toMathmlString(formula));
    }
    if (entry.renders.latex !== undefined) record.latex = formula.toLatex();
    if (entry.renders.html !== undefined) record.html = normalizeXml(formula.toHtml());
    if (entry.renders.unicode !== undefined) record.unicode = formula.toUnicode();
    record.status = "ok";
  } catch (error) {
    record.status = "threw";
    record.error = String(error.message);
  }
  cases.push(record);
}

writeFileSync(OUT, JSON.stringify({
  corpus: corpusFile,
  runtime: "unitsml-ts",
  cases,
}, null, 2) + "\n");
console.log(`parity record: ${cases.length} cases -> ${OUT}`);
