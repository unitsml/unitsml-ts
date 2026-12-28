// Logarithmic level conversion (unitsdb schema 2.3.0; unitsml/unitsdb#189):
// a unit carrying logarithmic_conversion relates its level value L and the
// linear value x by
//
//   L = coefficient * log_base(x / x0),  x = x0 * base^(L / coefficient)
//
// where x0 = reference_value * reference_unit (a dimensionless ratio when
// reference_unit is absent). Exact Rational arithmetic: a power or logarithm
// that is not rational raises InexactPowerError, as a fractional unit power
// does. Mirrors unitsml-ruby lib/unitsml/logarithmic.rb.
import { Unitsdb } from "unitsdb";
import {
  ConversionError,
  InexactPowerError,
  conversionRecord,
  prefixFactor,
  recordFactor,
  type ConversionRecord,
} from "./conversion.js";
import { Extender, Formula, Unit } from "./model.js";
import { Rational } from "./rational.js";

const ONE = Rational.ONE;
const ZERO = Rational.ZERO;

/** A level unit: the unit record carrying the logarithmic_conversion, and
 * the prefix factor of the unit (a prefix scales the level value). */
export interface LevelUnit {
  record: ConversionRecord;
  prefix: Rational;
}

/** The single unit record of a formula at power 1 whose record carries a
 * logarithmic_conversion, with its prefix factor. */
export function levelUnit(formula: Formula | undefined): LevelUnit | undefined {
  const unit = levelNode(formula);
  if (unit === undefined) return undefined;
  const record = conversionRecord(unit.instance);
  if (record?.logarithmic_conversion === undefined || record.logarithmic_conversion === null) {
    return undefined;
  }
  return { record, prefix: unit.prefix ? prefixFactor(unit.prefix) : ONE };
}

function levelNode(formula: Formula | undefined): Unit | undefined {
  if (formula === undefined) return undefined;
  const terms = formula.value.filter((term) => !(term instanceof Extender));
  if (terms.length !== 1 || !(terms[0] instanceof Unit)) return undefined;
  const unit = terms[0];
  const power = unit.powerNumerator;
  if (power !== undefined && power !== null) {
    const text = typeof power === "number" ? String(power) : String(power.rawValue);
    if (text !== "1") return undefined;
  }
  return unit;
}

/** The canonical SI value of a level value. */
export function siFromLevel(source: LevelUnit, value: Rational): Rational {
  const x = linearFromLevel(source.record, value.mul(source.prefix));
  const [factor, offset] = referenceFactor(source.record);
  return x.mul(factor).add(offset);
}

/** The level value in the target's units for a canonical SI value. */
export function levelFromSi(target: LevelUnit, siValue: Rational): Rational {
  const [factor, offset] = referenceFactor(target.record);
  return levelFromLinear(target.record, siValue.sub(offset).div(factor)).div(target.prefix);
}

// x0 * base^(L / k).
function linearFromLevel(record: ConversionRecord, level: Rational): Rational {
  const conversion = record.logarithmic_conversion!;
  const x0 = Rational.parse(conversion.reference_value ?? "1");
  return x0.mul(basePower(conversion.base, level.div(Rational.parse(conversion.coefficient))));
}

// k * log_base(x / x0).
function levelFromLinear(record: ConversionRecord, linear: Rational): Rational {
  const conversion = record.logarithmic_conversion!;
  const x0 = Rational.parse(conversion.reference_value ?? "1");
  return Rational.parse(conversion.coefficient).mul(baseLog(conversion.base, linear.div(x0)));
}

// [factor, offset] of the reference unit; [1, 0] for a dimensionless ratio.
function referenceFactor(record: ConversionRecord): [Rational, Rational] {
  const reference = record.logarithmic_conversion?.reference_unit;
  if (!reference) return [ONE, ZERO];
  const target = conversionRecord(Unitsdb.findUnitById(reference.id));
  if (target === undefined) {
    throw new ConversionError(`unknown logarithmic reference unit ${JSON.stringify(reference.id)}`);
  }
  return recordFactor(target, ONE);
}

function basePower(base: string, exponent: Rational): Rational {
  if (base === "10") {
    if (!exponent.isInteger()) {
      throw new InexactPowerError(`10 raised to ${exponent.toRubyString()} is not rational`);
    }
    return new Rational(10n).pow(exponent.numerator);
  }
  if (base === "e") {
    if (exponent.isZero()) return ONE;
    throw new InexactPowerError(`e raised to ${exponent.toRubyString()} is not rational`);
  }
  throw new ConversionError(`unknown logarithmic base ${JSON.stringify(base)}`);
}

function baseLog(base: string, ratio: Rational): Rational {
  if (ratio.compare(ZERO) <= 0) {
    throw new ConversionError(`the logarithm of ${ratio.toRubyString()} is not defined`);
  }
  if (base === "10") {
    const exponent = log10Exponent(ratio);
    if (exponent !== undefined) return exponent;
    throw new InexactPowerError(`the base-10 logarithm of ${ratio.toRubyString()} is not rational`);
  }
  if (base === "e") {
    if (ratio.equals(ONE)) return ZERO;
    throw new InexactPowerError(`the natural logarithm of ${ratio.toRubyString()} is not rational`);
  }
  throw new ConversionError(`unknown logarithmic base ${JSON.stringify(base)}`);
}

// The n with ratio = 10^n, or undefined when there is none.
function log10Exponent(ratio: Rational): Rational | undefined {
  if (ratio.equals(ONE)) return ZERO;
  if (ratio.denominator === 1n) {
    const exponent = log10Integer(ratio.numerator);
    return exponent === undefined ? undefined : new Rational(exponent);
  }
  if (ratio.numerator !== 1n) return undefined;
  const exponent = log10Integer(ratio.denominator);
  return exponent === undefined ? undefined : new Rational(-exponent);
}

function log10Integer(number: bigint): bigint | undefined {
  let value = number;
  let exponent = 0n;
  while (value % 10n === 0n) {
    value /= 10n;
    exponent += 1n;
  }
  return value === 1n ? exponent : undefined;
}
