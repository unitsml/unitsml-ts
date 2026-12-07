// The asciiunits parser behind every parse path. The entries differ only in
// which asciiunits entry is bound: the Node entry binds asciiunits, and
// unitsml/edge binds asciiunits/edge — the embedded artifact and the engine
// imported as a wasm module — so parsing needs no filesystem.
import * as nodeEntry from "asciiunits";
import {
  ArtifactLoadError,
  type AsciiUnitsOptions,
  type AsciiUnitsParser,
  type AsciiUnitsTree,
  type ParseOptions,
} from "asciiunits";

/** The parse seam every unit expression goes through. */
export type AsciiUnitsSource = Pick<AsciiUnitsParser, "parseShape"> & {
  configure?(options: AsciiUnitsOptions): Promise<void>;
};

let source: AsciiUnitsSource = nodeEntry;

/** Bind the asciiunits entry parsing uses; call before the first parse. */
export function useAsciiUnits(api: AsciiUnitsSource): void {
  source = api;
}

/** Bind artifacts or the engine's wasm through the current entry's configure. */
export function configureAsciiUnits(options: AsciiUnitsOptions): Promise<void> {
  const { configure } = source;
  if (!configure) {
    return Promise.reject(
      new Error("the bound asciiunits entry cannot be configured: pass the artifact per call"),
    );
  }
  return configure(options);
}

/**
 * Parse to the raw capture tree. A runtime that cannot load the parser at
 * all is reported as an ArtifactLoadError that also names this package's
 * remedies, not as a parse rejection.
 */
export async function parseShape(
  input: string,
  options?: ParseOptions,
): Promise<AsciiUnitsTree | null> {
  try {
    return await source.parseShape(input, options);
  } catch (error) {
    if (error instanceof ArtifactLoadError) {
      throw new ArtifactLoadError(
        `${error.message} In unitsml: use the unitsml/edge entry, or call ` +
          "configureAsciiUnits({ wasm }) with the engine as a module.",
        { cause: error },
      );
    }
    throw error;
  }
}
