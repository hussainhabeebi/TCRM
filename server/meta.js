// Every module is declared here. The database tables, permissions, API, forms,
// lists, boards and reports are all derived from these definitions.

export const VERTICALS = ['Real Estate', 'Hospitality', 'Builders', 'Contracting'];
export const SOURCES = ['Website', 'WhatsApp', 'Meta Lead Form', 'Instagram', 'Google Ads', 'Property Portal', 'Referral', 'Walk-in', 'Phone', 'Resort Guest', 'Other'];
export const ROLES = ['Administrator', 'Management', 'Sales Manager', 'Sales Executive', 'Marketing Manager', 'HR Manager', 'Project Manager', 'Site Engineer', 'Purchase Manager', 'Hospitality Manager', 'Hospitality Staff', 'Employee', 'Customer'];
export const LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Site Visit', 'Negotiation', 'Won', 'Lost'];
export const LANGUAGES = ['English', 'Malayalam', 'Hindi', 'Arabic'];
export const UNIT_TYPES = ['1 BHK', '2 BHK', '3 BHK', 'Villa', 'Plot', 'Commercial', 'Room'];
export const FACINGS = ['North', 'East', 'South', 'West', 'North-East', 'North-West', 'South-East', 'South-West'];
export const PROMISES = ['Handover Date', 'Price', 'Inclusion', 'Specification', 'Payment Terms', 'Other'];
export const EVENT_TYPES = ['Wedding', 'Reception', 'Engagement', 'Birthday', 'Conference', 'Corporate', 'Group Stay', 'Other'];
export const REQUEST_TYPES = ['Housekeeping', 'Maintenance', 'Food and Drink', 'Front Desk', 'Transport', 'Other'];
export const REVIEW_CAUSES = ['Cleanliness', 'Room Condition', 'Air Conditioning', 'Hot Water', 'Food', 'Staff', 'Noise', 'Check-in', 'Wi-Fi', 'Value', 'Other'];
// Why a WhatsApp message is sent. Each purpose can have its own approved template.
export const PURPOSES = ['Enquiry Received', 'Follow-up', 'Visit Confirmation', 'Visit Reminder', 'Visit Feedback', 'Payment Reminder', 'Project Update', 'Stay Confirmation', 'Guest Request', 'Stage Payment', 'Change Request', 'Vendor Message', 'Team Message'];
// Builder's words: the stages a home goes through, and the trades that work on it.
export const STAGES = ['Not Started', 'Foundation', 'Structure', 'Brickwork', 'Plastering', 'Finishing', 'Ready', 'Handed Over'];
export const TRADES = ['Civil', 'Flooring and Tiles', 'Painting', 'Electrical', 'Plumbing', 'Doors and Windows', 'Waterproofing', 'Kitchen', 'Other'];
export const UNITS = ['Nos', 'Bag', 'Kg', 'Tonne', 'Cu.m', 'Sq.ft', 'Sq.m', 'Running m', 'Litre', 'Load'];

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
    ai: [{ key: 'score', label: 'Score this lead' }, { key: 'match_units', label: 'Match units' }, { key: 'draft_message', label: 'Draft a follow-up' }],
    fields: [
      f('lead_name', 'Customer name', 'Data', req), f('phone', 'Phone', 'Phone'), f('email', 'Email', 'Email'),
      sel('vertical', 'Business vertical', VERTICALS, req), sel('status', 'Stage', LEAD_STAGES, { default: 'New' }), user('assigned_to', 'Assigned to'),
      sec('Requirement'),
      link('project_interest', 'Project of interest', 'Project'), f('budget', 'Budget', 'Currency'), f('location', 'Preferred location'),
      sel('priority', 'Priority', ['Low', 'Medium', 'High'], { default: 'Medium' }), sel('unit_type', 'Looking for', UNIT_TYPES), f('preferences', 'Preferences', 'Data', { help: 'For example: higher floor, east facing, lake view' }), sel('language', 'Preferred language', LANGUAGES), f('requirement', 'Requirement', 'Long Text'),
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
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc', 'Project Manager': 'r', 'Marketing Manager': 'r', 'Hospitality Manager': 'rwc', 'Hospitality Staff': 'r' },
    list: ['category', 'vertical', 'phone', 'email'], groupBy: ['vertical', 'category'],
    fields: [
      f('customer_name', 'Customer name', 'Data', req), sel('customer_type', 'Type', ['Individual', 'Company'], { default: 'Individual' }), sel('category', 'Category', ['Customer', 'Investor', 'Customer & Investor'], { default: 'Customer' }),
      f('phone', 'Phone', 'Phone'), f('email', 'Email', 'Email'), sel('vertical', 'Business vertical', VERTICALS), sel('language', 'Preferred language', LANGUAGES, { default: 'English' }), f('address', 'Address', 'Long Text'), link('lead', 'Converted from lead', 'Lead', ro), f('notes', 'Notes', 'Long Text'),
    ],
  },
  {
    name: 'Quotation', module: 'Sales', prefix: 'QTN', title: 'subject', status: 'status', kanban: 'status', date: 'date', own: ['owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own', 'Hospitality Manager': 'rwc:own' },
    list: ['status', 'lead', 'customer', 'date', 'grand_total'], groupBy: ['status'], measures: ['grand_total'],
    fields: [
      f('subject', 'Subject', 'Data', req), link('lead', 'Lead', 'Lead'), link('customer', 'Customer', 'Customer'), link('event', 'Event enquiry', 'Event Enquiry'), f('date', 'Date', 'Date', { default: 'today' }), f('valid_till', 'Valid till', 'Date'), sel('status', 'Status', ['Draft', 'Sent', 'Accepted', 'Rejected'], { default: 'Draft' }),
      f('items', 'Items', 'Table', { reqd: true, fields: [f('description', 'Description', 'Data', req), f('qty', 'Quantity', 'Float', req), f('rate', 'Rate', 'Currency', req), f('amount', 'Amount', 'Currency', ro)] }),
      f('gst_percent', 'GST %', 'Percent', { default: 18 }), f('total', 'Net total', 'Currency', ro), f('grand_total', 'Grand total', 'Currency', ro), f('terms', 'Terms', 'Long Text'),
    ],
  },
  {
    name: 'Unit', module: 'Sales', prefix: 'UNIT', title: 'unit_no', status: 'status', linkable: true,
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'r', 'Project Manager': 'rwc' },
    list: ['status', 'project', 'tower', 'unit_type', 'floor', 'work_stage', 'price'], groupBy: ['status', 'project', 'tower', 'unit_type', 'work_stage'], measures: ['price', 'area'],
    fields: [f('unit_no', 'Unit', 'Data', req), link('project', 'Project', 'Project', req), f('tower', 'Tower or block', 'Data', { help: 'Leave empty for villas and plots' }), sel('unit_type', 'Type', UNIT_TYPES), f('floor', 'Floor', 'Int'), sel('facing', 'Facing', FACINGS), f('view', 'View'), f('features', 'Features', 'Tags', { help: 'For example: corner, balcony, two parking spaces' }), f('area', 'Area (sq.ft)', 'Float'), f('price', 'Price', 'Currency'), sel('status', 'Status', ['Available', 'Held', 'Reserved', 'Sold'], { default: 'Available', ro: true }), link('held_for', 'Held for', 'Lead', ro), f('held_until', 'Held until', 'Date', ro), sec('Construction'), sel('work_stage', 'Work stage', STAGES, { default: 'Not Started' }), f('handed_over_on', 'Handed over on', 'Date', ro), f('warranty_till', 'Defects covered until', 'Date', ro)],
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
    list: ['status', 'risk', 'booking', 'customer', 'due_date', 'amount', 'paid_amount'], groupBy: ['status', 'risk', 'customer'],
    ai: [{ key: 'reminder', label: 'Draft a reminder' }], measures: ['amount', 'paid_amount'],
    fields: [f('description', 'Instalment', 'Data', req), link('booking', 'Booking', 'Booking', req), link('customer', 'Customer', 'Customer', ro), f('due_date', 'Due date', 'Date', req), f('amount', 'Amount', 'Currency', req), f('paid_amount', 'Paid', 'Currency'), f('paid_on', 'Paid on', 'Date'), f('reference', 'Reference'), sel('status', 'Status', ['Due', 'Partly Paid', 'Paid', 'Overdue'], { default: 'Due', ro: true }), link('milestone', 'Construction stage', 'Milestone'), sel('risk', 'Late payment risk', ['Low', 'Medium', 'High'], ro), f('risk_reason', 'Why', 'Data', ro)],
  },
  {
    name: 'Site Visit', module: 'Sales', prefix: 'VIS', title: 'lead', status: 'status', kanban: 'status', date: 'scheduled_at', own: ['assigned_to', 'owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own', 'Project Manager': 'r' },
    list: ['status', 'project', 'scheduled_at', 'assigned_to', 'rating', 'booked_by'], groupBy: ['status', 'project', 'assigned_to', 'booked_by'],
    fields: [link('lead', 'Lead', 'Lead', req), link('project', 'Project', 'Project', { help: 'Leave empty to use the project the lead is interested in' }), f('scheduled_at', 'Date and time', 'Datetime', req), sel('status', 'Status', ['Requested', 'Confirmed', 'Completed', 'No Show', 'Cancelled'], { default: 'Confirmed' }), user('assigned_to', 'Shown by'), f('visitors', 'Number of visitors', 'Int', { default: 2, min: 1, max: 50 }), sel('booked_by', 'Booked by', ['Staff', 'AI', 'Customer'], { default: 'Staff', ro: true }), f('notes', 'Notes', 'Long Text'),
      sec('After the visit'), f('rating', 'Customer rating (1 to 5)', 'Int', { min: 1, max: 5 }), f('feedback', 'Customer feedback', 'Long Text'), f('reminded', 'Reminder sent', 'Check', { ro: true, hidden: true }), f('feedback_asked', 'Feedback asked', 'Datetime', { ro: true, hidden: true })],
  },
  {
    name: 'Commitment', module: 'Sales', prefix: 'PRM', title: 'title', status: 'status', kanban: 'status', date: 'promised_date', own: ['assigned_to', 'owner'],
    perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own', 'Project Manager': 'rw' },
    list: ['status', 'risk', 'category', 'lead', 'project', 'promised_date'], groupBy: ['status', 'risk', 'category', 'project', 'assigned_to'],
    fields: [f('title', 'What was promised', 'Data', req), sel('category', 'Type', PROMISES, { default: 'Other' }), sel('status', 'Status', ['Suggested', 'Open', 'Kept', 'Broken', 'Dismissed'], { default: 'Open' }), f('promised_date', 'Promised by', 'Date'), link('lead', 'Lead', 'Lead'), link('customer', 'Customer', 'Customer'), link('project', 'Project', 'Project'), link('milestone', 'Depends on milestone', 'Milestone'), user('assigned_to', 'Responsible'),
      sec('Evidence'), f('quote', 'Exact words', 'Long Text', ro), f('made_by', 'Said by', 'Data', ro), link('conversation', 'Conversation', 'Conversation', ro), f('notes', 'Notes', 'Long Text'),
      sec('Can we keep it?'), sel('risk', 'Risk', ['On Track', 'At Risk', 'Overdue'], ro), f('risk_reason', 'Why', 'Data', ro)],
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
    fields: [link('employee', 'Employee', 'Employee', req), f('date', 'Date', 'Date', { reqd: true, default: 'today' }), sel('status', 'Status', ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'], { default: 'Present' }), f('check_in', 'Check in', 'Time'), f('check_out', 'Check out', 'Time'), f('hours', 'Hours', 'Float', ro), sel('method', 'Method', ['Web', 'Site', 'Biometric', 'Manual'], { default: 'Manual' }), link('project', 'Site', 'Project'), f('distance_m', 'Distance from site (m)', 'Int', ro), f('off_site', 'Checked in away from the site', 'Check', ro)],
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
    perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'r', 'Purchase Manager': 'r', 'Sales Manager': 'r', 'Sales Executive': 'r', 'Marketing Manager': 'rw', 'Hospitality Manager': 'r', 'Hospitality Staff': 'r' }, list: ['status', 'category', 'progress', 'manager', 'end_date'], groupBy: ['category', 'status', 'manager'], measures: ['budget', 'progress'],
    ai: [{ key: 'risk', label: 'Assess delay risk' }],
    fields: [f('project_name', 'Project name', 'Data', req), sel('category', 'Category', VERTICALS, req), sel('status', 'Stage', ['Planning', 'Foundation', 'Structure', 'Finishing', 'Handover', 'Completed', 'On Hold'], { default: 'Planning' }), f('location', 'Location'), link('customer', 'Client', 'Customer'), user('manager', 'Project manager'), f('start_date', 'Start date', 'Date'), f('end_date', 'Completion date', 'Date'), f('budget', 'Budget', 'Currency'), f('monthly_costs', 'Own labour and site costs each month', 'Currency', { help: 'Used in the cash forecast' }), f('progress', 'Progress', 'Percent', { ro: true, default: 0 }),
      f('team', 'Team', 'Table', { fields: [link('employee', 'Employee', 'Employee', req), f('role', 'Role')] }),
      sec('Site location'), f('site_lat', 'Latitude', 'Data', { pattern: '^-?\\d{1,2}(\\.\\d+)?$', help: 'Used to confirm attendance at the site. Set it from Site mode while standing there' }), f('site_lng', 'Longitude', 'Data', { pattern: '^-?\\d{1,3}(\\.\\d+)?$' }), f('site_radius', 'Counts as on site within (m)', 'Int', { default: 300, min: 50, max: 5000 }),
      sec('Website'), f('published', 'Show on website', 'Check'), f('tagline', 'Tagline'), f('price_from', 'Price from', 'Currency'), f('amenities', 'Highlights', 'Tags'), f('image', 'Cover image', 'Attach'), f('description', 'Description', 'Long Text'), sec('AI assessment'), sel('ai_risk', 'Delay risk', ['Low', 'Medium', 'High'], ro), f('ai_summary', 'AI summary', 'Long Text', ro)],
  },
  {
    name: 'Milestone', module: 'Projects', prefix: 'MS', title: 'title', status: 'status', date: 'due_date', linkable: true, perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'r' }, list: ['status', 'project', 'tower', 'due_date', 'achieved_on', 'demand_percent'], groupBy: ['status', 'project'],
    fields: [f('title', 'Milestone', 'Data', req), link('project', 'Project', 'Project', req), f('tower', 'Tower or block', 'Data', { help: 'Leave empty when it covers the whole project' }), sel('stage', 'Units reach this work stage', STAGES.slice(1, -1)), f('demand_percent', 'Buyers pay this share of the price (%)', 'Percent', { max: 100, help: 'When the stage is confirmed, payment requests are drafted for approval' }), f('due_date', 'Due date', 'Date', req), sel('status', 'Status', ['Pending', 'Achieved'], { default: 'Pending' }), f('achieved_on', 'Achieved on', 'Date', ro), f('photo', 'Photo of the finished stage', 'Attach'), user('reported_by', 'Reported complete by', ro), f('reported_on', 'Reported on', 'Date', ro), f('photo_note', 'Photo check', 'Data', ro), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Task', module: 'Projects', prefix: 'TASK', title: 'title', status: 'status', kanban: 'status', date: 'due_date', linkable: true, own: ['assigned_to', 'owner'],
    perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc:own', Employee: 'rw:own' }, list: ['status', 'project', 'priority', 'assigned_to', 'due_date'], groupBy: ['status', 'project', 'assigned_to', 'priority'],
    fields: [f('title', 'Task', 'Data', req), link('project', 'Project', 'Project', req), link('milestone', 'Milestone', 'Milestone'), link('unit', 'Unit', 'Unit'), sel('status', 'Status', ['Open', 'Working', 'Review', 'Completed', 'Cancelled'], { default: 'Open' }), sel('priority', 'Priority', ['Low', 'Medium', 'High', 'Urgent'], { default: 'Medium' }), user('assigned_to', 'Assigned to'), f('start_date', 'Start date', 'Date'), f('due_date', 'Deadline', 'Date'), f('weight', 'Weight in progress', 'Float', { default: 1, min: 0 }), link('depends_on', 'Depends on', 'Task'), f('completed_on', 'Completed on', 'Date', ro), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Site Report', module: 'Projects', prefix: 'SITE', title: 'project', status: 'status', date: 'date', own: ['owner'], perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc:own' }, list: ['status', 'date', 'manpower', 'owner'], groupBy: ['project', 'status'], measures: ['manpower'],
    ai: [{ key: 'summarise', label: 'Summarise for manager' }],
    workflow: { states: ['Draft', 'Submitted', 'Reviewed', 'Returned'], transitions: [t('Draft', 'Submit', 'Submitted', ['Site Engineer', 'Project Manager']), t('Returned', 'Submit', 'Submitted', ['Site Engineer', 'Project Manager']), t('Submitted', 'Accept', 'Reviewed', ['Project Manager']), t('Submitted', 'Return', 'Returned', ['Project Manager'], { reason: true })] },
    fields: [link('project', 'Project', 'Project', req), f('date', 'Date', 'Date', { reqd: true, default: 'today' }), sel('status', 'Status', ['Draft', 'Submitted', 'Reviewed', 'Returned'], { default: 'Draft' }), f('manpower', 'Workers on site', 'Int'), f('work_done', 'Work done today', 'Long Text', req), f('issues', 'Issues', 'Long Text'), f('delay_reason', 'Delay reason'), f('photo', 'Site photo', 'Attach'), f('materials', 'Material needed', 'Table', { fields: [link('item', 'Item', 'Item', req), f('qty', 'Quantity', 'Float', req), sel('unit', 'Unit', UNITS)] }), f('materials_by', 'Material needed by', 'Date'), link('material_request', 'Material request', 'Material Request', ro)],
  },
  {
    name: 'Project Update', module: 'Projects', prefix: 'UPD', title: 'title', date: 'date', status: 'published', perms: { 'Project Manager': 'rwcd', 'Marketing Manager': 'rwc' }, list: ['project', 'date', 'published'],
    fields: [f('title', 'Title', 'Data', req), link('project', 'Project', 'Project', req), f('tower', 'Only for tower', 'Data', { help: 'Leave empty for every buyer of the project' }), f('date', 'Date', 'Date', { default: 'today' }), f('published', 'Visible in customer app', 'Check', { default: 1 }), f('image', 'Photo', 'Attach'), f('content', 'Update', 'Long Text', req), f('translations', 'Other languages', 'Table', { fields: [sel('language', 'Language', LANGUAGES, req), f('title', 'Title', 'Data', req), f('content', 'Update', 'Long Text', req)] }), f('sent_on', 'Sent to buyers', 'Datetime', ro)],
  },
  // ───────────────────────── Site and building
  {
    name: 'Site Log', module: 'Construction', prefix: 'LOG', title: 'text', status: 'kind', date: 'date', perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc', 'Purchase Manager': 'r', 'Sales Manager': 'r' }, list: ['kind', 'project', 'tower', 'unit', 'date', 'owner'], groupBy: ['kind', 'project', 'tower', 'supplier'],
    ai: [{ key: 'photo', label: 'Check this photo' }],
    fields: [sel('kind', 'Type', ['Photo', 'Note', 'Workers', 'Material Received', 'Material Used', 'Material Low', 'Problem', 'Stage Complete'], req), link('project', 'Project', 'Project', req), f('tower', 'Tower or block'), link('unit', 'Unit', 'Unit'), f('text', 'What happened', 'Long Text', req), f('photo', 'Photo', 'Attach'), f('date', 'Date', 'Date', { default: 'today', reqd: true }), link('item', 'Material', 'Item'), f('quantity', 'Quantity or workers', 'Float', { min: 0 }), link('supplier', 'Vendor or contractor', 'Supplier'), link('milestone', 'Stage', 'Milestone'), link('purchase_order', 'Purchase order', 'Purchase Order'), f('share', 'Show to the buyer', 'Check'), sel('photo_check', 'Photo check', ['Matches', 'Does Not Match', 'Unclear'], ro), f('photo_note', 'What the check found', 'Data', ro), f('result', 'What happened next', 'Data', ro), f('client_id', 'Device ID', 'Data', { hidden: true }), f('photo_hash', 'Photo fingerprint', 'Data', { hidden: true })],
  },
  {
    name: 'BOQ Item', module: 'Construction', prefix: 'BOQ', title: 'title', status: 'kind', linkable: true, perms: { 'Project Manager': 'rwcd', 'Purchase Manager': 'r' }, list: ['kind', 'project', 'section', 'quantity', 'unit', 'rate', 'budget'], groupBy: ['project', 'section', 'kind'], measures: ['budget'],
    fields: [f('title', 'Description', 'Data', req), link('project', 'Project', 'Project', req), sel('kind', 'Type', ['Material', 'Work', 'Other'], { default: 'Work', reqd: true }), sel('section', 'Section', ['Earthwork', 'Concrete', 'Steel', 'Masonry', 'Plastering', 'Flooring', 'Doors and Windows', 'Painting', 'Electrical', 'Plumbing', 'External Works', 'Other'], { default: 'Other' }), link('item', 'Material', 'Item', { help: 'Needed for material lines, so purchases are compared with this budget' }), f('quantity', 'Quantity', 'Float', { reqd: true, min: 0 }), sel('unit', 'Unit', UNITS, { default: 'Nos' }), f('rate', 'Rate', 'Currency', req), f('budget', 'Budget', 'Currency', ro)],
  },
  {
    name: 'Stock Entry', module: 'Construction', prefix: 'STK', title: 'item', status: 'type', date: 'date', perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc', 'Purchase Manager': 'rwcd' }, list: ['type', 'project', 'quantity', 'date'], groupBy: ['type', 'project', 'item'], measures: ['quantity'],
    fields: [link('item', 'Material', 'Item', req), link('project', 'Project', 'Project', req), sel('type', 'Type', ['Received', 'Used', 'Returned to Vendor', 'Count: More Found', 'Count: Less Found'], { default: 'Received', reqd: true }), f('quantity', 'Quantity', 'Float', { reqd: true, min: 0 }), f('date', 'Date', 'Date', { default: 'today', reqd: true }), link('purchase_order', 'Purchase order', 'Purchase Order'), link('site_log', 'Site log', 'Site Log', ro), f('note', 'Note')],
  },
  {
    name: 'Work Order', module: 'Construction', prefix: 'WO', title: 'title', status: 'status', kanban: 'status', date: 'end_date', linkable: true, perms: { 'Project Manager': 'rwcd', 'Purchase Manager': 'rwc', 'Site Engineer': 'r' }, list: ['status', 'supplier', 'project', 'trade', 'total', 'end_date'], groupBy: ['status', 'project', 'supplier', 'trade'], measures: ['total'],
    workflow: { states: ['Draft', 'Pending Approval', 'Active', 'Completed', 'Cancelled'], transitions: [t('Draft', 'Submit for approval', 'Pending Approval', ['Project Manager', 'Purchase Manager']), t('Pending Approval', 'Approve', 'Active', ['Management'], { noSelf: true }), t('Pending Approval', 'Return', 'Draft', ['Management'], { reason: true }), t('Active', 'Mark as completed', 'Completed', ['Project Manager']), t(['Draft', 'Active'], 'Cancel', 'Cancelled', ['Project Manager'], { reason: true })] },
    fields: [f('title', 'Work', 'Data', req), link('supplier', 'Contractor', 'Supplier', req), link('project', 'Project', 'Project', req), f('tower', 'Tower or block'), sel('trade', 'Trade', TRADES, { default: 'Civil' }), sel('status', 'Status', ['Draft', 'Pending Approval', 'Active', 'Completed', 'Cancelled'], { default: 'Draft' }), f('start_date', 'Start', 'Date'), f('end_date', 'Finish by', 'Date', req),
      f('lines', 'Work and rates', 'Table', { reqd: true, fields: [f('work', 'Work', 'Data', req), link('boq_item', 'BOQ line', 'BOQ Item'), f('qty', 'Quantity', 'Float', req), sel('unit', 'Unit', UNITS), f('rate', 'Rate', 'Currency', req), f('amount', 'Amount', 'Currency', ro)] }), f('total', 'Contract value', 'Currency', ro), f('retention_percent', 'Retention %', 'Percent', { default: 5, max: 50 }), f('retention_days', 'Retention is paid after (days)', 'Int', { default: 180, min: 0, max: 3650 }), f('notes', 'Terms', 'Long Text')],
  },
  {
    name: 'RA Bill', module: 'Construction', prefix: 'RAB', title: 'title', status: 'status', kanban: 'status', date: 'date', linkable: true, perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc', 'Purchase Manager': 'r' }, list: ['status', 'supplier', 'project', 'net_payable', 'date'], groupBy: ['status', 'supplier', 'project'], measures: ['total', 'net_payable'],
    workflow: { states: ['To Measure', 'Pending Approval', 'Approved', 'Paid', 'Cancelled'], transitions: [t('To Measure', 'Submit measurement', 'Pending Approval', ['Site Engineer', 'Project Manager']), t('Pending Approval', 'Approve', 'Approved', ['Project Manager', 'Management'], { noSelf: true }), t('Pending Approval', 'Return', 'To Measure', ['Project Manager', 'Management'], { reason: true }), t(['To Measure', 'Pending Approval'], 'Cancel', 'Cancelled', ['Project Manager'], { reason: true })] },
    fields: [f('title', 'Bill', 'Data', ro), link('work_order', 'Work order', 'Work Order', req), link('supplier', 'Contractor', 'Supplier', ro), link('project', 'Project', 'Project', ro), sel('status', 'Status', ['To Measure', 'Pending Approval', 'Approved', 'Paid', 'Cancelled'], { default: 'To Measure' }), f('date', 'Date', 'Date', { default: 'today' }), user('measured_by', 'Measured by', ro),
      f('lines', 'Measured work', 'Table', { help: 'Leave empty to start from what is left on the work order', fields: [f('work', 'Work', 'Data', req), link('boq_item', 'BOQ line', 'BOQ Item'), f('claimed', 'Contractor says', 'Float', ro), f('qty', 'Measured now', 'Float', req), sel('unit', 'Unit', UNITS), f('rate', 'Rate', 'Currency', req), f('amount', 'Amount', 'Currency', ro)] }), f('total', 'Work done', 'Currency', ro), f('gst_percent', 'GST %', 'Percent', { default: 18 }), f('grand_total', 'With GST', 'Currency', ro), f('retention', 'Retention held back', 'Currency', ro), f('deduction', 'Other deductions', 'Currency'), f('net_payable', 'To pay', 'Currency', ro), f('photo', 'Photo of the work', 'Attach'), f('invoice', "Contractor's bill", 'Attach', { always: true }), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Vendor Payment', module: 'Construction', prefix: 'VPAY', title: 'title', status: 'status', kanban: 'status', date: 'due_date', perms: { 'Purchase Manager': 'rwc', 'Project Manager': 'r' }, list: ['status', 'supplier', 'project', 'type', 'due_date', 'amount'], groupBy: ['status', 'supplier', 'project', 'type'], measures: ['amount'],
    workflow: { states: ['Due', 'Approved', 'Paid', 'Cancelled'], transitions: [t('Due', 'Approve payment', 'Approved', ['Management'], { noSelf: true }), t('Approved', 'Mark as paid', 'Paid', ['Purchase Manager', 'Management']), t(['Due', 'Approved'], 'Cancel', 'Cancelled', ['Management'], { reason: true })] },
    fields: [f('title', 'For', 'Data', req), link('supplier', 'Vendor or contractor', 'Supplier', req), link('project', 'Project', 'Project'), sel('type', 'Type', ['Material', 'Contractor', 'Retention', 'Other'], { default: 'Other' }), f('amount', 'Amount', 'Currency', req), f('due_date', 'Due date', 'Date', req), sel('status', 'Status', ['Due', 'Approved', 'Paid', 'Cancelled'], { default: 'Due' }), link('purchase_order', 'Purchase order', 'Purchase Order', ro), link('ra_bill', 'RA bill', 'RA Bill', ro), link('work_order', 'Work order', 'Work Order', ro), f('paid_on', 'Paid on', 'Date', ro), f('reference', 'Bank reference', 'Data', { always: true })],
  },
  {
    name: 'Stage Demand', module: 'Construction', prefix: 'DEM', title: 'title', status: 'status', kanban: 'status', date: 'due_date', perms: { 'Sales Manager': 'rw', 'Project Manager': 'r' }, list: ['status', 'project', 'tower', 'total', 'due_date'], groupBy: ['status', 'project'], measures: ['total'],
    workflow: { states: ['Draft', 'Approved', 'Cancelled'], transitions: [t('Draft', 'Approve and send', 'Approved', ['Sales Manager', 'Management']), t('Draft', 'Cancel', 'Cancelled', ['Sales Manager', 'Management'], { reason: true })] },
    fields: [f('title', 'Stage', 'Data', req), link('project', 'Project', 'Project', req), f('tower', 'Tower or block', 'Data', ro), link('milestone', 'Milestone', 'Milestone', { ...req, ro: true }), sel('status', 'Status', ['Draft', 'Approved', 'Cancelled'], { default: 'Draft' }), f('due_date', 'Buyers pay by', 'Date', req), f('buyers', 'Buyers', 'Table', { reqd: true, fields: [link('booking', 'Booking', 'Booking', req), link('customer', 'Buyer', 'Customer'), link('unit', 'Unit', 'Unit'), f('sum', 'Amount', 'Currency', req)] }), f('total', 'Total', 'Currency', ro), link('project_update', 'Update for buyers', 'Project Update', ro)],
  },
  {
    name: 'Change Request', module: 'Construction', prefix: 'CHG', title: 'title', status: 'status', kanban: 'status', date: 'created', linkable: true, own: ['owner', 'salesperson'], perms: { 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own', 'Project Manager': 'rwc' }, list: ['status', 'unit', 'customer', 'category', 'price', 'extra_days'], groupBy: ['status', 'project', 'category'], measures: ['price'],
    ai: [{ key: 'price', label: 'Suggest a price' }],
    workflow: { states: ['Requested', 'Price Check', 'With Buyer', 'Accepted', 'Completed', 'Declined'], transitions: [t('Requested', 'Submit price', 'Price Check', ['Project Manager']), t('Price Check', 'Approve price', 'With Buyer', ['Sales Manager', 'Management']), t('Price Check', 'Return', 'Requested', ['Sales Manager', 'Management'], { reason: true }), t('With Buyer', 'Buyer accepted', 'Accepted', ['Sales Manager', 'Sales Executive']), t('With Buyer', 'Buyer declined', 'Declined', ['Sales Manager', 'Sales Executive']), t('Accepted', 'Mark as completed', 'Completed', ['Project Manager']), t(['Requested', 'Price Check'], 'Decline', 'Declined', ['Project Manager', 'Sales Manager'], { reason: true })] },
    fields: [f('title', 'Change', 'Data', req), link('booking', 'Booking', 'Booking', req), link('customer', 'Buyer', 'Customer', ro), link('unit', 'Unit', 'Unit', ro), link('project', 'Project', 'Project', ro), user('salesperson', 'Salesperson', ro), sel('category', 'Trade', TRADES, { default: 'Other' }), sel('status', 'Status', ['Requested', 'Price Check', 'With Buyer', 'Accepted', 'Completed', 'Declined'], { default: 'Requested' }), f('details', 'What the buyer wants', 'Long Text', req), f('photo', 'Picture', 'Attach'), f('warning', 'Check first', 'Data', ro),
      sec('Price'), f('price', 'Price to the buyer', 'Currency'), f('extra_days', 'Extra days', 'Int', { default: 0, min: 0, max: 365 }), f('answer', 'Note to the buyer', 'Long Text'), f('items', 'Extra material needed', 'Table', { fields: [link('item', 'Item', 'Item', req), f('qty', 'Quantity', 'Float', req), sel('unit', 'Unit', UNITS)] }), sec('Result'), link('task', 'Site task', 'Task', ro), link('material_request', 'Material request', 'Material Request', ro), link('payment', 'Payment', 'Payment', ro)],
  },
  {
    name: 'Snag', module: 'Construction', prefix: 'SNAG', title: 'title', status: 'status', kanban: 'status', date: 'due_date', linkable: true, perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'rwc', 'Sales Manager': 'rwc', 'Sales Executive': 'r' }, list: ['status', 'severity', 'unit', 'trade', 'supplier', 'due_date'], groupBy: ['status', 'project', 'trade', 'supplier', 'severity'],
    fields: [f('title', 'Problem', 'Data', req), link('project', 'Project', 'Project'), link('unit', 'Unit', 'Unit'), f('tower', 'Tower or block'), sel('trade', 'Trade', TRADES, { default: 'Other' }), sel('severity', 'Severity', ['Low', 'Medium', 'High', 'Urgent'], { default: 'Medium' }), sel('status', 'Status', ['Open', 'Assigned', 'Fixed', 'Closed', 'Not a Defect'], { default: 'Open' }), link('supplier', 'Contractor', 'Supplier'), user('assigned_to', 'Checked by'), f('due_date', 'Fix by', 'Date'), f('details', 'Details', 'Long Text'), f('photo', 'Photo', 'Attach'), link('customer', 'Reported by buyer', 'Customer', ro), f('source', 'Came from', 'Data', ro), f('in_warranty', 'Within the defect period', 'Check', ro),
      sec('Repair'), f('fixed_photo', 'Photo after repair', 'Attach'), f('fixed_on', 'Fixed on', 'Date', ro), f('fix_note', 'What was done', 'Long Text'), f('reopened', 'Times reopened', 'Int', { ro: true, default: 0 })],
  },
  {
    name: 'Schedule Change', module: 'Construction', prefix: 'SCH', title: 'title', status: 'status', date: 'created', perms: { 'Project Manager': 'rwcd', 'Site Engineer': 'r', 'Sales Manager': 'r', 'Purchase Manager': 'r' }, list: ['status', 'project', 'days', 'handover', 'buyers', 'collection'], groupBy: ['status', 'project'],
    workflow: { states: ['Proposed', 'Applied', 'Dismissed'], transitions: [t('Proposed', 'Move these dates', 'Applied', ['Project Manager', 'Management']), t('Proposed', 'Keep the plan', 'Dismissed', ['Project Manager', 'Management'])] },
    fields: [f('title', 'Why', 'Data', req), link('project', 'Project', 'Project', req), link('purchase_order', 'Purchase order', 'Purchase Order', ro), sel('status', 'Status', ['Proposed', 'Applied', 'Dismissed'], { default: 'Proposed' }), f('days', 'Days late', 'Int', ro), f('handover', 'Handover moves to', 'Date', ro), f('buyers', 'Buyers affected', 'Int', ro), f('collection', 'Collection delayed', 'Currency', ro), f('tasks', 'Tasks that move', 'Table', { ro: true, fields: [link('task', 'Task', 'Task'), f('old_due', 'Now', 'Date'), f('new_start', 'New start', 'Date'), f('new_due', 'New deadline', 'Date')] }), f('milestones', 'Milestones that move', 'Table', { ro: true, fields: [link('milestone', 'Milestone', 'Milestone'), f('old_due', 'Now', 'Date'), f('new_due', 'New date', 'Date')] })],
  },
  {
    name: 'Quote Invite', module: 'Construction', prefix: 'QI', title: 'supplier', status: 'status', date: 'reply_by', perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r' }, list: ['status', 'material_request', 'reply_by'], groupBy: ['status', 'supplier'],
    fields: [link('supplier', 'Vendor', 'Supplier', req), link('material_request', 'Material request', 'Material Request', req), f('reply_by', 'Reply by', 'Date', req), sel('status', 'Status', ['Waiting', 'Quoted', 'Declined'], { default: 'Waiting' }), link('quotation', 'Quotation', 'Supplier Quotation', ro), f('note', 'Note from vendor', 'Data', ro)],
  },
  {
    name: 'Vendor Link', module: 'Construction', prefix: 'VL', title: 'supplier', status: 'active', perms: { 'Purchase Manager': 'rwc', 'Project Manager': 'rwc' }, list: ['active', 'expires', 'last_opened'],
    fields: [link('supplier', 'Vendor or contractor', 'Supplier', req), f('active', 'Active', 'Check', { default: 1, help: 'Untick to stop the link from working' }), f('expires', 'Works until', 'Date', req), f('last_opened', 'Last opened', 'Datetime', ro), f('token', 'Token', 'Data', { secret: true })],
  },
  {
    name: 'Chase', module: 'Construction', prefix: 'CHS', title: 'title', status: 'status', date: 'next_at', readonly: true, perms: { 'Project Manager': 'r', 'Purchase Manager': 'r' }, list: ['status', 'level', 'who', 'about', 'next_at'], groupBy: ['status', 'level'],
    fields: [f('title', 'Waiting for'), sel('status', 'Status', ['Open', 'Closed'], { default: 'Open' }), sel('level', 'Step', ['First Reminder', 'Second Reminder', 'Escalated'], { default: 'First Reminder' }), f('who', 'Person'), f('about', 'Record type'), f('about_id', 'Record'), f('channel', 'Reached by'), f('next_at', 'Next step after', 'Datetime'), f('chase_key', 'Key', 'Data', { hidden: true })],
  },
  // ───────────────────────── Purchasing
  {
    name: 'Material Request', module: 'Purchasing', prefix: 'MR', title: 'title', status: 'status', kanban: 'status', date: 'required_by', own: ['owner'], linkable: true,
    perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'rwc', 'Site Engineer': 'rwc:own' }, list: ['status', 'project', 'category', 'priority', 'required_by'], groupBy: ['status', 'project', 'category', 'priority'],
    ai: [{ key: 'compare_quotes', label: 'Compare quotations' }],
    workflow: { states: ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Ordered', 'Received'], transitions: [t('Draft', 'Submit for approval', 'Pending Approval', ['Site Engineer', 'Project Manager', 'Purchase Manager']), t('Pending Approval', 'Approve', 'Approved', ['Project Manager', 'Management'], { noSelf: true }), t('Pending Approval', 'Reject', 'Rejected', ['Project Manager', 'Management'], { reason: true })] },
    fields: [f('title', 'Title', 'Data', req), link('project', 'Project', 'Project', req), sel('category', 'Category', ['Material', 'Service', 'Equipment'], { default: 'Material' }), sel('priority', 'Priority', ['Low', 'Medium', 'High', 'Urgent'], { default: 'Medium' }), f('required_by', 'Required by', 'Date', req), sel('status', 'Status', ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Ordered', 'Received'], { default: 'Draft' }), lineItems(false), link('task', 'Needed for task', 'Task', { help: 'If the material is late, this task and those after it are moved' }), link('site_report', 'From site report', 'Site Report', ro), link('suggested_supplier', 'Suggested vendor', 'Supplier', ro), f('suggestion', 'Why', 'Data', ro), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Supplier', module: 'Purchasing', prefix: 'SUP', title: 'supplier_name', status: 'status', linkable: true, perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r' }, list: ['status', 'category', 'score', 'contact_person', 'phone'], groupBy: ['category', 'status'],
    ai: [{ key: 'vendor_review', label: 'Review vendor history' }],
    fields: [f('supplier_name', 'Vendor name', 'Data', req), sel('category', 'Category', ['Contractor', 'Cement', 'Steel', 'Aggregates', 'Electrical', 'Plumbing', 'Finishing', 'Equipment', 'Services', 'Other']), sel('status', 'Status', ['Active', 'On Hold', 'Blocked'], { default: 'Active' }), f('contact_person', 'Contact person'), f('phone', 'Phone', 'Phone'), f('email', 'Email', 'Email'), f('gstin', 'GSTIN'), f('payment_terms', 'Payment terms'), f('address', 'Address', 'Long Text'), f('document', 'Registration document', 'Attach'), sec('Track record'), f('score', 'Score out of 100', 'Int', ro), f('score_note', 'Based on', 'Data', ro)],
  },
  { name: 'Item', module: 'Purchasing', prefix: 'ITEM', title: 'item_name', linkable: true, perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r', 'Site Engineer': 'r' }, list: ['item_group', 'unit', 'standard_rate'], groupBy: ['item_group'], fields: [f('item_name', 'Item name', 'Data', req), sel('item_group', 'Group', ['Raw Material', 'Finishing', 'Electrical', 'Plumbing', 'Equipment', 'Services'], { default: 'Raw Material' }), sel('unit', 'Unit', UNITS, { default: 'Nos' }), f('standard_rate', 'Standard rate', 'Currency'), f('reorder_level', 'Low when a site has less than', 'Float', { min: 0 }), f('description', 'Description', 'Long Text')] },
  {
    name: 'Supplier Quotation', module: 'Purchasing', prefix: 'SQ', title: 'supplier', status: 'status', date: 'date', perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r' }, list: ['status', 'material_request', 'total', 'delivery_days', 'valid_till'], groupBy: ['status', 'supplier'], measures: ['total'],
    fields: [link('supplier', 'Vendor', 'Supplier', req), link('material_request', 'Material request', 'Material Request', req), f('date', 'Date', 'Date', { default: 'today' }), f('valid_till', 'Valid till', 'Date'), f('delivery_days', 'Delivery (days)', 'Int'), f('payment_terms', 'Payment terms'), sel('status', 'Status', ['Received', 'Selected', 'Not Selected'], { default: 'Received', ro: true }), lineItems(true), f('total', 'Total', 'Currency', ro), f('document', 'Quotation document', 'Attach')],
  },
  {
    name: 'Purchase Order', module: 'Purchasing', prefix: 'PO', title: 'supplier', status: 'status', kanban: 'status', date: 'expected_delivery', linkable: true, perms: { 'Purchase Manager': 'rwcd', 'Project Manager': 'r', Management: 'r' }, list: ['status', 'project', 'grand_total', 'expected_delivery'], groupBy: ['status', 'supplier', 'project'], measures: ['grand_total'],
    workflow: { states: ['Draft', 'Pending Approval', 'Approved', 'Ordered', 'Delivered', 'Cancelled'], transitions: [t('Draft', 'Submit for approval', 'Pending Approval', ['Purchase Manager']), t('Pending Approval', 'Approve', 'Approved', ['Management'], { noSelf: true }), t('Pending Approval', 'Return', 'Draft', ['Management'], { reason: true }), t('Approved', 'Mark as ordered', 'Ordered', ['Purchase Manager']), t('Ordered', 'Confirm delivery', 'Delivered', ['Purchase Manager', 'Project Manager']), t(['Draft', 'Approved', 'Ordered'], 'Cancel', 'Cancelled', ['Purchase Manager'], { reason: true })] },
    fields: [link('supplier', 'Vendor', 'Supplier', req), link('project', 'Project', 'Project'), link('material_request', 'Material request', 'Material Request'), link('supplier_quotation', 'Vendor quotation', 'Supplier Quotation', ro), sel('status', 'Status', ['Draft', 'Pending Approval', 'Approved', 'Ordered', 'Delivered', 'Cancelled'], { default: 'Draft' }), f('expected_delivery', 'Expected delivery', 'Date', req), f('delivered_on', 'Delivered on', 'Date', ro), f('vendor_date', 'Vendor says it arrives', 'Date', { always: true }), f('vendor_note', 'Note from vendor', 'Data', { always: true }), lineItems(true), f('gst_percent', 'GST %', 'Percent', { default: 18 }), f('total', 'Net total', 'Currency', ro), f('grand_total', 'Grand total', 'Currency', ro), sec('Invoice'), f('invoice_no', 'Invoice number', 'Data', { always: true }), f('invoice', 'Invoice document', 'Attach', { always: true })],
  },
  // ───────────────────────── Hospitality
  {
    name: 'Room Type', module: 'Hospitality', prefix: 'RT', title: 'title', status: 'published', linkable: true,
    perms: { 'Hospitality Manager': 'rwcd', 'Hospitality Staff': 'r', 'Sales Manager': 'r', 'Sales Executive': 'r', 'Marketing Manager': 'r' }, list: ['project', 'capacity', 'base_rate', 'published'], groupBy: ['project'],
    fields: [f('title', 'Room type', 'Data', req), link('project', 'Property', 'Project', req), f('capacity', 'Guests per room', 'Int', { default: 2, min: 1, max: 20, reqd: true }), f('base_rate', 'Rate per night', 'Currency', req), f('published', 'Show on website', 'Check', { default: 1 }), f('amenities', 'Highlights', 'Tags'), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Room', module: 'Hospitality', prefix: 'RM', title: 'room_no', status: 'status', kanban: 'status', linkable: true,
    perms: { 'Hospitality Manager': 'rwcd', 'Hospitality Staff': 'rw', 'Sales Manager': 'r' }, list: ['status', 'project', 'room_type', 'floor'], groupBy: ['status', 'room_type', 'project'],
    fields: [f('room_no', 'Room', 'Data', req), link('project', 'Property', 'Project', req), link('room_type', 'Room type', 'Room Type', req), f('floor', 'Floor', 'Int'), sel('status', 'Condition', ['Ready', 'Needs Cleaning', 'Out of Service'], { default: 'Ready' }), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Rate Season', module: 'Hospitality', prefix: 'RS', title: 'title', date: 'from_date',
    perms: { 'Hospitality Manager': 'rwcd', 'Sales Manager': 'r' }, list: ['project', 'room_type', 'from_date', 'to_date', 'change_percent'],
    fields: [f('title', 'Season', 'Data', req), link('project', 'Property', 'Project', req), link('room_type', 'Room type', 'Room Type', { help: 'Leave empty for every room type' }), f('from_date', 'First night', 'Date', req), f('to_date', 'Last night', 'Date', req), f('change_percent', 'Change to the rate (%)', 'Percent', { reqd: true, min: -90, max: 500, help: 'For example 25 for peak season, or -15 for monsoon' })],
  },
  {
    name: 'Stay', module: 'Hospitality', prefix: 'STAY', title: 'customer', status: 'status', kanban: 'status', date: 'check_in', linkable: true, own: ['owner'],
    perms: { 'Hospitality Manager': 'rwcd', 'Hospitality Staff': 'rwc', 'Sales Manager': 'rwc', 'Sales Executive': 'rwc:own' }, list: ['status', 'room_type', 'room', 'check_in', 'check_out', 'amount'], groupBy: ['status', 'project', 'room_type', 'source'], measures: ['amount', 'nights'],
    fields: [link('customer', 'Guest', 'Customer', req), link('room_type', 'Room type', 'Room Type', req), f('check_in', 'Check in', 'Date', req), f('check_out', 'Check out', 'Date', req), f('rooms', 'Rooms', 'Int', { default: 1, min: 1, max: 100 }), f('guests', 'Guests', 'Int', { default: 2, min: 1, max: 400 }), link('room', 'Room assigned', 'Room'), sel('status', 'Status', ['Requested', 'Reserved', 'Checked In', 'Checked Out', 'No Show', 'Cancelled'], { default: 'Reserved' }), sel('source', 'Source', SOURCES, { default: 'Phone' }), link('project', 'Property', 'Project', ro),
      sec('Price'), f('discount', 'Discount', 'Currency'), f('nights', 'Nights', 'Int', ro), f('amount', 'Amount before tax', 'Currency', ro), f('paid_amount', 'Paid', 'Currency'),
      sec('More'), f('property_interest', 'Interested in buying or investing', 'Check'), link('lead', 'Lead', 'Lead', ro), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Guest Request', module: 'Hospitality', prefix: 'GR', title: 'subject', status: 'status', kanban: 'status', date: 'created', own: ['assigned_to'],
    perms: { 'Hospitality Manager': 'rwcd', 'Hospitality Staff': 'rwc' }, list: ['status', 'type', 'room', 'due_at', 'assigned_to'], groupBy: ['status', 'type', 'room', 'assigned_to'],
    fields: [f('subject', 'Request', 'Data', req), sel('type', 'Type', REQUEST_TYPES, { default: 'Housekeeping', reqd: true }), sel('priority', 'Priority', ['Medium', 'High', 'Urgent'], { default: 'Medium' }), sel('status', 'Status', ['Open', 'In Progress', 'Done', 'Cancelled'], { default: 'Open' }), link('stay', 'Stay', 'Stay'), link('room', 'Room', 'Room'), link('project', 'Property', 'Project'), user('assigned_to', 'Assigned to'), f('due_at', 'Finish by', 'Datetime'), f('done_at', 'Finished', 'Datetime', ro), sel('source', 'Came from', ['Staff', 'WhatsApp', 'System'], { default: 'Staff', ro: true }), f('details', 'Details', 'Long Text')],
  },
  {
    name: 'Venue', module: 'Hospitality', prefix: 'VEN', title: 'title', status: 'active', linkable: true,
    perms: { 'Hospitality Manager': 'rwcd', 'Sales Manager': 'r', 'Sales Executive': 'r', 'Hospitality Staff': 'r' }, list: ['project', 'capacity', 'day_rate', 'active'],
    fields: [f('title', 'Venue', 'Data', req), link('project', 'Property', 'Project', req), f('capacity', 'Guests it holds', 'Int', { reqd: true, min: 1 }), f('day_rate', 'Rate per day', 'Currency', req), f('active', 'In use', 'Check', { default: 1 }), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Event Package', module: 'Hospitality', prefix: 'PKG', title: 'title', status: 'active', linkable: true,
    perms: { 'Hospitality Manager': 'rwcd', 'Sales Manager': 'r', 'Sales Executive': 'r' }, list: ['project', 'type', 'price', 'charge', 'standard', 'active'],
    fields: [f('title', 'Package', 'Data', req), link('project', 'Property', 'Project', req), sel('type', 'Type', ['Catering', 'Decoration', 'Sound and Light', 'Other'], { default: 'Catering' }), f('price', 'Price', 'Currency', req), sel('charge', 'Charged', ['Per guest', 'Per event'], { default: 'Per guest' }), f('standard', 'Include in every proposal', 'Check', { default: 1 }), f('active', 'In use', 'Check', { default: 1 }), f('description', 'Description', 'Long Text')],
  },
  {
    name: 'Event Enquiry', module: 'Hospitality', prefix: 'EVT', title: 'title', status: 'status', kanban: 'status', date: 'event_date', linkable: true, own: ['assigned_to', 'owner'],
    perms: { 'Hospitality Manager': 'rwcd', 'Sales Manager': 'rwcd', 'Sales Executive': 'rwc:own' }, list: ['status', 'event_type', 'event_date', 'guests', 'rooms', 'value'], groupBy: ['status', 'event_type', 'project', 'assigned_to'], measures: ['value', 'guests'],
    ai: [{ key: 'proposal', label: 'Write the proposal message' }],
    fields: [f('title', 'Event', 'Data', req), f('contact_name', 'Contact name'), f('phone', 'Phone', 'Phone'), sel('event_type', 'Type', EVENT_TYPES), sel('status', 'Status', ['New', 'Proposal', 'Negotiation', 'Confirmed', 'Completed', 'Lost'], { default: 'New' }), user('assigned_to', 'Assigned to'), f('message', 'Customer message', 'Long Text', { help: 'Paste the enquiry here, then choose Read message and draft proposal' }),
      sec('Plan'), link('project', 'Property', 'Project'), f('event_date', 'First day', 'Date'), f('days', 'Days', 'Int', { default: 1, min: 1, max: 30 }), f('guests', 'Guests', 'Int', { min: 1, max: 20000 }), link('venue', 'Venue', 'Venue'), f('rooms', 'Rooms needed', 'Int', { min: 0, max: 1000 }), link('room_type', 'Room type', 'Room Type'), f('packages', 'Packages', 'Table', { fields: [link('package', 'Package', 'Event Package', req)] }), f('notes', 'Notes', 'Long Text'),
      sec('Linked records'), f('value', 'Proposal value', 'Currency', ro), link('quotation', 'Proposal', 'Quotation', ro), link('lead', 'Lead', 'Lead', ro)],
  },
  {
    name: 'Guest Review', module: 'Hospitality', prefix: 'REV', title: 'title', status: 'sentiment', date: 'date',
    perms: { 'Hospitality Manager': 'rwcd', 'Marketing Manager': 'r', 'Hospitality Staff': 'r' }, list: ['sentiment', 'cause', 'rating', 'room', 'source', 'date'], groupBy: ['cause', 'sentiment', 'room', 'source', 'supplier'], measures: ['rating'],
    ai: [{ key: 'analyse', label: 'Find the cause and draft a reply' }],
    fields: [f('title', 'Short title', 'Data', req), f('text', 'Review', 'Long Text', req), f('rating', 'Rating (1 to 5)', 'Int', { reqd: true, min: 1, max: 5 }), sel('source', 'Source', ['Google', 'Booking.com', 'TripAdvisor', 'WhatsApp', 'In person', 'Other'], { default: 'Google' }), f('date', 'Date', 'Date', { default: 'today' }), link('project', 'Property', 'Project'), link('stay', 'Stay', 'Stay'), link('room', 'Room', 'Room'),
      sec('Cause'), sel('cause', 'Main cause', REVIEW_CAUSES, { help: 'Filled in from the review. Change it if it is wrong.' }), sel('sentiment', 'Feeling', ['Positive', 'Mixed', 'Negative'], ro), link('supplier', 'Vendor involved', 'Supplier'), f('ai_summary', 'AI summary', 'Long Text', ro), f('reply', 'Reply posted', 'Long Text')],
  },
  {
    name: 'Investment', module: 'Hospitality', prefix: 'INV', title: 'customer', status: 'status', date: 'start_date', linkable: true,
    perms: { 'Sales Manager': 'r', 'Hospitality Manager': 'r', Management: 'rwcd' }, list: ['status', 'project', 'amount', 'share_percent', 'start_date'], groupBy: ['project', 'status'], measures: ['amount'],
    fields: [link('customer', 'Investor', 'Customer', req), link('project', 'Property', 'Project', req), f('amount', 'Amount invested', 'Currency', req), f('share_percent', 'Share of income (%)', 'Percent', { reqd: true, max: 100 }), f('start_date', 'From', 'Date', { default: 'today', reqd: true }), sel('status', 'Status', ['Active', 'Closed'], { default: 'Active' }), f('notes', 'Notes', 'Long Text')],
  },
  {
    name: 'Monthly Statement', module: 'Hospitality', prefix: 'MST', title: 'title', status: 'status', kanban: 'status', date: 'created', linkable: true, own: ['owner'],
    perms: { 'Hospitality Manager': 'rwcd', Management: 'rwc' }, list: ['status', 'project', 'month', 'occupancy', 'income', 'distributable'], groupBy: ['project', 'month', 'status'], measures: ['income', 'distributable'],
    workflow: { states: ['Draft', 'Pending Approval', 'Approved', 'Returned'], transitions: [t(['Draft', 'Returned'], 'Submit for approval', 'Pending Approval', ['Hospitality Manager', 'Management']), t('Pending Approval', 'Approve', 'Approved', ['Management'], { noSelf: true }), t('Pending Approval', 'Return', 'Returned', ['Management'], { reason: true })] },
    fields: [f('title', 'Title', 'Data', ro), link('project', 'Property', 'Project', req), f('month', 'Month (YYYY-MM)', 'Data', { reqd: true, pattern: '^\\d{4}-(0[1-9]|1[0-2])$' }), sel('status', 'Status', ['Draft', 'Pending Approval', 'Approved', 'Returned'], { default: 'Draft' }), f('other_income', 'Other income', 'Currency'), f('expenses', 'Expenses', 'Currency'), f('note', 'Note to investors', 'Long Text'),
      sec('Calculated'), f('occupancy', 'Occupancy', 'Percent', ro), f('room_income', 'Room income', 'Currency', ro), f('event_income', 'Event income', 'Currency', ro), f('income', 'Total income', 'Currency', ro), f('distributable', 'To share with investors', 'Currency', ro)],
  },
  {
    name: 'Investor Payout', module: 'Hospitality', prefix: 'IPAY', title: 'customer', status: 'status', date: 'created',
    perms: { Management: 'rw', 'Hospitality Manager': 'r' }, list: ['status', 'project', 'month', 'amount', 'paid_on'], groupBy: ['status', 'project', 'month'], measures: ['amount'],
    fields: [link('investment', 'Investment', 'Investment', { reqd: true, ro: true }), link('statement', 'Statement', 'Monthly Statement', ro), link('customer', 'Investor', 'Customer', ro), link('project', 'Property', 'Project', ro), f('month', 'Month', 'Data', ro), f('amount', 'Amount', 'Currency', ro), sel('status', 'Status', ['Due', 'Paid'], { default: 'Due' }), f('paid_on', 'Paid on', 'Date'), f('reference', 'Reference')],
  },
  // ───────────────────────── AI and channels
  {
    name: 'Conversation', module: 'AI', prefix: 'CHAT', title: 'visitor_name', status: 'status', date: 'created', own: ['assigned_to'], perms: { 'Sales Manager': 'rw', 'Sales Executive': 'rw:own', 'Marketing Manager': 'r', 'Hospitality Manager': 'rw:own' }, list: ['status', 'channel', 'phone', 'lead', 'assigned_to'], groupBy: ['channel', 'status'],
    fields: [f('visitor_name', 'Name', 'Data', { default: 'Visitor' }), f('phone', 'Phone', 'Phone'), sel('channel', 'Channel', ['Website', 'WhatsApp', 'Test'], ro), sel('status', 'Handled by', ['AI', 'Human', 'Closed'], { default: 'AI' }), user('assigned_to', 'Assigned to'), link('lead', 'Lead', 'Lead', ro), f('handover_reason', 'Handover reason', 'Data', ro), f('scanned', 'Last message checked for promises', 'Int', { ro: true, hidden: true }), f('collected', 'Collected details', 'Json', { ro: true, hidden: true }), f('token', 'Token', 'Data', { ro: true, secret: true }), f('external_id', 'External ID', 'Data', { ro: true, hidden: true })],
  },
  {
    name: 'Knowledge Article', module: 'AI', prefix: 'KB', title: 'title', status: 'approved', perms: { 'Marketing Manager': 'rwc', 'Sales Manager': 'rwcd', 'HR Manager': 'rwc', 'Sales Executive': 'r', 'Hospitality Manager': 'rwc' }, list: ['category', 'audience', 'project', 'approved'], groupBy: ['category'],
    fields: [f('title', 'Question or topic', 'Data', req), sel('category', 'Category', ['Company', 'Vertical', 'Project', 'FAQ', 'Customer Service', 'Resort Guest', 'HR Policy'], { default: 'FAQ' }), sel('audience', 'Audience', ['Public', 'Internal'], { default: 'Public', help: 'Only public, approved articles are used to answer customers' }), sel('vertical', 'Business vertical', VERTICALS), link('project', 'Project', 'Project'), f('approved', 'Approved for AI', 'Check'), f('keywords', 'Keywords', 'Tags'), f('content', 'Answer', 'Long Text', req)],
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
  { name: 'Message Template', module: 'Setup', prefix: 'TPL', title: 'template_name', status: 'approved', perms: { 'Sales Manager': 'rwcd', 'Marketing Manager': 'rwcd' }, list: ['purpose', 'language', 'approved'], fields: [f('template_name', 'Template name in WhatsApp Manager', 'Data', { reqd: true, pattern: '^[a-z0-9_]+$' }), sel('purpose', 'Used for', PURPOSES, req), sel('language', 'Language', LANGUAGES, { default: 'English' }), f('language_code', 'WhatsApp language code', 'Data', { default: 'en', reqd: true }), f('variables', 'Values, in order', 'Tags', { help: 'What fills {{1}}, {{2}} and so on. Choose from: name, company, project, date, amount, message' }), f('body', 'Template text', 'Long Text', { help: 'For reference. The text customers receive is the one approved by WhatsApp.' }), f('approved', 'Approved by WhatsApp', 'Check')] },
  { name: 'Message Log', module: 'Setup', prefix: 'MSG', title: 'recipient', status: 'status', date: 'created', readonly: true, perms: { 'Sales Manager': 'r' }, list: ['status', 'channel', 'subject', 'created'], groupBy: ['status', 'channel'], fields: [sel('channel', 'Channel', ['WhatsApp', 'Email']), f('recipient', 'Recipient'), f('subject', 'Subject'), f('body', 'Message', 'Long Text'), sel('status', 'Status', ['Queued', 'Sent', 'Failed', 'Needs Template', 'Not Configured'], { default: 'Queued' }), sel('purpose', 'Purpose', PURPOSES), sel('language', 'Language', LANGUAGES), f('error', 'Error', 'Long Text'), f('params', 'Values', 'Json', { hidden: true }), f('external_id', 'External ID', 'Data', { hidden: true })] },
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
  { name: 'Projects', icon: 'building', label: 'Projects' }, { name: 'Construction', icon: 'hard-hat', label: 'Site & Building' }, { name: 'Purchasing', icon: 'cart', label: 'Purchasing' }, { name: 'Hospitality', icon: 'bed', label: 'Hospitality' }, { name: 'AI', icon: 'sparkles', label: 'AI & Enquiries' }, { name: 'Website', icon: 'globe', label: 'Website & App' }, { name: 'Setup', icon: 'settings', label: 'Setup' },
];
