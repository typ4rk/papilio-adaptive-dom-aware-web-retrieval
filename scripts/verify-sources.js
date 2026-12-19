import { mkdir, writeFile } from 'node:fs/promises';
import { createRetriever } from '../src/retrieval.js';
const collection = await createRetriever({ dataDir: 'work/live-verification' }).collect();
const report = { verifiedAt: new Date().toISOString(), status: collection.status, sources: collection.results.map(r => ({ sourceId: r.sourceId, status: r.status, count: r.records.length, failures: r.failures, sample: r.records[0] })) };
await mkdir('outputs', { recursive: true });
await writeFile('outputs/source-verification.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exitCode = collection.status === 'ok' ? 0 : 1;
