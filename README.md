# unitsml-ts

UnitsML in TypeScript — the native port of
[unitsml-ruby](https://github.com/unitsml/unitsml-ruby), built on the
[asciiunits-ts](https://github.com/unitsml/asciiunits-ts) PARG runtime.
This is the native replacement for the retired `unitsml` npm package.

Status: **render layer complete** — the parse pipeline (extras including
the `value:` option of the SI Brochure spacing law, sqrt→0.5 powers, `/`
and `//` exponent inversion, prefix-only instances) and all five renders
(UnitsML XML, MathML, LaTeX, AsciiMath, Unicode, HTML) match unitsml-ruby
on the frozen render oracle generation 6 (91/91 render cases; `npm run replay`).
The oracle lives in
https://github.com/unitsml/unitsml-testsuite[unitsml/unitsml-testsuite]
— the same frozen corpus unitsml-ruby replays; the 93-row generation has two
`kcal_IT` `ruby_error` rows that replay skips pending an upstream mml fix.
Plurimath integration stays a follow-up on the amath-ts wave.

## MathML through the plurimath mml stack

`import { toMathmlString } from "unitsml/mathml"` renders the `<math>`
document the way unitsml-ruby's `Formula#to_mathml` does: the formula's
node tree is converted to the generated mml v4 model classes of
[`@plurimath/mml`](https://github.com/plurimath/mml-ts) (the TypeScript
port of the mml gem unitsml-ruby builds documents with) and serialized by
that stack. No MathML text is assembled by unitsml itself.

`toMathmlString` — and therefore `toXml`'s `<UnitSymbol type="MathMl">`
embed, the only remaining MathML path — is asynchronous because it waits
on the mml stack's XML engines. Those engines live on the two wasm tiers
of [`moxml-ts`](https://github.com/lutaml/moxml-ts) that
`@plurimath/mml` depends on, and where they load from differs per
runtime:

- **Node** reads this package's own copies, `vendor/xml-engine.wasm` and
  `vendor/xml-model.wasm` — byte-copied from the pinned moxml-ts release
  by `npm run build` and checked against the digests in `src/xml-pins.ts`
  (a dependency bump that changes them stops the build). No network, no
  node builtins beyond `fs` for those two reads.
- **Cloudflare Workers** cannot read files, so the `unitsml/edge` entry
  binds both wasm modules at import time — the only form Workers accept.
  Other edge contexts (or a hand-rolled bundle) pass the modules with
  `configureMathml({ engine, model })`; the failure before that is a
  typed `MathmlEngineLoadError` naming the remedies.
- **Browsers** let moxml-ts fetch its own bundles relative to its module
  URL; both entries import side-effect free, so `parse` and the renders
  stay inert until called.

`npm run smoke:workerd` and `npm run smoke:browser` qualify the packed
package on workerd (wrangler's bundle and a Vite-like Node-condition
bundle) and in the browser, including the MathML embed inside `toXml`.

```ts
import { parse, toXml } from "unitsml";
import { toMathmlString } from "unitsml/mathml";

await toMathmlString(await parse("unitsml(mm*s^((-2)))"));
// <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">…

await toXml(await parse("unitsml(mm*s^((-2)))"));
// <UnitsML …><UnitSymbol type="MathMl"><math … display="block">…

The mml stack writes character data where the UnitsDB dataset preserves
entity references (`µ` vs `&#xb5;`) and unifies attribute quoting, so
MathML comparison against unitsml-ruby is semantic — exactly the contract
the conv specs pin with `be_xml_equivalent_to`.

## Runtimes without a filesystem

`parse()` runs on Cloudflare Workers and other edge runtimes. The bare
`unitsml` specifier resolves to the `unitsml/edge` entry whenever the
`workerd` or `worker` condition is active — wrangler's bundler and the
Cloudflare Vite plugin activate both — and `import { parse } from
"unitsml/edge"` selects that entry explicitly. It binds
[`asciiunits/edge`](https://github.com/unitsml/asciiunits-ts), which embeds
the grammar artifact and takes the parsanol engine as a wasm module, the only
form Workers accept: they refuse wasm compiled from bytes at runtime.

`parse(input, { artifact })` supplies an artifact — its exact JSON text, its
bytes, a URL or a loader — for that call, and
`configureAsciiUnits(options)` rebinds the module-level parser (the
artifact, and where the entry supports it the engine wasm).

A bundler that resolves neither condition — a Vite SSR build, as in Astro's
Cloudflare adapter — selects the Node entry. Importing it stays side-effect
free, and `parse()` then rejects with an `ArtifactLoadError` that names the
remedies: add `workerd` and `worker` to `resolve.conditions`, import
`unitsml/edge`, or pass the engine module:

```ts
import engine from "asciiunits/engine.wasm";
import { configureAsciiUnits, parse } from "unitsml";
await configureAsciiUnits({ wasm: engine });
```

`npm run smoke:workerd` qualifies the packed package on workerd both ways:
through wrangler's own bundle, and through a Vite-like Node-condition bundle.

## Quantities and conversions

Exact unit conversion ports unitsml-ruby `Unitsml::Conversion`,
`Conversion::Definition` and the conversion/difference part of
`Unitsml::Quantity`: BigInt-backed `Rational` values, UnitsDB
`canonical_conversion` data, prefix powers that scale with the unit power,
affine (temperature) offsets only on a lone power-1 unit, difference
quantities that convert without addends, and UnitsML
`Float64ConversionFrom` definitions (lexical decimals preserved,
`SpecialConversionFrom`/`WSDLConversionFrom` refused).

```ts
import { Quantity, ConversionDefinition } from "unitsml";

const t = await Quantity.parse("20", "degC");
(await t.convertTo("degF")).value.toDecimalString();          // "68"
const dt = t.minus(await Quantity.parse("15", "degC"));
(await dt.convertTo("K")).value.toString();                   // "5"
ConversionDefinition.fromXml(
  '<Float64ConversionFrom xml:id="d" initialUnit="#NISTu5" finalAddend="273.15"/>',
).forward("0").toDecimalString();                             // "273.15"
```

Errors are typed like the Ruby ones: `ConversionError`,
`DimensionMismatchError`, `ScaleOperationError`. Quantity products and
quotients compose structurally like the Ruby `Quantity#*`/`#/`. The data
comes from the `unitsdb` package (schema 2.2.0: canonical conversions,
scales and reference URIs).

A unit carrying `logarithmic_conversion` (unitsdb schema 2.3.0 — decibel,
dBm, neper, …) defines a level, `L = coefficient * log_base(x / x0)`, of a
linear value `x` (`x0 = reference_value * reference_unit`, a dimensionless
ratio when `reference_unit` is absent). `convertTo` crosses between the
level and its reference dimension: 30 dBm → W is 1, 1 W → dBm is 30, 10 dB →
m/m is 10. The relation stays exact `Rational` arithmetic: a power or
logarithm that is not rational (3 dBm in W is 10^(3/10) W) raises
`InexactPowerError`, as a fractional unit power does.

Quantities can carry a data-declared kind, a UnitsDB quantity. Sums and
differences of two typed quantities need the same quantity or a shared
`equivalence_class`, so work plus heat is allowed but torque plus energy
raises `QuantityKindMismatchError`, although both have the same dimension.
Untyped quantities keep the dimension-only check. `QuantityKind.primaryFor`
picks a unit's primary quantity from the UnitsDB `primary` flag, never from
the order of its references.

`convertTo` also converts across dimensions when `equivalence` names the
physical relation — the same three relations as unitsml-ruby, on the exact
2019 SI defining constants (c, h, k_B) in `Rational` arithmetic: `:spectral`
(wavelength, frequency, photon energy, wavenumber), `:mass_energy` (E = mc²)
and `:temperature_energy` (E = k_B·T, the affine offset included). A matching
dimension ignores the equivalence; a difference quantity, an unrelated pair,
an unclassifiable dimension and an unknown name raise `ConversionError`.

```ts
const photon = await Quantity.parse(500, "nm");
(await photon.convertTo("THz", { equivalence: "spectral" })).value.toString();
// "149896229/250000"
(await photon.convertTo("cm^-1", { equivalence: "spectral" })).value.toString();
// "20000"
(await (await Quantity.parse(1, "kg")).convertTo("J", { equivalence: "mass_energy" })).value.toString();
// "89875517873681764"
```

`toUcum(formula)` composes the UCUM code of a parsed formula and `fromUcum(code)`
reads a UCUM code back into a formula (asynchronous, like `parse`), through the
`ucum` identifiers on the UnitsDB units and prefixes (the informative
`ucum:…:code:<CODE>` reference stands in until a record carries the identifier).
A formula is a product of unit powers, which UCUM writes with `.` and a signed
exponent; a `/` reads as the opposite exponent and composes back as the canonical
product. The unit's own UCUM code is written behind its UnitsML symbol. A root, a
fractional power, a dimension and a unit without a UCUM code raise `UcumError`, as
does a code with an unknown unit, a numeric factor or a broken atom. The same
vectors as unitsml-ruby are replayed from the shared unitsml-testsuite
`corpora/ucum` (`npm run replay:ucum`).

```ts
toUcum(await parse("kg*m/s^2")); // "kg.m.s-2"
toUcum(await parse("degC"));     // "Cel"
(await fromUcum("kg.m.s-2")).normText; // "kg*m*s^-2"
(await fromUcum("[degF]2")).normText;  // "degF^2"
```

A caller register supplies factors and affine offsets for units that
UnitsDB cannot convert. `withRegister` validates the entries first (exact
decimal or rational strings, a positive factor, dimensions matching the
unit's, agreement with UnitsDB canonical data within 1e-9) and applies them
only while its synchronous callback runs.

```ts
import { Parser, Quantity, withRegister } from "unitsml";

const work = await Quantity.parse(2, "J", { kind: "NISTq152" });
work.plus(await Quantity.parse(3, "J", { kind: "NISTq153" })); // QuantityKindMismatchError

const cwt = await Quantity.parse(2, "cwt (US)");
const kg = await new Parser("kg").parse();
withRegister([{ unit: "NISTu230", factor: "50", dimensions: { Mass: "1" } }],
  () => cwt.convertToFormula(kg).value.toString());             // "100"
```

`npm run replay:conversions` replays the shared
[unitsml-testsuite](https://github.com/unitsml/unitsml-testsuite)
`corpora/conversions` vectors (`CONVERSION_CORPUS_DIR`), the same cases
unitsml-ruby replays; every case kind runs and a missing corpus fails.

## MCP server

The package ships `unitsml-mcp`, a Model Context Protocol server (JSON-RPC
2.0 over stdio, no extra dependencies) that exposes the runtime as six
tools:

| Tool | Arguments | Result |
|---|---|---|
| `parse_unit` | `expression` | `norm_text`, `dimension_id`, `dimension_vector`, `quantity_kind` |
| `render_unit` | `expression`, `format` (`xml`, `mathml`, `latex`, `asciimath`, `html`, `unicode`) | the render |
| `convert_quantity` | `value`, `from`, `to`, optional `equivalence` | exact `value` (rational string), `decimal`, `unit` |
| `lookup_unit` | `query`, optional `limit` | matching UnitsDB units: identifiers, names, symbols, primary quantity kind, scale, unit system, root flag |
| `to_ucum` | `expression` | the UCUM code, `{ "ucum": "..." }` |
| `from_ucum` | `code` | the parsed UnitsML expression: `norm_text`, `dimension_id`, `dimension_vector`, `quantity_kind` |

A unit error (an unparseable expression, a failed conversion, no matching
record, a UCUM refusal) comes back as a tool result with `isError: true` and
the typed error message; an unknown tool or method is a JSON-RPC error.

```json
{
  "mcpServers": {
    "unitsml": {
      "command": "npx",
      "args": ["-y", "--package", "unitsml", "unitsml-mcp"]
    }
  }
}
```

`npm run smoke:mcp` spawns the server and runs a `tools/call` round trip,
including a `to_ucum`/`from_ucum` round trip.

## Command line

The package ships a `unitsml` command mirroring the unitsml-ruby CLI:
`parse`, `convert` and `lookup`, with `version` and `help [COMMAND]`.

```sh
npx --package unitsml unitsml --help
```

| Command | Output |
|---|---|
| `unitsml parse EXPRESSION [--format xml\|mathml\|latex\|asciimath\|html\|unicode] [--json]` | normalised text, dimension and primary quantity kind; `--format` renders one format, `--json` includes it as `render` |
| `unitsml convert VALUE UNIT --to TARGET [--equivalence spectral\|mass_energy\|temperature_energy] [--definitions FILE] [--decimal] [--json]` | exact rational by default, the float with `--decimal`; `--definitions` reads a `Float64ConversionFrom` from a UnitsML `Unit` XML document keyed by its `xml:id` |
| `unitsml lookup QUERY [--quantities \| --prefixes \| --dimensions] [--json]` | UnitsDB units (default), quantities, prefixes or dimensions |
| `unitsml version` | the package version |
| `unitsml help [COMMAND]` | usage, or one command's options |

Exit codes are 0 on success, 1 on a UnitsML error (a parse or conversion
failure, or a lookup with no match) and 2 on a usage error (with the message
on stderr).

```sh
unitsml parse 'unitsml(degK)' --json
unitsml parse m/s --format latex
unitsml convert 100 km/h --to m/s              # 250/9 m/s
unitsml convert 500 nm --to THz --equivalence spectral
unitsml convert 20 degC --to degF --definitions degf.xml   # 68 degF
unitsml lookup degK
unitsml lookup work --quantities --json
```

`--definitions FILE` takes one UnitsML `Unit` document whose `xml:id` names the
unit (its identifier or symbol id) and whose `Conversions` holds a
`Float64ConversionFrom`; the definition replaces that unit's canonical factor
and offset for the conversion.

`npm run smoke:cli` spawns the command and runs the CLI round trips.

## Target shape

```
src/
├── parse/        AsciiUnits -> model (on asciiunits)
├── model/        Formula, Unit, Prefix, Dimension, Number, Fenced, Sqrt, Extender
├── render/       UnitsML XML, MathML, LaTeX, AsciiMath, Unicode, HTML
└── unitsdb/      UnitsDB data access (unitsdb npm)
```

## Behavioral contract

unitsml-ruby's spec suite is the porting oracle: for every input, the
parse tree, UnitsML XML, MathML, LaTeX, AsciiMath and Unicode renders must
match. The shared conformance corpora live in
[unitsml-testsuite](https://github.com/unitsml/unitsml-testsuite).

## Benchmarks

`scripts/benchmark.mjs` is the reproducible benchmark: cold start, then
throughput and memory over fixed 10-expression corpora — parse; LaTeX,
AsciiMath, Unicode, HTML, MathML and UnitsML XML rendering; canonical,
equivalence and logarithmic conversion; `toUcum` and `fromUcum`. One round
is one pass over the corpus, so the default 1000 rounds is 10_000
operations per throughput row (8_000 on the 8-pair logarithmic row). Each
row warms up for up to 10 rounds before it is timed, so the throughput rows
describe the warm path; the cold path is measured separately as the median
of 5 fresh `node` processes: interpreter, module import, import + first
parse (grammar artifact and engine), import + first `toXml` (MathML
engines), and resident memory after load. Every run prints the versions and
the hardware it measured with — compare numbers within one environment
only. The conversion rows use the public string-target `convertTo`, so
parsing the target is part of the measured work.

```sh
npm run build                        # the benchmark imports dist/
node scripts/benchmark.mjs           # 1000 rounds, 5 cold-start samples
node scripts/benchmark.mjs 100 3     # rounds, cold-start samples
node scripts/benchmark.mjs --quick   # 10 rounds, 2 cold-start samples
```

The `benchmarks` workflow runs it nightly, on dispatch, and on pull requests
that touch the workflow or the script (informational, never a gate).

### Results

One run on a GitHub-hosted `ubuntu-latest` runner (Intel Xeon Platinum 8573C,
4 cores; [run 52677215880](https://github.com/unitsml/unitsml-ts/actions/runs/52677215880))
with unitsml 0.1.0, unitsdb 0.1.2, asciiunits 0.1.0, `@plurimath/mml`
0.1.0-alpha.0 and Node.js 24.24.0:

| Row | ops/s | µs/op | RSS |
|---|---:|---:|---:|
| parse | 1157 | 864 | 190 MB |
| render LaTeX | 1061240 | 0.9 | 213 MB |
| render AsciiMath | 1015557 | 1.0 | 213 MB |
| render Unicode | 1206674 | 0.8 | 213 MB |
| render HTML | 859851 | 1.2 | 213 MB |
| render MathML | 1359 | 736 | 225 MB |
| render UnitsML XML | 906 | 1104 | 637 MB |
| convert (canonical) | 1674 | 597 | 932 MB |
| convert (equivalence) | 1836 | 545 | 1027 MB |
| convert (logarithmic) | 1720 | 581 | 1027 MB |
| toUcum | 1918212 | 0.5 | 1028 MB |
| fromUcum | 1467 | 682 | 1028 MB |

Cold start on the same runner: 0.024 s for the interpreter, 0.328 s for the
module import, 0.402 s for import + first parse (grammar artifact and
engine), 0.463 s for import + first `toXml` (MathML engines), and 176 MB
resident after load. The string renders and `toUcum` are sub-microsecond;
parse, MathML, UnitsML XML, conversion and `fromUcum` dominate. RSS is read
after each row without an explicit GC, so it is the process high-water mark
under that row's churn, not a leak measurement — rendering UnitsML XML (the
mml stack) and the conversion rows raise it most.

GitHub-hosted `ubuntu-latest` runners are not homogeneous: a second run of
the same code on an AMD EPYC 7763 runner was 1.2–2× slower across the rows
(parse 920 ops/s, render UnitsML XML 475 ops/s, convert (canonical)
1306 ops/s), so read the table as one runner's order of magnitude, not a
fixed baseline.

## Development

```sh
npm install
npm run build && npm test
npm run smoke:cli       # the CLI round trips
npm run smoke:workerd   # the packed package on workerd (wrangler dev)
```

`package.json` pins `asciiunits` and `unitsdb` to git commits for
development; `npm install` builds them through their `prepare` scripts.
`scripts/finalize-deps.mjs`, run by the release workflow with the released
version inputs, rewrites those two to `^` ranges before `npm publish`, so the
published tarball carries registry ranges for `asciiunits`, `unitsdb`, and
`unitsdb-locale`. `@plurimath/mml` stays a git-URL dependency
(`github:plurimath/mml-ts#…`) in the published tarball: the registry's
`@plurimath/mml@0.1.0` predates the pinned mml-ts commit, so replacing it with
a registry range requires a maintainer version choice (see
`npm view unitsml dependencies`).

`npm run smoke:browser -- --declared` packs unitsml, installs it into a
scratch project with only its declared dependencies, and runs the browser
proof in headless Chrome (set `BROWSER` to the executable). CI runs the same
check.
