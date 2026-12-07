/** Semantic XML/MemoryML comparison, as the shared corpus pins it:
 * entities decoded, whitespace between tags collapsed, attribute quoting
 * unified. */
const NAMED_ENTITIES = {
  micro: "µ", Omega: "Ω", deg: "°", prime: "′", Prime: "″",
  minus: "−", sdot: "⋅", amp: "&", lt: "<", gt: ">",
  quot: '"', apos: "'", nbsp: " ",
};

export function decodeEntities(xml: string): string {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (entity: string, name: string) =>
      NAMED_ENTITIES[name as keyof typeof NAMED_ENTITIES] ?? entity);
}

export function normalizeXml(xml: string): string {
  return decodeEntities(
    xml.replace(/>\s+</g, "><").replace(/\s+/g, " ").replace(/"/g, "'"),
  ).trim();
}
