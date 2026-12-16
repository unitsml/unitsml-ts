// Localized rendering through the unitsdb-locale model
// (unitsml/unitsdb-locale): parsed expressions adapt to the model's
// identities — unitsdb identifiers only, never CLDR or other source ids —
// and render through its formatter against the sealed conformance corpus
// the package ships. The corpus loads from the installed package, so this
// entry is Node-qualified (the model's runtime legs cover the rest).
import { createRequire } from "node:module";
import {
  Corpus,
  Formatter,
  identityKey,
  type Expression,
  type Features,
  type Field,
  type Identity,
  type LocalizedForm,
  type LocalizedQuantityForm,
} from "unitsdb-locale";
import { Formula, Unit } from "./model.js";

const require = createRequire(import.meta.url);

let corpusInstance: Corpus | undefined;
let formatterInstance: Formatter | undefined;

/** The unitsdb-locale package's sealed conformance corpus. */
export function corpus(): Corpus {
  corpusInstance ??= indexCorpus(Corpus.load(require.resolve("unitsdb-locale/conformance")));
  return corpusInstance;
}

/** Corpus#form and Corpus#quantityForm scan every form linearly; the 0.1.3
 * corpus has 256k forms and 100k format vectors, which makes a full replay
 * take hours. Index by identity/quantity while preserving form order so the
 * first matching form is the one the linear scan returns. */
function indexCorpus(corpus: Corpus): Corpus {
  const formsByIdentity = new Map<string, LocalizedForm[]>();
  for (const form of corpus.forms) {
    const key = lookupKey(identityKey(form.identity), form.locale, form.width);
    const bucket = formsByIdentity.get(key);
    if (bucket) bucket.push(form);
    else formsByIdentity.set(key, [form]);
  }
  const formsByQuantity = new Map<string, LocalizedQuantityForm[]>();
  for (const form of corpus.quantityForms) {
    const key = lookupKey(form.quantity, form.locale, form.width);
    const bucket = formsByQuantity.get(key);
    if (bucket) bucket.push(form);
    else formsByQuantity.set(key, [form]);
  }
  corpus.form = (identity, locale, width, features = {}, field) => {
    const bucket = formsByIdentity.get(lookupKey(identityKey(identity), locale, width));
    if (!bucket) return undefined;
    return bucket.find((form) =>
      form.locale === locale && form.width === width &&
      featuresMatch(form.features, features) && fieldPresent(form, field));
  };
  corpus.quantityForm = (quantity, locale, width) => {
    const bucket = formsByQuantity.get(lookupKey(quantity, locale, width));
    if (!bucket) return undefined;
    return bucket.find((form) =>
      form.quantity === quantity && form.locale === locale && form.width === width);
  };
  return corpus;
}

function lookupKey(subject: string, locale: string, width: string): string {
  return `${subject}\u0000${locale}\u0000${width}`;
}

function featuresMatch(form: Features | undefined, requested: Features): boolean {
  return Object.entries(requested).every(([key, value]) => {
    if (value === undefined || value === null) return true;
    return form !== undefined && key in form && String(form[key]) === String(value);
  });
}

function fieldPresent(form: LocalizedForm, field?: Field): boolean {
  if (field === "value") return form.value !== undefined && form.value !== null;
  if (field === "display_name") return form.display_name !== undefined && form.display_name !== null;
  return true;
}

export function formatter(): Formatter {
  formatterInstance ??= new Formatter(corpus());
  return formatterInstance;
}

/** The unitsml identifier ("u:meter", "p:kilo") of a UnitsDB record. */
function unitsmlId(record?: { identifiers?: { type: string; id: string }[] }): string | null {
  return record?.identifiers?.find((identifier) => identifier.type === "unitsml")?.id ?? null;
}

/** A parsed unit as the model's identity. UnitsDB identifiers only. */
export function identity(unit: Unit): Identity {
  return {
    unit: unitsmlId(unit.instance)!,
    prefix: unit.prefix ? unitsmlId(unit.prefix.instance) : null,
    power: powerOf(unit),
  };
}

/** A parsed formula's units as the model's expression: a quotient of
 * products — positive powers in the numerator, negative in the
 * denominator. */
export function expression(formula: Formula): Expression {
  const terms = formula.extractUnits(formula.value).map((unit) => [identity(unit), powerOf(unit)] as const);
  return {
    numerator: terms.filter(([, power]) => power >= 0).map(([id]) => id),
    denominator: terms
      .filter(([, power]) => power < 0)
      .map(([id, power]) => ({ ...id, power: -power })),
  };
}

/** The localized display name of a parsed unit or formula. */
export function displayName(
  subject: Unit | Formula,
  locale: string,
  width: "long" | "short" | "narrow" = "long",
  features: Record<string, string | null | undefined> = {},
  symbol?: string | null,
): string {
  if (subject instanceof Unit) {
    return formatter().displayName(identity(subject), locale, width, features, symbol);
  }
  const units = subject.extractUnits(subject.value);
  if (units.length === 1) {
    return formatter().displayName(identity(units[0]), locale, width, features, symbol);
  }
  return formatter().formatExpression(expression(subject), null, locale, width, symbol ? { [symbol]: symbol } : {});
}

/** A number and a parsed unit as a localized string; the plural category
 * comes from the caller (the model is provider-agnostic). */
export function format(
  unit: Unit,
  number: string,
  pluralCategory: string,
  locale: string,
  width: "long" | "short" | "narrow" = "long",
  features: Record<string, string | null | undefined> = {},
  symbol?: string | null,
): string {
  return formatter().format(identity(unit), number, pluralCategory, locale, width, features, symbol);
}

/** A number and a parsed formula as a localized composed expression. */
export function formatExpression(
  formula: Formula,
  number: string | null,
  locale: string,
  width: "long" | "short" | "narrow" = "long",
  symbols: Record<string, string> = {},
): string {
  return formatter().formatExpression(expression(formula), number, locale, width, symbols);
}

/** The unit's exponent as a number (missing exponents are 1). */
function powerOf(unit: Unit): number {
  const power = unit.powerNumerator;
  if (power === undefined) return 1;
  return typeof power === "number" ? power : Number(power.value);
}
