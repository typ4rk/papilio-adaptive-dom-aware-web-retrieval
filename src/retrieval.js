import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sources, validateSource } from './registry.js';
import { parsers, validateRecords } from './parsers.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function fetchDocument(url, { fetchImpl = fetch, timeoutMs = 20000, maxBytes = 8 * 1024 * 1024, retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'PAPILIO-Retrieval/0.1', 'accept-language': 'en-US,en;q=0.9' } });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.retryable = response.status === 429 || response.status >= 500;
        throw error;
      }
      const reader = response.body.getReader();
      const chunks = []; let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) { const e = new Error('Response exceeds size limit'); e.retryable = false; throw e; }
          chunks.push(value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      return { body: Buffer.concat(chunks).toString('utf8'), status: response.status, contentType: response.headers.get('content-type'), etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified'), finalUrl: response.url || url };
    } catch (error) {
      if (error.retryable === false || attempt >= retries) throw error;
      await pause(250 * 2 ** attempt);
    }
  }
}

export async function renderDocument(source) {
  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { throw new Error('Dynamic DOM requires npm install --save-dev playwright and a supported browser'); }
  const browser = await chromium.launch({ headless: true, ...(process.env.PAPILIO_BROWSER_CHANNEL ? { channel: process.env.PAPILIO_BROWSER_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block', acceptDownloads: false });
    const host = new URL(source.url).hostname;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.protocol === 'https:' && (url.hostname === host || (source.assetHosts ?? []).includes(url.hostname)) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const response = await page.goto(source.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    if (!response?.ok()) throw new Error(`Dynamic HTTP ${response?.status()}`);
    await page.waitForSelector(source.waitFor ?? 'main', { timeout: 15000 });
    const body = await page.content();
    if (Buffer.byteLength(body) > 8 * 1024 * 1024) throw new Error('Rendered DOM exceeds size limit');
    return { body, status: response.status(), contentType: 'text/html', finalUrl: page.url() };
  } finally { await browser.close(); }
}

export function createRetriever({ registry = sources, dataDir = fileURLToPath(new URL('../.papilio-data', import.meta.url)), fetcher = fetchDocument, renderer = renderDocument } = {}) {
  registry.forEach(source => { validateSource(source); if (!parsers[source.parser]) throw new Error(`Unknown parser: ${source.parser}`); });
  if (new Set(registry.map(s => s.id)).size !== registry.length) throw new Error('Duplicate source ids');
  const root = path.resolve(dataDir);
  async function retrieve(source, { allowDynamic = false } = {}) {
    const failures = [];
    const configHash = digest(JSON.stringify(source));
    const cachePath = path.join(root, 'latest', `${source.id}.json`);
    for (const strategy of source.strategies) {
      if (strategy === 'dynamic' && !allowDynamic) { failures.push({ strategy, error: 'Dynamic DOM disabled' }); continue; }
      try {
        const document = strategy === 'dynamic' ? await renderer(source) : await fetcher(source.url);
        const collectedAt = new Date().toISOString();
        const hash = digest(document.body);
        const evidenceDir = path.join(root, 'evidence', source.id);
        await mkdir(evidenceDir, { recursive: true });
        const evidencePath = path.join(evidenceDir, `${hash}.${strategy === 'api' ? 'json' : 'html'}`);
        await writeFile(evidencePath, document.body);
        const evidence = { sourceId: source.id, url: source.url, finalUrl: document.finalUrl, collectedAt, strategy, sha256: hash, path: evidencePath, parserVersion: '1', status: document.status, contentType: document.contentType, etag: document.etag, lastModified: document.lastModified };
        await writeFile(path.join(evidenceDir, `${hash}.${randomUUID()}.meta.json`), JSON.stringify(evidence, null, 2));
        let parsed;
        try { parsed = validateRecords(parsers[source.parser](document.body)); }
        catch (error) { failures.push({ strategy, error: error.message, evidence }); continue; }
        const records = [...new Map(parsed.map(r => {
          const key = JSON.stringify([source.id, r.version, r.channel, r.platform, r.architecture, r.date, r.locator]);
          return [key, { ...r, id: digest(key), browser: source.browser, kind: source.kind, evidence }];
        })).values()];
        const pagination = strategy === 'api' ? JSON.parse(document.body).nextPageToken : undefined;
        const result = { sourceId: source.id, status: 'ok', stale: false, configHash, collectedAt, failures, coverage: { scope: 'source-response', nextPageToken: pagination ?? null, historicalCompleteness: 'not-guaranteed' }, records };
        await mkdir(path.dirname(cachePath), { recursive: true });
        const temporary = `${cachePath}.${randomUUID()}.tmp`;
        await writeFile(temporary, JSON.stringify(result, null, 2)); await rename(temporary, cachePath);
        return result;
      } catch (error) { failures.push({ strategy, error: error.message }); }
    }
    try {
      const cached = JSON.parse(await readFile(cachePath, 'utf8'));
      if (cached.configHash === configHash) return { ...cached, status: 'stale', stale: true, checkedAt: new Date().toISOString(), failures };
    } catch { /* No compatible last-known-good result. */ }
    return { sourceId: source.id, status: 'failed', stale: false, failures, records: [] };
  }
  return {
    listSources: () => registry.map(s => ({ ...s })),
    async collect({ browser, sourceIds, allowDynamic = false } = {}) {
      if (browser && !['chrome', 'edge'].includes(browser)) throw new Error('Unknown browser');
      if (sourceIds?.some(id => !registry.some(s => s.id === id))) throw new Error('Unknown source id');
      const selected = registry.filter(s => (!browser || s.browser === browser) && (!sourceIds || sourceIds.includes(s.id)));
      if (!selected.length) throw new Error('No sources selected');
      const results = [];
      for (const source of selected) results.push(await retrieve(source, { allowDynamic }));
      return { collectedAt: new Date().toISOString(), status: results.every(r => r.status === 'ok') ? 'ok' : results.every(r => r.status === 'failed') ? 'failed' : 'partial', results };
    }
  };
}
