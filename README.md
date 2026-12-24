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

Quantities can carry a data-declared kind, a UnitsDB quantity. Sums and
differences of two typed quantities need the same quantity or a shared
`equivalence_class`, so work plus heat is allowed but torque plus energy
raises `QuantityKindMismatchError`, although both have the same dimension.
Untyped quantities keep the dimension-only check. `QuantityKind.primaryFor`
picks a unit's primary quantity from the UnitsDB `primary` flag, never from
the order of its references.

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

## Development

```sh
npm install
npm run build && npm test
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
