// Everything the courtroom and Rovo can ask the server to do. No Forge imports: src/index.js passes in
// a Jira client (calls made as the signed-in user), the KVS store, the AI keys and fetch.
import { makeContext } from './engine/trial.js';
import { findSimilar } from './engine/similar.js';
import { projectStats } from './engine/stats.js';
import { checkStatement, keysIn } from './engine/statement.js';
import { witnessLines } from './engine/witness.js';
import * as court from './trial/court.js';
import { createAi } from './ai/providers.js';
import { loadRecords, loadKeys, validProjectKey, textToAdf } from './services/evidence.js';
import * as sample from './services/sample.js';
import { makeStore, AI_TRIALS_PER_DAY } from './services/store.js';

const GAP_LABEL = 'idea-court-gap';
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function makeApp({ client, kvs, keys = {}, fetch, sleep }) {
  const store = makeStore(kvs);
  const aiConfigured = Boolean(keys.gemini || keys.groq);

  async function isAdmin() {
    try { return Boolean((await client.myPermissions('ADMINISTER'))?.permissions?.ADMINISTER?.havePermission); } catch { return false; }
  }
  async function load(accountId, trialId) {
    const state = await store.getTrial(accountId, String(trialId || ''));
    if (!state) throw new Error('Trial not found. Start a new one.');
    const ctx = makeContext(await store.getRecords(state.id));
    const ai = state.mode === 'ai' ? createAi({ keys, fetch, sleep }) : null;
    if (state.mode === 'ai' && !ai) { state.mode = 'rules'; state.modeNote = 'No AI key is set. Rules-only trial.'; }
    return { state, deps: { ctx, ai } };
  }
  const save = async (state) => { await store.saveTrial(state); return court.publicView(state); };

  return {
    async bootstrap(_, accountId) {
      const [me, projects, settings, admin, latest, used] = await Promise.all([
        client.myself().catch(() => ({})), client.listProjects().catch(() => []), store.getSettings(), isAdmin(),
        store.latestTrial(accountId), store.aiTrialsUsed(),
      ]);
      const keyMap = settings.sampleProject ? await sample.sampleKeyMap(client, settings.sampleProject).catch(() => ({})) : {};
      return {
        user: me.displayName || 'there', projects, settings, isAdmin: admin, aiConfigured, keyMap,
        aiTrialsLeft: Math.max(0, AI_TRIALS_PER_DAY - used), latest: latest ? court.publicView(latest) : null,
        samplePitch: sample.samplePitch(),
      };
    },

    previewSample: ({ projectKey }) => sample.previewSample(client, projectKey),
    async loadSample({ projectKey, confirm }) {
      if (confirm !== true) throw new Error('Please confirm first.');
      const result = await sample.loadSample(client, projectKey);
      await store.saveSettings({ sampleProject: projectKey });
      return result;
    },
    async removeSample({ projectKey, confirm }) {
      if (confirm !== true) throw new Error('Please confirm first.');
      const result = await sample.removeSample(client, projectKey);
      const s = await store.getSettings();
      if (s.sampleProject === projectKey) await store.saveSettings({ sampleProject: '' });
      return result;
    },
    async setAiForRealProjects({ on }) {
      if (!(await isAdmin())) throw new Error('Only a Jira admin can change this.');
      return store.saveSettings({ aiForRealProjects: on === true });
    },

    async newTrial({ projectKey }, accountId) {
      if (!validProjectKey(projectKey)) throw new Error('Pick a project.');
      const settings = await store.getSettings();
      const isSample = settings.sampleProject === projectKey;
      let records = await loadRecords(client, projectKey);
      if (!records.length) throw new Error('This project has no issues yet. Load the sample company into it first.');
      // Privacy: only sample-company data goes to the free AI, unless an admin turned AI on for real projects.
      const aiWanted = aiConfigured && (isSample || settings.aiForRealProjects);
      if (aiWanted && !settings.aiForRealProjects) records = records.filter((r) => r.sample);
      const aiAllowed = aiWanted && records.length > 0 && (await store.takeAiTrial());
      const latest = await store.latestTrial(accountId);
      const state = court.newTrial({ id: newId(), accountId, projectKey, aiAllowed, previous: latest?.verdict || null });
      if (!aiAllowed) {
        state.modeNote = !aiConfigured ? 'No AI key is set yet. Rules-only trial.'
          : !aiWanted ? 'AI is off for real projects until a Jira admin turns it on. Rules-only trial.'
            : `This site has used its ${AI_TRIALS_PER_DAY} AI trials for today. Rules-only trial.`;
      }
      await store.saveRecords(state.id, records);
      return save(state);
    },
    async intake({ trialId, words }, accountId) {
      const { state, deps } = await load(accountId, trialId);
      await court.intake(state, String(words || '').slice(0, 3000), deps);
      return save(state);
    },
    async start({ trialId, pitch }, accountId) {
      const { state, deps } = await load(accountId, trialId);
      court.start(state, pitch || {}, deps.ctx);
      return save(state);
    },
    async advance({ trialId }, accountId) {
      const { state, deps } = await load(accountId, trialId);
      await court.advance(state, deps);
      return save(state);
    },
    async defend({ trialId, defence }, accountId) {
      const { state, deps } = await load(accountId, trialId);
      court.defend(state, defence || {}, deps.ctx);
      return save(state);
    },
    async testClerk({ trialId }, accountId) {
      const { state, deps } = await load(accountId, trialId);
      court.demoFalseClaim(state, deps.ctx);
      return save(state);
    },
    async rest({ trialId }, accountId) {
      const { state } = await load(accountId, trialId);
      court.rest(state);
      return save(state);
    },
    async createGapTasks({ trialId, confirm }, accountId) {
      if (confirm !== true) throw new Error('Please confirm first.');
      const { state } = await load(accountId, trialId);
      if (!state.verdict?.gaps?.length) return { created: [] };
      if (state.gapTasks?.length) return { created: state.gapTasks };
      const project = await client.getProject(state.projectKey);
      const type = (project.issueTypes || []).find((t) => !t.subtask && /^task$/i.test(t.name)) || (project.issueTypes || []).find((t) => !t.subtask);
      const res = await client.createBulk({ issueUpdates: state.verdict.gaps.map((g) => ({
        fields: { project: { key: state.projectKey }, issuetype: { id: type.id }, labels: [GAP_LABEL],
          summary: `Idea Court gap (${g.department}): ${g.fix}`.slice(0, 250),
          description: textToAdf(`From the Idea Court trial of "${state.pitch.title}". ${g.department} objection that still stands.`) },
      })) });
      state.gapTasks = (res.issues || []).map((i) => i.key);
      await store.saveTrial(state);
      return { created: state.gapTasks };
    },

    // ----- Rovo actions (also exposed through MCP). Read-only. -----
    async checkClaim({ statement, recordKeys }) {
      const text = String(statement || '').slice(0, 1000);
      const extra = String(recordKeys || '').split(/[\s,]+/).map((k) => k.trim().toUpperCase()).filter(Boolean);
      const records = await loadKeys(client, [...keysIn(text), ...extra]);
      const result = checkStatement(text, extra, makeContext(records));
      return [`Verdict: ${result.verdict.toUpperCase()}`, ...result.findings.map((f) => `${f.ok ? '✓' : '✗'} ${f.message}`),
        result.records.length ? `Records: ${JSON.stringify(result.records)}` : ''].filter(Boolean).join('\n');
    },
    async findWitnesses({ idea, project }) {
      const settings = await store.getSettings();
      const projectKey = String(project || settings.sampleProject || '').toUpperCase();
      if (!validProjectKey(projectKey)) return 'Tell me which Jira project to search (its key, like PAY).';
      const ctx = makeContext(await loadRecords(client, projectKey));
      const similar = findSimilar(ctx.index, { title: String(idea || ''), text: '' }, { type: 'project', min: 0.1 }).slice(0, 6).map((m) => m.record);
      if (!similar.length) return `No similar past projects found in ${projectKey}.`;
      const stats = projectStats(similar);
      return [`Similar past projects in ${projectKey}:`,
        ...similar.map((r) => `- ${r.key} "${r.title}" (${r.status}). ${witnessLines(r).join(' ')}`.trim()),
        stats.count ? `Finished ones usually took ${stats.medianActualWeeks ?? '?'} weeks (planned ${stats.medianPlannedWeeks ?? '?'}), ${stats.medianWeeksOverrunPct ?? '?'}% over plan.` : '',
        'Similar projects usually behave like this; it is not a prediction.'].filter(Boolean).join('\n');
    },
    async getTrial({ trialId }, accountId) {
      const state = trialId ? await store.getTrial(accountId, String(trialId)) : await store.latestTrial(accountId);
      if (!state) return 'You have no trials yet. Open Idea Court in Jira (Apps menu) and start one.';
      const pts = Object.values(state.points || {});
      const struck = (state.transcript || []).filter((e) => e.kind === 'struck').map((e) => `${e.speaker}: "${e.text}" (${(e.problems || []).map((p) => p.message).join('; ')})`);
      return [`Trial of "${state.pitch?.title || 'untitled'}" (${state.mode === 'ai' ? 'AI trial' : 'rules-only trial'}), phase: ${state.phase}.`,
        state.verdict ? `Score ${state.verdict.score}/100. ${state.verdict.summary}` : '',
        'Objections:', ...pts.map((p) => `- ${p.department} [${p.status}]: ${p.text || '(none)'}${p.fix ? ` Fix: ${p.fix}` : ''}`),
        state.verdict ? `Rulings: ${state.verdict.rulings.map((r) => `${r.department} ${r.ruling}`).join(', ')}` : '',
        struck.length ? `Struck from the record:\n${struck.join('\n')}` : '',
        state.verdict?.gaps?.length ? `Gaps to close: ${state.verdict.gaps.map((g) => `${g.department}: ${g.fix}`).join(' | ')}` : '',
      ].filter(Boolean).join('\n');
    },
  };
}
