// The unitsdb-locale consumption: parsed expressions adapt to the model's
// identities (unitsdb ids only) and render through its formatter against
// the sealed corpus the package ships; the corpus replay is the acceptance.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Unitsdb } from "unitsdb";
import { parse } from "../dist/index.js";
import { Prefix, Unit } from "../dist/model.js";
import { corpus, displayName, expression, format, identity } from "../dist/localization.js";

test("identity adapter maps a parsed prefixed unit to its unitsdb identity", async () => {
  const formula = await parse("unitsml(km)");
  const unit = formula.extractUnits(formula.value)[0];
  assert.deepEqual(identity(unit), { unit: "u:meter", prefix: "p:kilo", power: 1 });
});

test("expression adapter splits a formula into a quotient of products", async () => {
  const formula = await parse("unitsml(kg*m/s^2)");
  const expr = expression(formula);
  assert.deepEqual(expr.numerator.map((id) => `${id.prefix ?? ""}*${id.unit}^${id.power}`),
    ["p:kilo*u:gram^1", "*u:meter^1"]);
  assert.deepEqual(expr.denominator.map((id) => `${id.prefix ?? ""}*${id.unit}^${id.power}`),
    ["*u:second^2"]);
});

test("a parsed expression renders through the corpus", async () => {
  const formula = await parse("unitsml(cm)");
  const form = corpus().forms.find((candidate) =>
    candidate.identity.unit === "u:meter" && candidate.identity.prefix === "p:centi" &&
    candidate.locale === "en" && candidate.width === "long");
  assert.equal(displayName(formula, "en", "long"), form?.display_name);
  assert.equal(format(formula.extractUnits(formula.value)[0], "2", "other", "en", "long"),
    "2 centimeters");
});

// Synthesize the parsed-unit shape the adapter consumes from a corpus
// vector's identity — the reverse of the adapter.
function unitFrom(id: { unit: string; prefix?: string | null; power?: number | string | null }): Unit {
  const record = Unitsdb.findUnitById(id.unit);
  const prefixRecord = id.prefix ? Unitsdb.findPrefixById(id.prefix) : undefined;
  return new Unit(
    record.symbols[0].id,
    id.power ? Number(id.power) : undefined,
    prefixRecord ? new Prefix(prefixRecord.symbols[0].ascii) : undefined,
  );
}

test("corpus replay: every format vector matches the reference runtime", () => {
  const vectors = corpus().vectors.format;
  assert.ok(vectors.length > 800, `expected the full format vector set, got ${vectors.length}`);
  const failures = vectors.flatMap((vector) => {
    const rendered = format(
      unitFrom(vector.identity), vector.number, vector.plural_category,
      vector.locale, vector.width as "long" | "short" | "narrow",
    );
    return rendered === vector.expected ? [] : [`${JSON.stringify(vector.identity)} ${vector.locale} ${vector.width}: ${rendered} != ${vector.expected}`];
  });
  assert.deepEqual(failures, []);
});
