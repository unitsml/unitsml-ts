// Runs on workerd against the INSTALLED unitsml package through a bundle
// built the way a Vite SSR build builds it (esbuild, Node conditions, no
// "workerd"): the bare "unitsml" specifier resolves to the Node entry,
// whose parser engine reads wasm from disk. Importing must stay side-effect
// free, the failure must be a typed error that names unitsml's remedies, and
// a caller who supplies the engine as a wasm module must parse. Reports each
// check as JSON for scripts/smoke-workerd.mjs to assert.
import { MathmlEngineLoadError, Parser, configureAsciiUnits, configureMathml, parse, toXml } from "unitsml";
import { toMathmlString } from "unitsml/mathml";
// Left to the next bundler (wrangler), which turns them into modules.
import engine from "asciiunits/engine.wasm";
import xmlEngine from "unitsml/xml-engine.wasm";
import xmlModel from "unitsml/xml-model.wasm";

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

export default {
  async fetch() {
    await check("importing the Node entry on workerd did not throw", () => {
      expect(typeof parse === "function", "no parse export");
      return { userAgent: navigator.userAgent, importMetaUrl: String(import.meta.url) };
    });
    await check("parse() without options is a typed load error naming the remedies", async () => {
      const error = await parse("mm*s^-2").then(
        () => null,
        (caught) => caught,
      );
      expect(error?.name === "ArtifactLoadError", `expected ArtifactLoadError, got ${error?.name}: ${error?.message}`);
      expect(/unitsml\/edge/.test(error.message), `no unitsml remedy in: ${error.message}`);
      expect(/configureAsciiUnits/.test(error.message), `no configure remedy in: ${error.message}`);
      expect(/Cloudflare Workers/.test(error.message), `no diagnosis in: ${error.message}`);
      return error.message;
    });
    await check("the same error is reported on every call", async () => {
      const first = await parse("m").then(() => null, (caught) => caught);
      const again = await parse("m").then(() => null, (caught) => caught);
      expect(first?.message === again?.message, `${first?.message} != ${again?.message}`);
    });
    await check("a corrupt artifact is refused before any engine is needed", async () => {
      const error = await parse("m", {
        artifact: () => Promise.resolve(new TextEncoder().encode("{}")),
      }).then(() => null, (caught) => caught);
      expect(error?.name === "ArtifactChecksumError", `got ${error?.name}: ${error?.message}`);
    });
    await check("configureAsciiUnits with the engine module makes the Node entry parse", async () => {
      expect(engine instanceof WebAssembly.Module, "the engine import is not a module");
      await configureAsciiUnits({ wasm: engine });
      const formula = await parse("unitsml(mm*s^-2)");
      expect(formula?.toAsciimath() === "mm*s^-2", "supplied-module parse failed");
      const bad = await new Parser("10m").parse().then(
        () => null,
        (caught) => caught,
      );
      expect(bad?.name === "ParseError", "10m accepted");
    });
    await check("toXml before the XML engines are bound is a typed load error naming the remedies", async () => {
      const formula = await parse("unitsml(dB)");
      const error = await toXml(formula).then(
        () => null,
        (caught) => caught,
      );
      expect(error?.name === "MathmlEngineLoadError", `expected MathmlEngineLoadError, got ${error?.name}: ${error?.message}`);
      expect(/unitsml\/edge/.test(error.message), `no unitsml remedy in: ${error.message}`);
      expect(/configureMathml/.test(error.message), `no configure remedy in: ${error.message}`);
      expect(/Cloudflare Workers/.test(error.message), `no diagnosis in: ${error.message}`);
      return error.message;
    });
    await check("configureMathml with the engine modules makes toXml and MathML render", async () => {
      expect(xmlEngine instanceof WebAssembly.Module, "the xml-engine import is not a module");
      expect(xmlModel instanceof WebAssembly.Module, "the xml-model import is not a module");
      await configureMathml({ engine: xmlEngine, model: xmlModel });
      const formula = await parse("unitsml(dB)");
      const xml = await toXml(formula);
      expect(/<UnitSymbol type="MathMl">\s*<math [^>]*display="block"/.test(xml), xml.slice(0, 400));
      const mathml = await toMathmlString(formula);
      expect(/<mi mathvariant="normal">dB<\/mi>/.test(mathml), mathml);
      return mathml.length;
    });
    return Response.json({ mode: "node-entry", checks });
  },
};
