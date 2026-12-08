// Writes the two XML-engine wasm bundles the mml stack runs on into
// vendor/, as unitsml's own copies:
//
// - vendor/xml-engine.wasm — the leptris engine tier (parse, serialize)
// - vendor/xml-model.wasm  — the moxml model tier
//
// Both are the files moxml-ts vendors (the dependency behind
// @plurimath/mml); they are copied byte-for-byte and checked against the
// pins in src/xml-pins.ts, so a dependency bump that changes them stops
// the build instead of shipping an unverified engine. unitsml/edge imports
// them as wasm modules — the only form Cloudflare Workers accept — and the
// Node entry reads them when it initializes the engines itself.
//
// Run by `npm run build`, before tsc. dist/ is not cleaned by tsc, so the
// copies survive the compile that follows.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// moxml-ts is @plurimath/mml's dependency: resolve it from there, so the
// script does not depend on where npm hoists it. Neither package exports a
// require condition, so this uses import.meta.resolve with a parent URL.
const mml = import.meta.resolve("@plurimath/mml");
const moxml = import.meta.resolve("moxml-ts", mml);
const vendorOf = join(dirname(dirname(fileURLToPath(moxml))), "vendor");

const { XML_ENGINE_WASM_SHA256, XML_MODEL_WASM_SHA256 } = await import(
  new URL("../src/xml-pins.ts", import.meta.url).href
);

const sha256 = (file) => `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;

const BUNDLES = [
  ["leptris-wasm/leptris_bg.wasm", "xml-engine.wasm", XML_ENGINE_WASM_SHA256, "leptris-v1.9.0"],
  ["moxml-wasm/moxml_bg.wasm", "xml-model.wasm", XML_MODEL_WASM_SHA256, "moxml v0.1.8"],
];

mkdirSync(join(ROOT, "vendor"), { recursive: true });
const lines = ["# Written by scripts/embed-xml-engines.mjs. The mml stack's XML engines,", "# vendored from moxml-ts as wasm modules for unitsml/edge."];
for (const [source, target, pin, release] of BUNDLES) {
  const from = join(vendorOf, source);
  const to = join(ROOT, "vendor", target);
  const digest = sha256(from);
  if (digest !== pin) {
    throw new Error(
      `${source} is ${digest} but src/xml-pins.ts pins ${pin}: the mml stack's ` +
        "engine changed — re-verify it before moving the pin",
    );
  }
  copyFileSync(from, to);
  // (npm does not install moxml-ts's release .pin markers, so the release
  // each bundle came from is stated here rather than read from the package.)
  lines.push(`${target} ${digest} ${release}`);
}
writeFileSync(join(ROOT, "vendor", "XML-ENGINES.txt"), `${lines.join("\n")}\n`);
