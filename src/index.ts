export * from "./model.js";
export * from "unitsdb";
export { Parser, ParseError, mapTree, updateUnitsExponents } from "./parser.js";
export * from "./utility.js";
export { toXml } from "./render.js";
export { toMathmlString, mathmlModel } from "./mathml-serialize.js";
export { configureMathml, MathmlEngineLoadError } from "./xml-runtime.js";
export type { MathmlOptions, XmlWasmInput } from "./xml-runtime.js";
export { Rational } from "./rational.js";
export {
  ConversionError,
  InexactPowerError,
  ConversionDefinition,
  parseConversionXml,
  lexicalDecimal,
  toCanonical,
  dimensionEntries,
} from "./conversion.js";
export type {
  ConversionKind,
  ConversionModel,
  ConversionResult,
  Definitions,
  CanonicalDimensionEntry,
} from "./conversion.js";
export {
  Quantity,
  DimensionMismatchError,
  ScaleOperationError,
  IndeterminateResultError,
  InvalidUnitEntryError,
  quantityOperand,
} from "./quantity.js";
export { copyFormula, quantityProduct, MixedTermsError } from "./compose.js";
export {
  QuantityKind,
  QuantityKindMismatchError,
  UnknownQuantityKindError,
  PrimaryQuantityError,
} from "./quantity-kind.js";
export type { QuantityKindInput, PrimaryUnitRecord } from "./quantity-kind.js";
export {
  Register,
  withRegister,
  InvalidUnitRegisterError,
  UnknownUnitError,
} from "./register.js";
export type { UnitRegisterEntryInput } from "./register.js";
export { currentRegister } from "./register-scope.js";
export type { QuantityOperand, QuantityScale, RationalInput, ScalarInput, QuantityKindSource } from "./quantity.js";
export { stringToHtmlEntity, htmlEntityToUnicode } from "./mathml.js";
export {
  EQUIVALENCE_NAMES,
  SPEED_OF_LIGHT,
  PLANCK_CONSTANT,
  BOLTZMANN_CONSTANT,
  resolveEquivalence,
  classifyDimension,
  equivalenceRelation,
} from "./equivalency.js";
export type { EquivalenceName, EquivalenceClass } from "./equivalency.js";
export { toUcum, fromUcum, UcumError } from "./ucum.js";
export { configureAsciiUnits } from "./ascii.js";
export type { AsciiUnitsSource } from "./ascii.js";
export { ArtifactChecksumError, ArtifactLoadError } from "asciiunits";
export type { ArtifactSource, AsciiUnitsOptions, ParseOptions, WasmSource } from "asciiunits";

import type { ParseOptions } from "asciiunits";
import { Parser } from "./parser.js";
import type { Formula } from "./model.js";

/** Parse a UnitsML AsciiUnits expression (with optional unitsml(...) wrap
 * and extras) into a Formula — the unitsml-ruby `Unitsml.parse` entry. An
 * `artifact` in the options applies to this parse only. */
export async function parse(input: string, options?: ParseOptions): Promise<Formula> {
  return new Parser(input, options).parse();
}
