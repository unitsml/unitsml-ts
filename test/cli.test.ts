import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCli } from "../scripts/smoke-cli.mjs";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("unitsml CLI: help, version and unknown commands", () => {
  const help = runCli("--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: unitsml COMMAND \[options\]/);
  assert.match(help.stdout, /parse EXPRESSION/);
  assert.match(help.stdout, /convert VALUE UNIT/);
  assert.match(help.stdout, /lookup QUERY/);

  const commandHelp = runCli("help", "convert");
  assert.equal(commandHelp.status, 0);
  assert.match(commandHelp.stdout, /Usage: unitsml convert VALUE UNIT --to TARGET/);
  assert.match(commandHelp.stdout, /--definitions FILE/);

  const unknownHelp = runCli("help", "bogus");
  assert.equal(unknownHelp.status, 0);
  assert.match(unknownHelp.stdout, /Usage: unitsml COMMAND/);

  const subcommandHelp = runCli("parse", "--help");
  assert.equal(subcommandHelp.status, 0);
  assert.match(subcommandHelp.stdout, /Usage: unitsml parse EXPRESSION/);

  const version = runCli("version");
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), packageJson.version);

  const unknown = runCli("bogus");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command "bogus"/);
  assert.match(unknown.stderr, /Usage: unitsml COMMAND/);
});

test("unitsml CLI: parse summarises an expression", () => {
  const summary = runCli("parse", "m/s");
  assert.equal(summary.status, 0);
  assert.match(summary.stdout, /norm_text: m\/s/);
  assert.match(summary.stdout, /dimension:  NISTd11/);
  assert.match(summary.stdout, /kind:       -/);

  const json = runCli("parse", "unitsml(degK)", "--json");
  assert.equal(json.status, 0);
  assert.deepEqual(JSON.parse(json.stdout), {
    expression: "degK",
    norm_text: "degK",
    dimension_id: "NISTd5",
    dimension_vector: { ThermodynamicTemperature: 1 },
    quantity_kind: "ITS-90 temperature (K)",
  });
});

test("unitsml CLI: parse renders one format, alone and in JSON", () => {
  const mathml = runCli("parse", "unitsml(degK)", "--format", "mathml");
  assert.equal(mathml.status, 0);
  assert.match(mathml.stdout, /<mi mathvariant="normal">°K<\/mi>/);

  const xml = runCli("parse", "m/s", "--format", "xml");
  assert.equal(xml.status, 0);
  assert.match(xml.stdout, /<Unit xmlns="https:\/\/schema.unitsml.org\/unitsml\/1.0"/);

  const latex = runCli("parse", "unitsml(m/s)", "--format", "latex", "--json");
  assert.equal(latex.status, 0);
  const payload = JSON.parse(latex.stdout);
  assert.equal(payload.format, "latex");
  assert.match(payload.render, /\\cdot/);

  for (const format of ["asciimath", "html", "unicode"]) {
    const render = runCli("parse", "m/s", "--format", format);
    assert.equal(render.status, 0, format);
    assert.ok(render.stdout.trim().length > 0, format);
  }
});

test("unitsml CLI: parse usage errors exit 2, a parse error exits 1", () => {
  const format = runCli("parse", "m/s", "--format", "pdf");
  assert.equal(format.status, 2);
  assert.match(format.stderr, /invalid argument: --format pdf/);

  const missing = runCli("parse");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing argument: EXPRESSION/);

  const bad = runCli("parse", "m/");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^unitsml: failed to parse/);
});

test("unitsml CLI: convert prints the exact rational, decimal or JSON", () => {
  const exact = runCli("convert", "100", "km/h", "--to", "m/s");
  assert.equal(exact.status, 0);
  assert.equal(exact.stdout.trim(), "250/9 m/s");

  const decimal = runCli("convert", "100", "km/h", "--to", "m/s", "--decimal");
  assert.equal(decimal.status, 0);
  assert.equal(decimal.stdout.trim(), "27.77777777777778 m/s");

  const json = runCli("convert", "100", "km/h", "--to", "m/s", "--json");
  assert.equal(json.status, 0);
  assert.deepEqual(JSON.parse(json.stdout), {
    value: "250/9",
    decimal: "27.77777777777778",
    unit: "m/s",
  });

  const rational = runCli("convert", "3/2", "m", "--to", "cm");
  assert.equal(rational.status, 0);
  assert.equal(rational.stdout.trim(), "150 cm");

  const decimalValue = runCli("convert", "1.5", "km", "--to", "m");
  assert.equal(decimalValue.status, 0);
  assert.equal(decimalValue.stdout.trim(), "1500 m");

  const spectral = runCli("convert", "500", "nm", "--to", "THz", "--equivalence", "spectral");
  assert.equal(spectral.status, 0);
  assert.equal(spectral.stdout.trim(), "149896229/250000 THz");

  const massEnergy = runCli("convert", "1", "kg", "--to", "J", "--equivalence", "mass_energy");
  assert.equal(massEnergy.status, 0);
  assert.equal(massEnergy.stdout.trim(), "89875517873681764 J");
});

test("unitsml CLI: convert applies a --definitions file", () => {
  const dir = mkdtempSync(join(tmpdir(), "unitsml-cli-"));
  try {
    const path = join(dir, "degf.xml");
    writeFileSync(
      path,
      [
        '<?xml version="1.0"?>',
        '<Unit xmlns="https://schemas.unitsml.org/unitsml/1.0" xml:id="degF">',
        "  <Conversions>",
        '    <Float64ConversionFrom xml:id="degF_from_K" initialUnit="#NISTu5" initialAddend="-273.15" multiplicand="9" divisor="5" finalAddend="32" exact="true"/>',
        "  </Conversions>",
        "</Unit>",
        "",
      ].join("\n"),
    );
    const toF = runCli("convert", "20", "degC", "--to", "degF", "--definitions", path);
    assert.equal(toF.status, 0, toF.stderr);
    assert.equal(toF.stdout.trim(), "68 degF");
    const toC = runCli("convert", "68", "degF", "--to", "degC", "--definitions", path);
    assert.equal(toC.status, 0, toC.stderr);
    assert.equal(toC.stdout.trim(), "20 degC");
    const json = runCli("convert", "20", "degC", "--to", "degF", "--definitions", path, "--json");
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), { value: "68", decimal: "68", unit: "degF" });

    const unreadable = runCli(
      "convert",
      "20",
      "degC",
      "--to",
      "degF",
      "--definitions",
      join(dir, "missing.xml"),
    );
    assert.equal(unreadable.status, 2);
    assert.match(unreadable.stderr, /--definitions cannot read/);

    const badPath = join(dir, "bad.xml");
    writeFileSync(
      badPath,
      '<Unit xmlns="https://schemas.unitsml.org/unitsml/1.0"><Conversions/></Unit>\n',
    );
    const noId = runCli("convert", "20", "degC", "--to", "degF", "--definitions", badPath);
    assert.equal(noId.status, 2);
    assert.match(noId.stderr, /--definitions needs a Unit xml:id and a Float64ConversionFrom/);

    const specialPath = join(dir, "special.xml");
    writeFileSync(
      specialPath,
      '<Unit xml:id="x"><Conversions><SpecialConversionFrom xml:id="s" initialUnit="#NISTu5" conversionURL="https://example.com/convert"/></Conversions></Unit>\n',
    );
    const special = runCli("convert", "20", "degC", "--to", "degF", "--definitions", specialPath);
    assert.equal(special.status, 2);
    assert.match(special.stderr, /--definitions needs a Unit xml:id and a Float64ConversionFrom/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unitsml CLI: convert errors distinguish the unitsml error from usage", () => {
  const mismatch = runCli("convert", "1", "m", "--to", "s");
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /^unitsml: .*dimension mismatch/);

  const missingTo = runCli("convert", "1", "m");
  assert.equal(missingTo.status, 2);
  assert.match(missingTo.stderr, /missing argument: --to/);

  const missingOperands = runCli("convert", "1");
  assert.equal(missingOperands.status, 2);
  assert.match(missingOperands.stderr, /missing argument: VALUE UNIT/);

  const badValue = runCli("convert", "abc", "m", "--to", "cm");
  assert.equal(badValue.status, 2);
  assert.match(badValue.stderr, /invalid argument: value "abc"/);

  const badEquivalence = runCli("convert", "1", "m", "--to", "s", "--equivalence", "thermal");
  assert.equal(badEquivalence.status, 2);
  assert.match(badEquivalence.stderr, /invalid argument: --equivalence thermal/);

  const badOption = runCli("convert", "1", "m", "--to", "s", "--bogus");
  assert.equal(badOption.status, 2);
  assert.match(badOption.stderr, /invalid option: --bogus/);
});

test("unitsml CLI: lookup finds units by symbol and name, text and JSON", () => {
  const symbol = runCli("lookup", "degK");
  assert.equal(symbol.status, 0);
  assert.match(symbol.stdout, /^unit:      kelvin$/m);
  assert.match(symbol.stdout, /^symbols:   K, degK$/m);
  assert.match(symbol.stdout, /^ids:       nist:NISTu5, unitsml:u:kelvin/m);
  assert.match(symbol.stdout, /^kind:      ITS-90 temperature \(K\)$/m);
  assert.match(symbol.stdout, /^scale:     continuous_ratio$/m);
  assert.match(symbol.stdout, /^system:    si-base$/m);
  assert.match(symbol.stdout, /^root:      true$/m);

  const json = runCli("lookup", "kelvin", "--json");
  assert.equal(json.status, 0);
  const payload = JSON.parse(json.stdout);
  assert.equal(payload.collection, "units");
  assert.equal(payload.short, "kelvin");
  assert.deepEqual(payload.names, ["kelvin"]);
  assert.deepEqual(payload.symbols, ["K", "degK"]);
  assert.equal(payload.quantity_kind, "ITS-90 temperature (K)");
  assert.equal(payload.scale, "continuous_ratio");
  assert.equal(payload.system, "si-base");
  assert.equal(payload.root, true);
});

test("unitsml CLI: lookup finds prefixes, quantities and dimensions", () => {
  for (const query of ["k", "kilo"]) {
    const prefix = runCli("lookup", query, "--prefixes");
    assert.equal(prefix.status, 0, query);
    assert.match(prefix.stdout, /^prefix:    kilo$/m);
    assert.match(prefix.stdout, /^symbols:   k$/m);
    assert.match(prefix.stdout, /^value:     10\^3$/m);
  }

  const quantity = runCli("lookup", "work", "--quantities");
  assert.equal(quantity.status, 0);
  assert.match(quantity.stdout, /^quantity:  work$/m);
  assert.match(quantity.stdout, /^dimension: NISTd15$/m);

  const quantityJson = runCli("lookup", "work", "--quantities", "--json");
  assert.equal(quantityJson.status, 0);
  assert.equal(JSON.parse(quantityJson.stdout).collection, "quantities");

  const dimension = runCli("lookup", "NISTd15", "--dimensions");
  assert.equal(dimension.status, 0);
  assert.match(dimension.stdout, /^dimension: NISTd15$/m);
});

test("unitsml CLI: lookup misses and usage errors", () => {
  const miss = runCli("lookup", "nope");
  assert.equal(miss.status, 1);
  assert.match(miss.stderr, /^unitsml: no units record matches "nope"/);

  const missing = runCli("lookup");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing argument: QUERY/);
});
