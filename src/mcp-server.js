import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createRetriever } from './retrieval.js';
import { agentInputs } from './runtime.js';

const retriever = createRetriever({ dataDir: process.env.PAPILIO_DATA_DIR });
const server = new McpServer({ name: 'papilio-adaptive-web-retrieval', version: '0.1.0' });
const result = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
server.registerTool('papilio_list_sources', { description: 'List official browser sources and retrieval strategies.', inputSchema: {} }, async () => result(retriever.listSources()));
server.registerTool('papilio_collect_releases', {
  description: 'Collect official Chrome/Edge schedules, releases and changes with evidence. Results are bounded snapshots, not complete historical archives.',
  inputSchema: { browser: z.enum(['chrome', 'edge']).optional(), sourceIds: z.array(z.string()).min(1).optional(), allowDynamic: z.boolean().default(false) }
}, async input => {
  try { const collection = await retriever.collect(input); return { ...result({ ...collection, agentInputs: agentInputs(collection) }), isError: collection.status === 'failed' }; }
  catch (error) { return { ...result({ error: error.message }), isError: true }; }
});
await server.connect(new StdioServerTransport());
