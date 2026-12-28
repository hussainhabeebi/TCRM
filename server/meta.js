// Every module is declared here. The database tables, permissions, API, forms,
// lists, boards and reports are all derived from these definitions.

export const VERTICALS = ['Real Estate', 'Hospitality', 'Builders', 'Contracting'];
export const SOURCES = ['Website', 'WhatsApp', 'Meta Lead Form', 'Instagram', 'Google Ads', 'Property Portal', 'Referral', 'Walk-in', 'Phone', 'Other'];
export const ROLES = ['Administrator', 'Management', 'Sales Manager', 'Sales Executive', 'Marketing Manager', 'HR Manager', 'Project Manager', 'Site Engineer', 'Purchase Manager', 'Employee', 'Customer'];
export const LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Site Visit', 'Negotiation', 'Won', 'Lost'];
const UNITS = ['Nos', 'Bag', 'Kg', 'Tonne', 'Cu.m', 'Sq.ft', 'Sq.m', 'Running m', 'Litre', 'Load'];

const f = (name, label, type = 'Data', o = {}) => ({ name, label, type, ...o });
const sel = (name, label, options, o = {}) => f(name, label, 'Select', { options, ...o });
const link = (name, label, options, o = {}) => f(name, label, 'Link', { options, ...o });
const user = (name, label, o = {}) => link(name, label, 'User', o);
const sec = (label) => ({ name: `_sec_${label.toLowerCase().replace(/\W+/g, '_')}`, label, type: 'Section' });
const req = { reqd: true };
const ro = { ro: true };
const lineItems = (rate) => f('items', 'Items', 'Table', {
  reqd: true,
  fields: [
    link('item', 'Item', 'Item', req), f('qty', 'Quantity', 'Float', req), sel('unit', 'Unit', UNITS),
    ...(rate ? [f('rate', 'Rate', 'Currency', req), f('amount', 'Amount', 'Currency', ro)] : []),
  ],
});

const t = (from, action, to, roles, o = {}) => ({ from, action, to, roles, ...o });

export const DOCTYPES = [
  // ───────────────────────── Sales
  {
    name: 'Lead', module: 'Sales', prefix: 'LEAD', title: 'lead_name', status: 'status', kanban: 'status', date: 'created',
    own: ['assigned_to', 'owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own', 'Marketing Manager': 'r' },
    list: ['status', 'vertical', 'source', 'ai_rating', 'budget', 'assigned_to', 'next_follow_up'],
    groupBy: ['source', 'status', 'vertical', 'project_interest', 'assigned_to', 'campaign', 'lost_reason', 'ai_rating'], measures: ['budget'],
    ai: [{ key: 'score', label: 'Score this lead' }, { key: 'draft_message', label: 'Draft a follow-up' }],
    fields: [
      f('lead_name', 'Customer name', 'Data', req), f('phone', 'Phone', 'Phone'), f('email', 'Email', 'Email'),
      sel('vertical', 'Business vertical', VERTICALS, req), sel('status', 'Stage', LEAD_STAGES, { default: 'New' }), user('assigned_to', 'Assigned to'),
      sec('Requirement'),
      link('project_interest', 'Project of interest', 'Project'), f('budget', 'Budget', 'Currency'), f('location', 'Preferred location'),
      sel('priority', 'Priority', ['Low', 'Medium', 'High'], { default: 'Medium' }), f('requirement', 'Requirement', 'Long Text'),
      sec('Source'),
      sel('source', 'Source', SOURCES, { default: 'Website' }), link('campaign', 'Campaign', 'Campaign'), f('utm_source', 'UTM source'), f('utm_medium', 'UTM medium'), f('utm_campaign', 'UTM campaign'), f('tags', 'Tags', 'Tags'),
      sec('Follow-up'),
      f('next_follow_up', 'Next follow-up', 'Datetime'), f('last_contacted', 'Last contacted', 'Datetime', ro), f('escalated', 'Escalated to manager', 'Check', ro), f('lost_reason', 'Lost reason'),
      sec('AI assessment'),
      f('ai_score', 'AI score', 'Int', ro), sel('ai_rating', 'AI rating', ['Hot', 'Warm', 'Cold'], ro), f('ai_summary', 'AI summary', 'Long Text', ro),
      sec('Linked records'),
      link('duplicate_of', 'Possible duplicate of', 'Lead', ro), link('customer', 'Customer', 'Customer', ro), link('conversation', 'Conversation', 'Conversation', ro),
    ],
  },
  {
    name: 'Follow Up', module: 'Sales', prefix: 'FUP', title: 'subject', status: 'status', kanban: 'status', date: 'due', own: ['assigned_to', 'owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own' },
    list: ['status', 'lead', 'type', 'due', 'assigned_to'], groupBy: ['assigned_to', 'type', 'status'],
    fields: [
      f('subject', 'Subject', 'Data', req), link('lead', 'Lead', 'Lead', req), sel('type', 'Type', ['Call', 'WhatsApp', 'Meeting', 'Site Visit', 'Email'], { default: 'Call' }),
      f('due', 'Due', 'Datetime', req), user('assigned_to', 'Assigned to'), sel('status', 'Status', ['Open', 'Done', 'Cancelled'], { default: 'Open' }), f('notes', 'Notes', 'Long Text'), f('outcome', 'Outcome', 'Long Text'),
    ],
  },
  {
    name: 'Customer', module: 'Sales', prefix: 'CUST', title: 'customer_name', linkable: true,
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc', 'Project Manager': 'r', 'Marketing Manager': 'r' },
    list: ['category', 'vertical', 'phone', 'email'], groupBy: ['vertical', 'category'],
    fields: [
      f('customer_name', 'Customer name', 'Data', req), sel('customer_type', 'Type', ['Individual', 'Company'], { default: 'Individual' }), sel('category', 'Category', ['Customer', 'Investor', 'Customer & Investor'], { default: 'Customer' }),
      f('phone', 'Phone', 'Phone'), f('email', 'Email', 'Email'), sel('vertical', 'Business vertical', VERTICALS), f('address', 'Address', 'Long Text'), link('lead', 'Converted from lead', 'Lead', ro), f('notes', 'Notes', 'Long Text'),
    ],
  },
  {
    name: 'Quotation', module: 'Sales', prefix: 'QTN', title: 'subject', status: 'status', kanban: 'status', date: 'date', own: ['owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own' },
    list: ['status', 'lead', 'customer', 'date', 'grand_total'], groupBy: ['status'], measures: ['grand_total'],
    fields: [
      f('subject', 'Subject', 'Data', req), link('lead', 'Lead', 'Lead'), link('customer', 'Customer', 'Customer'), f('date', 'Date', 'Date', { default: 'today' }), f('valid_till', 'Valid till', 'Date'), sel('status', 'Status', ['Draft', 'Sent', 'Accepted', 'Rejected'], { default: 'Draft' }),
      f('items', 'Items', 'Table', { reqd: true, fields: [f('description', 'Description', 'Data', req), f('qty', 'Quantity', 'Float', req), f('rate', 'Rate', 'Currency', req), f('amount', 'Amount', 'Currency', ro)] }),
      f('gst_percent', 'GST %', 'Percent', { default: 18 }), f('total', 'Net total', 'Currency', ro), f('grand_total', 'Grand total', 'Currency', ro), f('terms', 'Terms', 'Long Text'),
    ],
  },
  {
    name: 'Unit', module: 'Sales', prefix: 'UNIT', title: 'unit_no', status: 'status', linkable: true,
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'r', 'Project Manager': 'rwc' },
    list: ['status', 'project', 'unit_type', 'area', 'price'], groupBy: ['status', 'project', 'unit_type'], measures: ['price', 'area'],
    fields: [f('unit_no', 'Unit', 'Data', req), link('project', 'Project', 'Project', req), sel('unit_type', 'Type', ['1 BHK', '2 BHK', '3 BHK', 'Villa', 'Plot', 'Commercial', 'Room']), f('area', 'Area (sq.ft)', 'Float'), f('price', 'Price', 'Currency'), sel('status', 'Status', ['Available', 'Reserved', 'Sold'], { default: 'Available', ro: true })],
  },
  {
    name: 'Booking', module: 'Sales', prefix: 'BKG', title: 'customer', status: 'status', kanban: 'status', date: 'booking_date', own: ['salesperson', 'owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own' },
    list: ['status', 'unit', 'project', 'booking_date', 'value'], groupBy: ['status', 'project', 'salesperson'], measures: ['value'],
    fields: [link('customer', 'Customer', 'Customer', req), link('unit', 'Unit', 'Unit', req), link('project', 'Project', 'Project', ro), f('booking_date', 'Booking date', 'Date', { default: 'today', reqd: true }), f('value', 'Agreement value', 'Currency', req), user('salesperson', 'Salesperson'), sel('status', 'Status', ['Reserved', 'Confirmed', 'Handed Over', 'Cancelled'], { default: 'Reserved' }), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Payment', module: 'Sales', prefix: 'PAY', title: 'description', status: 'status', date: 'due_date',
    perms: { 'Sales Manager': 'rwcd' },
    list: ['status', 'booking', 'customer', 'due_date', 'amount', 'paid_amount'], groupBy: ['status', 'customer'], measures: ['amount', 'paid_amount'],
    fields: [f('description', 'Instalment', 'Data', req), link('booking', 'Booking', 'Booking', req), link('customer', 'Customer', 'Customer', ro), f('due_date', 'Due date', 'Date', req), f('amount', 'Amount', 'Currency', req), f('paid_amount', 'Paid', 'Currency'), f('paid_on', 'Paid on', 'Date'), f('reference', 'Reference'), sel('status', 'Status', ['Due', 'Partly Paid', 'Paid', 'Overdue'], { default: 'Due', ro: true })],
  },
  {
    name: 'Sales Target', module: 'Sales', prefix: 'TGT', title: 'salesperson', own: ['salesperson'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'r:own' }, list: ['month', 'target_value', 'target_leads'], groupBy: ['salesperson', 'month'], measures: ['target_value'],
    fields: [user('salesperson', 'Salesperson', req), f('month', 'Month (YYYY-MM)', 'Data', { reqd: true, pattern: '^\\d{4}-(0[1-9]|1[0-2])$' }), f('target_value', 'Booking value target', 'Currency', req), f('target_leads', 'Won leads target', 'Int')],
  },
  {
    name: 'Assignment Rule', module: 'Sales', prefix: 'RULE', title: 'title', status: 'enabled',
    perms: { 'Sales Manager': 'rwcd' }, list: ['vertical', 'source', 'priority', 'enabled'],
    fields: [f('title', 'Rule name', 'Data', req), sel('vertical', 'When vertical is', VERTICALS, { help: 'Leave empty to match any vertical' }), sel('source', 'and source is', SOURCES, { help: 'Leave empty to match any source' }), f('priority', 'Priority', 'Int', { default: 10, help: 'Lower numbers are checked first' }), f('enabled', 'Enabled', 'Check', { default: 1 }), f('users', 'Assign in turn to', 'Table', { reqd: true, fields: [user('user', 'User', req)] }), f('last_index', 'Last assigned', 'Int', { ro: true, hidden: true })],
  },
  // ───────────────────────── Marketing
  {
    name: 'Campaign', module: 'Marketing', prefix: 'CMP', title: 'campaign_name', status: 'status', kanban: 'status', date: 'start_date', linkable: true,
    perms: { 'Marketing Manager': 'rwcd', 'Sales Manager': 'r' }, list: ['status', 'platform', 'vertical', 'budget', 'spent', 'end_date'], groupBy: ['platform', 'vertical', 'status', 'type'], measures: ['budget', 'spent'],
    ai: [{ key: 'analyse', label: 'Analyse performance' }, { key: 'copy', label: 'Write campaign copy' }],
    fields: [f('campaign_name', 'Campaign name', 'Data', req), sel('type', 'Type', ['Lead Generation', 'Brand Awareness', 'Event', 'Content', 'Referral'], { default: 'Lead Generation' }), sel('platform', 'Platform', ['Meta', 'Google', 'Instagram', 'WhatsApp', 'Property Portal', 'Print', 'Outdoor', 'Event', 'Email']), sel('status', 'Status', ['Planned', 'Active', 'Paused', 'Completed'], { default: 'Planned' }), user('campaign_owner', 'Owner'), sel('vertical', 'Business vertical', VERTICALS), link('project', 'Project', 'Project'),
      sec('Budget and dates'), f('budget', 'Budget', 'Currency'), f('spent', 'Spent', 'Currency'), f('start_date', 'Start date', 'Date'), f('end_date', 'End date', 'Date'),
      sec('Tracking and content'), f('utm_campaign', 'UTM campaign', 'Data', { help: 'Enquiries carrying this value are matched to the campaign' }), f('meta_form_id', 'Meta lead form ID'), f('audience', 'Audience', 'Long Text'), f('copy', 'Approved copy', 'Long Text')],
  },
  {
    name: 'Marketing Activity', module: 'Marketing', prefix: 'MKT', title: 'title', status: 'status', kanban: 'status', date: 'date',
    perms: { 'Marketing Manager': 'rwcd' }, list: ['status', 'campaign', 'type', 'date', 'assigned_to'], groupBy: ['type', 'status', 'campaign'],
    fields: [f('title', 'Title', 'Data', req), link('campaign', 'Campaign', 'Campaign'), sel('type', 'Type', ['Post', 'Ad', 'Video', 'Email', 'Event', 'Brochure']), f('date', 'Date', 'Date'), user('assigned_to', 'Assigned to'), sel('status', 'Status', ['Idea', 'In Progress', 'Scheduled', 'Published'], { default: 'Idea' }), f('content', 'Content', 'Long Text'), f('file', 'Creative', 'Attach')],
  },
  // ───────────────────────── HR
  {
    name: 'Employee', module: 'HR', prefix: 'EMP', title: 'employee_name', status: 'status', linkable: true, own: ['user'],
    perms: { 'HR Manager': 'rwcd', Employee: 'r:own' }, list: ['status', 'department', 'designation', 'joining_date'], groupBy: ['department', 'designation', 'status'],
    fields: [f('employee_name', 'Employee name', 'Data', req), link('department', 'Department', 'Department', req), link('designation', 'Designation', 'Designation'), sel('status', 'Status', ['Active', 'On Notice', 'Left'], { default: 'Active' }), f('joining_date', 'Joining date', 'Date', req), link('reports_to', 'Reporting manager', 'Employee'), user('user', 'Login user'), f('email', 'Email', 'Email'), f('phone', 'Phone', 'Phone'), f('annual_leave', 'Annual leave days', 'Float', { default: 18 }), f('address', 'Address', 'Long Text'), f('emergency_contact', 'Emergency contact')],
  },
  { name: 'Department', module: 'HR', idField: 'title', title: 'title', linkable: true, perms: { 'HR Manager': 'rwcd' }, list: ['head'], fields: [f('title', 'Department', 'Data', req), user('head', 'Department head')] },
  { name: 'Designation', module: 'HR', idField: 'title', title: 'title', linkable: true, perms: { 'HR Manager': 'rwcd' }, list: ['description'], fields: [f('title', 'Designation', 'Data', req), f('description', 'Description', 'Long Text')] },
  {
    name: 'Attendance', module: 'HR', prefix: 'ATT', title: 'employee', status: 'status', date: 'date', ownEmployee: 'employee',
    perms: { 'HR Manager': 'rwcd', Employee: 'r:own' }, list: ['status', 'date', 'check_in', 'check_out', 'hours'], groupBy: ['status', 'employee', 'date'], measures: ['hours'],
    fields: [link('employee', 'Employee', 'Employee', req), f('date', 'Date', 'Date', { reqd: true, default: 'today' }), sel('status', 'Status', ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'], { default: 'Present' }), f('check_in', 'Check in', 'Time'), f('check_out', 'Check out', 'Time'), f('hours', 'Hours', 'Float', ro), sel('method', 'Method', ['Web', 'Biometric', 'Manual'], { default: 'Manual' })],
  },
  {
    name: 'Leave Application', module: 'HR', prefix: 'LVE', title: 'employee', status: 'status', kanban: 'status', date: 'from_date', ownEmployee: 'employee',
    perms: { 'HR Manager': 'rwcd', Employee: 'rwc:own' }, list: ['status', 'leave_type', 'from_date', 'to_date', 'days'], groupBy: ['status', 'leave_type', 'employee'], measures: ['days'],
    ai: [{ key: 'coverage', label: 'Check team coverage' }],
    workflow: { states: ['Pending', 'Approved', 'Rejected', 'Cancelled'], transitions: [t('Pending', 'Approve', 'Approved', ['HR Manager', 'Management', '@manager'], { noSelf: true }), t('Pending', 'Reject', 'Rejected', ['HR Manager', 'Management', '@manager'], { noSelf: true, reason: true }), t('Pending', 'Cancel', 'Cancelled', ['@owner', 'HR Manager'])] },
    fields: [link('employee', 'Employee', 'Employee', req), sel('leave_type', 'Leave type', ['Casual', 'Sick', 'Earned', 'Unpaid'], { default: 'Casual', reqd: true }), f('from_date', 'From', 'Date', req), f('to_date', 'To', 'Date', req), f('days', 'Days', 'Float', ro), f('balance', 'Balance after approval', 'Float', ro), sel('status', 'Status', ['Pending', 'Approved', 'Rejected', 'Cancelled'], { default: 'Pending' }), f('reason', 'Reason', 'Long Text', req)],
  },
  {
    name: 'Job Opening', module: 'HR', prefix: 'JOB', title: 'title', status: 'status', linkable: true, perms: { 'HR Manager': 'rwcd' }, list: ['status', 'department', 'vacancies', 'published'], groupBy: ['department', 'status'],
    ai: [{ key: 'write_jd', label: 'Write job description' }],
    fields: [f('title', 'Job title', 'Data', req), link('department', 'Department', 'Department'), f('location', 'Location'), f('vacancies', 'Vacancies', 'Int', { default: 1 }), f('min_experience', 'Minimum experience (years)', 'Float'), f('skills', 'Required skills', 'Tags', { help: 'Separate with commas' }), sel('status', 'Status', ['Open', 'On Hold', 'Closed'], { default: 'Open' }), f('published', 'Show on website', 'Check'), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Job Applicant', module: 'HR', prefix: 'APP', title: 'applicant_name', status: 'status', kanban: 'status', date: 'created', perms: { 'HR Manager': 'rwcd' }, list: ['status', 'job_opening', 'experience_years', 'ai_score'], groupBy: ['status', 'job_opening'],
    ai: [{ key: 'screen', label: 'Compare with job needs' }],
    fields: [f('applicant_name', 'Applicant name', 'Data', req), link('job_opening', 'Job opening', 'Job Opening', req), sel('status', 'Stage', ['Applied', 'Shortlisted', 'Interview', 'Offered', 'Hired', 'Rejected'], { default: 'Applied' }), f('email', 'Email', 'Email', req), f('phone', 'Phone', 'Phone'), f('experience_years', 'Experience (years)', 'Float'), f('skills', 'Skills', 'Tags'), f('resume', 'Resume', 'Attach'), f('resume_text', 'Resume text / cover note', 'Long Text'), sec('AI assessment'), f('ai_score', 'Match with job needs', 'Int', ro), f('ai_summary', 'AI summary', 'Long Text', ro), link('employee', 'Employee record', 'Employee', ro)],
  },
  {
    name: 'Interview', module: 'HR', prefix: 'INT', title: 'round', status: 'status', date: 'scheduled_at', own: ['interviewer'], perms: { 'HR Manager': 'rwcd', Employee: 'rw:own' }, list: ['status', 'applicant', 'scheduled_at', 'interviewer', 'rating'], groupBy: ['status', 'interviewer'],
    fields: [f('round', 'Round', 'Data', { reqd: true, default: 'Round 1' }), link('applicant', 'Applicant', 'Job Applicant', req), f('scheduled_at', 'Scheduled at', 'Datetime', req), user('interviewer', 'Interviewer', req), sel('status', 'Status', ['Scheduled', 'Completed', 'No Show', 'Cancelled'], { default: 'Scheduled' }), f('rating', 'Rating (1-5)', 'Int', { min: 1, max: 5 }), f('feedback', 'Feedback', 'Long Text')],
  },
  {
    name: 'Onboarding', module: 'HR', prefix: 'ONB', title: 'employee', status: 'status', perms: { 'HR Manager': 'rwcd' }, list: ['status', 'progress'], groupBy: ['status'],
    fields: [link('employee', 'Employee', 'Employee', req), sel('status', 'Status', ['In Progress', 'Completed'], { default: 'In Progress', ro: true }), f('progress', 'Progress', 'Percent', ro), f('checklist', 'Checklist', 'Table', { fields: [f('activity', 'Activity', 'Data', req), f('done', 'Done', 'Check'), f('verified', 'Verified', 'Check'), f('file', 'Document', 'Attach')] })],
  },
  // ───────────────────────── Projects
  {
    name: 'Project', module: 'Projects', prefix: 'PROJ', title: 'project_name', status: 'status', kanban: 'status', date: 'start_date', linkable: true,
    perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'r', 'Purchase Manager': 'r', 'Sales Manager': 'r', 'Sales Executive': 'r', 'Marketing Manager': 'rw' }, list: ['status', 'category', 'progress', 'manager', 'end_date'], groupBy: ['category', 'status', 'manager'], measures: ['budget', 'progress'],
    ai: [{ key: 'risk', label: 'Assess delay risk' }],
    fields: [f('project_name', 'Project name', 'Data', req), sel('category', 'Category', VERTICALS, req), sel('status', 'Stage', ['Planning', 'Foundation', 'Structure', 'Finishing', 'Handover', 'Completed', 'On Hold'], { default: 'Planning' }), f('location', 'Location'), link('customer', 'Client', 'Customer'), user('manager', 'Project manager'), f('start_date', 'Start date', 'Date'), f('end_date', 'Completion date', 'Date'), f('budget', 'Budget', 'Currency'), f('progress', 'Progress', 'Percent', { ro: true, default: 0 }),
      f('team', 'Team', 'Table', { fields: [link('employee', 'Employee', 'Employee', req), f('role', 'Role')] }),
      sec('Website'), f('published', 'Show on website', 'Check'), f('tagline', 'Tagline'), f('price_from', 'Price from', 'Currency'), f('amenities', 'Highlights', 'Tags'), f('image', 'Cover image', 'Attach'), f('description', 'Description', 'Long Text'), sec('AI assessment'), sel('ai_risk', 'Delay risk', ['Low', 'Medium', 'High'], ro), f('ai_summary', 'AI summary', 'Long Text', ro)],
  },
  {
    name: 'Milestone', module: 'Projects', prefix: 'MS', title: 'title', status: 'status', date: 'due_date', linkable: true, perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'r' }, list: ['status', 'project', 'due_date', 'achieved_on'], groupBy: ['status', 'project'],
    fields: [f('title', 'Milestone', 'Data', req), link('project', 'Project', 'Project', req), f('due_date', 'Due date', 'Date', req), sel('status', 'Status', ['Pending', 'Achieved'], { default: 'Pending' }), f('achieved_on', 'Achieved on', 'Date', ro), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Task', module: 'Projects', prefix: 'TASK', title: 'title', status: 'status', kanban: 'status', date: 'due_date', linkable: true, own: ['assigned_to', 'owner'],
    perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc:own', Employee: 'rw:own' }, list: ['status', 'project', 'priority', 'assigned_to', 'due_date'], groupBy: ['status', 'project', 'assigned_to', 'priority'],
    fields: [f('title', 'Task', 'Data', req), link('project', 'Project', 'Project', req), link('milestone', 'Milestone', 'Milestone'), sel('status', 'Status', ['Open', 'Working', 'Review', 'Completed', 'Cancelled'], { default: 'Open' }), sel('priority', 'Priority', ['Low', 'Medium', 'High', 'Urgent'], { default: 'Medium' }), user('assigned_to', 'Assigned to'), f('start_date', 'Start date', 'Date'), f('due_date', 'Deadline', 'Date'), f('weight', 'Weight in progress', 'Float', { default: 1, min: 0 }), link('depends_on', 'Depends on', 'Task'), f('completed_on', 'Completed on', 'Date', ro), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Site Report', module: 'Projects', prefix: 'SITE', title: 'project', status: 'status', date: 'date', own: ['owner'], perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc:own' }, list: ['status', 'date', 'manpower', 'owner'], groupBy: ['project', 'status'], measures: ['manpower'],
    ai: [{ key: 'summarise', label: 'Summarise for manager' }],
    workflow: { states: ['Draft', 'Submitted', 'Reviewed', 'Returned'], transitions: [t('Draft', 'Submit', 'Submitted', ['Site Engineer', 'Project Manager']), t('Returned', 'Submit', 'Submitted', ['Site Engineer', 'Project Manager']), t('Submitted', 'Accept', 'Reviewed', ['Project Manager']), t('Submitted', 'Return', 'Returned', ['Project Manager'], { reason: true })] },
    fields: [link('project', 'Project', 'Project', req), f('date', 'Date', 'Date', { reqd: true, default: 'today' }), sel('status', 'Status', ['Draft', 'Submitted', 'Reviewed', 'Returned'], { default: 'Draft' }), f('manpower', 'Workers on site', 'Int'), f('work_done', 'Work done today', 'Long Text', req), f('issues', 'Issues', 'Long Text'), f('delay_reason', 'Delay reason'), f('photo', 'Site photo', 'Attach'), f('materials', 'Material needed', 'Table', { fields: [link('item', 'Item', 'Item', req), f('qty', 'Quantity', 'Float', req), sel('unit', 'Unit', UNITS)] }), f('materials_by', 'Material needed by', 'Date'), link('material_request', 'Material request', 'Material Request', ro)],
  },
  {
    name: 'Project Update', module: 'Projects', prefix: 'UPD', title: 'title', date: 'date', status: 'published', perms: { 'Project Manager': 'rwcd', 'Marketing Manager': 'rwc' }, list: ['project', 'date', 'published'],
    fields: [f('title', 'Title', 'Data', req), link('project', 'Project', 'Project', req), f('date', 'Date', 'Date', { default: 'today' }), f('published', 'Visible in customer app', 'Check', { default: 1 }), f('image', 'Photo', 'Attach'), f('content', 'Update', 'Long Text', req)],
  },
  // ───────────────────────── Purchasing
  {
    name: 'Material Request', module: 'Purchasing', prefix: 'MR', title: 'title', status: 'status', kanban: 'status', date: 'required_by', own: ['owner'], linkable: true,
    perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'rwc', 'Site Engineer': 'rwc:own' }, list: ['status', 'project', 'category', 'priority', 'required_by'], groupBy: ['status', 'project', 'category', 'priority'],
    ai: [{ key: 'compare_quotes', label: 'Compare quotations' }],
    workflow: { states: ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Ordered', 'Received'], transitions: [t('Draft', 'Submit for approval', 'Pending Approval', ['Site Engineer', 'Project Manager', 'Purchase Manager']), t('Pending Approval', 'Approve', 'Approved', ['Project Manager', 'Management'], { noSelf: true }), t('Pending Approval', 'Reject', 'Rejected', ['Project Manager', 'Management'], { reason: true })] },
    fields: [f('title', 'Title', 'Data', req), link('project', 'Project', 'Project', req), sel('category', 'Category', ['Material', 'Service', 'Equipment'], { default: 'Material' }), sel('priority', 'Priority', ['Low', 'Medium', 'High', 'Urgent'], { default: 'Medium' }), f('required_by', 'Required by', 'Date', req), sel('status', 'Status', ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Ordered', 'Received'], { default: 'Draft' }), lineItems(false), link('site_report', 'From site report', 'Site Report', ro), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Supplier', module: 'Purchasing', prefix: 'SUP', title: 'supplier_name', status: 'status', linkable: true, perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r' }, list: ['status', 'category', 'contact_person', 'phone'], groupBy: ['category', 'status'],
    ai: [{ key: 'vendor_review', label: 'Review vendor history' }],
    fields: [f('supplier_name', 'Vendor name', 'Data', req), sel('category', 'Category', ['Cement', 'Steel', 'Aggregates', 'Electrical', 'Plumbing', 'Finishing', 'Equipment', 'Services', 'Other']), sel('status', 'Status', ['Active', 'On Hold', 'Blocked'], { default: 'Active' }), f('contact_person', 'Contact person'), f('phone', 'Phone', 'Phone'), f('email', 'Email', 'Email'), f('gstin', 'GSTIN'), f('payment_terms', 'Payment terms'), f('address', 'Address', 'Long Text'), f('document', 'Registration document', 'Attach')],
  },
  { name: 'Item', module: 'Purchasing', prefix: 'ITEM', title: 'item_name', linkable: true, perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r', 'Site Engineer': 'r' }, list: ['item_group', 'unit', 'standard_rate'], groupBy: ['item_group'], fields: [f('item_name', 'Item name', 'Data', req), sel('item_group', 'Group', ['Raw Material', 'Finishing', 'Electrical', 'Plumbing', 'Equipment', 'Services'], { default: 'Raw Material' }), sel('unit', 'Unit', UNITS, { default: 'Nos' }), f('standard_rate', 'Standard rate', 'Currency'), f('description', 'Description', 'Long Text')] },
  {
    name: 'Supplier Quotation', module: 'Purchasing', prefix: 'SQ', title: 'supplier', status: 'status', date: 'date', perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r' }, list: ['status', 'material_request', 'total', 'delivery_days', 'valid_till'], groupBy: ['status', 'supplier'], measures: ['total'],
    fields: [link('supplier', 'Vendor', 'Supplier', req), link('material_request', 'Material request', 'Material Request', req), f('date', 'Date', 'Date', { default: 'today' }), f('valid_till', 'Valid till', 'Date'), f('delivery_days', 'Delivery (days)', 'Int'), f('payment_terms', 'Payment terms'), sel('status', 'Status', ['Received', 'Selected', 'Not Selected'], { default: 'Received', ro: true }), lineItems(true), f('total', 'Total', 'Currency', ro), f('document', 'Quotation document', 'Attach')],
  },
  {
    name: 'Purchase Order', module: 'Purchasing', prefix: 'PO', title: 'supplier', status: 'status', kanban: 'status', date: 'expected_delivery', linkable: true, perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r', Management: 'r' }, list: ['status', 'project', 'grand_total', 'expected_delivery'], groupBy: ['status', 'supplier', 'project'], measures: ['grand_total'],
    workflow: { states: ['Draft', 'Pending Approval', 'Approved', 'Ordered', 'Delivered', 'Cancelled'], transitions: [t('Draft', 'Submit for approval', 'Pending Approval', ['Purchase Manager']), t('Pending Approval', 'Approve', 'Approved', ['Management'], { noSelf: true }), t('Pending Approval', 'Return', 'Draft', ['Management'], { reason: true }), t('Approved', 'Mark as ordered', 'Ordered', ['Purchase Manager']), t('Ordered', 'Confirm delivery', 'Delivered', ['Purchase Manager', 'Project Manager']), t(['Draft', 'Approved', 'Ordered'], 'Cancel', 'Cancelled', ['Purchase Manager'], { reason: true })] },
    fields: [link('supplier', 'Vendor', 'Supplier', req), link('project', 'Project', 'Project'), link('material_request', 'Material request', 'Material Request'), link('supplier_quotation', 'Vendor quotation', 'Supplier Quotation', ro), sel('status', 'Status', ['Draft', 'Pending Approval', 'Approved', 'Ordered', 'Delivered', 'Cancelled'], { default: 'Draft' }), f('expected_delivery', 'Expected delivery', 'Date', req), f('delivered_on', 'Delivered on', 'Date', ro), lineItems(true), f('gst_percent', 'GST %', 'Percent', { default: 18 }), f('total', 'Net total', 'Currency', ro), f('grand_total', 'Grand total', 'Currency', ro), sec('Invoice'), f('invoice_no', 'Invoice number', 'Data', { always: true }), f('invoice', 'Invoice document', 'Attach', { always: true })],
  },
  // ───────────────────────── AI and channels
  {
    name: 'Conversation', module: 'AI', prefix: 'CHAT', title: 'visitor_name', status: 'status', date: 'created', own: ['assigned_to'], perms: { 'Sales Manager': 'rw', 'Sales Executive': 'rw:own', 'Marketing Manager': 'r' }, list: ['status', 'channel', 'phone', 'lead', 'assigned_to'], groupBy: ['channel', 'status'],
    fields: [f('visitor_name', 'Name', 'Data', { default: 'Visitor' }), f('phone', 'Phone', 'Phone'), sel('channel', 'Channel', ['Website', 'WhatsApp', 'Test'], ro), sel('status', 'Handled by', ['AI', 'Human', 'Closed'], { default: 'AI' }), user('assigned_to', 'Assigned to'), link('lead', 'Lead', 'Lead', ro), f('handover_reason', 'Handover reason', 'Data', ro), f('collected', 'Collected details', 'Json', { ro: true, hidden: true }), f('token', 'Token', 'Data', { ro: true, secret: true }), f('external_id', 'External ID', 'Data', { ro: true, hidden: true })],
  },
  {
    name: 'Knowledge Article', module: 'AI', prefix: 'KB', title: 'title', status: 'approved', perms: { 'Marketing Manager': 'rwc', 'Sales Manager': 'rwcd', 'HR Manager': 'rwc', 'Sales Executive': 'r' }, list: ['category', 'audience', 'project', 'approved'], groupBy: ['category'],
    fields: [f('title', 'Question or topic', 'Data', req), sel('category', 'Category', ['Company', 'Vertical', 'Project', 'FAQ', 'Customer Service', 'HR Policy'], { default: 'FAQ' }), sel('audience', 'Audience', ['Public', 'Internal'], { default: 'Public', help: 'Only public, approved articles are used to answer customers' }), sel('vertical', 'Business vertical', VERTICALS), link('project', 'Project', 'Project'), f('approved', 'Approved for AI', 'Check'), f('keywords', 'Keywords', 'Tags'), f('content', 'Answer', 'Long Text', req)],
  },
  {
    name: 'AI Test Case', module: 'AI', prefix: 'TEST', title: 'question', status: 'last_result', perms: { 'Sales Manager': 'rwcd', 'Marketing Manager': 'rwc' }, list: ['last_result', 'expect', 'expect_handover', 'last_run'],
    fields: [f('question', 'Customer says', 'Data', req), f('expect', 'Reply must mention', 'Tags', { help: 'Comma-separated words that must all appear in the answer' }), f('expect_handover', 'Must hand over to a person', 'Check'), sel('last_result', 'Last result', ['Pass', 'Fail'], ro), f('last_run', 'Last run', 'Datetime', ro), f('last_reply', 'Last reply', 'Long Text', ro)],
  },
  // ───────────────────────── Website and customer app
  { name: 'Banner', module: 'Website', prefix: 'BAN', title: 'title', status: 'active', perms: { 'Marketing Manager': 'rwcd' }, list: ['subtitle', 'active'], fields: [f('title', 'Headline', 'Data', req), f('subtitle', 'Subtitle', 'Long Text'), f('active', 'Active', 'Check', { default: 1 }), f('image', 'Image', 'Attach')] },
  { name: 'Business Vertical', module: 'Website', idField: 'title', title: 'title', perms: { 'Marketing Manager': 'rwcd' }, list: ['summary'], fields: [sel('title', 'Vertical', VERTICALS, req), f('summary', 'Summary', 'Data', req), f('content', 'Page content', 'Long Text')] },
  { name: 'News Post', module: 'Website', prefix: 'NEWS', title: 'title', status: 'published', date: 'date', perms: { 'Marketing Manager': 'rwcd' }, list: ['date', 'published'], fields: [f('title', 'Title', 'Data', req), f('date', 'Date', 'Date', { default: 'today' }), f('published', 'Published', 'Check'), f('image', 'Image', 'Attach'), f('content', 'Content', 'Long Text', req)] },
  { name: 'Shared Document', module: 'Website', prefix: 'DOC', title: 'title', status: 'visibility', perms: { 'Marketing Manager': 'rwcd', 'Sales Manager': 'rwcd', 'Project Manager': 'rwc' }, list: ['visibility', 'type', 'project', 'customer'], fields: [f('title', 'Title', 'Data', req), sel('type', 'Type', ['Brochure', 'Floor Plan', 'Agreement', 'Receipt', 'Report', 'Other']), sel('visibility', 'Who can see it', ['Internal', 'Customer', 'Public'], { default: 'Internal', reqd: true }), link('project', 'Project', 'Project'), link('customer', 'Customer', 'Customer', { help: 'Leave empty to share with every customer of the project' }), f('file', 'File', 'Attach', req)] },
  { name: 'Support Request', module: 'Website', prefix: 'SUPR', title: 'subject', status: 'status', kanban: 'status', date: 'created', perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rw', 'Project Manager': 'rw' }, list: ['status', 'customer', 'created'], groupBy: ['status'], fields: [f('subject', 'Subject', 'Data', req), link('customer', 'Customer', 'Customer', req), sel('status', 'Status', ['Open', 'In Progress', 'Resolved'], { default: 'Open' }), f('message', 'Message', 'Long Text', req), f('reply', 'Reply to customer', 'Long Text')] },
  // ───────────────────────── Setup
  { name: 'User', module: 'Setup', idField: 'email', title: 'full_name', status: 'enabled', linkable: true, perms: {}, list: ['roles', 'enabled'], fields: [f('email', 'Email', 'Email', req), f('full_name', 'Full name', 'Data', req), f('enabled', 'Enabled', 'Check', { default: 1 }), f('roles', 'Roles', 'MultiSelect', { options: ROLES }), link('customer', 'Customer record', 'Customer', { help: 'Required for Customer logins. They only see records of this customer.' })] },
  { name: 'Message Log', module: 'Setup', prefix: 'MSG', title: 'recipient', status: 'status', date: 'created', readonly: true, perms: { 'Sales Manager': 'r' }, list: ['status', 'channel', 'subject', 'created'], groupBy: ['status', 'channel'], fields: [sel('channel', 'Channel', ['WhatsApp', 'Email']), f('recipient', 'Recipient'), f('subject', 'Subject'), f('body', 'Message', 'Long Text'), sel('status', 'Status', ['Queued', 'Sent', 'Failed', 'Not Configured'], { default: 'Queued' }), f('error', 'Error', 'Long Text')] },
  { name: 'ERPNext Sync Log', module: 'Setup', prefix: 'SYNC', title: 'record', status: 'status', date: 'created', readonly: true, perms: {}, list: ['status', 'direction', 'doctype', 'erpnext_name', 'created'], groupBy: ['status', 'doctype', 'direction'], fields: [sel('direction', 'Direction', ['Push', 'Pull']), f('doctype', 'Document type'), f('record', 'Record'), f('erpnext_name', 'ERPNext name'), sel('status', 'Status', ['Pending', 'Success', 'Failed'], { default: 'Pending' }), f('attempts', 'Attempts', 'Int', { default: 0 }), f('error', 'Error', 'Long Text')] },
];

for (const d of DOCTYPES) {
  d.slug = d.name.toLowerCase().replace(/ /g, '-');
  d.table = `t_${d.name.toLowerCase().replace(/ /g, '_')}`;
  d.data = d.fields.filter((x) => x.type !== 'Section');
}
export const byName = Object.fromEntries(DOCTYPES.map((d) => [d.name, d]));
export const bySlug = Object.fromEntries(DOCTYPES.map((d) => [d.slug, d]));

export const MODULES = [
  { name: 'Sales', icon: 'trending-up', label: 'Sales CRM' }, { name: 'Marketing', icon: 'megaphone', label: 'Marketing' }, { name: 'HR', icon: 'users', label: 'HR' },
  { name: 'Projects', icon: 'building', label: 'Projects' }, { name: 'Purchasing', icon: 'cart', label: 'Purchasing' }, { name: 'AI', icon: 'sparkles', label: 'AI & Enquiries' }, { name: 'Website', icon: 'globe', label: 'Website & App' }, { name: 'Setup', icon: 'settings', label: 'Setup' },
];
