/** sha256 of the vendored XML-engine bundles — the wasm files inside the
 * leptris-v1.9.0 and moxml v0.1.8 release tarballs that moxml-ts 0.1.8
 * vendors (moxml-ts's own pins verify the tarballs, not their contents).
 * scripts/embed-xml-engines.mjs refuses to vendor anything else. */
export const XML_ENGINE_WASM_SHA256 = "sha256:57248e229bf3303f00938915b35281e85f04b36e41e6353dab28e7a131136feb";
export const XML_MODEL_WASM_SHA256 = "sha256:d2d2627c20c462edaa101c861d7692a3683e7bcdab70f23545a03453b6d63426";
