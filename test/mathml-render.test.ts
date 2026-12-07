// The mml-backed MathML string renderer (unitsml/mathml): parity with the
// unitsml-ruby conv specs for the shapes the shared corpus does not pin
// individually here — decibel, dimension fragments, exponent fencing,
// prefix entities and the unitsml(...) extras. The full 89-input corpus
// replay runs via `npm run replay` (CI).
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "../dist/index.js";
import { toMathmlString, mathmlModel } from "../dist/mathml-serialize.js";
import { normalizeXml } from "./helpers/xml.ts";

test("renders the database's decibel symbol", async () => {
  const mathml = await toMathmlString(await parse("unitsml(dB)"));
  assert.equal(
    normalizeXml(mathml),
    normalizeXml(
      `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
        <mi mathvariant="normal">dB</mi>
      </math>`,
    ),
  );
});

test("fences exponent numerators in msup like unitsml-ruby", async () => {
  const mathml = await toMathmlString(await parse("unitsml(mm*s^((-2)))"));
  assert.equal(
    normalizeXml(mathml),
    normalizeXml(
      `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
        <mi mathvariant="normal">mm</mi>
        <mo>&#x22c5;</mo>
        <msup>
          <mi mathvariant="normal">s</mi>
          <mrow>
            <mo>(</mo>
            <mrow><mo>&#x2212;</mo><mn>2</mn></mrow>
            <mo>)</mo>
          </mrow>
        </msup>
      </math>`,
    ),
  );
});

test("renders dimension fragments with their stored mathvariant", async () => {
  const mathml = await toMathmlString(await parse("unitsml(dim_Theta dim_L)"));
  assert.match(normalizeXml(mathml), /<mi mathvariant=.sans-serif.>Θ<\/mi>/);
  assert.match(normalizeXml(mathml), /<mi mathvariant=.sans-serif.>L<\/mi>/);
});

test("decodes the prefix entity to the character", async () => {
  const mathml = await toMathmlString(await parse("unitsml(um)"));
  assert.match(normalizeXml(mathml), /<mi mathvariant=.normal.>µm<\/mi>/);
});

test("the multiplier option reaches the mo separator", async () => {
  const mathml = await toMathmlString(
    await parse("unitsml(s*m, multiplier: xx)"),
  );
  assert.match(normalizeXml(mathml), /<mo>xx<\/mo>/);
});

test("space multiplier widens the separator", async () => {
  const mathml = await toMathmlString(
    await parse("unitsml(s*m, multiplier: space)"),
  );
  assert.match(normalizeXml(mathml), /<mo rspace=.thickmathspace.>&#x2062;<\/mo>|<mo rspace=.thickmathspace.>⁢<\/mo>/);
});

test("mathmlModel returns the generated mml v4 math instance", async () => {
  const model = mathmlModel((await parse("unitsml(mm)")).toMathml());
  assert.equal(model.constructor.modelId, "Mml::V4::Math@mml_v4");
  assert.equal(model.display, "block");
});
