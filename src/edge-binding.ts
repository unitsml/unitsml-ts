// Binds the parser and the XML engines every unitsml entry point uses to
// their no-filesystem forms. Workers refuse wasm compiled from bytes at
// runtime, so each engine is imported as a module: asciiunits/edge takes
// its own, and the mml stack's two tiers are the bundles
// scripts/embed-xml-engines.mjs vendors into vendor/.
import * as edgeAsciiUnits from "asciiunits/edge";
import xmlEngine from "../vendor/xml-engine.wasm";
import xmlModel from "../vendor/xml-model.wasm";
import { useAsciiUnits } from "./ascii.js";
import { configureMathml } from "./xml-runtime.js";

useAsciiUnits(edgeAsciiUnits);
// Every MathML render awaits this binding; the catch keeps an init failure
// from surfacing as an unhandled rejection before the first render reports it.
void configureMathml({
  engine: xmlEngine as WebAssembly.Module,
  model: xmlModel as WebAssembly.Module,
}).catch(() => {});
