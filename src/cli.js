import { createRetriever } from './retrieval.js';
const browser = process.argv[2];
try {
  const result = await createRetriever({ dataDir: process.env.PAPILIO_DATA_DIR }).collect({ browser });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.status === 'ok' ? 0 : 1;
} catch (error) { console.error(error.message); process.exitCode = 1; }
