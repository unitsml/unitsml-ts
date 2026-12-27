// Cross-dimension conversions through named physical relations
// (unitsml-ruby#182, unitsml-ts#51): wavelength <-> frequency <-> photon
// energy <-> wavenumber (:spectral), mass <-> energy (:mass_energy),
// thermodynamic temperature <-> energy (:temperature_energy).
//
// The constants are exact SI defining constants (2019 SI): the numerical
// values of c, h and k_B are fixed, so the relations stay exact in
// Rational arithmetic.
import { ConversionError } from "./conversion.js";
import { Rational } from "./rational.js";

export const EQUIVALENCE_NAMES = ["spectral", "mass_energy", "temperature_energy"] as const;
export type EquivalenceName = (typeof EQUIVALENCE_NAMES)[number];

export const SPEED_OF_LIGHT = new Rational(299_792_458n); // m s^-1
export const PLANCK_CONSTANT = new Rational(662_607_015n, 10n ** 42n); // J s (6.62607015e-34)
export const BOLTZMANN_CONSTANT = new Rational(1_380_649n, 10n ** 29n); // J K^-1 (1.380649e-23)

const SPEED_OF_LIGHT_SQUARED = SPEED_OF_LIGHT.pow(2);

/** The dimension classes the equivalencies relate. */
export type EquivalenceClass = "length" | "frequency" | "energy" | "wavenumber" | "mass" | "temperature";

/** Dimension vectors (exactDimensionVector, as "Dimension:exponent" keys)
 * each class names. */
const CLASS_VECTORS: Record<EquivalenceClass, string> = {
  length: "Length:1",
  frequency: "Time:-1",
  energy: "Length:2,Mass:1,Time:-2",
  wavenumber: "Length:-1",
  mass: "Mass:1",
  temperature: "ThermodynamicTemperature:1",
};

type Relation = (siValue: Rational) => Rational;

/** Each relation takes the source value in the source's canonical SI unit
 * (metre, hertz, joule, reciprocal metre, kilogram, kelvin) and returns
 * the target value in the target's canonical SI unit. */
const RELATIONS: Record<EquivalenceName, Record<string, Relation>> = {
  spectral: {
    "length>frequency": (x) => SPEED_OF_LIGHT.div(x),
    "length>energy": (x) => PLANCK_CONSTANT.mul(SPEED_OF_LIGHT).div(x),
    "length>wavenumber": (x) => Rational.ONE.div(x),
    "frequency>length": (x) => SPEED_OF_LIGHT.div(x),
    "frequency>energy": (x) => PLANCK_CONSTANT.mul(x),
    "frequency>wavenumber": (x) => x.div(SPEED_OF_LIGHT),
    "energy>length": (x) => PLANCK_CONSTANT.mul(SPEED_OF_LIGHT).div(x),
    "energy>frequency": (x) => x.div(PLANCK_CONSTANT),
    "energy>wavenumber": (x) => x.div(PLANCK_CONSTANT.mul(SPEED_OF_LIGHT)),
    "wavenumber>length": (x) => Rational.ONE.div(x),
    "wavenumber>frequency": (x) => SPEED_OF_LIGHT.mul(x),
    "wavenumber>energy": (x) => PLANCK_CONSTANT.mul(SPEED_OF_LIGHT).mul(x),
  },
  mass_energy: {
    "mass>energy": (x) => x.mul(SPEED_OF_LIGHT_SQUARED),
    "energy>mass": (x) => x.div(SPEED_OF_LIGHT_SQUARED),
  },
  temperature_energy: {
    "temperature>energy": (x) => BOLTZMANN_CONSTANT.mul(x),
    "energy>temperature": (x) => x.div(BOLTZMANN_CONSTANT),
  },
};

/** The named equivalence, or a ConversionError for an unknown name
 * (unitsml-ruby Equivalency.resolve). */
export function resolveEquivalence(name: string): EquivalenceName {
  if ((EQUIVALENCE_NAMES as readonly string[]).includes(name)) return name as EquivalenceName;
  throw new ConversionError(
    `unknown equivalence ${JSON.stringify(name)}; known: ${EQUIVALENCE_NAMES.join(", ")}`,
  );
}

/** The class an exact dimension vector names, or undefined (unitsml-ruby
 * Equivalency.classify). */
export function classifyDimension(vector: Map<string, Rational> | undefined): EquivalenceClass | undefined {
  if (vector === undefined) return undefined;
  const key = vectorKey(vector);
  return (Object.keys(CLASS_VECTORS) as EquivalenceClass[]).find((name) => CLASS_VECTORS[name] === key);
}

/** The relation between two classes under the named equivalence, or a
 * ConversionError when the equivalence does not relate them. */
export function equivalenceRelation(
  name: EquivalenceName,
  source: EquivalenceClass | undefined,
  target: EquivalenceClass | undefined,
): Relation {
  const relation =
    source !== undefined && target !== undefined ? RELATIONS[name][`${source}>${target}`] : undefined;
  if (relation === undefined) {
    throw new ConversionError(
      `${name} equivalence does not relate ${source ?? "this dimension"} and ${target ?? "that dimension"}`,
    );
  }
  return relation;
}

function vectorKey(vector: Map<string, Rational>): string {
  return [...vector.entries()]
    .filter(([, exponent]) => !exponent.isZero())
    .map(([dimension, exponent]) => `${dimension}:${exponent.toString()}`)
    .sort()
    .join(",");
}
