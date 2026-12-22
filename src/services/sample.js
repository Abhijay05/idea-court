// "Load sample company": creates the invented company's history as real Jira issues, after the user confirms the count.
// Running it twice makes no duplicates. "Remove" deletes only issues that have BOTH the sample label and our property.
import { records as SAMPLE, pitch as SAMPLE_PITCH } from '../sample/company.js';
import { PROPERTY, SAMPLE_LABEL, searchIssues, textToAdf, validProjectKey } from './evidence.js';

const sampleJql = (projectKey) => `project = "${projectKey}" AND labels = "${SAMPLE_LABEL}" ORDER BY created ASC`;
const isOurs = (issue) => (issue.fields?.labels || []).includes(SAMPLE_LABEL) && Boolean(issue.properties?.[PROPERTY]?.sampleKey);

export async function previewSample(client, projectKey) {
  if (!validProjectKey(projectKey)) throw new Error('Pick a project.');
  const existing = (await searchIssues(client, sampleJql(projectKey), { fields: ['labels'] })).filter(isOurs);
  const have = new Set(existing.map((i) => i.properties[PROPERTY].sampleKey));
  const keyMap = Object.fromEntries(existing.map((i) => [i.properties[PROPERTY].sampleKey, i.key]));
  return { projectKey, total: SAMPLE.length, existing: have.size, toCreate: SAMPLE.filter((r) => !have.has(r.key)).length, keyMap };
}

export function issuePayload(record, projectKey, issueTypeId) {
  const { key, title, text, ...rest } = record;
  return {
    fields: { project: { key: projectKey }, issuetype: { id: issueTypeId }, summary: title, labels: [SAMPLE_LABEL], description: textToAdf(text || '') },
    properties: [{ key: PROPERTY, value: { ...rest, sampleKey: key } }],
  };
}

export async function loadSample(client, projectKey) {
  const preview = await previewSample(client, projectKey);
  if (!preview.toCreate) return { ...preview, created: 0, keyMap: await sampleKeyMap(client, projectKey) };
  const project = await client.getProject(projectKey);
  const type = (project.issueTypes || []).find((t) => !t.subtask && /^task$/i.test(t.name)) || (project.issueTypes || []).find((t) => !t.subtask);
  if (!type) throw new Error('This project has no issue type we can use.');
  const existing = (await searchIssues(client, sampleJql(projectKey), { fields: ['labels'] })).filter(isOurs);
  const have = new Set(existing.map((i) => i.properties[PROPERTY].sampleKey));
  const missing = SAMPLE.filter((r) => !have.has(r.key)).map((r) => issuePayload(r, projectKey, type.id));
  let created = 0;
  const errors = [];
  for (let i = 0; i < missing.length; i += 50) {
    const res = await client.createBulk({ issueUpdates: missing.slice(i, i + 50) });
    created += (res.issues || []).length;
    errors.push(...(res.errors || []));
  }
  return { ...preview, created, failed: errors.length, keyMap: await sampleKeyMap(client, projectKey) };
}

// Sample key (PAY-88) -> real Jira key (e.g. ICS-1), so the sample pitch can link real issues.
export async function sampleKeyMap(client, projectKey) {
  const issues = (await searchIssues(client, sampleJql(projectKey), { fields: ['labels'] })).filter(isOurs);
  return Object.fromEntries(issues.map((i) => [i.properties[PROPERTY].sampleKey, i.key]));
}

export async function removeSample(client, projectKey) {
  if (!validProjectKey(projectKey)) throw new Error('Pick a project.');
  const ours = (await searchIssues(client, sampleJql(projectKey), { fields: ['labels'] })).filter(isOurs);
  let deleted = 0;
  for (const issue of ours) { await client.deleteIssue(issue.key); deleted++; }
  return { deleted };
}

export const samplePitch = () => structuredClone(SAMPLE_PITCH);
