# Contributing

Contributions to `unitsml-ts` are welcome.

## Development

```sh
npm install
npm run build && npm test
npm run replay               # render oracle (needs the unitsml-testsuite checkout)
npm run replay:conversions   # conversion corpus
npm run smoke:workerd        # the packed package on workerd (wrangler dev)
```

`npm run replay` and `npm run replay:conversions` read the shared
[unitsml-testsuite](https://github.com/unitsml/unitsml-testsuite) corpora from
a sibling checkout; point `CORPUS_DIR` and `CONVERSION_CORPUS_DIR` at another
checkout when it lives elsewhere. CI pins the testsuite commit, so update the
pin alongside any corpus change.

`package.json` pins `asciiunits` and `unitsdb` to git commits for
development; the release workflow rewrites them to registry ranges with
`scripts/finalize-deps.mjs` before publishing. Do not change dependency
requirements without maintainer agreement.

## Pull Requests

- Branch from `main`; never commit or push directly to `main`.
- Keep changes focused and add or update tests for behavior changes.
- Run `npm run build && npm test` and `npm run replay`, and make sure they pass.
- Do not change dependency versions or engine requirements without maintainer
  agreement.

By contributing, you agree to follow the project's
[Code of Conduct](CODE_OF_CONDUCT.md).
