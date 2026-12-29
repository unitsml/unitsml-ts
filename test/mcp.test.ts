import assert from "node:assert/strict";
import { test } from "node:test";
import { callTool, startMcpServer } from "../scripts/smoke-mcp.mjs";

test("unitsml-mcp: initialize, tools/list and a tools/call round trip", async () => {
  const server = startMcpServer();
  try {
    const init = await server.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "unitsml-mcp-test", version: "1.0.0" },
    });
    assert.equal(init.result.protocolVersion, "2025-06-18");
    assert.equal(init.result.serverInfo.name, "unitsml-mcp");
    assert.deepEqual(init.result.capabilities, { tools: {} });
    server.notify("notifications/initialized");

    const list = await server.request("tools/list", {});
    const names = list.result.tools.map((tool) => tool.name);
    assert.deepEqual(names, [
      "parse_unit",
      "render_unit",
      "convert_quantity",
      "lookup_unit",
      "to_ucum",
      "from_ucum",
    ]);
    for (const tool of list.result.tools) {
      assert.equal(tool.inputSchema.type, "object");
      assert.ok(tool.description.length > 0);
    }

    const parsed = JSON.parse(await callTool(server, "parse_unit", { expression: "degK" }));
    assert.equal(parsed.norm_text, "degK");
    assert.equal(parsed.dimension_id, "NISTd5");
    assert.deepEqual(parsed.dimension_vector, { ThermodynamicTemperature: 1 });

    const mathml = await callTool(server, "render_unit", { expression: "degK", format: "mathml" });
    assert.match(mathml, /<math /);

    const converted = JSON.parse(
      await callTool(server, "convert_quantity", { value: "100", from: "km/h", to: "m/s" }),
    );
    assert.deepEqual(converted, { value: "250/9", decimal: "27.77777777777778", unit: "m/s" });

    const spectral = JSON.parse(
      await callTool(server, "convert_quantity", {
        value: "500",
        from: "nm",
        to: "THz",
        equivalence: "spectral",
      }),
    );
    assert.equal(spectral.value, "149896229/250000");

    const lookup = JSON.parse(await callTool(server, "lookup_unit", { query: "degK" }));
    assert.equal(lookup.count, 1);
    assert.ok(lookup.units[0].symbols.includes("degK"));
    assert.equal(lookup.units[0].quantity_kind, "ITS-90 temperature (K)");
    assert.equal(lookup.units[0].scale, "continuous_ratio");

    const ucum = JSON.parse(await callTool(server, "to_ucum", { expression: "kg*m/s^2" }));
    assert.deepEqual(ucum, { ucum: "kg.m.s-2" });

    const back = JSON.parse(await callTool(server, "from_ucum", { code: ucum.ucum }));
    assert.equal(back.norm_text, "kg*m*s^-2");
    assert.equal(back.dimension_id, "NISTd12");
    assert.deepEqual(back.dimension_vector, { Mass: 1, Length: 1, Time: -2 });
    assert.equal(back.quantity_kind, null);

    const celsius = JSON.parse(await callTool(server, "to_ucum", { expression: "degC" }));
    assert.deepEqual(celsius, { ucum: "Cel" });
    const fromCelsius = JSON.parse(await callTool(server, "from_ucum", { code: "Cel" }));
    assert.equal(fromCelsius.norm_text, "degC");
    assert.equal(fromCelsius.quantity_kind, "ITS-90 temperature (°C)");
  } finally {
    server.close();
  }
});

test("unitsml-mcp: a UCUM refusal is a tool error with the UcumError message", async () => {
  const server = startMcpServer();
  try {
    const root = await server.request("tools/call", {
      name: "to_ucum",
      arguments: { expression: "sqrt(Hz)" },
    });
    assert.equal(root.result.isError, true);
    assert.match(root.result.content[0].text, /UcumError: .*Cannot express Sqrt/);

    const noCode = await server.request("tools/call", {
      name: "to_ucum",
      arguments: { expression: "rem" },
    });
    assert.equal(noCode.result.isError, true);
    assert.match(noCode.result.content[0].text, /UcumError: .*No UCUM code for the unit/);

    const unknown = await server.request("tools/call", {
      name: "from_ucum",
      arguments: { code: "bogus" },
    });
    assert.equal(unknown.result.isError, true);
    assert.match(unknown.result.content[0].text, /UcumError: .*Unknown UCUM unit/);

    const missing = await server.request("tools/call", { name: "to_ucum", arguments: {} });
    assert.equal(missing.result.isError, true);
    assert.match(missing.result.content[0].text, /argument "expression" must be a non-empty string/);
  } finally {
    server.close();
  }
});

test("unitsml-mcp: a failed conversion is a tool error, an unknown tool a protocol error", async () => {
  const server = startMcpServer();
  try {
    const failure = await server.request("tools/call", {
      name: "convert_quantity",
      arguments: { value: "1", from: "m", to: "s" },
    });
    assert.equal(failure.result.isError, true);
    assert.match(failure.result.content[0].text, /dimension mismatch/);

    const unknown = await server.request("tools/call", { name: "nope", arguments: {} });
    assert.equal(unknown.error.code, -32602);
    assert.match(unknown.error.message, /Unknown tool: nope/);

    const method = await server.request("bogus/method", {});
    assert.equal(method.error.code, -32601);
  } finally {
    server.close();
  }
});
