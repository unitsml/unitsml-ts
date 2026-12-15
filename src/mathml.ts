// The unitsml MathML node tree — the semantic model Formula#toMathml builds —
// and the entity helpers the stored UnitsDB fragments need. Its XML is
// written by the plurimath mml stack (src/mathml-serialize.ts): unitsml
// never assembles MathML text itself.
export type MathmlNode = {
  method: "math" | "mi" | "mo" | "mn" | "msup" | "msub" | "mrow" | "mspace";
  value?: string;
  attrs?: Record<string, string>;
  children?: MathmlNode[];
};

/** Utility.string_to_html_entity — hexadecimal numeric references. */
export function stringToHtmlEntity(input: string): string {
  return [...input]
    .map((ch) => {
      const code = ch.codePointAt(0)!;
      if (ch === "&") return "&amp;";
      if (ch === "<") return "&lt;";
      if (ch === ">") return "&gt;";
      return code > 127 || ch === "−" || ch === "⋅"
        ? `&#x${code.toString(16).padStart(2, "0")};`
        : ch;
    })
    .join("");
}

/** lutaml escapes non-ASCII as lowercase hex entities when serializing
 * the mml fragments — mirror it on stored symbol content. */
export function escapeNonAscii(input: string): string {
  return input.replace(/[^\x00-\x7F]/g, (ch) =>
    `&#x${ch.codePointAt(0)!.toString(16)};`,
  );
}

/** The named entities the UnitsDB symbol fields use (the rest of the
 * dataset is numeric references); unknown names stay verbatim, and the
 * render corpus replay fails loudly if a new one appears. */
const NAMED_ENTITIES: Record<string, string> = {
  micro: "µ",
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function htmlEntityToUnicode(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (entity, name) =>
      NAMED_ENTITIES[name] === undefined ? entity : NAMED_ENTITIES[name],
    );
}
