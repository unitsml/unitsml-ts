// unitsml-ruby spec/unitsml/logarithmic_spec.rb parity: logarithmic level
// conversion through the unitsdb 2.3.0 logarithmic_conversion data
// (unitsml/unitsdb#189).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DimensionMismatchError, InexactPowerError, Quantity } from "../dist/index.js";

async function converted(value: string, from: string, to: string): Promise<string> {
  return (await (await Quantity.parse(value, from)).convertTo(to)).value.toString();
}

test("converts a power level to its reference unit (30 dBm = 1 W)", async () => {
  const result = await (await Quantity.parse("30", "dBm")).convertTo("W");
  assert.equal(result.value.toString(), "1");
  assert.equal(result.formula?.normText, "W");
});

test("converts the reference unit back to the level (1 W = 30 dBm)", async () => {
  assert.equal(await converted("1", "W", "dBm"), "30");
});

test("converts through the reference unit's multiples (1000 mW = 30 dBm)", async () => {
  assert.equal(await converted("1000", "mW", "dBm"), "30");
  assert.equal(await converted("30", "dBm", "mW"), "1000");
});

test("converts a dimensionless ratio level (10 dB = 10)", async () => {
  assert.equal(await converted("10", "dB", "m/m"), "10");
  assert.equal(await converted("10", "m/m", "dB"), "10");
});

test("keeps the relation between the bel and the decibel (10 dB = 1 bel)", async () => {
  assert.equal(await converted("10", "dB", "bel_B"), "1");
  assert.equal(await converted("1", "bel_B", "m/m"), "10");
});

test("converts the neper exactly only when the power is 1", async () => {
  assert.equal(await converted("0", "Np", "m/m"), "1");
});

test("refuses an inexact e-power (1 Np is e, not rational)", async () => {
  await assert.rejects((await Quantity.parse("1", "Np")).convertTo("m/m"), InexactPowerError);
  await assert.rejects((await Quantity.parse("1", "Np")).convertTo("m/m"), /e raised to 1/);
});

test("refuses an inexact power (3 dBm is not rational in W)", async () => {
  await assert.rejects((await Quantity.parse("3", "dBm")).convertTo("W"), InexactPowerError);
  await assert.rejects((await Quantity.parse("3", "dBm")).convertTo("W"), /10 raised to 3\/10/);
});

test("refuses an inexact logarithm (2 W is not a whole number of dBm)", async () => {
  await assert.rejects((await Quantity.parse("2", "W")).convertTo("dBm"), InexactPowerError);
  await assert.rejects((await Quantity.parse("2", "W")).convertTo("dBm"), /base-10 logarithm/);
});

test("refuses a level and a linear unit of another dimension", async () => {
  await assert.rejects((await Quantity.parse("30", "dBm")).convertTo("dB"), DimensionMismatchError);
});

test("reports the reference dimension of a level unit", async () => {
  const level = (await Quantity.parse("30", "dBm")).dimensionVector();
  const watt = (await Quantity.parse("1", "W")).dimensionVector();
  assert.ok(level !== undefined && watt !== undefined);
  assert.deepEqual([...level.entries()].sort(), [...watt.entries()].sort());
});
