// Stand-in for @forge/bridge when the courtroom runs locally (npm run local): calls the local server instead of Forge.
export async function invoke(name, payload = {}) {
  const res = await fetch(`/api/${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  return res.json();
}
export const view = { getContext: async () => ({ accountId: 'local-user' }) };
