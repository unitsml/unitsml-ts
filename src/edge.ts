// unitsml/edge: the same API as the Node entry on a parser that needs no
// filesystem — Cloudflare Workers, Deno Deploy, edge functions. It binds
// asciiunits/edge, which embeds the artifact and takes the parsanol engine
// as a wasm module (Workers refuse wasm compiled at runtime).
//
// The binding is imported before ./index.js so it runs before anything the
// index module evaluates, and the import order here is what guarantees it.
import "./edge-binding.js";
export * from "./index.js";
