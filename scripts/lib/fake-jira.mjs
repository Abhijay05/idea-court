// A tiny in-memory Jira for tests and local runs. Understands the three JQL shapes the app uses.
import { PROPERTY, SAMPLE_LABEL } from '../../src/services/evidence.js';

export function fakeJira() {
  const issues = [];
  let n = 0;
  const match = (jql, i) => {
    const key = jql.match(/^key in \(([^)]*)\)/);
    if (key) return key[1].split(',').includes(i.key);
    const proj = jql.match(/project = "([A-Z0-9_]+)"/)?.[1];
    if (proj && i.project !== proj) return false;
    if (jql.includes(`labels = "${SAMPLE_LABEL}"`) && !i.fields.labels.includes(SAMPLE_LABEL)) return false;
    return true;
  };
  return {
    issues,
    addReal(project, summary, props) { issues.push({ key: `${project}-${++n}`, project, fields: { summary, labels: props ? [SAMPLE_LABEL] : [], status: { name: 'Done', statusCategory: { key: 'done' } } }, properties: props ? { [PROPERTY]: props } : {} }); },
    async searchJql({ jql, maxResults, nextPageToken }) {
      const all = issues.filter((i) => match(jql, i));
      const start = Number(nextPageToken || 0);
      const page = all.slice(start, start + maxResults);
      return { issues: page, nextPageToken: start + maxResults < all.length ? String(start + maxResults) : undefined, isLast: start + maxResults >= all.length };
    },
    async createBulk({ issueUpdates }) {
      const created = issueUpdates.map((u) => {
        const key = `${u.fields.project.key}-${++n}`;
        issues.push({ key, project: u.fields.project.key, fields: { summary: u.fields.summary, labels: u.fields.labels || [], description: u.fields.description,
          status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: Object.fromEntries((u.properties || []).map((p) => [p.key, p.value])) });
        return { key };
      });
      return { issues: created, errors: [] };
    },
    async deleteIssue(key) { issues.splice(issues.findIndex((i) => i.key === key), 1); },
    async getProject() { return { issueTypes: [{ id: '5', name: 'Sub-task', subtask: true }, { id: '10', name: 'Task', subtask: false }] }; },
    async listProjects() { return [{ key: 'ICS', name: 'Idea Court Sample' }, { key: 'REAL', name: 'A real project' }]; },
    async myself() { return { displayName: process.env.LOCAL_USER_NAME || 'Test User' }; },
    async myPermissions() { return { permissions: { ADMINISTER: { havePermission: true } } }; },
  };
}

