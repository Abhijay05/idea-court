// Storage on top of Forge KVS. The kvs object is passed in, so tests use a Map.
// Keys include the accountId from the Forge context, never from user input: one user cannot open another's trial.
export const AI_TRIALS_PER_DAY = 5;

export function makeStore(kvs) {
  const trialKey = (accountId, id) => `trial:${accountId}:${id}`;
  return {
    async getTrial(accountId, id) { return (await kvs.get(trialKey(accountId, id))) || null; },
    async saveTrial(state) {
      await kvs.set(trialKey(state.accountId, state.id), state);
      await kvs.set(`latest:${state.accountId}`, state.id);
    },
    async latestTrial(accountId) {
      const id = await kvs.get(`latest:${accountId}`);
      return id ? this.getTrial(accountId, id) : null;
    },
    // Records are saved in chunks of 100 so no single stored value gets large.
    async getRecords(id) {
      const chunks = (await kvs.get(`records:${id}`)) || 0;
      const parts = await Promise.all(Array.from({ length: chunks }, (_, i) => kvs.get(`records:${id}:${i}`)));
      return parts.flatMap((p) => p || []);
    },
    async saveRecords(id, records) {
      const chunks = Math.ceil(records.length / 100);
      for (let i = 0; i < chunks; i++) await kvs.set(`records:${id}:${i}`, records.slice(i * 100, i * 100 + 100));
      await kvs.set(`records:${id}`, chunks);
    },
    async getSettings() { return { aiForRealProjects: false, sampleProject: '', ...((await kvs.get('settings')) || {}) }; },
    async saveSettings(patch) { const s = { ...(await this.getSettings()), ...patch }; await kvs.set('settings', s); return s; },
    // Per-site daily AI trial limit. Returns true if this trial may use AI, and counts it.
    async takeAiTrial(today = new Date().toISOString().slice(0, 10)) {
      const key = `usage:${today}`;
      const used = (await kvs.get(key)) || 0;
      if (used >= AI_TRIALS_PER_DAY) return false;
      await kvs.set(key, used + 1);
      return true;
    },
    async aiTrialsUsed(today = new Date().toISOString().slice(0, 10)) { return (await kvs.get(`usage:${today}`)) || 0; },
  };
}

export function memoryKvs() {
  const m = new Map();
  return { map: m, get: async (k) => structuredClone(m.get(k)), set: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); } };
}
