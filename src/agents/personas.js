// The five department agents, plus Intake and the Judge. Departments, never real named people.
export const AGENTS = {
  Sales: {
    goal: 'Find out whether there is real customer demand for this idea, compared with what customers ask for most.',
    tools: ['search_records', 'get_record'],
    hint: 'Search customer requests (type "request"). Compare the figure for customers asking for this idea with the figures for different ideas. Object if far more customers want something else.',
    severity: 'high',
  },
  Finance: {
    goal: 'Find out whether this will cost more than claimed, and whether similar projects were cancelled.',
    tools: ['search_records', 'get_record', 'project_stats'],
    hint: 'Compare the budget in this pitch with the median actual cost of similar projects and how far over budget they ran. Mention similar projects that were cancelled if there are any.',
    severity: 'high',
  },
  Legal: {
    goal: 'Find out whether any approval, review or policy is missing.',
    tools: ['search_records', 'get_record'],
    hint: 'Search policies (type "policy") and reviews (type "review"). If the idea uses customer data and a policy requires a review, a review only counts once the user has LINKED it to this pitch (see linkedRecords) and it is finished ("Done") and about this idea. If a suitable finished review exists but is not linked, object anyway and name its key in "fix" so the user can link it.',
    severity: 'high',
  },
  Business: {
    goal: 'Find out whether this duplicates work already in progress, or does not serve any company goal.',
    tools: ['search_records', 'get_record'],
    hint: 'Search projects in progress (type "project") that do the same thing, and company goals (type "goal"). Object to duplicated work, or to an idea that serves no goal.',
    severity: 'medium',
  },
  Software: {
    goal: 'Find out whether the timeline is realistic and whether the team has capacity.',
    tools: ['search_records', 'get_record', 'project_stats'],
    hint: 'Compare the weeks in this pitch with the median weeks similar projects actually took. Also consider how many projects the team already has in progress (the company limit is 3).',
    severity: 'high',
  },
};
export const DEPARTMENTS = Object.keys(AGENTS);
export const SEVERITY_COST = { high: 15, medium: 8 };
