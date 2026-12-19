export const sources = [
  { id: 'chrome-history', browser: 'chrome', kind: 'release', url: 'https://versionhistory.googleapis.com/v1/chrome/platforms/win64/channels/stable/versions/all/releases?pageSize=50', parser: 'chromeHistory', strategies: ['api'] },
  { id: 'chrome-schedule', browser: 'chrome', kind: 'schedule', url: 'https://chromiumdash.appspot.com/fetch_milestone_schedule', parser: 'chromeSchedule', strategies: ['api'] },
  { id: 'chrome-changes', browser: 'chrome', kind: 'changes', url: 'https://chromereleases.googleblog.com/feeds/posts/default?alt=json&max-results=20', parser: 'chromeFeed', strategies: ['api'] },
  { id: 'edge-products', browser: 'edge', kind: 'release', url: 'https://edgeupdates.microsoft.com/api/products?view=enterprise', parser: 'edgeProducts', strategies: ['api'] },
  { id: 'edge-schedule', browser: 'edge', kind: 'schedule', url: 'https://learn.microsoft.com/en-us/deployedge/microsoft-edge-release-schedule', parser: 'edgeSchedule', strategies: ['static', 'dynamic'], waitFor: 'main table tbody tr' },
  { id: 'edge-changes', browser: 'edge', kind: 'changes', url: 'https://learn.microsoft.com/en-us/deployedge/microsoft-edge-relnote-stable-channel', parser: 'edgeNotes', strategies: ['static', 'dynamic'], waitFor: 'main h2[id^="version-"]' }
];

export function validateSource(source) {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(source.id)) throw new Error('Invalid source id');
  const url = new URL(source.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Source requires a public HTTPS URL');
  if (!['chrome', 'edge'].includes(source.browser)) throw new Error('Invalid browser');
  if (!Array.isArray(source.strategies) || !source.strategies.length || source.strategies.some(s => !['api', 'static', 'dynamic'].includes(s))) throw new Error('Invalid strategies');
  return source;
}
