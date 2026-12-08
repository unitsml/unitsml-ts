// Runs on workerd against the INSTALLED unitsml package through the bundle
// `wrangler deploy --dry-run` produces: wrangler's default conditions
// ("workerd", "worker", "browser") resolve the bare "unitsml" specifier to
// unitsml/edge, which binds asciiunits/edge — embedded artifact, engine as a
// wasm module — so parsing needs no filesystem. Reports each check as JSON
// for scripts/smoke-workerd.mjs to assert.
import {
  ArtifactChecksumError,
  Formula,
  ParseError,
  Parser,
  Quantity,
  configureAsciiUnits,
  parse,
  toXml,
} from "unitsml";
import * as edge from "unitsml/edge";
import { toMathmlString } from "unitsml/mathml";

const checks = [];
// The cause chain matters here: the engine's own error sits under ours.
function describe(error) {
  let text = `${error?.name}: ${error?.message}`;
  for (let cause = error?.cause; cause; cause = cause.cause) {
    text += ` <- ${cause.name}: ${String(cause.message).slice(0, 300)}`;
  }
  return text;
}
async function check(name, fn) {
  try {
    const detail = await fn();
    checks.push({ name, ok: true, detail: detail ?? null });
  } catch (error) {
    checks.push({ name, ok: false, error: describe(error) });
  }
}
const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};
const refusal = async (promise, name, pattern) => {
  const error = await promise.then(
    () => null,
    (caught) => caught,
  );
  expect(error?.name === name, `expected ${name}, got ${error?.name}: ${error?.message}`);
  if (pattern) expect(pattern.test(error.message), `message ${error.message} !~ ${pattern}`);
  return error;
};
const corrupt = () => Promise.resolve(new TextEncoder().encode("{}"));

export default {
  async fetch() {
    await check("this is Cloudflare Workers (workerd)", () => {
      expect(navigator.userAgent === "Cloudflare-Workers", navigator.userAgent);
      return { userAgent: navigator.userAgent, importMetaUrl: String(import.meta.url) };
    });
    await check("parse() through the bare specifier", async () => {
      const started = Date.now();
      const formula = await parse("unitsml(mm*s^-2)");
      const readyMs = Date.now() - started;
      expect(formula instanceof Formula, `not a Formula: ${formula?.constructor?.name}`);
      expect(formula.toAsciimath() === "mm*s^-2", formula.toAsciimath());
      return { readyMs };
    });
    await check("division inverts exponents", async () => {
      const ascii = (await parse("unitsml(J/kg*K)")).toAsciimath();
      expect(ascii === "J/kg^-1*K^-1", ascii);
      return ascii;
    });
    await check("toXml renders the UnitsML document", async () => {
      const xml = await toXml(await parse("unitsml(dB)"));
      expect(/<Unit[ >]/.test(xml) && /xml:id="U_NISTu155"/.test(xml), xml.slice(0, 200));
      // The MathMl symbol is the mml stack's document, written on the XML
      // engines unitsml/edge binds as wasm modules.
      expect(/<UnitSymbol type="MathMl">\s*<math [^>]*display="block"/.test(xml), xml.slice(0, 400));
    });
    await check("MathML renders through the mml stack's engine modules", async () => {
      const mathml = await toMathmlString(await parse("unitsml(mm*s^((-2)))"));
      expect(/<msup>\s*<mi mathvariant="normal">s<\/mi>\s*<mrow>\s*<mo>\(<\/mo>\s*<mrow>\s*<mo>−<\/mo>\s*<mn>2<\/mn>/.test(mathml), mathml);
      return mathml.length;
    });
    await check("bad input is a ParseError, not a load error", async () => {
      const error = await refusal(new Parser("10m").parse(), "ParseError");
      return error.message;
    });
    await check("exact conversions and affine offsets", async () => {
      const km = await Quantity.parse("1", "km");
      const m = (await km.convertTo("m")).value.toDecimalString();
      const k = (await (await Quantity.parse("0", "degC")).convertTo("K")).value.toDecimalString();
      expect(m === "1000", m);
      expect(k === "273.15", k);
      return { m, k };
    });
    await check("a corrupt per-call artifact is refused", async () =>
      refusal(parse("m", { artifact: corrupt }), "ArtifactChecksumError"),
    );
    await check("the explicit unitsml/edge entry parses the same", async () => {
      expect((await edge.parse("km"))?.constructor?.name === "Formula", "edge parse failed");
      expect((await edge.parse("mm*s^-2")).toAsciimath() === "mm*s^-2", "edge asciimath differs");
    });
    await check("configureAsciiUnits rebinds the default parser", async () => {
      // configure resolves only once the artifact has verified.
      await refusal(configureAsciiUnits({ artifact: corrupt }), "ArtifactChecksumError");
      await refusal(parse("m"), "ArtifactChecksumError");
      await configureAsciiUnits({});
      expect((await parse("m"))?.constructor?.name === "Formula", "restored parse failed");
    });
    return Response.json({ mode: "default", checks });
  },
};
