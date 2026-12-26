// The unitsml model: a 1:1 port of unitsml-ruby's model classes
// (lib/unitsml/{formula,unit,prefix,dimension,number,fenced,sqrt,
// extender}.rb), including their render methods.
import { Unitsdb, unitNistId, prefixNistId, type UnitRecord, type PrefixRecord, type DimensionRecord, type UnitSymbol, type DerivedBase, dimensionComponents } from "unitsdb";
import { stringToHtmlEntity, htmlEntityToUnicode, escapeNonAscii, type MathmlNode } from "./mathml.js";



export interface FormulaOptions {
  multiplier?: string;
  explicit_parenthesis?: boolean;
  [key: string]: unknown;
}

// unitsml-ruby Formula::PLANE_ANGLE_UNIT_IDS: the units whose symbol
// attaches directly to the numerical value without a space.
const PLANE_ANGLE_UNIT_IDS: ReadonlySet<string> = new Set([
  "deg",
  "arcmin",
  "arcsec",
  "'",
  "''",
  "prime",
  "double_prime",
]);

function numeric(
  power: NumericValue | number,
  method: "toLatex" | "toAsciimath" | "toHtml" | "toUnicode",
  options: FormulaOptions,
): string {
  if (typeof power === "number") return String(power);
  return power[method](options);
}

function numericMathml(
  power: NumericValue | number,
  options: FormulaOptions,
): MathmlNode {
  if (typeof power === "number") {
    return new Number_(String(power)).toMathml(options);
  }
  return power.toMathml(options) as MathmlNode;
}

function snakeCase(input: string | undefined): string | undefined {
  return input
    ?.replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/-/g, "_")
    .toLowerCase();
}

export abstract class BaseModel {
  abstract toMathml(options: FormulaOptions): MathmlNode | MathmlNode[];
  abstract toLatex(options: FormulaOptions): string;
  abstract toAsciimath(options: FormulaOptions): string;
  abstract toHtml(options: FormulaOptions): string;
  abstract toUnicode(options: FormulaOptions): string;
}

export class Number_ extends BaseModel {
  constructor(public value: string) {
    super();
  }

  get rawValue(): string {
    return this.value;
  }

  get negative(): boolean {
    return this.value.startsWith("-");
  }

  updateNegativeSign(): this {
    this.value = this.negative ? this.value.slice(1) : `-${this.value}`;
    return this;
  }

  toInt(): number {
    return parseInt(this.value, 10);
  }

  toFloat(): number {
    return parseFloat(this.value);
  }

  floatToDisplay(): string {
    if (this.value === null || this.value === undefined) return "";
    const rounded = Math.round(this.toFloat() * 10) / 10;
    return String(rounded).replace(/\.0$/, "");
  }

  override toMathml(_options: FormulaOptions): MathmlNode {
    const matched = this.value?.match(/-?(.+)/);
    const mnValue = matched ? matched[1] : this.value;
    const mn: MathmlNode = { method: "mn", value: mnValue };
    return this.negative
      ? { method: "mrow", children: [{ method: "mo", value: "&#x2212;" }, mn] }
      : mn;
  }

  override toHtml(_options: FormulaOptions): string {
    return this.value.replace("-", "&#x2212;");
  }

  override toLatex(_options: FormulaOptions): string {
    return this.value;
  }

  override toAsciimath(_options: FormulaOptions): string {
    return this.value;
  }

  override toUnicode(_options: FormulaOptions): string {
    return this.value;
  }
}

export class Fenced extends BaseModel {
  constructor(
    public openParen: string,
    public value: ModelNode,
    public closeParen: string,
  ) {
    super();
  }

  get rawValue(): string | number {
    return this.value instanceof Number_ || this.value instanceof Fenced
      ? this.value.rawValue
      : "";
  }

  get negative(): boolean {
    return this.value instanceof Number_ || this.value instanceof Fenced
      ? this.value.negative
      : false;
  }

  updateNegativeSign(): this {
    if (this.value instanceof Number_ || this.value instanceof Fenced) {
      this.value.updateNegativeSign();
    }
    return this;
  }

  floatToDisplay(): string {
    return this.value instanceof Number_ || this.value instanceof Fenced
      ? this.value.floatToDisplay()
      : "";
  }

  toInt(): number {
    return this.value instanceof Number_ || this.value instanceof Fenced
      ? this.value.toInt()
      : NaN;
  }

  toFloat(): number {
    return this.value instanceof Number_ || this.value instanceof Fenced
      ? this.value.toFloat()
      : NaN;
  }

  dimensionsExtraction(): Dimension[] {
    if (this.value instanceof Dimension) return [this.value];
    if (this.value instanceof Formula || this.value instanceof Fenced) {
      return this.value.dimensionsExtraction();
    }
    return [];
  }

  override toMathml(options: FormulaOptions): MathmlNode | MathmlNode[] {
    const mathml = this.value.toMathml(options);
    if (!options["explicit_parenthesis"]) return mathml;
    const children: MathmlNode[] = [
      { method: "mo", value: this.openParen },
      ...(Array.isArray(mathml) ? mathml : [mathml]),
      { method: "mo", value: this.closeParen },
    ];
    return { method: "mrow", children };
  }

  override toHtml(options: FormulaOptions): string {
    return this.fencedConversionFor("html", options);
  }

  override toLatex(options: FormulaOptions): string {
    return this.fencedConversionFor("latex", options);
  }

  override toAsciimath(options: FormulaOptions): string {
    return this.fencedConversionFor("asciimath", options);
  }

  override toUnicode(options: FormulaOptions): string {
    return this.fencedConversionFor("unicode", options);
  }

  private fencedConversionFor(
    lang: "asciimath" | "latex" | "html" | "unicode",
    options: FormulaOptions,
  ): string {
    const langValue = this.value[`to${lang[0].toUpperCase()}${lang.slice(1)}` as keyof ModelNode](options) as string;
    if (!options["explicit_parenthesis"]) return langValue;
    return `${this.openParen}${langValue}${this.closeParen}`;
  }
}

export type NumericValue = Number_ | Fenced;

export class Sqrt extends BaseModel {
  constructor(public value: ModelNode | undefined) {
    super();
  }

  override toAsciimath(options: FormulaOptions): string {
    return this.value?.toAsciimath(options) ?? "";
  }
  override toLatex(options: FormulaOptions): string {
    return this.value?.toLatex(options) ?? "";
  }
  override toMathml(options: FormulaOptions): MathmlNode | MathmlNode[] {
    return this.value!.toMathml(options);
  }
  override toHtml(options: FormulaOptions): string {
    return this.value?.toHtml(options) ?? "";
  }
  override toUnicode(options: FormulaOptions): string {
    return this.value?.toUnicode(options) ?? "";
  }
}

export class Extender extends BaseModel {
  constructor(public symbol: string) {
    super();
  }

  override toMathml(options: FormulaOptions): MathmlNode {
    const rspace = options["multiplier"] === "space" ? "thickmathspace" : undefined;
    const extender = this.multiplier((options["multiplier"] as string) || "⋅", true, false);
    return { method: "mo", value: extender, ...(rspace ? { attrs: { rspace } } : {}) };
  }

  override toLatex(options: FormulaOptions): string {
    return this.multiplierLatex((options["multiplier"] as string) || "\\cdot ");
  }

  override toAsciimath(options: FormulaOptions): string {
    return this.multiplierPlain((options["multiplier"] as string) || this.symbol);
  }

  override toHtml(options: FormulaOptions): string {
    return this.multiplier((options["multiplier"] as string) || "⋅", true, true);
  }

  override toUnicode(options: FormulaOptions): string {
    const extender = (options["multiplier"] as string) || this.unicodeExtender();
    return this.multiplierPlain(extender);
  }

  private multiplierLatex(extender: string): string {
    return this.multiplierPlain(extender);
  }

  private multiplierPlain(extender: string): string {
    return extender;
  }

  private multiplier(extender: string, unicode: boolean, html: boolean): string {
    switch (extender) {
      case "space":
        return this.spaceExtender(html, unicode);
      case "nospace":
        return unicode ? "&#x2062;" : "";
      default:
        return unicode ? stringToHtmlEntity(extender) : extender;
    }
  }

  private spaceExtender(html: boolean, unicode: boolean): string {
    if (html) return "&#xa0;";
    return unicode ? "&#x2062;" : " ";
  }

  private unicodeExtender(): string {
    return this.symbol === "*" ? "·" : this.symbol;
  }
}

export class Prefix extends BaseModel {
  onlyInstance = false;
  private prefixInstance?: PrefixRecord;

  constructor(public prefixName: string, onlyInstance = false) {
    super();
    this.onlyInstance = onlyInstance;
  }

  get instance(): PrefixRecord | undefined {
    this.prefixInstance ??= Unitsdb.findPrefixBySymbolName(this.prefixName);
    return this.prefixInstance;
  }

  get id(): string | undefined {
    return this.instance ? prefixNistId(this.instance) : undefined;
  }

  get name(): string | undefined {
    return this.instance?.names?.find((n) => n.lang === "en")?.value;
  }

  get prefixSymbols(): UnitSymbol | undefined {
    return this.instance?.symbols?.at(-1);
  }

  get symbolid(): string | undefined {
    return this.prefixSymbols?.ascii;
  }

  get base(): number | undefined {
    return this.instance?.base;
  }

  get power(): number | undefined {
    return this.instance?.power;
  }

  override toMathml(_options: FormulaOptions): MathmlNode {
    // Ruby: string_to_html_entity(html_entity_to_unicode(symbols.html))
    const html = this.prefixSymbols?.html ?? this.symbolid ?? this.prefixName ?? "";
    return { method: "mi", value: stringToHtmlEntity(htmlEntityToUnicode(html)) };
  }

  override toLatex(_options: FormulaOptions): string {
    return this.prefixSymbols?.latex ?? this.symbolid ?? this.prefixName;
  }

  override toAsciimath(_options: FormulaOptions): string {
    return this.symbolid ?? this.prefixName;
  }

  override toHtml(_options: FormulaOptions): string {
    return this.prefixSymbols?.html ?? this.symbolid ?? this.prefixName;
  }

  override toUnicode(_options: FormulaOptions): string {
    return this.prefixSymbols?.unicode ?? this.symbolid ?? this.prefixName;
  }
}

/** unitsml-ruby PowerNumerator#inverse_power_numerator (shared by units and
 * dimensions since 7595cc1): flip the exponent's sign in place for a term
 * after "/" in a parsed string; no exponent becomes -1. */
function invertPowerNumerator(power: NumericValue | number | undefined): NumericValue {
  if (power instanceof Number_ || power instanceof Fenced) {
    power.updateNegativeSign();
    return power;
  }
  if (typeof power === "number") return new Number_(String(-power));
  return new Number_("-1");
}

export class Unit extends BaseModel {
  constructor(
    public unitName: string,
    public powerNumerator?: NumericValue | number,
    public prefix?: Prefix,
  ) {
    super();
  }

  get instance(): UnitRecord | undefined {
    return Unitsdb.findUnitBySymbolId(this.unitName);
  }

  get unknownName(): boolean {
    return this.unitName === "unknown";
  }

  get unitSymbols(): UnitSymbol | undefined {
    return this.instance?.symbols?.find((s) => s.id === this.unitName);
  }

  override toMathml(options: FormulaOptions): MathmlNode {
    const fragment = this.unitSymbols?.mathml;
    const parsed = parseFragment(fragment);
    const tag = parsed.tag;
    let node: MathmlNode = { method: tag, value: parsed.inner, ...(parsed.attrs ? { attrs: parsed.attrs } : {}) };
    if (this.prefix) {
      const prefixNode = this.prefix.toMathml(options);
      const prefixText = prefixNode.value ?? "";
      node = {
        method: tag,
        value: `${prefixText}${node.value ?? ""}`,
        ...(node.attrs ? { attrs: node.attrs } : {}),
      };
    }
    if (this.powerNumerator) {
      const powerNodes = toArray(numericMathml(this.powerNumerator, options));
      node = { method: "msup", children: [node, ...powerNodes] };
    }
    return node;
  }

  override toLatex(options: FormulaOptions): string {
    let value = this.unitSymbols?.latex ?? "";
    if (this.powerNumerator) value = `${value}^${numeric(this.powerNumerator, "toLatex", options)}`;
    if (this.prefix) value = `${this.prefix.toLatex(options)}${value}`;
    return value;
  }

  override toAsciimath(options: FormulaOptions): string {
    let value = this.unitSymbols?.ascii ?? "";
    if (this.powerNumerator) value = `${value}^${numeric(this.powerNumerator, "toAsciimath", options)}`;
    if (this.prefix) value = `${this.prefix.toAsciimath(options)}${value}`;
    return value;
  }

  override toHtml(options: FormulaOptions): string {
    let value = this.unitSymbols?.html ?? "";
    if (this.powerNumerator) value = `${value}<sup>${numeric(this.powerNumerator, "toHtml", options)}</sup>`;
    if (this.prefix) value = `${this.prefix.toHtml(options)}${value}`;
    return value;
  }

  override toUnicode(options: FormulaOptions): string {
    let value = this.unitSymbols?.unicode ?? "";
    if (this.powerNumerator) value = `${value}^${numeric(this.powerNumerator, "toUnicode", options)}`;
    if (this.prefix) value = `${this.prefix.toUnicode(options)}${value}`;
    return value;
  }

  get enumeratedName(): string | undefined {
    return this.instance?.names?.find((n) => n.lang === "en")?.value;
  }

  get prefixName(): string | undefined {
    return this.prefix?.prefixName;
  }

  get systemType(): string | undefined {
    return this.instance?.unit_system_reference?.[0]?.id;
  }

  get siDerivedBases(): DerivedBase[] | undefined {
    return this.instance?.si_derived_bases;
  }

  get xmlPostprocessName(): string {
    return `${this.prefixName ?? ""}${this.unitName}${this.displayExp ?? ""}`;
  }

  get siSystemType(): boolean {
    return SI_UNIT_SYSTEM.includes(this.downcaseSystemType ?? "");
  }

  get downcaseSystemType(): string | undefined {
    return snakeCase(this.systemType);
  }

  get inversePowerNumerator(): NumericValue | undefined {
    return (this.powerNumerator = invertPowerNumerator(this.powerNumerator));
  }

  private get displayExp(): string | undefined {
    if (this.powerNumerator === undefined) return undefined;
    const exp = typeof this.powerNumerator === "number"
      ? String(this.powerNumerator)
      : this.powerNumerator.rawValue;
    return exp !== "1" ? `^${exp}` : undefined;
  }
}

const SI_UNIT_SYSTEM = ["si_base", "si_derived_special", "si_derived_non_special"];

export class Dimension extends BaseModel {
  private dimInstance?: DimensionRecord;

  constructor(
    public dimensionName: string,
    public powerNumerator?: NumericValue,
  ) {
    super();
  }

  get inversePowerNumerator(): NumericValue | undefined {
    return (this.powerNumerator = invertPowerNumerator(this.powerNumerator));
  }

  get instance(): DimensionRecord | undefined {
    if (this.dimInstance === undefined) {
      this.dimInstance = Unitsdb.dimensions.find((dim) =>
        dimensionComponents(dim).some(([, component]) =>
          ((component as { symbols?: Array<{ id?: string }> }).symbols ?? []).some(
            (s) => s.id === this.dimensionName,
          ),
        ),
      );
    }
    return this.dimInstance;
  }

  get dimSymbols(): UnitSymbol | undefined {
    const last = this.processedKeys.at(-1);
    if (!last) return undefined;
    const component = (this.instance?.[last] ?? {}) as {
      symbols?: UnitSymbol[];
    };
    return component.symbols?.[0];
  }

  get processedKeys(): string[] {
    return dimensionComponents(this.instance as DimensionRecord).map(([key]) => key);
  }

  get processedSymbol(): string | undefined {
    const first = this.processedKeys[0];
    const component = this.instance?.[first] as { symbol?: string } | undefined;
    return component?.symbol;
  }

  get elementName(): string {
    return this.processedKeys[0];
  }

  override toMathml(options: FormulaOptions): MathmlNode {
    const parsed = parseFragment(this.dimSymbols?.mathml);
    let value: MathmlNode = {
      method: parsed.tag,
      value: parsed.inner || this.processedSymbol || "",
      ...(parsed.attrs ? { attrs: parsed.attrs } : {}),
    };
    if (this.powerNumerator) {
      value = { method: "msup", children: [{ method: "mrow", children: [value] }, ...toArray(this.powerNumerator.toMathml(options))] };
    }
    return value;
  }

  override toLatex(options: FormulaOptions): string {
    return this.genericCode("latex", options);
  }

  override toAsciimath(options: FormulaOptions): string {
    return this.genericCode("ascii", options);
  }

  override toUnicode(options: FormulaOptions): string {
    return this.genericCode("unicode", options);
  }

  override toHtml(options: FormulaOptions): string {
    let value = this.dimSymbols?.html ?? "";
    if (this.powerNumerator) value = `${value}<sup>${this.powerNumerator.toHtml(options)}</sup>`;
    return value;
  }

  get generateId(): string {
    return `${this.dimensionName.split("_").at(-1)}${this.powerNumerator?.rawValue ?? ""}`;
  }

  private genericCode(
    method: "ascii" | "latex" | "unicode",
    options: FormulaOptions,
  ): string {
    let value = (this.dimSymbols?.[method] as string | undefined) ?? "";
    if (!this.powerNumerator) return value;
    const renderMethod = method === "ascii" ? "toAsciimath" : `to${method[0].toUpperCase()}${method.slice(1)}`;
    return `${value}^${(this.powerNumerator as unknown as Record<string, (o: FormulaOptions) => string>)[renderMethod](options)}`;
  }
}

export class Formula extends BaseModel {
  constructor(
    public value: ModelNode[] = [],
    public explicitValue?: Record<string, string>,
    public root = false,
    public origText?: string,
    public normText?: string,
  ) {
    super();
  }

  updateOptions(options: FormulaOptions): FormulaOptions {
    if (!this.root) return options;
    const multiplier = options.multiplier ?? this.explicitValue?.["multiplier"];
    const explicitParenthesis = "explicit_parenthesis" in options
      ? (options["explicit_parenthesis"] as boolean)
      : true;
    const quantityValue = options["value"] ?? this.explicitValue?.["value"];
    const out: FormulaOptions = {
      ...options,
      multiplier,
      explicit_parenthesis: explicitParenthesis,
      ...(quantityValue === undefined ? {} : { value: quantityValue }),
    };
    for (const key of Object.keys(out)) {
      if (out[key] === undefined) delete out[key];
    }
    return out;
  }

  private quantityValue(options: FormulaOptions): string | undefined {
    const value = options["value"] ?? this.explicitValue?.["value"];
    if (value === undefined || value === null) return undefined;
    return String(value);
  }

  private renderedUnits(node: ModelNode | ModelNode[] = this.value, found: Unit[] = []): Unit[] {
    if (Array.isArray(node)) {
      for (const term of node) this.renderedUnits(term, found);
    } else if (node instanceof Unit) {
      found.push(node);
    } else if (node instanceof Formula) {
      this.renderedUnits(node.value, found);
    } else if (node instanceof Fenced) {
      this.renderedUnits(node.value, found);
    } else if (node instanceof Sqrt && node.value !== undefined) {
      this.renderedUnits(node.value, found);
    }
    return found;
  }

  // The SI Brochure number-unit spacing law (plurimath#644, slice 1): a
  // space always separates the numerical value from its unit, except the
  // plane-angle units (degree, arcminute, arcsecond), whose symbols attach
  // directly. Degree Celsius keeps its space, so the exception is decided
  // by the unit's symbol id, never by the leading glyph.
  private planeAngleOnly(): boolean {
    const units = this.renderedUnits();
    return units.length > 0 && units.every((unit) => PLANE_ANGLE_UNIT_IDS.has(unit.unitName));
  }

  private withQuantityPrefix(rendered: string, separator: string, options: FormulaOptions): string {
    const quantity = this.quantityValue(options);
    if (quantity === undefined) return rendered;
    const sep = this.planeAngleOnly() ? "" : separator;
    return `${quantity}${sep}${rendered}`;
  }

  private quantityMathmlPrefix(options: FormulaOptions): MathmlNode[] | undefined {
    const quantity = this.quantityValue(options);
    if (quantity === undefined) return undefined;
    const nodes: MathmlNode[] = [{ method: "mn", value: quantity }];
    if (!this.planeAngleOnly()) {
      nodes.push({ method: "mspace", attrs: { width: "thickmathspace" } } as MathmlNode);
    }
    return nodes;
  }

  override toMathml(options: FormulaOptions = {}): MathmlNode | MathmlNode[] {
    if (this.root) {
      const updated = this.updateOptions(options);
      const children = this.value.flatMap((instance) =>
        toArray(instance.toMathml(updated)),
      );
      const prefix = this.quantityMathmlPrefix(updated);
      if (prefix !== undefined) children.unshift(...prefix);
      return { method: "math", children, ...( {}) } as MathmlNode;
    }
    const instances = this.value.map((obj) => obj.toMathml(options));
    const prefix = this.quantityMathmlPrefix(options);
    if (prefix !== undefined && instances.length > 0) {
      instances[0] = [...prefix, ...toArray(instances[0])];
    }
    return instances.flatMap((obj) => toArray(obj));
  }

  override toLatex(options: FormulaOptions = {}): string {
    const rendered = this.value.map((obj) => obj.toLatex(this.updateOptions(options))).join("");
    return this.withQuantityPrefix(rendered, " ", options);
  }

  override toAsciimath(options: FormulaOptions = {}): string {
    const rendered = this.value.map((obj) => obj.toAsciimath(this.updateOptions(options))).join("");
    return this.withQuantityPrefix(rendered, " ", options);
  }

  override toHtml(options: FormulaOptions = {}): string {
    const rendered = this.value.map((obj) => obj.toHtml(this.updateOptions(options))).join("");
    return this.withQuantityPrefix(rendered, "&#xa0;", options);
  }

  override toUnicode(options: FormulaOptions = {}): string {
    const rendered = this.value.map((obj) => obj.toUnicode(this.updateOptions(options))).join("");
    return this.withQuantityPrefix(rendered, " ", options);
  }

  dimensionsExtraction(): Dimension[] {
    return this.extractDimensions(this.value);
  }

  extractDimensions(formula: ModelNode[]): Dimension[] {
    const dimensions: Dimension[] = [];
    for (const term of formula) {
      if (term instanceof Dimension) {
        dimensions.push(term);
      } else if (term instanceof Sqrt) {
        if (term.value instanceof Dimension) {
          const sqrtTerm = new Dimension(
            term.value.dimensionName,
            term.value.powerNumerator,
          );
          sqrtTerm.powerNumerator = new Number_("0.5");
          dimensions.push(sqrtTerm);
        } else if (term.value instanceof Fenced) {
          dimensions.push(...term.value.dimensionsExtraction());
        }
      } else if (term instanceof Formula) {
        dimensions.push(...this.extractDimensions(term.value));
      } else if (term instanceof Fenced) {
        dimensions.push(...term.dimensionsExtraction());
      }
    }
    return dimensions;
  }

  extractUnits(value: ModelNode[]): Unit[] {
    return value.flatMap((term) => {
      if (term instanceof Unit) {
        // Ruby dups extracted units — the dimension decomposition mutates
        // powers on the extracted copies, never the rendered tree.
        const clone = new Unit(term.unitName, term.powerNumerator, term.prefix);
        return [clone];
      }
      if (term instanceof Formula) return this.extractUnits([...term.value]);
      if (term instanceof Sqrt) {
        return term.value instanceof Unit ? [term.value] : [];
      }
      if (term instanceof Fenced) {
        return this.extractUnits([term.value]);
      }
      return [];
    });
  }
}

export type ModelNode =
  | Unit
  | Prefix
  | Dimension
  | Number_
  | Extender
  | Sqrt
  | Fenced
  | Formula;

export function toArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

const NAME_CHAR = /[\w:-]/;
const WORD_CHAR = /[A-Za-z0-9_]/;

/** The stored fragments' `name="value"` attributes, scanned without the
 * backtracking regex shapes CodeQL flags as polynomial ReDoS. */
function parseAttrs(input: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  while (i < input.length) {
    while (i < input.length && !NAME_CHAR.test(input[i]!)) i += 1;
    const nameStart = i;
    while (i < input.length && NAME_CHAR.test(input[i]!)) i += 1;
    const name = input.slice(nameStart, i);
    if (input[i] !== "=") continue;
    i += 1;
    const quote = input[i];
    if (quote !== '"' && quote !== "'") continue;
    const valueEnd = input.indexOf(quote, i + 1);
    if (valueEnd === -1) break;
    attrs[name] = input.slice(i + 1, valueEnd);
    i = valueEnd + 1;
  }
  return attrs;
}

/** Split a stored symbol fragment `<tag attrs>inner</tag>` into parts,
 * preserving the attribute string byte-for-byte (Ruby round-trips it
 * through the mml object graph; keeping the raw attributes matches). */
function parseFragment(fragment: string | undefined): {
  tag: MathmlNode["method"];
  attrs?: Record<string, string>;
  inner: string;
} {
  if (!fragment) return { tag: "mi", inner: "" };
  if (fragment[0] !== "<") return { tag: "mi", inner: fragment };
  let nameEnd = 1;
  while (nameEnd < fragment.length && WORD_CHAR.test(fragment[nameEnd]!)) nameEnd += 1;
  const tag = fragment.slice(1, nameEnd);
  const headEnd = tag === "" ? -1 : fragment.indexOf(">", nameEnd);
  if (headEnd === -1) return { tag: "mi", inner: fragment };
  const tail = `</${tag}>`;
  if (!fragment.endsWith(tail)) return { tag: "mi", inner: fragment };
  const attrString = fragment.slice(nameEnd, headEnd);
  const inner = fragment.slice(headEnd + 1, fragment.length - tail.length);
  return { tag: tag as MathmlNode["method"], attrs: parseAttrs(attrString), inner: escapeNonAscii(inner) };
}

