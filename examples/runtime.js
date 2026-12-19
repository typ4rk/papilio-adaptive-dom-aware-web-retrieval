import { createAdaptiveWebRetrievalSkill, agentInputs } from '../src/runtime.js';

const skill = createAdaptiveWebRetrievalSkill();
// Host-specific registration: runtime.registerSkill(skill.name, skill.execute).
const collection = await skill.execute({ browser: 'edge' });
const inputs = agentInputs(collection);
console.log(JSON.stringify({ collection, inputs }, null, 2));
// Host-specific dispatch: trendCollector.run(inputs.trendCollector), etc.
