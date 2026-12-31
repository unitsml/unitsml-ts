#!/usr/bin/env node
// unitsml: the unitsml-ts command line (unitsml-ts#58), mirroring the
// unitsml-ruby CLI (unitsml-ruby#183): parse and render unit expressions,
// convert quantities (with equivalences), and look UnitsDB records up.
import { readFileSync } from "node:fs";

import {
  ConversionDefinition,
  EQUIVALENCE_NAMES,
  Quantity,
  QuantityKind,
  Rational,
  Unitsdb,
  parse,
  toMathmlString,
  toXml,
} from "../dist/index.js";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const VERSION = packageJson.version;
const FORMATS = ["xml", "mathml", "latex", "asciimath", "html", "unicode"];
const EQUIVALENCES = [...EQUIVALENCE_NAMES];

const USAGE = `Usage: unitsml COMMAND [options]

Commands:
  parse EXPRESSION     parse a unitsml(...) expression and summarise it
  convert VALUE UNIT   convert a quantity: unitsml convert 100 km/h --to m/s
  lookup QUERY         find UnitsDB units, quantities, prefixes or dimensions
  version              print the package version
  help [COMMAND]       show this help

Run unitsml help COMMAND for a command's options.
`;

const HELP = {
  parse: `Usage: unitsml parse EXPRESSION [--format FORMAT] [--json]

Parses a unitsml(EXPRESSION) string. Without --format it prints the
normalised text, the dimension and the primary quantity kind.
--format renders one format: ${FORMATS.join(", ")}.
--json prints a JSON object (expression, norm_text, dimension_id,
dimension_vector, quantity_kind and, with --format, format and render).
`,
  convert: `Usage: unitsml convert VALUE UNIT --to TARGET [options]

Converts VALUE in UNIT to TARGET. VALUE is an integer, a decimal or a
rational ("100", "1.5", "3/2"). Without --decimal the exact rational
is printed; --decimal prints the float.

Options:
  --to TARGET          target unit expression (required)
  --equivalence NAME   convert across dimensions: ${EQUIVALENCES.join(", ")}
  --definitions FILE   XML with a <Unit xml:id="..."><Conversions>
                       Float64ConversionFrom definition; xml:id must be
                       the unit's identifier or symbol id
  --decimal            print the result as a decimal
  --json               print a JSON object
`,
  lookup: `Usage: unitsml lookup QUERY [--quantities | --prefixes | --dimensions] [--json]

Finds a UnitsDB record by symbol, name or identifier. The default
collection is units; --quantities, --prefixes and --dimensions
select the others.
`,
};

// A usage error exits 2; a lookup miss exits 1.
class CliError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

// Ruby's IO#puts: a trailing newline is added unless the text has one.
function puts(out, text) {
  out(text.endsWith("\n") ? text : `${text}\n`);
}

function version(out) {
  puts(out, VERSION);
  return 0;
}

function help(command, out) {
  puts(out, HELP[command] ?? USAGE);
  return 0;
}

function unknownCommand(command, err) {
  err(`unitsml: unknown command ${JSON.stringify(command)}\n`);
  err(USAGE);
  return 2;
}

// A small OptionParser lookalike: long options (--name value or
// --name=value), -h/--help, -- ends the options, and options and
// positionals may be interleaved. Flags set true or a [key, value] pair.
function parseOptions(argv, spec) {
  const flags = spec.flags ?? {};
  const values = spec.values ?? {};
  const choices = spec.choices ?? {};
  const options = {};
  const positionals = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--") {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (arg === "-h" || arg === "--help") return { help: true, options, positionals };
    if (!arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      continue;
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    if (!name.startsWith("--")) throw new CliError(2, `invalid option: ${arg}`);
    if (Object.hasOwn(flags, name)) {
      if (equals !== -1) throw new CliError(2, `needless argument: ${arg}`);
      const entry = flags[name];
      if (Array.isArray(entry)) options[entry[0]] = entry[1];
      else options[entry] = true;
      continue;
    }
    if (Object.hasOwn(values, name)) {
      let value;
      if (equals !== -1) value = arg.slice(equals + 1);
      else if (index + 1 < argv.length) value = argv[++index];
      else throw new CliError(2, `missing argument: ${name}`);
      const key = values[name];
      const allowed = choices[key];
      if (allowed !== undefined && !allowed.includes(value)) {
        throw new CliError(2, `invalid argument: ${equals === -1 ? `${name} ${value}` : arg}`);
      }
      options[key] = value;
      continue;
    }
    throw new CliError(2, `invalid option: ${name}`);
  }
  return { help: false, options, positionals };
}

async function render(formula, format) {
  switch (format) {
    case "xml":
      return await toXml(formula);
    case "mathml":
      return await toMathmlString(formula);
    case "latex":
      return formula.toLatex();
    case "asciimath":
      return formula.toAsciimath();
    case "html":
      return formula.toHtml();
    case "unicode":
      return formula.toUnicode();
    default:
      throw new CliError(2, `invalid argument: --format ${format}`);
  }
}

async function parseCommand(argv, out) {
  const { help: wantsHelp, options, positionals } = parseOptions(argv, {
    flags: { "--json": "json" },
    values: { "--format": "format" },
    choices: { format: FORMATS },
  });
  if (wantsHelp) return help("parse", out);
  if (positionals.length === 0) throw new CliError(2, "missing argument: EXPRESSION");

  const formula = await parse(positionals[0]);
  const quantity = new Quantity(0, formula);
  puts(out, await parseOutput(formula, quantity, options));
  return 0;
}

async function parseOutput(formula, quantity, options) {
  if (options.json) return JSON.stringify(await parseJson(formula, quantity, options));
  return parseText(formula, quantity, options);
}

async function parseText(formula, quantity, options) {
  if (options.format !== undefined) return await render(formula, options.format);
  return [
    `norm_text: ${formula.normText ?? ""}`,
    `dimension:  ${quantity.dimensionId() || "-"}`,
    `kind:       ${quantity.primaryKind()?.name || "-"}`,
  ].join("\n");
}

async function parseJson(formula, quantity, options) {
  const vector = quantity.dimensionVector();
  const payload = {
    expression: formula.normText ?? null,
    norm_text: formula.normText ?? null,
    dimension_id: quantity.dimensionId() ?? null,
    dimension_vector: vector === undefined ? null : Object.fromEntries(vector),
    quantity_kind: quantity.primaryKind()?.name ?? null,
  };
  if (options.format !== undefined) {
    payload.format = options.format;
    payload.render = await render(formula, options.format);
  }
  return payload;
}

async function convertCommand(argv, out) {
  const { help: wantsHelp, options, positionals } = parseOptions(argv, {
    flags: { "--decimal": "decimal", "--json": "json" },
    values: {
      "--to": "target",
      "--equivalence": "equivalence",
      "--definitions": "definitions",
    },
    choices: { equivalence: EQUIVALENCES },
  });
  if (wantsHelp) return help("convert", out);
  if (positionals.length < 2) throw new CliError(2, "missing argument: VALUE UNIT");
  if (options.target === undefined) throw new CliError(2, "missing argument: --to");

  const value = parseValue(positionals[0]);
  const quantity = await Quantity.parse(value, positionals[1]);
  const convertOptions = {};
  if (options.equivalence !== undefined) convertOptions.equivalence = options.equivalence;
  if (options.definitions !== undefined) {
    convertOptions.definitions = loadDefinitions(options.definitions);
  }
  const result = await quantity.convertTo(options.target, convertOptions);
  puts(out, convertOutput(result, options));
  return 0;
}

const UNIT_ELEMENT = /<(?:[A-Za-z_][\w.-]*:)?Unit\b((?:[^>"']|"[^"]*"|'[^']*')*?)\/?>/;
const FLOAT64_ELEMENT =
  /<(?:[A-Za-z_][\w.-]*:)?Float64ConversionFrom\b(?:[^>"']|"[^"]*"|'[^']*')*?\/?>/;
const XML_ATTRIBUTE = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

// The file is one UnitsML Unit document; its xml:id (the unit's identifier
// or symbol id) keys the Float64ConversionFrom definition, as the
// unitsml-ruby and unitsml-rs CLIs read it.
function loadDefinitions(path) {
  let xml;
  try {
    xml = readFileSync(path, "utf8");
  } catch (error) {
    throw new CliError(2, `--definitions cannot read ${path}: ${errorMessage(error)}`);
  }
  const needs = () =>
    new CliError(2, "--definitions needs a Unit xml:id and a Float64ConversionFrom");
  const unit = UNIT_ELEMENT.exec(xml);
  if (unit === null) throw needs();
  let unitId;
  for (const match of unit[1].matchAll(XML_ATTRIBUTE)) {
    if (match[1] === "id" || match[1].endsWith(":id")) {
      unitId = match[2] ?? match[3] ?? "";
      break;
    }
  }
  if (!unitId) throw needs();
  const definition = FLOAT64_ELEMENT.exec(xml);
  if (definition === null) throw needs();
  return { [unitId]: ConversionDefinition.fromXml(definition[0]) };
}

function parseValue(text) {
  try {
    return Rational.from(text);
  } catch {
    throw new CliError(2, `invalid argument: value ${JSON.stringify(text)}`);
  }
}

function convertOutput(result, options) {
  if (options.json) {
    return JSON.stringify({
      value: result.value.toString(),
      decimal: String(result.value.toNumber()),
      unit: result.normText,
    });
  }
  const value = options.decimal ? String(result.value.toNumber()) : result.value.toString();
  return `${value} ${result.normText}`;
}

async function lookupCommand(argv, out) {
  const { help: wantsHelp, options, positionals } = parseOptions(argv, {
    flags: {
      "--quantities": ["collection", "quantities"],
      "--prefixes": ["collection", "prefixes"],
      "--dimensions": ["collection", "dimensions"],
      "--json": "json",
    },
  });
  if (wantsHelp) return help("lookup", out);
  if (positionals.length === 0) throw new CliError(2, "missing argument: QUERY");

  const query = positionals[0];
  const collection = options.collection ?? "units";
  const record = findRecord(collection, query);
  if (record === undefined) {
    throw new CliError(1, `no ${collection} record matches ${JSON.stringify(query)}`);
  }
  puts(out, lookupOutput(record, collection, options));
  return 0;
}

function findRecord(collection, query) {
  switch (collection) {
    case "units":
      return findUnit(query);
    case "quantities":
      return findQuantity(query);
    case "prefixes":
      return findPrefix(query);
    case "dimensions":
      return findDimension(query);
    default:
      return undefined;
  }
}

// The current units first, the historic ones last (unitsdb-ruby
// Units#current_first): a historic symbol never shadows the unit in force.
function currentFirstUnits() {
  return [
    ...Unitsdb.units.filter((unit) => unit.status !== "historic"),
    ...Unitsdb.units.filter((unit) => unit.status === "historic"),
  ];
}

function findUnit(query) {
  const bySymbol = Unitsdb.findUnitBySymbolId(query);
  if (bySymbol !== undefined) return bySymbol;
  const byId = Unitsdb.findUnitById(query);
  if (byId !== undefined) return byId;
  const needle = query.toLowerCase();
  return currentFirstUnits().find((unit) =>
    (unit.names ?? []).some((name) => (name.value ?? "").toLowerCase() === needle),
  );
}

function findQuantity(query) {
  const byId = Unitsdb.findQuantityById(query);
  if (byId !== undefined) return byId;
  const needle = query.toLowerCase();
  if (needle.trim() === "") return undefined;
  return Unitsdb.quantities.find((quantity) => quantityNameMatches(quantity, needle));
}

// English names and the short slug, case-insensitive (unitsml-ruby
// Quantities#find_by_name).
function quantityNameMatches(quantity, needle) {
  if ((quantity.short ?? "").toLowerCase() === needle) return true;
  return (quantity.names ?? []).some(
    (name) => name.lang === "en" && (name.value ?? "").toLowerCase() === needle,
  );
}

function findPrefix(query) {
  const bySymbol = Unitsdb.findPrefixBySymbolName(query);
  if (bySymbol !== undefined) return bySymbol;
  const byId = Unitsdb.findPrefixById(query);
  if (byId !== undefined) return byId;
  const needle = query.toLowerCase();
  return Unitsdb.prefixes.find((prefix) =>
    (prefix.names ?? []).some((name) => (name.value ?? "").toLowerCase() === needle),
  );
}

function findDimension(query) {
  const byId = Unitsdb.findDimensionById(query);
  if (byId !== undefined) return byId;
  const needle = query.toLowerCase();
  return Unitsdb.dimensions.find((dimension) => {
    if (typeof dimension.short === "string" && dimension.short.toLowerCase() === needle) {
      return true;
    }
    const names = dimension.names;
    return (
      Array.isArray(names) &&
      names.some((name) => (name.value ?? "").toLowerCase() === needle)
    );
  });
}

function lookupOutput(record, collection, options) {
  if (options.json) return JSON.stringify(lookupJson(record, collection));
  return lookupText(record, collection);
}

function lookupText(record, collection) {
  switch (collection) {
    case "units":
      return unitText(record);
    case "quantities":
      return quantityText(record);
    case "prefixes":
      return prefixText(record);
    case "dimensions":
      return dimensionText(record);
    default:
      return "";
  }
}

function unitText(record) {
  return linesToText([
    ["unit", record.short ?? ""],
    ["names", namesText(record)],
    ["symbols", symbolIds(record)],
    ["ids", identifierText(record.identifiers)],
    ["kind", QuantityKind.primaryFor(record)?.name ?? "-"],
    ["scale", referenceText(record.scale_reference)],
    ["system", referenceText(record.unit_system_reference)],
    ["root", inspectValue(record.root)],
  ]);
}

function quantityText(record) {
  return linesToText([
    ["quantity", record.short || "-"],
    ["names", namesText(record)],
    ["ids", identifierText(record.identifiers)],
    ["dimension", record.dimension_reference?.id || "-"],
  ]);
}

function prefixText(record) {
  return linesToText([
    ["prefix", record.short ?? ""],
    ["symbols", (record.symbols ?? []).map((symbol) => symbol.ascii ?? "").join(", ")],
    ["value", `${record.base}^${record.power}`],
    ["ids", identifierText(record.identifiers)],
  ]);
}

function dimensionText(record) {
  return linesToText([
    ["dimension", record.id || "-"],
    ["short", record.short || "-"],
    ["names", namesText(record)],
  ]);
}

function linesToText(lines) {
  return lines.map(([label, value]) => `${`${label}:`.padEnd(11)}${String(value)}`).join("\n");
}

function namesText(record) {
  return [...new Set((record.names ?? []).map((name) => name.value ?? ""))].join(", ");
}

function symbolIds(record) {
  return (record.symbols ?? []).map((symbol) => symbol.id ?? "").join(", ");
}

function identifierList(identifiers) {
  return (identifiers ?? []).map((identifier) => `${identifier.type}:${identifier.id}`);
}

function identifierText(identifiers) {
  return identifierList(identifiers).join(", ");
}

// Ruby's Array(reference).map(&:id).join(", "): a nil reference is empty,
// an array joins its ids and a lone reference is its id.
function referenceText(reference) {
  if (reference === null || reference === undefined) return "";
  const list = Array.isArray(reference) ? reference : [reference];
  return list.map((item) => item.id).join(", ");
}

function inspectValue(value) {
  if (value === null || value === undefined) return "nil";
  return String(value);
}

function lookupJson(record, collection) {
  const payload = {
    collection,
    short: record.short ?? null,
    names: [...new Set((record.names ?? []).map((name) => name.value ?? ""))],
    ids: identifierList(record.identifiers),
  };
  if (collection === "units") Object.assign(payload, unitJson(record));
  return payload;
}

function unitJson(record) {
  return {
    symbols: (record.symbols ?? []).map((symbol) => symbol.id ?? null),
    quantity_kind: QuantityKind.primaryFor(record)?.name ?? null,
    scale: referenceText(record.scale_reference),
    system: referenceText(record.unit_system_reference),
    root: record.root ?? null,
  };
}

async function dispatch(argv, out, err) {
  const [command, ...rest] = argv;
  switch (command) {
    case undefined:
    case "help":
    case "-h":
    case "--help":
      return help(rest[0], out);
    case "version":
    case "--version":
    case "-v":
      return version(out);
    case "parse":
      return await parseCommand(rest, out);
    case "convert":
      return await convertCommand(rest, out);
    case "lookup":
      return await lookupCommand(rest, out);
    default:
      return unknownCommand(command, err);
  }
}

async function run(
  argv,
  out = (text) => process.stdout.write(text),
  err = (text) => process.stderr.write(text),
) {
  try {
    return await dispatch(argv, out, err);
  } catch (error) {
    if (error instanceof CliError) {
      err(`unitsml: ${error.message}\n`);
      return error.status;
    }
    err(`unitsml: ${errorMessage(error)}\n`);
    return 1;
  }
}

process.exitCode = await run(process.argv.slice(2));
