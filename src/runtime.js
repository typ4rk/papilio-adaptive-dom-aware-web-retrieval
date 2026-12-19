import { createRetriever } from './retrieval.js';

// PAPILIO hosts can register this descriptor in their own Skill runner.
export function createAdaptiveWebRetrievalSkill(options) {
  const retriever = createRetriever(options);
  return {
    name: 'adaptive-web-retrieval',
    execute: input => retriever.collect(input),
    listSources: retriever.listSources
  };
}

export function agentInputs(collection) {
  const records = collection.results.filter(r => r.status === 'ok').flatMap(r => r.records);
  const collectionIssues = collection.results.filter(r => r.status !== 'ok').map(r => ({ sourceId: r.sourceId, status: r.status, failures: r.failures }));
  return {
    trendCollector: { records, collectionIssues },
    impactAnalyzer: { changes: records.filter(r => r.kind === 'changes'), releases: records.filter(r => r.kind === 'release'), collectionIssues },
    techAdvisor: { changes: records.filter(r => r.kind === 'changes'), schedules: records.filter(r => r.kind === 'schedule'), collectionIssues }
  };
}
