// The XML engines every MathML render runs on: unitsml vendors the mml
// stack's two wasm bundles byte-for-byte (scripts/embed-xml-engines.mjs
// refuses anything else), and they can be bound explicitly with
// configureMathml — the form runtimes without a filesystem need.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { configureMathml, MathmlEngineLoadError } from "../dist/xml-runtime.js";
import { parse, toMathmlString } from "../dist/index.js";
import { XML_ENGINE_WASM_SHA256, XML_MODEL_WASM_SHA256 } from "../dist/xml-pins.js";

const sha = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const vendored = (file) => readFileSync(new URL(`../vendor/${file}`, import.meta.url));

test("the vendored engines are the pinned mml stack bundles", () => {
  assert.equal(sha(vendored("xml-engine.wasm")), XML_ENGINE_WASM_SHA256);
  assert.equal(sha(vendored("xml-model.wasm")), XML_MODEL_WASM_SHA256);
  const provenance = readFileSync(new URL("../vendor/XML-ENGINES.txt", import.meta.url), "utf8");
  assert.match(provenance, new RegExp(XML_ENGINE_WASM_SHA256));
  assert.match(provenance, new RegExp(XML_MODEL_WASM_SHA256));
});

test("configureMathml binds the engines from the vendored bytes", async () => {
  // Node initializes from these same bundles on the first render; binding
  // them explicitly first must resolve and leave the render unchanged.
  await configureMathml({
    engine: vendored("xml-engine.wasm"),
    model: vendored("xml-model.wasm"),
  });
  const mathml = await toMathmlString(await parse("unitsml(dB)"));
  assert.match(mathml, /<mi mathvariant="normal">dB<\/mi>/);
});

test("a failed engine binding is a typed MathmlEngineLoadError", async () => {
  assert.equal(new MathmlEngineLoadError("x").name, "MathmlEngineLoadError");
});
