// Jira issues -> trial records. The Jira client is passed in (see src/index.js), so this file has no Forge imports.
// Jira has no budget field: planned and actual figures live in the issue property "idea-court.record".
export const PROPERTY = 'idea-court.record';
export const SAMPLE_LABEL = 'idea-court-sample';
export const MAX_ISSUES = 300;
const NUMBERS = ['plannedWeeks', 'actualWeeks', 'budget', 'actualCost'];
const STRINGS = ['type', 'team', 'customer', 'topic', 'covers', 'reason', 'status', 'updated', 'sampleKey'];
const TYPES = ['project', 'request', 'policy', 'review', 'case', 'goal', 'staffing'];

export const validProjectKey = (k) => /^[A-Z][A-Z0-9_]{1,9}$/.test(String(k || ''));
export const validIssueKey = (k) => /^[A-Z][A-Z0-9_]{1,9}-\d{1,9}$/.test(String(k || ''));

// Atlassian Document Format -> plain text.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  return ['paragraph', 'heading', 'listItem'].includes(node.type) ? `${inner}\n` : inner;
}
export const textToAdf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text: String(text) }] : [] }] });

function jiraStatus(fields) {
  const name = fields?.status?.name || '';
  const cat = fields?.status?.statusCategory?.key;
  if (/cancel|won.?t do|abandon/i.test(name)) return 'Cancelled';
  if (cat === 'done') return 'Done';
  if (cat === 'indeterminate') return 'In progress';
  return name || 'To do';
}

export function issueToRecord(issue) {
  const p = issue?.properties?.[PROPERTY] || {};
  const f = issue?.fields || {};
  const r = {
    key: issue.key,
    type: TYPES.includes(p.type) ? p.type : 'project',
    title: String(f.summary || '').slice(0, 200),
    text: adfToText(f.description).replace(/\s+/g, ' ').trim().slice(0, 500),
    status: jiraStatus(f),
    updated: String(f.updated || '').slice(0, 10),
  };
  for (const k of STRINGS) if (typeof p[k] === 'string' && p[k]) r[k] = p[k].slice(0, 200);
  for (const k of NUMBERS) if (typeof p[k] === 'number' && Number.isFinite(p[k]) && p[k] >= 0) r[k] = p[k];
  r.sample = Boolean(p.sampleKey) && (f.labels || []).includes(SAMPLE_LABEL);
  if (!TYPES.includes(r.type)) r.type = 'project';
  return r;
}

// Reads up to 300 issues from one project, as the signed-in user.
export async function searchIssues(client, jql, { max = MAX_ISSUES, fields = ['summary', 'description', 'status', 'labels', 'updated'] } = {}) {
  const issues = [];
  let nextPageToken;
  do {
    const page = await client.searchJql({ jql, fields, properties: [PROPERTY], maxResults: Math.min(100, max - issues.length), ...(nextPageToken ? { nextPageToken } : {}) });
    issues.push(...(page.issues || []));
    nextPageToken = page.isLast === false || page.nextPageToken ? page.nextPageToken : undefined;
  } while (nextPageToken && issues.length < max);
  return issues.slice(0, max);
}

export async function loadRecords(client, projectKey, { onlySample = false } = {}) {
  if (!validProjectKey(projectKey)) throw new Error('Pick a project.');
  const issues = await searchIssues(client, `project = "${projectKey}" ORDER BY updated DESC`);
  const records = issues.map(issueToRecord);
  return onlySample ? records.filter((r) => r.sample) : records;
}

// For check-claim: fetch just the issues a statement names.
export async function loadKeys(client, keys) {
  const ok = [...new Set(keys)].filter(validIssueKey).slice(0, 20);
  if (!ok.length) return [];
  return (await searchIssues(client, `key in (${ok.join(',')})`, { max: 20 })).map(issueToRecord);
}
