import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRetriever, fetchDocument } from '../src/retrieval.js';
import { parsers, validateRecords } from '../src/parsers.js';
import { sources } from '../src/registry.js';
import { agentInputs, createAdaptiveWebRetrievalSkill } from '../src/runtime.js';

const history = JSON.stringify({ releases: [{ version: '159.0.1.2', serving: { startTime: '2026-12-17T00:00:00Z' }, fraction: 0.5 }], nextPageToken: 'next' });
const document = body => ({ body, status: 200, contentType: 'application/json', finalUrl: 'https://example.com' });
async function directory() { await mkdir('work/tests', { recursive: true }); return mkdtemp('work/tests/run-'); }

test('preserves original evidence, pagination and stable record identifiers', async () => {
  const retriever = createRetriever({ registry: [sources[0]], dataDir: await directory(), fetcher: async () => document(history) });
  const first = await retriever.collect(); const second = await retriever.collect();
  const r = first.results[0];
  assert.equal(r.status, 'ok'); assert.equal(r.coverage.nextPageToken, 'next');
  assert.equal(r.records[0].id, second.results[0].records[0].id);
  const body = await readFile(r.records[0].evidence.path, 'utf8');
  assert.equal(body, history); assert.equal(createHash('sha256').update(body).digest('hex'), r.records[0].evidence.sha256);
});

test('DOM/schema drift preserves last good data as stale and excludes it from agents', async () => {
  let body = history;
  const retriever = createRetriever({ registry: [sources[0]], dataDir: await directory(), fetcher: async () => document(body) });
  await retriever.collect(); body = '{"unexpected":true}';
  const failed = await retriever.collect();
  assert.equal(failed.status, 'partial'); assert.equal(failed.results[0].status, 'stale');
  assert.equal(failed.results[0].records.length, 1);
  assert.equal(agentInputs(failed).trendCollector.records.length, 0);
  assert.equal(failed.results[0].failures[0].error, 'Schema drift: releases missing');
});

test('invalid extraction escalates from static to rendered DOM only when enabled', async () => {
  const source = { ...sources[0], strategies: ['static', 'dynamic'] };
  let renders = 0;
  const retriever = createRetriever({ registry: [source], dataDir: await directory(), fetcher: async () => document('{}'), renderer: async () => { renders++; return document(history); } });
  assert.equal((await retriever.collect()).status, 'failed'); assert.equal(renders, 0);
  const result = await retriever.collect({ allowDynamic: true });
  assert.equal(result.status, 'ok'); assert.equal(renders, 1);
  assert.equal(result.results[0].records[0].evidence.strategy, 'dynamic');
});

test('rejects empty and invalid records instead of silently reporting success', () => {
  assert.throws(() => validateRecords([]), /Empty/);
  assert.throws(() => validateRecords(parsers.chromeHistory('{"releases":[{"version":"bad"}]}')), /Invalid record/);
});

test('Edge API ignores updater/policy products and keeps platform and architecture', () => {
  const records = parsers.edgeProducts(JSON.stringify([{ Product: 'EdgeUpdate', Releases: [{ ProductVersion: '1.2.3.4' }] }, { Product: 'Stable', Releases: [{ ProductVersion: '159.0.1.2', PublishedTime: '2026-12-17T13:00:00', Platform: 'Windows', Architecture: 'arm64' }] }]));
  assert.equal(validateRecords(records).length, 1); assert.equal(records[0].architecture, 'arm64');
  assert.equal(records[0].precision, 'local-datetime');
});

test('schedule preserves mixed planned/actual cells, abbreviated months and older rows', () => {
  const html = '<main><table><thead><tr><th>Version</th><th>Release status</th><th>Beta Channel</th><th>Stable Channel</th><th>Extended Stable Channel</th></tr></thead><tbody><tr><td>160</td><td>Target release</td><td>08-Dec-2026<br>160.0.1.2</td><td>Week of 07-January-2027</td><td>Not applicable</td></tr><tr><td>93</td><td>Released</td><td>03-Aug-2021</td><td>02-Sep-2021</td></tr></tbody></table></main>';
  const r = validateRecords(parsers.edgeSchedule(html));
  assert.equal(r.length, 4); assert.equal(r[0].dateType, 'actual'); assert.equal(r[1].dateType, 'planned'); assert.equal(r[1].precision, 'week'); assert.equal(r[3].date, '2021-09-02');
  assert.throws(() => parsers.edgeSchedule('<main>No table</main>'), /DOM drift/);
});

test('HTTP retries transient failure but rejects permanent error and oversized body', async () => {
  let calls = 0;
  const result = await fetchDocument('https://example.com', { fetchImpl: async () => ++calls === 1 ? new Response('', { status: 503 }) : new Response('ok'), retries: 1 });
  assert.equal(result.body, 'ok'); assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(fetchDocument('https://example.com', { fetchImpl: async () => { calls++; return new Response('', { status: 404 }); } }), /HTTP 404/);
  assert.equal(calls, 1);
  await assert.rejects(fetchDocument('https://example.com', { fetchImpl: async () => new Response('oversized'), maxBytes: 2 }), /size limit/);
});

test('source extension and runtime Skill reuse retriever; invalid source IDs are rejected', async () => {
  const skill = createAdaptiveWebRetrievalSkill({ registry: [{ ...sources[0], id: 'custom-history' }], dataDir: await directory(), fetcher: async () => document(history) });
  assert.equal(skill.name, 'adaptive-web-retrieval'); assert.equal((await skill.execute({})).status, 'ok');
  await assert.rejects(skill.execute({ sourceIds: ['unknown'] }), /Unknown source/);
  assert.throws(() => createRetriever({ registry: [{ ...sources[0], id: '../escape' }] }), /Invalid source id/);
});
