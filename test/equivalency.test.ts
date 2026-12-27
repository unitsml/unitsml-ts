import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BOLTZMANN_CONSTANT,
  ConversionError,
  PLANCK_CONSTANT,
  Quantity,
  Rational,
  SPEED_OF_LIGHT,
} from "../dist/index.js";

function convert(value: string, unit: string, target: string, equivalence: string): Promise<Quantity> {
  return Quantity.parse(value, unit).then((quantity) => quantity.convertTo(target, { equivalence }));
}

test("spectral: 500 nm converts to THz, J and cm^-1", async () => {
  const thz = await convert("500", "nm", "THz", "spectral");
  assert.equal(thz.value.toString(), "149896229/250000");
  assert.equal(thz.normText, "THz");

  const joule = await convert("500", "nm", "J", "spectral");
  const expected = PLANCK_CONSTANT.mul(SPEED_OF_LIGHT).div(Rational.parse("5e-7"));
  assert.equal(joule.value.toString(), expected.toString());

  const wavenumber = await convert("500", "nm", "cm^-1", "spectral");
  assert.equal(wavenumber.value.toString(), "20000");
});

test("spectral: energy, frequency and wavenumber interchange exactly", async () => {
  const perCm = await convert("1", "J", "cm^-1", "spectral");
  assert.equal(perCm.value.toString(), Rational.ONE.div(Rational.from(100).mul(PLANCK_CONSTANT).mul(SPEED_OF_LIGHT)).toString());

  const ghz = await convert("1", "cm^-1", "GHz", "spectral");
  assert.equal(ghz.value.toString(), "149896229/5000000");

  const joule = await convert("1", "GHz", "J", "spectral");
  assert.equal(joule.value.toString(), PLANCK_CONSTANT.mul(Rational.from(10).pow(9)).toString());
});

test("mass_energy: E = mc^2 both ways", async () => {
  const energy = await convert("1", "kg", "J", "mass_energy");
  assert.equal(energy.value.toString(), "89875517873681764");

  const mass = await convert("1", "J", "kg", "mass_energy");
  assert.equal(mass.value.toString(), Rational.ONE.div(SPEED_OF_LIGHT.pow(2)).toString());
});

test("temperature_energy: E = k_B T and the degC affine offset", async () => {
  const energy = await convert("1", "K", "J", "temperature_energy");
  assert.equal(energy.value.toString(), BOLTZMANN_CONSTANT.toString());

  const celsius = await convert("20", "degC", "J", "temperature_energy");
  const kelvin = await convert("293.15", "K", "J", "temperature_energy");
  assert.equal(celsius.value.toString(), kelvin.value.toString());

  const temperature = await convert("1", "J", "K", "temperature_energy");
  assert.equal(temperature.value.toString(), Rational.ONE.div(BOLTZMANN_CONSTANT).toString());
});

test("equivalence gates: same dimension, unrelated pair, unclassifiable, unknown, difference", async () => {
  const same = await convert("500", "nm", "nm", "spectral");
  assert.equal(same.value.toString(), "500");
  const plain = await convert("1", "km", "m", "mass_energy");
  assert.equal(plain.value.toString(), "1000");

  await assert.rejects(convert("1", "kg", "J", "spectral"), /spectral equivalence does not relate mass and energy/);
  await assert.rejects(convert("1", "kg", "K", "mass_energy"), /mass_energy equivalence does not relate mass and temperature/);
  await assert.rejects(convert("1", "m/s", "J", "mass_energy"), /cannot classify the dimensions/);
  await assert.rejects(convert("1", "m", "s", "thermal"), /unknown equivalence "thermal"/);

  const hot = await Quantity.parse("25", "degC");
  const cold = await Quantity.parse("20", "degC");
  const difference = hot.minus(cold);
  assert.equal(difference.scale, "difference");
  await assert.rejects(
    difference.convertTo("J", { equivalence: "temperature_energy" }),
    /applies to absolute quantities, not differences/,
  );
});

test("an equivalency result is a fresh ratio quantity with the target unit", async () => {
  const result = await convert("500", "nm", "THz", "spectral");
  assert.equal(result.scale, "ratio");
  assert.equal(result.normText, "THz");
  assert.equal(result.kind, undefined);
});
