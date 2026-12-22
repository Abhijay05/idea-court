// Invented company. Same record shape the Jira/Confluence adapter will produce.
const p = (key, title, text, o) => ({ type: 'project', key, title, text, ...o });
const r = (key, customer, topic, title, text = '') => ({ type: 'request', key, customer, topic, title, text });

export const records = [
  p('PAY-88', 'Billing portal invoice download', 'Customers download invoices from the billing portal', { status: 'Done', team: 'Payments', plannedWeeks: 6, actualWeeks: 13, budget: 40000, actualCost: 71000, updated: '2025-03-10' }),
  p('PAY-112', 'Customer billing payment methods', 'Self-service update of cards and payment methods', { status: 'Done', team: 'Payments', plannedWeeks: 8, actualWeeks: 15, budget: 55000, actualCost: 88000, updated: '2025-09-02' }),
  p('PAY-140', 'Self-service subscription changes', 'Customers change plan and billing cycle without contacting us', { status: 'Done', team: 'Payments', plannedWeeks: 5, actualWeeks: 14, budget: 45000, actualCost: 76000, updated: '2026-04-21' }),
  p('PAY-61', 'Customer billing portal', 'First attempt at a self-service billing portal', { status: 'Cancelled', team: 'Payments', reason: 'refund rules were never agreed', updated: '2024-08-15' }),
  p('PAY-171', 'Refund automation', 'Automatic refunds for duplicate charges', { status: 'In progress', team: 'Payments', updated: '2026-12-01' }),
  p('PAY-175', 'Tax calculation upgrade', 'Regional sales tax on every order', { status: 'In progress', team: 'Payments', updated: '2026-12-03' }),
  p('PAY-180', 'Fraud alerts', 'Flag unusual card activity', { status: 'In progress', team: 'Payments', updated: '2026-12-05' }),
  p('CRM-44', 'Account self-service portal', 'One portal where customers manage profile, billing and subscription', { status: 'In progress', team: 'Customer Success', updated: '2026-11-28' }),
  p('OPS-12', 'Warehouse barcode scanning', 'Handheld scanners for stock counts', { status: 'Done', team: 'Operations', plannedWeeks: 10, actualWeeks: 11, budget: 30000, actualCost: 31000, updated: '2025-06-11' }),
  p('HR-9', 'Employee onboarding checklist', 'First week tasks for new starters', { status: 'Done', team: 'People', plannedWeeks: 3, actualWeeks: 3, budget: 5000, actualCost: 4800, updated: '2025-11-20' }),
  r('REQ-301', 'Alder Foods', 'a billing portal', 'Let us manage billing ourselves', 'Self-service portal for invoices and billing'),
  r('REQ-305', 'Alder Foods', 'mobile alerts', 'Mobile alerts for late deliveries'),
  r('REQ-309', 'Brightwell Clinic', 'mobile alerts', 'Phone alerts when an order is late'),
  r('REQ-312', 'Corvane Logistics', 'mobile alerts', 'Push alerts for delivery delays'),
  r('REQ-318', 'Dunmore Retail', 'mobile alerts', 'Delivery delay alerts on mobile'),
  r('REQ-320', 'Fernhill Schools', 'mobile alerts', 'Text alert when a delivery is late'),
  r('REQ-322', 'Eastlake Homes', 'a billing portal', 'Change our billing contact online', 'Self-service billing portal'),
  { type: 'policy', key: 'DOC-7', covers: 'customer-data', title: 'Customer data policy', text: 'Any project that stores or shows customer data needs a completed legal review' },
  { type: 'review', key: 'LEG-52', title: 'Privacy review for billing self-service', status: 'Done' },
  { type: 'review', key: 'LEG-60', title: 'Privacy review for portal', status: 'In progress' },
  { type: 'review', key: 'LEG-33', title: 'Privacy review for recruitment site', status: 'Done' },
  { type: 'case', key: 'DOC-31', title: 'Billing portal business case', text: 'Refund rules agreed in October', updated: '2026-10-30' },
  { type: 'goal', key: 'GOAL-1', title: 'Cut late deliveries by half', text: 'Fewer delivery delays and faster alerts' },
  { type: 'goal', key: 'GOAL-2', title: 'Reduce repeat contact volume by 30%', text: 'Customers solve common questions without calling' },
];

export const pitch = {
  title: 'Self-service billing portal', text: 'Customers manage invoices, cards and billing without contacting us',
  weeks: 6, budget: 40000, team: 'Payments', usesCustomerData: true, linked: [], mergedWith: [],
};
