import assert from "node:assert/strict";
import { test } from "node:test";
import { Quantity, UcumError, fromUcum, parse, toUcum } from "../dist/index.js";

async function toUcumText(text: string): Promise<string> {
  return toUcum(await parse(text));
}

test("toUcum composes the code from unit and prefix codes, as a product of powers", async () => {
  assert.equal(await toUcumText("kg*m/s^2"), "kg.m.s-2");
  assert.equal(await toUcumText("km/h"), "km.h-1");
  assert.equal(await toUcumText("(m/s)*kg"), "m.s-1.kg");
});

test("toUcum keeps a prefixed unit as its prefix code and unit code", async () => {
  assert.equal(await toUcumText("MHz"), "MHz");
  assert.equal(await toUcumText("um"), "um");
});

test("toUcum writes the UCUM code of the unit behind a symbol", async () => {
  assert.equal(await toUcumText("degC"), "Cel");
  assert.equal(await toUcumText("degK"), "K");
});

test("toUcum writes a power as a plain exponent", async () => {
  assert.equal(await toUcumText("m^2"), "m2");
  assert.equal(await toUcumText("m^2/s"), "m2.s-1");
});

test("toUcum refuses a root, a fractional power and a unit without a code", async () => {
  await assert.rejects(toUcumText("sqrt(Hz)"), /Cannot express Sqrt/);
  await assert.rejects(toUcumText("m^(1/2)"), /exponents are integers/);
  await assert.rejects(toUcumText("rem"), /No UCUM code for the unit "rem"/);
  await assert.rejects(async () => toUcum(await parse("dim_L")), /Cannot express Dimension/);
});

test("fromUcum reads a product with negative exponents", async () => {
  const formula = await fromUcum("kg.m.s-2");

  assert.equal(formula.normText, "kg*m*s^-2");
  assert.equal(formula.toAsciimath(), "kg*m*s^-2");
});

test("fromUcum reads a solidus as the opposite exponent", async () => {
  assert.equal((await fromUcum("km/h")).normText, "km*h^-1");
  assert.equal((await fromUcum("kg.m/s2")).normText, "kg*m*s^-2");
});

test("fromUcum reads a prefix code before a unit code, longest match first", async () => {
  assert.equal((await fromUcum("MHz")).normText, "MHz");
  assert.equal((await fromUcum("um")).normText, "um");
  assert.equal((await fromUcum("min")).normText, "min");
  assert.equal((await fromUcum("cd")).normText, "cd");
  assert.equal((await fromUcum("dam")).normText, "dam");
});

test("fromUcum reads a UCUM code back to the UnitsML symbol", async () => {
  assert.equal((await fromUcum("Cel")).normText, "degC");
  assert.equal((await fromUcum("[degF]")).normText, "degF");
});

test("fromUcum reads an exponent written after the atom", async () => {
  assert.equal((await fromUcum("m2")).normText, "m^2");
  assert.equal((await fromUcum("[degF]2")).normText, "degF^2");
});

test("fromUcum round-trips through toUcum", async () => {
  for (const code of ["kg.m.s-2", "km.h-1", "MHz", "Cel", "[degF]", "m2", "um", "min"]) {
    assert.equal(toUcum(await fromUcum(code)), code, code);
  }
});

test("fromUcum produces a formula the other renders and conversion agree with", async () => {
  const formula = await fromUcum("kg.m.s-2");

  assert.equal(formula.toLatex(), (await parse("kg*m/s^2")).toLatex());
  const newton = await new Quantity(1, formula).convertTo("N");
  assert.ok(newton.value.equals("1"));
});

test("fromUcum refuses an unknown unit, a numeric factor, a broken atom and an empty code", async () => {
  await assert.rejects(fromUcum("bogus"), (error: unknown) => error instanceof UcumError && /Unknown UCUM unit "bogus"/.test(error.message));
  await assert.rejects(fromUcum("10*3.m"), /Unknown UCUM unit "10\*"/);
  await assert.rejects(fromUcum("[degF"), /Unterminated UCUM atom/);
  await assert.rejects(fromUcum(""), /Empty UCUM code/);
});
