#!/usr/bin/env node
// Smoke test for bin/unitsml-mcp.mjs: spawns the MCP server over stdio and
// runs initialize -> tools/list -> tools/call round trips
// (unitsml-ts#52). `startMcpServer` is also used by test/mcp.test.ts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function startMcpServer() {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const child = spawn(process.execPath, [join(root, "bin", "unitsml-mcp.mjs")], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map();
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    const message = JSON.parse(line);
    const resolve = pending.get(message.id);
    if (resolve !== undefined) {
      pending.delete(message.id);
      resolve(message);
    }
  });
  let nextId = 1;
  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }
  function notify(method, params) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }
  function close() {
    child.stdin.end();
    child.kill();
  }
  return { request, notify, close };
}

export async function callTool(server, name, args) {
  const response = await server.request("tools/call", { name, arguments: args });
  assert.ok(response.result, `tools/call ${name} returned an error: ${JSON.stringify(response.error)}`);
  assert.equal(
    response.result.isError,
    undefined,
    `tools/call ${name} failed: ${response.result.content[0].text}`,
  );
  return response.result.content[0].text;
}

async function main() {
  const server = startMcpServer();
  try {
    const init = await server.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "unitsml-mcp-smoke", version: "1.0.0" },
    });
    assert.equal(init.result.serverInfo.name, "unitsml-mcp");
    assert.ok(init.result.capabilities.tools);
    server.notify("notifications/initialized");

    const list = await server.request("tools/list", {});
    assert.deepEqual(
      list.result.tools.map((tool) => tool.name),
      ["parse_unit", "render_unit", "convert_quantity", "lookup_unit", "to_ucum", "from_ucum"],
    );

    const parsed = JSON.parse(await callTool(server, "parse_unit", { expression: "m/s" }));
    assert.equal(parsed.norm_text, "m/s");
    assert.equal(parsed.dimension_id, "NISTd11");

    const latex = await callTool(server, "render_unit", { expression: "m/s", format: "latex" });
    assert.match(latex, /\\cdot/);

    const converted = JSON.parse(
      await callTool(server, "convert_quantity", { value: "100", from: "km/h", to: "m/s" }),
    );
    assert.equal(converted.value, "250/9");

    const spectral = JSON.parse(
      await callTool(server, "convert_quantity", {
        value: 500,
        from: "nm",
        to: "THz",
        equivalence: "spectral",
      }),
    );
    assert.equal(spectral.value, "149896229/250000");

    const lookup = JSON.parse(await callTool(server, "lookup_unit", { query: "degK" }));
    assert.ok(lookup.units[0].symbols.includes("degK"));

    const ucum = JSON.parse(await callTool(server, "to_ucum", { expression: "kg*m/s^2" }));
    assert.equal(ucum.ucum, "kg.m.s-2");
    const back = JSON.parse(await callTool(server, "from_ucum", { code: ucum.ucum }));
    assert.equal(back.norm_text, "kg*m*s^-2");
    assert.equal(back.dimension_id, "NISTd12");

    const celsius = JSON.parse(await callTool(server, "to_ucum", { expression: "degC" }));
    assert.equal(celsius.ucum, "Cel");
    const fromCelsius = JSON.parse(await callTool(server, "from_ucum", { code: celsius.ucum }));
    assert.equal(fromCelsius.norm_text, "degC");

    const failure = await server.request("tools/call", {
      name: "convert_quantity",
      arguments: { value: "1", from: "m", to: "s" },
    });
    assert.equal(failure.result.isError, true);
    assert.match(failure.result.content[0].text, /dimension mismatch/);

    const refused = await server.request("tools/call", {
      name: "to_ucum",
      arguments: { expression: "sqrt(Hz)" },
    });
    assert.equal(refused.result.isError, true);
    assert.match(refused.result.content[0].text, /UcumError: .*Cannot express Sqrt/);

    console.log("unitsml-mcp smoke: ok");
  } finally {
    server.close();
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
