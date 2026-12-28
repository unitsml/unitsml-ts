// Replays the SHARED unitsml-testsuite UCUM corpus (github.com/unitsml/
// unitsml-testsuite, corpora/ucum) — the same oracle unitsml-ruby replays
// in spec/unitsml/ucum_corpus_spec.rb, case kind for case kind.
// UCUM_CORPUS_DIR points at the corpus directory; the default expects the
// testsuite cloned as a sibling of this repository.
//
// Every case must run: an unknown kind or a missing corpus is a failure,
// never a skip.
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { UcumError, fromUcum, parse, toUcum } from "../dist/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CORPUS_DIR =
  process.env.UCUM_CORPUS_DIR ?? join(ROOT, "..", "unitsml-testsuite", "corpora", "ucum");
const CORPUS_FILE = join(CORPUS_DIR, "expected-ucum.json");
if (!existsSync(CORPUS_FILE)) {
  console.error(`no UCUM corpus at ${CORPUS_FILE} (set UCUM_CORPUS_DIR)`);
  process.exit(2);
}
const corpus = JSON.parse(readFileSync(CORPUS_FILE, "utf8"));

async function checkToUcum(entry, failures) {
  const actual = toUcum(await parse(entry.expression));
  if (actual !== entry.expected) {
    failures.push(`${entry.id}: expected ${entry.expected}, got ${actual}`);
  }
}

async function checkFromUcum(entry, failures) {
  const formula = await fromUcum(entry.code);
  if (formula.normText !== entry.expected) {
    failures.push(`${entry.id}: expected ${entry.expected}, got ${formula.normText}`);
  }
  if (entry.round_trip) {
    const code = toUcum(formula);
    if (code !== entry.code) failures.push(`${entry.id}: round trip gave ${code}`);
  }
}

async function runErrorOperation(entry) {
  if (entry.direction === "to") {
    toUcum(await parse(entry.expression));
  } else {
    await fromUcum(entry.code);
  }
}

async function checkError(entry, failures) {
  try {
    await runErrorOperation(entry);
    failures.push(`${entry.id}: expected ${entry.error}, nothing raised`);
  } catch (error) {
    if (!(error instanceof UcumError)) {
      failures.push(`${entry.id}: expected ${entry.error}, got ${error?.name}: ${error?.message}`);
    } else if (!new RegExp(entry.matches).test(error.message)) {
      failures.push(
        `${entry.id}: ${JSON.stringify(error.message)} does not match ${JSON.stringify(entry.matches)}`,
      );
    }
  }
}

const CHECKS = {
  to_ucum: checkToUcum,
  from_ucum: checkFromUcum,
  ucum_error: checkError,
};

const failures = [];
const failedCases = new Set();
const kinds = {};
for (const entry of corpus.cases) {
  kinds[entry.kind] = (kinds[entry.kind] ?? 0) + 1;
  const check = CHECKS[entry.kind];
  if (!check) {
    failures.push(`${entry.id}: unknown kind ${JSON.stringify(entry.kind)}`);
    continue;
  }
  const before = failures.length;
  try {
    await check(entry, failures);
  } catch (error) {
    if (failures.length === before) {
      failures.push(`${entry.id}: ${error?.name}: ${error?.message}`);
    }
  }
  if (failures.length > before) failedCases.add(entry.id);
}

const total = corpus.cases.length;
for (const failure of failures) if (failure.includes("unknown kind")) failedCases.add(failure);
console.log(
  `ucum corpus (schema ${corpus.schema}): ${total - failedCases.size}/${total} cases ` +
    `(${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(", ")})`,
);
for (const failure of failures) console.log(`  FAIL ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
