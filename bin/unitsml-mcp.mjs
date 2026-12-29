#!/usr/bin/env node
// unitsml-mcp: the unitsml-ts runtime as a Model Context Protocol server
// over stdio (unitsml-ts#52). JSON-RPC 2.0, newline-delimited: stdin is
// the request channel, stdout the response channel; diagnostics go to
// stderr only.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

import {
  EQUIVALENCE_NAMES,
  Quantity,
  QuantityKind,
  Unitsdb,
  fromUcum,
  parse,
  toMathmlString,
  toUcum,
  toXml,
} from "../dist/index.js";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const SERVER_INFO = { name: "unitsml-mcp", version: packageJson.version };
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const RENDER_FORMATS = ["xml", "mathml", "latex", "asciimath", "html", "unicode"];

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class InvalidArguments extends Error {}

const TOOLS = [
  {
    name: "parse_unit",
    description:
      "Parse a UnitsML AsciiUnits unit expression (bare or wrapped in unitsml(...)) and return " +
      "its normalised text, dimension id and vector, and primary quantity kind.",
    inputSchema: {
      type: "object",
      properties: {
        expression: {
          type: "string",
          description: 'Unit expression, e.g. "m/s", "degK" or "unitsml(kg*m/s^2)".',
        },
      },
      required: ["expression"],
      additionalProperties: false,
    },
  },
  {
    name: "render_unit",
    description:
      "Render a UnitsML AsciiUnits unit expression in one format: UnitsML XML, MathML, LaTeX, " +
      "AsciiMath, HTML or Unicode.",
    inputSchema: {
      type: "object",
      properties: {
        expression: { type: "string", description: "Unit expression to render." },
        format: { type: "string", enum: RENDER_FORMATS, description: "Output format." },
      },
      required: ["expression", "format"],
      additionalProperties: false,
    },
  },
  {
    name: "convert_quantity",
    description:
      "Convert a quantity (exact value + unit expression) to another unit expression through " +
      "UnitsDB canonical data, exactly in rational arithmetic. Pass equivalence to convert across " +
      "dimensions: spectral (wavelength, frequency, photon energy, wavenumber), mass_energy " +
      "(E = mc^2) or temperature_energy (E = k_B T).",
    inputSchema: {
      type: "object",
      properties: {
        value: {
          type: ["string", "number"],
          description: 'Exact value: integer, decimal or fraction, e.g. "100", "1.5" or "3/2".',
        },
        from: { type: "string", description: 'Source unit expression, e.g. "km/h".' },
        to: { type: "string", description: 'Target unit expression, e.g. "m/s".' },
        equivalence: {
          type: "string",
          enum: [...EQUIVALENCE_NAMES],
          description: "Named physical relation for a cross-dimension conversion.",
        },
      },
      required: ["value", "from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: "lookup_unit",
    description:
      "Look a UnitsDB unit up by symbol id, identifier, name, reference URI, short or name " +
      "substring; returns identifiers, names, symbols, primary quantity kind, scale, unit system " +
      "and root flag.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: 'Symbol, identifier or name, e.g. "degK", "NISTu5" or "kelvin".',
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "Maximum substring matches to return (default 10).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "to_ucum",
    description:
      "Compose the UCUM code of a UnitsML AsciiUnits unit expression through the UCUM " +
      "identifiers on its UnitsDB units and prefixes, e.g. kg*m/s^2 -> kg.m.s-2 and degC -> Cel. " +
      "A root, a fractional power, a dimension or a unit without a UCUM code is refused.",
    inputSchema: {
      type: "object",
      properties: {
        expression: {
          type: "string",
          description: 'Unit expression, e.g. "kg*m/s^2", "km/h" or "degC".',
        },
      },
      required: ["expression"],
      additionalProperties: false,
    },
  },
  {
    name: "from_ucum",
    description:
      "Read a UCUM code back into a UnitsML expression through the UCUM identifiers of " +
      "UnitsDB, e.g. kg.m.s-2 -> kg*m*s^-2 or Cel -> degC; returns its normalised text, " +
      "dimension id and vector, and primary quantity kind.",
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description: 'UCUM code, e.g. "kg.m.s-2", "km/h" or "Cel".',
        },
      },
      required: ["code"],
      additionalProperties: false,
    },
  },
];

function requireString(args, key) {
  const value = args[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new InvalidArguments(`argument "${key}" must be a non-empty string`);
  }
  return value;
}

function valueString(args) {
  const value = args.value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  throw new InvalidArguments('argument "value" must be a finite number or a numeric string');
}

function optionalEquivalence(args) {
  const equivalence = args.equivalence;
  if (equivalence === undefined) return undefined;
  if (typeof equivalence !== "string" || !EQUIVALENCE_NAMES.includes(equivalence)) {
    throw new InvalidArguments(
      `argument "equivalence" must be one of: ${EQUIVALENCE_NAMES.join(", ")}`,
    );
  }
  return equivalence;
}

function optionalLimit(args) {
  const limit = args.limit;
  if (limit === undefined) return 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new InvalidArguments('argument "limit" must be an integer between 1 and 50');
  }
  return limit;
}

async function parseUnit(args) {
  const formula = await parse(requireString(args, "expression"));
  return formulaSummary(formula);
}

function formulaSummary(formula) {
  const quantity = new Quantity(0, formula);
  const vector = quantity.dimensionVector();
  return {
    norm_text: formula.normText ?? null,
    dimension_id: quantity.dimensionId() ?? null,
    dimension_vector: vector ? Object.fromEntries(vector) : null,
    quantity_kind: quantity.primaryKind()?.name ?? null,
  };
}

async function toUcumTool(args) {
  const formula = await parse(requireString(args, "expression"));
  return { ucum: toUcum(formula) };
}

async function fromUcumTool(args) {
  const code = requireString(args, "code");
  return formulaSummary(await fromUcum(code));
}

async function renderUnit(args) {
  const expression = requireString(args, "expression");
  const format = requireString(args, "format");
  const formula = await parse(expression);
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
      throw new InvalidArguments(
        `argument "format" must be one of: ${RENDER_FORMATS.join(", ")}`,
      );
  }
}

async function convertQuantity(args) {
  const value = valueString(args);
  const from = requireString(args, "from");
  const to = requireString(args, "to");
  const equivalence = optionalEquivalence(args);
  const quantity = await Quantity.parse(value, from);
  const options = equivalence === undefined ? {} : { equivalence };
  const result = await quantity.convertTo(to, options);
  return {
    value: result.value.toString(),
    decimal: String(result.value.toNumber()),
    unit: result.normText,
  };
}

function lookupUnit(args) {
  const query = requireString(args, "query");
  const limit = optionalLimit(args);
  const units = findUnits(query, limit);
  return { query, count: units.length, units: units.map(unitSummary) };
}

function findUnits(query, limit) {
  const exact =
    Unitsdb.findUnitBySymbolId(query) ??
    Unitsdb.findUnitById(query) ??
    Unitsdb.findUnitByName(query) ??
    Unitsdb.findUnitByReferenceUri(query);
  if (exact !== undefined) return [exact];
  const needle = query.toLowerCase();
  const named = Unitsdb.units.filter((unit) =>
    (unit.names ?? []).some((name) => (name.value ?? "").toLowerCase() === needle),
  );
  if (named.length > 0) return named.slice(0, limit);
  return Unitsdb.units.filter((unit) => matchesQuery(unit, needle)).slice(0, limit);
}

function matchesQuery(unit, needle) {
  return (
    (unit.names ?? []).some((name) => (name.value ?? "").toLowerCase().includes(needle)) ||
    (unit.short ?? "").toLowerCase().includes(needle) ||
    (unit.symbols ?? []).some((symbol) => (symbol.id ?? "").toLowerCase() === needle) ||
    (unit.identifiers ?? []).some((identifier) => (identifier.id ?? "").toLowerCase() === needle)
  );
}

function unitSummary(unit) {
  return {
    short: unit.short ?? null,
    identifiers: (unit.identifiers ?? []).map((identifier) => `${identifier.type}:${identifier.id}`),
    names: [...new Set((unit.names ?? []).map((name) => name.value))],
    symbols: (unit.symbols ?? []).map((symbol) => symbol.id),
    quantity_kind: QuantityKind.primaryFor(unit)?.name ?? null,
    scale: unit.scale_reference?.id ?? null,
    unit_system: (unit.unit_system_reference ?? []).map((reference) => reference.id),
    dimension: unit.dimension_reference?.id ?? null,
    root: unit.root ?? false,
  };
}

const HANDLERS = {
  parse_unit: parseUnit,
  render_unit: renderUnit,
  convert_quantity: convertQuantity,
  lookup_unit: lookupUnit,
  to_ucum: toUcumTool,
  from_ucum: fromUcumTool,
};

function initializeResult(params) {
  const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : undefined;
  const protocolVersion =
    requested !== undefined && PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : PROTOCOL_VERSIONS[0];
  return {
    protocolVersion,
    capabilities: { tools: {} },
    serverInfo: SERVER_INFO,
    instructions:
      "Parse, render and convert UnitsML unit expressions, convert to and from UCUM codes, " +
      "and look UnitsDB records up.",
  };
}

async function callTool(params) {
  const name = params.name;
  const handler = HANDLERS[name];
  if (handler === undefined) {
    throw new RpcError(-32602, `Unknown tool: ${String(name)}`);
  }
  const args = params.arguments ?? {};
  try {
    const payload = await handler(args);
    const text = typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
    return { content: [{ type: "text", text }] };
  } catch (error) {
    if (error instanceof RpcError) throw error;
    const message = error instanceof InvalidArguments ? error.message : errorMessage(error);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}

function errorMessage(error) {
  if (error instanceof Error) {
    return error.name && error.name !== "Error" ? `${error.name}: ${error.message}` : error.message;
  }
  return String(error);
}

async function dispatch(method, params) {
  switch (method) {
    case "initialize":
      return initializeResult(params);
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call":
      return callTool(params);
    default:
      throw new RpcError(-32601, `Method not found: ${method}`);
  }
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

async function handleMessage(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (message === null || typeof message !== "object" || Array.isArray(message)) {
    send({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid Request: expected one JSON-RPC message" },
    });
    return;
  }
  const { id, method, params } = message;
  if (typeof method !== "string") {
    if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request: no method" } });
    }
    return;
  }
  // Notifications carry no id and take no response.
  if (id === undefined) return;
  try {
    send({ jsonrpc: "2.0", id, result: await dispatch(method, params ?? {}) });
  } catch (error) {
    if (error instanceof RpcError) {
      send({ jsonrpc: "2.0", id, error: { code: error.code, message: error.message } });
    } else {
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: errorMessage(error) },
      });
    }
  }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let queue = Promise.resolve();
lines.on("line", (line) => {
  if (line.trim() === "") return;
  queue = queue.then(() => handleMessage(line));
});
