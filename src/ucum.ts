// UCUM interop (unitsml/unitsdb#190): toUcum composes the UCUM code of a
// parsed formula from the `ucum` identifiers on its units and prefixes (the
// informative `ucum:…:code:<CODE>` reference stands in until a record
// carries the identifier), and fromUcum reads a UCUM code back into a
// formula through those same codes. Mirrors unitsml-ruby
// lib/unitsml/ucum.rb.
//
// The parser already turns "/" into negative exponents, so a formula is a
// flat product of unit powers; nested formulas (parentheses, precedence
// groups) are flattened. Roots, fractional powers and numeric factors have
// no UCUM spelling and raise UcumError.
import type { ExternalReference, Identifier, PrefixRecord, UnitRecord } from "unitsdb";
import { Unitsdb } from "unitsdb";
import { Extender, Formula, Unit } from "./model.js";
import { Parser } from "./parser.js";

/** A formula no UCUM code can express, or a UCUM code UnitsML cannot read. */
export class UcumError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UcumError";
  }
}

const CODE_REFERENCE = /^ucum:[a-z-]+(?::[a-z0-9-]+)*:code:(.+)$/u;
const EXPONENT = /^[+-]?\d+$/u;

interface CodedRecord {
  identifiers?: Identifier[];
  references?: ExternalReference[] | null;
}

/** The UCUM code of a parsed formula, e.g. "kg.m.s-2" for kg*m/s^2. */
export function toUcum(formula: Formula): string {
  const units = flatten(formula);
  if (units.length === 0) {
    throw new UcumError("[unitsml] Cannot express an empty expression in UCUM.");
  }
  return units.map((unit) => term(unit)).join(".");
}

/** A parsed formula for a UCUM code, e.g. "km/h" is the km/h formula. */
export async function fromUcum(code: string): Promise<Formula> {
  return new Parser(expressionFor(code)).parse();
}

function flatten(formula: Formula): Unit[] {
  const units: Unit[] = [];
  for (const node of formula.value) {
    if (node instanceof Unit) units.push(node);
    else if (node instanceof Extender) continue;
    else if (node instanceof Formula) units.push(...flatten(node));
    else {
      throw new UcumError(
        `[unitsml] Cannot express ${node.constructor.name} in UCUM: ` +
          "only products of unit powers have a UCUM code.",
      );
    }
  }
  return units;
}

function term(unit: Unit): string {
  const text = `${prefixCode(unit.prefix?.prefixName)}${unitCode(unit)}`;
  const exponent = exponentOf(unit);
  return exponent === 1 ? text : `${text}${exponent}`;
}

function exponentOf(unit: Unit): number {
  const power = unit.powerNumerator;
  const raw = typeof power === "number" ? String(power) : (power?.rawValue ?? "");
  const text = String(raw);
  if (text === "") return 1;
  if (!EXPONENT.test(text)) {
    throw new UcumError(
      `[unitsml] UCUM exponents are integers: ${unit.unitName} has power ${text}.`,
    );
  }
  return Number.parseInt(text, 10);
}

function unitCode(unit: Unit): string {
  const code = ucumCode(unit.instance as UnitRecord | undefined);
  if (code !== undefined) return code;
  throw new UcumError(`[unitsml] No UCUM code for the unit ${JSON.stringify(unit.unitName)}.`);
}

function prefixCode(name: string | undefined): string {
  if (name === undefined) return "";
  const record = Unitsdb.findPrefixBySymbolName(name) as PrefixRecord | undefined;
  const code = ucumCode(record);
  if (code !== undefined) return code;
  throw new UcumError(`[unitsml] No UCUM code for the prefix ${JSON.stringify(name)}.`);
}

/** The UCUM code of a UnitsDB record: its `ucum` identifier, else the code
 * in its informative UCUM reference. */
function ucumCode(record: CodedRecord | undefined): string | undefined {
  if (record === undefined) return undefined;
  const identifier = (record.identifiers ?? []).find((item) => item.type === "ucum")?.id;
  if (identifier !== undefined && identifier !== "") return identifier;
  const reference = (record.references ?? []).find((item) => item.authority === "ucum")?.uri;
  return reference?.match(CODE_REFERENCE)?.[1];
}

// A UCUM code as a UnitsML expression: terms are joined with "*", a term
// after "/" gets the opposite exponent, an exponent written directly after
// the atom ("s-2", "s2") is read as the power.
function expressionFor(code: string): string {
  const text = code.trim();
  if (text === "") throw new UcumError("[unitsml] Empty UCUM code.");
  const terms: string[] = [];
  let invert = false;
  for (const token of text.split(/([./])/u)) {
    if (token === "" || token === ".") {
      invert = false;
    } else if (token === "/") {
      invert = true;
    } else {
      terms.push(termExpression(token, invert, text));
      invert = false;
    }
  }
  return terms.join("*");
}

function termExpression(token: string, invert: boolean, code: string): string {
  const [atom, exponent] = splitAtom(token);
  const power = invert ? -exponent : exponent;
  const expression = resolveAtom(atom, code);
  return power === 1 ? expression : `${expression}^${power}`;
}

// "km" -> ["km", 1]; "s-2" -> ["s", -2]; "[degF]2" -> ["[degF]", 2].
function splitAtom(token: string): [string, number] {
  if (!token.startsWith("[")) {
    const match = token.match(/^(.+?)([+-]?\d+)$/u);
    if (!match) return [token, 1];
    return [match[1], Number.parseInt(match[2], 10)];
  }
  const close = token.indexOf("]");
  if (close < 0) {
    throw new UcumError(`[unitsml] Unterminated UCUM atom ${JSON.stringify(token)}.`);
  }
  const rest = token.slice(close + 1);
  if (rest === "") return [token.slice(0, close + 1), 1];
  if (!EXPONENT.test(rest)) {
    throw new UcumError(`[unitsml] Unexpected UCUM atom ${JSON.stringify(token)}.`);
  }
  return [token.slice(0, close + 1), Number.parseInt(rest, 10)];
}

// The UnitsML spelling of a UCUM atom: the unit's code, or a prefix code
// followed by a unit code ("km", "MHz", "k[degF]").
function resolveAtom(atom: string, code: string): string {
  const units = unitSymbols();
  const whole = units.get(atom);
  if (whole !== undefined) return whole;
  const prefixed = resolvePrefixed(atom, units);
  if (prefixed !== undefined) return prefixed;
  throw new UcumError(
    `[unitsml] Unknown UCUM unit ${JSON.stringify(atom)} in ${JSON.stringify(code)}.`,
  );
}

function resolvePrefixed(atom: string, units: Map<string, string>): string | undefined {
  const prefixes = prefixSymbols();
  const candidates = [...prefixes.keys()]
    .filter((prefix) => atom.startsWith(prefix) && atom.length > prefix.length)
    .sort((a, b) => b.length - a.length);
  for (const prefix of candidates) {
    const unit = units.get(atom.slice(prefix.length));
    if (unit !== undefined) return `${prefixes.get(prefix)}${unit}`;
  }
  return undefined;
}

function unitSymbols(): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of Unitsdb.units as UnitRecord[]) {
    const code = ucumCode(record);
    const symbol = record.symbols?.[0]?.id;
    if (code !== undefined && symbol !== undefined) map.set(code, symbol);
  }
  return map;
}

function prefixSymbols(): Map<string, string> {
  const map = new Map<string, string>();
  for (const record of Unitsdb.prefixes as PrefixRecord[]) {
    const code = ucumCode(record);
    const symbol = record.symbols?.[0]?.ascii;
    if (code !== undefined && symbol !== undefined) map.set(code, symbol);
  }
  return map;
}
