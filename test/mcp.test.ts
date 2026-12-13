import { describe, expect, it } from "bun:test";

/**
 * Startup-flag behaviour of the MCP server, checked on the real binary: spawn
 * it, speak just enough MCP over stdio to list its tools, and close stdin.
 * Offline — listing tools makes no Holdsport request.
 */

const BIN = new URL("../bin/holdsport-mcp", import.meta.url).pathname;
const WRITE_TOOLS = [
  "create_activity",
  "respond_to_activity",
  "update_activity",
];

async function run(
  flags: string[],
): Promise<{ exitCode: number; stderr: string; tools: string[] }> {
  const proc = Bun.spawn(["bun", BIN, ...flags], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    // No credentials in the environment: none of these runs may need them.
    env: { PATH: process.env.PATH ?? "" },
  });
  const messages = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test", version: "0" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ];
  for (const m of messages) proc.stdin.write(`${JSON.stringify(m)}\n`);
  await proc.stdin.end();

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const tools: string[] = [];
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id === 2) {
      for (const t of msg.result.tools) tools.push(t.name);
    }
  }
  return { exitCode, stderr, tools: tools.sort() };
}

describe("holdsport-mcp --read-only", () => {
  it("registers the write tools by default", async () => {
    const { tools } = await run([]);
    for (const name of WRITE_TOOLS) expect(tools).toContain(name);
  });

  it("registers no write tool with --read-only", async () => {
    const { tools } = await run(["--read-only"]);
    expect(tools.length).toBeGreaterThan(0);
    for (const name of WRITE_TOOLS) expect(tools).not.toContain(name);
  });

  it("drops exactly the three write tools and nothing else", async () => {
    const [readOnly, writable] = await Promise.all([
      run(["--read-only"]),
      run([]),
    ]);
    const added = writable.tools.filter((t) => !readOnly.tools.includes(t));
    expect(added).toEqual(WRITE_TOOLS);
    expect(writable.tools.length).toBe(
      readOnly.tools.length + WRITE_TOOLS.length,
    );
  });

  it("still rejects an unknown flag at startup", async () => {
    const { exitCode, stderr, tools } = await run(["--readonly"]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain("holdsport-mcp:");
    expect(tools).toEqual([]);
  });
});
