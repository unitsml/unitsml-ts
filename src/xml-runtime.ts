// The XML engines behind every MathML render and, through it, every UnitsML
// document: the mml stack serializes on moxml-ts, whose two wasm tiers
// initialize differently per runtime. This module is the one place that
// decides. Node reads this package's vendored bundles; a browser lets moxml
// fetch its own; a runtime without a filesystem (Cloudflare Workers) must be
// given the modules — unitsml/edge binds them, or the caller does through
// configureMathml.
import { initEngine, initModel } from "@plurimath/mml";

/** A wasm tier as a precompiled module (Workers, bundlers) or its bytes. */
export type XmlWasmInput = WebAssembly.Module | BufferSource;

export interface MathmlOptions {
  /** The leptris engine tier (parse, serialize). */
  engine?: XmlWasmInput;
  /** The moxml model tier. */
  model?: XmlWasmInput;
}

export class MathmlEngineLoadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MathmlEngineLoadError";
  }
}

const HELP =
  "It reads its wasm from this package on disk, so it needs a filesystem " +
  "and an unbundled unitsml. On a runtime without one (Cloudflare Workers, " +
  "Deno Deploy, a bundler) use the unitsml/edge entry, or pass the wasm " +
  "modules: configureMathml({ engine, model }).";

/** True on Cloudflare Workers (workerd), for the engine error's diagnosis. */
function isWorkerd(): boolean {
  return globalThis.navigator?.userAgent === "Cloudflare-Workers";
}

let ready: Promise<void> | undefined;

/** Bind the XML engines' wasm explicitly — what a runtime without a
 * filesystem needs. With no input it initializes the runtime's own. A
 * failed attempt leaves nothing bound, so a later call can bind instead. */
export function configureMathml(options: MathmlOptions = {}): Promise<void> {
  const { engine, model } = options;
  return settle(
    (async () => {
      if (engine === undefined && model === undefined) return auto();
      if (engine !== undefined) await initEngine(engine);
      if (model !== undefined) await initModel(model);
    })(),
  );
}

/** Resolves once the engines can serialize, or rejects with a typed error
 * that names this package's remedies. */
export function mathmlReady(): Promise<void> {
  return ready ?? settle(auto());
}

async function auto(): Promise<void> {
  const fs =
    typeof process !== "undefined" && process.versions?.node
      ? process.getBuiltinModule?.("node:fs")
      : undefined;
  if (fs) {
    // Read the vendored bundles here rather than letting moxml resolve its
    // own: on a runtime with a process object but no filesystem the read
    // fails before moxml is touched, so a later configureMathml still can.
    const read = (file: string): Buffer => fs.readFileSync(new URL(`../vendor/${file}`, import.meta.url));
    await initEngine(read("xml-engine.wasm"));
    await initModel(read("xml-model.wasm"));
    return;
  }
  // A browser lets moxml fetch its own bundles, relative to its module URL.
  // Nowhere else: moxml remembers a failed init for good, so a runtime that
  // has neither a filesystem nor a module URL (Cloudflare Workers, a
  // bundler's output) must refuse here, while configureMathml still can.
  if (typeof import.meta.url === "string" && !isWorkerd()) {
    await initEngine();
    await initModel();
    return;
  }
  throw new Error("this runtime has neither a filesystem nor a module URL to load the engines' wasm from");
}

function settle(attempt: Promise<void>): Promise<void> {
  const guarded = attempt.catch((cause: unknown) => {
    if (ready === guarded) ready = undefined;
    if (cause instanceof MathmlEngineLoadError) throw cause;
    throw new MathmlEngineLoadError(
      `the mml stack's XML engines could not be loaded on this runtime` +
        `${isWorkerd() ? " (Cloudflare Workers)" : ""}. ${HELP}`,
      { cause },
    );
  });
  ready = guarded;
  return guarded;
}
