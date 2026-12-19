import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('official MCP client initializes, discovers tools, and calls the server over stdio', async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: ['src/mcp-server.js'] });
  const client = new Client({ name: 'papilio-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ['papilio_collect_releases', 'papilio_list_sources']);
    const result = await client.callTool({ name: 'papilio_list_sources', arguments: {} });
    assert.equal(JSON.parse(result.content[0].text).length, 6);
    const invalid = await client.callTool({ name: 'papilio_collect_releases', arguments: { sourceIds: ['unknown'] } });
    assert.equal(invalid.isError, true);
  } finally { await client.close(); }
});
