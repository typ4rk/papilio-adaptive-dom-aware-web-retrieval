import { load } from 'cheerio';

const clean = text => text.replace(/\s+/g, ' ').trim();
const textOf = html => { const $ = load(html); $('script,style').remove(); return clean($.text()); };
const record = (version, channel, date, locator, extra = {}) => ({ version: String(version), channel, date: date ?? null, locator, ...extra });

export const parsers = {
  chromeHistory(body) {
    const data = JSON.parse(body);
    if (!Array.isArray(data.releases)) throw new Error('Schema drift: releases missing');
    return data.releases.map((r, i) => record(r.version, 'stable', r.serving?.startTime, `$.releases[${i}]`, { dateType: 'observed', precision: 'instant', platform: 'win64', rolloutFraction: r.fraction }));
  },
  chromeSchedule(body) {
    const data = JSON.parse(body);
    if (!Array.isArray(data.mstones)) throw new Error('Schema drift: mstones missing');
    return data.mstones.flatMap((m, i) => ['stable_date', 'earliest_beta', 'early_stable'].filter(k => m[k]).map(k => record(m.mstone, k === 'earliest_beta' ? 'beta' : k === 'early_stable' ? 'early-stable' : 'stable', m[k].slice(0, 10), `$.mstones[${i}].${k}`, { dateType: 'planned', precision: 'day' })));
  },
  chromeFeed(body) {
    const entries = JSON.parse(body).feed?.entry;
    if (!Array.isArray(entries)) throw new Error('Schema drift: feed.entry missing');
    return entries.flatMap((e, i) => {
      const title = e.title?.$t ?? '';
      const text = textOf(e.content?.$t ?? '');
      const versions = [...new Set(text.match(/\b\d{2,3}\.\d+\.\d+\.\d+\b/g) ?? [])];
      const channel = /extended stable/i.test(title) ? 'extended-stable' : /beta/i.test(title) ? 'beta' : /dev channel/i.test(title) ? 'dev' : /stable/i.test(title) ? 'stable' : 'unknown';
      return versions.map(v => record(v, channel, e.published?.$t, `$.feed.entry[${i}]`, { dateType: 'published', precision: 'instant', title, text, originalUrl: e.link?.find(l => l.rel === 'alternate')?.href }));
    });
  },
  edgeProducts(body) {
    const products = JSON.parse(body);
    if (!Array.isArray(products)) throw new Error('Schema drift: product array missing');
    return products.flatMap((p, i) => {
      if (!['Stable', 'Beta', 'Dev', 'Canary', 'ExtendedStable'].includes(p.Product)) return [];
      if (!Array.isArray(p.Releases)) throw new Error('Schema drift: Releases missing');
      return p.Releases.map((r, j) => record(r.ProductVersion, p.Product.toLowerCase(), r.PublishedTime, `$[${i}].Releases[${j}]`, { dateType: 'published', precision: 'local-datetime', platform: r.Platform, architecture: r.Architecture }));
    });
  },
  edgeSchedule(body) {
    const $ = load(body);
    const table = $('main table').filter((i, el) => /Release status/i.test($(el).text()) && /Extended Stable/i.test($(el).text())).first();
    const headers = table.find('thead th').map((i, el) => clean($(el).text())).get();
    if (!/^Version$/i.test(headers[0] ?? '') || !/Release status/i.test(headers[1] ?? '')) throw new Error('DOM drift: schedule headers missing');
    const channels = headers.slice(2).map(h => /Extended Stable/i.test(h) ? 'extended-stable' : /Beta/i.test(h) ? 'beta' : /Stable/i.test(h) ? 'stable' : null);
    if (channels.some(c => !c)) throw new Error('DOM drift: unknown channel header');
    return table.find('tbody tr').toArray().flatMap((el, i) => {
      const cells = $(el).find('td').map((j, td) => clean($(td).text())).get();
      if (cells.length !== headers.length && !(cells.length === headers.length - 1 && channels.at(-1) === 'extended-stable')) throw new Error('DOM drift: schedule column count');
      return channels.flatMap((channel, j) => {
        const rawDate = cells[j + 2];
        if (!rawDate && channel === 'extended-stable') return [];
        if (/not applicable/i.test(rawDate)) return [];
        const match = rawDate.match(/(?:Week of )?(\d{1,2})-([A-Za-z]+)-(\d{4})/i);
        const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
        const month = match ? months.findIndex(m => m === match[2].toLowerCase() || m.slice(0, 3) === match[2].toLowerCase()) + 1 : 0;
        if (!match || !month) throw new Error(`DOM drift: unknown schedule date: ${rawDate}`);
        return [record(cells[0], channel, `${match[3]}-${String(month).padStart(2, '0')}-${match[1].padStart(2, '0')}`, `main table(schedule) tbody tr[${i}] td[${j + 2}]`, { dateType: /^Week of/i.test(rawDate) ? 'planned' : 'actual', precision: /^Week of/i.test(rawDate) ? 'week' : 'day', rawDate, releaseStatus: cells[1] })];
      });
    });
  },
  edgeNotes(body) {
    const $ = load(body);
    return $('main h2').toArray().flatMap(el => {
      const heading = clean($(el).text());
      const match = heading.match(/^Version (\d+\.\d+\.\d+\.\d+):\s*(.+?)\s*\(/);
      if (!match) return [];
      const content = $(el).nextUntil('h2').clone();
      content.find('script,style').remove();
      return [record(match[1], /extended stable/i.test(heading) ? 'extended-stable' : 'stable', match[2], `#${$(el).attr('id')}`, { dateType: 'published', precision: 'day', title: heading, text: clean(content.text()) })];
    });
  }
};

export function validateRecords(records) {
  if (!records.length) throw new Error('Empty extraction; possible schema/DOM drift');
  for (const r of records) {
    if (!/^\d{2,3}(?:\.\d+){0,3}$/.test(r.version) || !r.channel || !r.locator || !r.date || Number.isNaN(Date.parse(r.date))) throw new Error(`Invalid record at ${r.locator}`);
    if (r.rolloutFraction !== undefined && (typeof r.rolloutFraction !== 'number' || r.rolloutFraction < 0 || r.rolloutFraction > 1)) throw new Error('Invalid rollout fraction');
    if ('text' in r && r.text.length < 20) throw new Error('Empty change content');
  }
  return records;
}
