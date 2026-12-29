// Business rules: assignment, conversions, approvals, balances and reminders.
import { all, get, run, settings, now, today, clock, addDays, daysBetween, hoursFromNow, tx } from './db.js';
import { AppError, SYSTEM, hooks, insert, update, find, raw, titleOf, normalizePhone, log } from './engine.js';
import { queueWhatsApp } from './messaging.js';

const bad = (m, field) => { throw new AppError(400, m, field); };

export function notify(users, title, dt, id, { tone = 'info', dedupe } = {}) {
  for (const u of new Set([].concat(users).filter(Boolean))) run('INSERT OR IGNORE INTO _notifications(user,title,doctype,docname,tone,dedupe,at) VALUES(?,?,?,?,?,?,?)', u, title, dt, id, tone, dedupe || null, now());
}
export const usersWith = (...roles) => find('User', 'enabled=1').filter((u) => u.roles.some((r) => roles.includes(r))).map((u) => u.id);
const active = (u) => !!get('SELECT 1 ok FROM t_user WHERE id=? AND enabled=1', u);
const name = (u) => titleOf('User', u);

// ── Sales
export function pickAssignee(lead) {
  for (const r of find('Assignment Rule', 'enabled=1 ORDER BY priority, id')) {
    if ((r.vertical && r.vertical !== lead.vertical) || (r.source && r.source !== lead.source)) continue;
    const pool = r.users.map((x) => x.user).filter(active);
    if (!pool.length) continue;
    const i = ((r.last_index ?? -1) + 1) % pool.length;
    run('UPDATE t_assignment_rule SET last_index=? WHERE id=?', i, r.id);
    return pool[i];
  }
  return null;
}

hooks.Lead = {
  before(doc, old) {
    if (!doc.phone && !doc.email) bad('Add a phone number or an email address', 'phone');
    if (doc.status === 'Lost' && !doc.lost_reason) bad('Add the reason this lead was lost', 'lost_reason');
    if (!old) {
      doc.phone = doc.phone ? normalizePhone(doc.phone) : null;
      const dup = get("SELECT id FROM t_lead WHERE (phone<>'' AND phone=?) OR (email<>'' AND email=?) ORDER BY created LIMIT 1", doc.phone, doc.email);
      if (dup) doc.duplicate_of = dup.id;
      if (!doc.campaign && doc.utm_campaign) doc.campaign = get("SELECT id FROM t_campaign WHERE utm_campaign<>'' AND lower(utm_campaign)=lower(?)", doc.utm_campaign)?.id || null;
      if (!doc.assigned_to) doc.assigned_to = (dup && raw('Lead', dup.id).assigned_to) || pickAssignee(doc);
      if (!doc.next_follow_up) doc.next_follow_up = hoursFromNow(settings().first_follow_up_hours);
    }
  },
  after(doc, old, user) {
    if (!old) {
      if (doc.assigned_to) notify(doc.assigned_to, `New ${doc.vertical} lead: ${doc.lead_name}`, 'Lead', doc.id);
      else notify(usersWith('Sales Manager'), `Lead without an owner: ${doc.lead_name}`, 'Lead', doc.id, { tone: 'warning' });
      const s = settings();
      if (s.acknowledge_leads && user.system && doc.phone && !doc.conversation) queueWhatsApp(doc.phone, 'Enquiry received', `Hello ${doc.lead_name}, thank you for contacting ${s.company}. ${doc.assigned_to ? `${name(doc.assigned_to)} from our team` : 'Our team'} will call you shortly.`, { purpose: 'Enquiry Received', params: { name: doc.lead_name }, language: doc.language });
      return;
    }
    if (doc.assigned_to && doc.assigned_to !== old.assigned_to) notify(doc.assigned_to, `${name(user.id)} handed you the lead ${doc.lead_name}`, 'Lead', doc.id);
    if (doc.status !== old.status) {
      if (doc.status === 'Won') { convertLead(doc, user); notify(usersWith('Sales Manager'), `${doc.lead_name} was won by ${name(doc.assigned_to)}`, 'Lead', doc.id, { tone: 'success' }); }
      if (['Won', 'Lost'].includes(doc.status)) run("UPDATE t_follow_up SET status='Cancelled' WHERE lead=? AND status='Open'", doc.id);
    }
  },
};

function convertLead(lead, user) {
  if (lead.customer) return lead.customer;
  const existing = (lead.phone && get('SELECT id FROM t_customer WHERE phone=?', lead.phone)) || (lead.email && get('SELECT id FROM t_customer WHERE email=?', lead.email));
  const id = existing?.id || insert('Customer', { customer_name: lead.lead_name, phone: lead.phone, email: lead.email, vertical: lead.vertical, lead: lead.id, owner: user.id }, SYSTEM).id;
  update('Lead', lead.id, { customer: id }, SYSTEM);
  return id;
}
/** Sales → Projects: pass an approved requirement to the project team. */
export function handToProjects(leadId, user) {
  const lead = raw('Lead', leadId);
  if (lead.status !== 'Won') bad('Mark the lead as Won before handing it to the project team');
  if (get('SELECT 1 ok FROM t_project WHERE customer=? AND instr(description, ?) > 0', lead.customer, lead.id)) bad('This lead already has a project');
  const p = insert('Project', { project_name: `${lead.lead_name} - ${lead.vertical}`, category: lead.vertical, customer: lead.customer, location: lead.location, budget: lead.budget, start_date: today(), description: `Requirement from ${lead.id}:\n${lead.requirement || 'Not recorded'}`, owner: user.id }, SYSTEM);
  notify(usersWith('Project Manager'), `New project from Sales: ${p.project_name}`, 'Project', p.id);
  log('Lead', leadId, 'workflow', `handed to projects as ${p.id}`, user);
  return p;
}

hooks['Follow Up'] = {
  before(doc) { if (!doc.assigned_to) doc.assigned_to = raw('Lead', doc.lead)?.assigned_to; if (doc.status === 'Done' && !doc.outcome) bad('Record the outcome before marking this done', 'outcome'); },
  after(doc, old) {
    const next = get("SELECT MIN(due) d FROM t_follow_up WHERE lead=? AND status='Open'", doc.lead).d;
    const patch = { next_follow_up: next };
    if (doc.status === 'Done' && old?.status !== 'Done') {
      Object.assign(patch, { last_contacted: now(), escalated: 0 });
      if (raw('Lead', doc.lead).status === 'New') patch.status = 'Contacted';
    }
    update('Lead', doc.lead, patch, SYSTEM);
  },
};
hooks.Quotation = { before(doc) { if (!doc.lead && !doc.customer) bad('Choose a lead or a customer', 'lead'); if (doc.valid_till && doc.valid_till < doc.date) bad('Must be after the quotation date', 'valid_till'); } };
hooks.Booking = {
  before(doc, old, user) {
    const unit = raw('Unit', doc.unit); doc.project = unit.project; if (!doc.salesperson) doc.salesperson = user.id;
    const clash = doc.status !== 'Cancelled' && get("SELECT id FROM t_booking WHERE unit=? AND status<>'Cancelled' AND id<>?", doc.unit, old?.id || '');
    if (clash) bad(`Unit ${unit.unit_no} is already booked in ${clash.id}`, 'unit');
  },
  after(doc, old) {
    if (old && old.unit !== doc.unit) update('Unit', old.unit, { status: 'Available' }, SYSTEM);
    update('Unit', doc.unit, { status: { Reserved: 'Reserved', Confirmed: 'Sold', 'Handed Over': 'Sold', Cancelled: 'Available' }[doc.status] }, SYSTEM);
  },
  remove(doc) { update('Unit', doc.unit, { status: 'Available' }, SYSTEM); },
};
const payStatus = (d) => (d.paid_amount >= d.amount ? 'Paid' : d.due_date < today() ? 'Overdue' : d.paid_amount > 0 ? 'Partly Paid' : 'Due');
hooks.Payment = { before(doc) { doc.customer = raw('Booking', doc.booking).customer; if ((doc.paid_amount || 0) > doc.amount) bad("Can't be more than the instalment amount", 'paid_amount'); if (doc.paid_amount > 0 && !doc.paid_on) doc.paid_on = today(); doc.status = payStatus(doc); } };

// ── Marketing
hooks.Campaign = { before(doc) { if (doc.end_date && doc.start_date && doc.end_date < doc.start_date) bad('Must be after the start date', 'end_date'); } };

// ── HR
const mins = (s) => { const [h, m] = s.split(':'); return h * 60 + +m; };
hooks.Employee = { before(doc, old) { if (old && doc.reports_to === old.id) bad("An employee can't report to themselves", 'reports_to'); if (doc.user) { const o = get("SELECT id FROM t_employee WHERE user=? AND id<>? AND status<>'Left'", doc.user, old?.id || ''); if (o) bad(`That login already belongs to ${o.id}`, 'user'); } } };
hooks.Attendance = {
  before(doc, old) {
    const dup = get('SELECT id FROM t_attendance WHERE employee=? AND date=? AND id<>?', doc.employee, doc.date, old?.id || '');
    if (dup) bad(`Attendance for this day is already recorded in ${dup.id}`, 'date');
    if (doc.check_in && doc.check_out) { if (doc.check_out < doc.check_in) bad('Must be after check in', 'check_out'); doc.hours = Math.round((mins(doc.check_out) - mins(doc.check_in)) / 6) / 10; } else doc.hours = null;
    if (doc.status === 'Present' && doc.check_in && doc.check_in > settings().late_after) doc.status = 'Late';
  },
};
export function punch(emp) {
  const row = get('SELECT * FROM t_attendance WHERE employee=? AND date=?', emp.id, today()); const time = clock();
  if (!row) return insert('Attendance', { employee: emp.id, check_in: time, status: 'Present', method: 'Web' }, SYSTEM);
  if (!row.check_in) return update('Attendance', row.id, { check_in: time, status: 'Present', method: 'Web' }, SYSTEM);
  if (row.check_out) throw new AppError(409, `You already checked out at ${row.check_out}. Ask HR to correct it if needed.`);
  return update('Attendance', row.id, { check_out: time }, SYSTEM);
}
export function leaveBalance(empId, year = today().slice(0, 4)) {
  const emp = raw('Employee', empId);
  const used = get("SELECT IFNULL(SUM(days),0) n FROM t_leave_application WHERE employee=? AND status='Approved' AND leave_type<>'Unpaid' AND substr(from_date,1,4)=?", empId, year).n;
  return { allotted: emp.annual_leave ?? 0, used, left: (emp.annual_leave ?? 0) - used };
}
/** Working days between two dates; Sunday is the weekly holiday. */
export const leaveDays = (a, b) => { let n = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) n++; return n; };
hooks['Leave Application'] = {
  before(doc, old) {
    if (old && old.status !== doc.status && doc.status !== 'Approved') return;
    if (doc.to_date < doc.from_date) bad('Must be on or after the start date', 'to_date');
    if (daysBetween(doc.from_date, doc.to_date) > 366) bad('Leave can be at most a year', 'to_date');
    doc.days = leaveDays(doc.from_date, doc.to_date);
    if (!doc.days) bad('These dates contain no working days', 'from_date');
    const clash = get("SELECT id FROM t_leave_application WHERE employee=? AND id<>? AND status IN ('Pending','Approved') AND from_date<=? AND to_date>=?", doc.employee, old?.id || '', doc.to_date, doc.from_date);
    if (clash) bad(`These dates overlap with ${clash.id}`, 'from_date');
    const bal = leaveBalance(doc.employee, doc.from_date.slice(0, 4));
    doc.balance = doc.leave_type === 'Unpaid' ? bal.left : bal.left - doc.days;
    if (doc.balance < 0) bad(`Only ${bal.left} days of leave are left. Choose Unpaid for the rest.`, 'to_date');
  },
  after(doc, old) {
    const emp = raw('Employee', doc.employee); const boss = raw('Employee', emp.reports_to)?.user;
    if (!old) notify(boss ? [boss] : usersWith('HR Manager'), `${emp.employee_name} asked for ${doc.days} days of leave`, 'Leave Application', doc.id);
  },
  moved(doc, action, user, reason) {
    const emp = raw('Employee', doc.employee);
    if (action === 'Approve') for (let d = doc.from_date; d <= doc.to_date; d = addDays(d, 1)) {
      if (leaveDays(d, d) && !get('SELECT 1 ok FROM t_attendance WHERE employee=? AND date=?', emp.id, d)) insert('Attendance', { employee: emp.id, date: d, status: 'On Leave', method: 'Manual' }, SYSTEM);
    }
    if (action !== 'Cancel') notify(emp.user, `Your leave was ${doc.status.toLowerCase()}${reason ? `: ${reason}` : ''}`, 'Leave Application', doc.id, { tone: action === 'Approve' ? 'success' : 'warning' });
  },
};
hooks['Job Applicant'] = {
  after(doc, old) {
    if (!old) return notify(usersWith('HR Manager'), `New application: ${doc.applicant_name} for ${titleOf('Job Opening', doc.job_opening)}`, 'Job Applicant', doc.id);
    if (doc.status !== old.status) {
      if (doc.status === 'Hired' && !doc.employee) {
        const job = raw('Job Opening', doc.job_opening);
        if (!job.department) bad('Set a department on the job opening before hiring');
        const emp = insert('Employee', { employee_name: doc.applicant_name, email: doc.email, phone: doc.phone, department: job.department, joining_date: today() }, SYSTEM);
        insert('Onboarding', { employee: emp.id, checklist: ['Signed offer letter', 'Identity proof', 'Address proof', 'Bank details', 'Education certificates', 'Login and email created', 'Safety and policy briefing'].map((activity) => ({ activity, done: 0, verified: 0 })) }, SYSTEM);
        update('Job Applicant', doc.id, { employee: emp.id }, SYSTEM);
      }
    }
  },
};
hooks.Interview = { after(doc, old) { if (!old || old.scheduled_at !== doc.scheduled_at) { notify(doc.interviewer, `Interview with ${titleOf('Job Applicant', doc.applicant)} scheduled`, 'Interview', doc.id); const a = raw('Job Applicant', doc.applicant); if (['Applied', 'Shortlisted'].includes(a.status)) update('Job Applicant', a.id, { status: 'Interview' }, SYSTEM); } } };
hooks.Onboarding = { before(doc) { const n = doc.checklist.length; doc.progress = n ? Math.round((doc.checklist.filter((x) => x.done).length / n) * 100) : 0; doc.status = n && doc.checklist.every((x) => x.done && x.verified) ? 'Completed' : 'In Progress'; } };

// ── Projects. Progress is the weighted share of completed tasks; Working counts 25%, Review 75%.
export function recalc(projectId) {
  const rows = all("SELECT status, IFNULL(weight,1) w FROM t_task WHERE project=? AND status<>'Cancelled'", projectId);
  const total = rows.reduce((s, r) => s + r.w, 0); const part = { Working: 0.25, Review: 0.75, Completed: 1 };
  update('Project', projectId, { progress: total ? Math.round((rows.reduce((s, r) => s + r.w * (part[r.status] || 0), 0) / total) * 100) : 0 }, SYSTEM, { quiet: true });
}
hooks.Project = { before(doc) { if (doc.end_date && doc.start_date && doc.end_date < doc.start_date) bad('Must be after the start date', 'end_date'); } };
hooks.Task = {
  before(doc, old) {
    if (doc.start_date && doc.due_date && doc.due_date < doc.start_date) bad('Must be after the start date', 'due_date');
    if (doc.milestone && raw('Milestone', doc.milestone).project !== doc.project) bad('That milestone belongs to another project', 'milestone');
    if (doc.depends_on) {
      const dep = raw('Task', doc.depends_on);
      if (dep.project !== doc.project) bad('That task belongs to another project', 'depends_on');
      for (let x = dep, i = 0; x && i < 200; x = raw('Task', x.depends_on), i++) if (old && x.id === old.id) bad('This would make the tasks wait for each other', 'depends_on');
      if (['Working', 'Review', 'Completed'].includes(doc.status) && doc.status !== old?.status && !['Completed', 'Cancelled'].includes(dep.status)) bad(`Finish "${dep.title}" first`, 'status');
    }
    if (doc.status === 'Completed' && old?.status !== 'Completed') doc.completed_on = today(); else if (doc.status !== 'Completed') doc.completed_on = null;
  },
  after(doc, old, user) {
    recalc(doc.project); if (old && old.project !== doc.project) recalc(old.project);
    if (doc.assigned_to && doc.assigned_to !== old?.assigned_to && doc.assigned_to !== user.id) notify(doc.assigned_to, `Task for you: ${doc.title}`, 'Task', doc.id);
    if (old && doc.status !== old.status) {
      if (doc.status === 'Completed') notify([raw('Project', doc.project).manager].filter((u) => u !== user.id), `Completed: ${doc.title}`, 'Task', doc.id, { tone: 'success' });
      if (doc.milestone) { const left = get("SELECT COUNT(*) n FROM t_task WHERE milestone=? AND status NOT IN ('Completed','Cancelled')", doc.milestone).n; const ms = raw('Milestone', doc.milestone); if (!left && ms.status !== 'Achieved') update('Milestone', ms.id, { status: 'Achieved' }, SYSTEM); }
    }
  },
  remove(doc) { setImmediate(() => { try { tx(() => recalc(doc.project)); } catch { /* the project may have been deleted meanwhile */ } }); },
};
hooks.Milestone = { before(doc) { if (doc.status === 'Achieved') doc.achieved_on ||= today(); else doc.achieved_on = null; }, after(doc, old) { if (doc.status === 'Achieved' && old?.status !== 'Achieved') notify([raw('Project', doc.project).manager, ...usersWith('Management')], `Milestone achieved: ${doc.title}`, 'Milestone', doc.id, { tone: 'success' }); } };
export const managersOf = (projectId) => { const m = projectId && raw('Project', projectId)?.manager; return m ? [m] : usersWith('Project Manager'); };
hooks['Site Report'] = {
  before(doc) { if (doc.materials.length && !doc.materials_by) bad('Say when the material is needed', 'materials_by'); },
  moved(doc, action, user, reason) {
    const p = titleOf('Project', doc.project);
    if (action === 'Submit') {
      notify(managersOf(doc.project), `Site report from ${name(user.id)}: ${p}${doc.issues ? ' (issue reported)' : ''}`, 'Site Report', doc.id, { tone: doc.issues ? 'warning' : 'info' });
      if (doc.materials.length && !doc.material_request) {
        const mr = insert('Material Request', { title: `Site needs for ${p}`, project: doc.project, required_by: doc.materials_by, items: doc.materials, site_report: doc.id, status: 'Pending Approval', owner: doc.owner }, SYSTEM);
        update('Site Report', doc.id, { material_request: mr.id }, SYSTEM);
      }
    }
    if (action === 'Return') notify(doc.owner, `Site report returned: ${reason}`, 'Site Report', doc.id, { tone: 'warning' });
  },
};

// ── Purchasing
hooks['Material Request'] = {
  after(doc, old) { if (doc.status === 'Pending Approval' && old?.status !== 'Pending Approval') notify(managersOf(doc.project), `Approval needed: ${doc.title}`, 'Material Request', doc.id); },
  moved(doc, action, user, reason) {
    if (action === 'Approve') { notify(doc.owner, `Approved: ${doc.title}`, 'Material Request', doc.id, { tone: 'success' }); notify(usersWith('Purchase Manager'), `Ready to purchase: ${doc.title}`, 'Material Request', doc.id); }
    if (action === 'Reject') notify(doc.owner, `Rejected: ${doc.title}. ${reason}`, 'Material Request', doc.id, { tone: 'warning' });
  },
};
hooks['Supplier Quotation'] = { before(doc, old) { if (raw('Supplier', doc.supplier).status === 'Blocked') bad('This vendor is blocked', 'supplier'); if (!old && !['Approved', 'Pending Approval'].includes(raw('Material Request', doc.material_request).status)) bad('Quotations can only be added to a request that is awaiting approval or approved', 'material_request'); } };
export function selectQuotation(id, user) {
  return tx(() => {
    const q = raw('Supplier Quotation', id); const mr = raw('Material Request', q.material_request);
    if (mr.status !== 'Approved') bad(`The material request is ${mr.status}. It must be approved before ordering.`);
    if (q.valid_till && q.valid_till < today()) bad('This quotation has expired. Ask the vendor for a new one.');
    const open = get("SELECT id FROM t_purchase_order WHERE material_request=? AND status<>'Cancelled'", mr.id);
    if (open) bad(`Purchase order ${open.id} already exists for this request`);
    for (const o of find('Supplier Quotation', 'material_request=?', mr.id)) update('Supplier Quotation', o.id, { status: o.id === id ? 'Selected' : 'Not Selected' }, SYSTEM);
    return insert('Purchase Order', { supplier: q.supplier, project: mr.project, material_request: mr.id, supplier_quotation: id, items: q.items, expected_delivery: addDays(today(), q.delivery_days || 7), owner: user.id }, SYSTEM);
  });
}
hooks['Purchase Order'] = {
  before(doc, old) { if (raw('Supplier', doc.supplier).status === 'Blocked' && doc.status !== 'Cancelled') bad('This vendor is blocked', 'supplier'); if (doc.status === 'Delivered' && old?.status !== 'Delivered') doc.delivered_on = today(); },
  moved(doc, action, user, reason) {
    const label = `${doc.id} from ${titleOf('Supplier', doc.supplier)}`; const mr = doc.material_request;
    if (action === 'Submit for approval') notify(usersWith('Management'), `Approval needed: ${label}`, 'Purchase Order', doc.id);
    if (action === 'Approve') notify(usersWith('Purchase Manager'), `Approved: ${label}`, 'Purchase Order', doc.id, { tone: 'success' });
    if (action === 'Return') notify(doc.owner, `Returned: ${label}. ${reason}`, 'Purchase Order', doc.id, { tone: 'warning' });
    if (action === 'Mark as ordered' && mr) update('Material Request', mr, { status: 'Ordered' }, SYSTEM);
    if (action === 'Confirm delivery') { if (mr) update('Material Request', mr, { status: 'Received' }, SYSTEM); notify([...managersOf(doc.project), mr && raw('Material Request', mr).owner], `Material received: ${label}`, 'Purchase Order', doc.id, { tone: 'success' }); }
    if (action === 'Cancel' && mr) update('Material Request', mr, { status: 'Approved' }, SYSTEM);
  },
};
hooks['Support Request'] = { after(doc, old) { if (!old) notify(usersWith('Sales Manager'), `Customer request: ${doc.subject}`, 'Support Request', doc.id); } };
hooks.User = {
  before(doc, old, user) { if (doc.roles.includes('Customer') && doc.roles.length > 1) bad("A customer login can't have staff roles", 'roles'); if (old && old.id === user.id && (!doc.enabled || !doc.roles.includes('Administrator')) && old.roles.includes('Administrator')) bad("You can't remove your own administrator access", 'roles'); },
  after(doc, old) { if (old && !doc.enabled) run('DELETE FROM _sessions WHERE user=?', doc.id); },
};

/** Reminders and escalations. Safe to run as often as you like: each alert fires once per day. */
export const ticks = []; // other modules add their own checks here
export function tick(at = new Date()) {
  const t = at.toISOString(); const d = today(at); const s = settings(); const before = (h) => new Date(at - h * 36e5).toISOString(); const key = (k) => `${k}:${d}`;
  tx(() => {
    for (const l of find('Lead', "status NOT IN ('Won','Lost') AND next_follow_up<?", t)) {
      notify(l.assigned_to, `Follow-up overdue: ${l.lead_name}`, 'Lead', l.id, { tone: 'warning', dedupe: key(`fu:${l.id}`) });
      if (!l.escalated && l.next_follow_up < before(s.escalate_after_hours)) { notify(usersWith('Sales Manager'), `Escalated: ${l.lead_name} has had no follow-up`, 'Lead', l.id, { tone: 'danger', dedupe: key(`esc:${l.id}`) }); update('Lead', l.id, { escalated: 1 }, SYSTEM); }
    }
    for (const l of find('Lead', "status='New' AND campaign<>'' AND last_contacted IS NULL AND created<?", before(s.unprocessed_after_hours))) notify([raw('Campaign', l.campaign)?.campaign_owner, l.assigned_to], `Campaign lead not contacted yet: ${l.lead_name}`, 'Lead', l.id, { tone: 'warning', dedupe: key(`un:${l.id}`) });
    for (const c of find('Campaign', "status='Active' AND end_date<=?", addDays(d, 2))) notify(c.campaign_owner, `${c.campaign_name} ${c.end_date < d ? 'is past its end date' : 'ends soon'}`, 'Campaign', c.id, { dedupe: key(`cmp:${c.id}`) });
    for (const x of find('Task', "status NOT IN ('Completed','Cancelled') AND due_date<=?", addDays(d, 1))) {
      const late = x.due_date < d;
      notify(late ? [x.assigned_to, raw('Project', x.project).manager] : [x.assigned_to], `${late ? 'Overdue' : 'Due soon'}: ${x.title}`, 'Task', x.id, { tone: late ? 'danger' : 'warning', dedupe: key(`task:${x.id}`) });
    }
    for (const m of find('Milestone', "status='Pending' AND due_date<?", d)) notify(managersOf(m.project), `Milestone delayed: ${m.title}`, 'Milestone', m.id, { tone: 'danger', dedupe: key(`ms:${m.id}`) });
    for (const l of find('Leave Application', "status='Pending' AND created<?", before(24))) { const boss = raw('Employee', raw('Employee', l.employee).reports_to)?.user; notify(boss ? [boss] : usersWith('HR Manager'), `Leave still waiting for approval: ${titleOf('Employee', l.employee)}`, 'Leave Application', l.id, { dedupe: key(`lv:${l.id}`) }); }
    for (const m of find('Material Request', "status='Pending Approval' AND modified<?", before(24))) notify(managersOf(m.project), `Still waiting for approval: ${m.title}`, 'Material Request', m.id, { tone: 'warning', dedupe: key(`mr:${m.id}`) });
    for (const p of find('Purchase Order', "status='Pending Approval' AND modified<?", before(24))) notify(usersWith('Management'), `Still waiting for approval: ${p.id}`, 'Purchase Order', p.id, { tone: 'warning', dedupe: key(`po:${p.id}`) });
    for (const p of find('Purchase Order', "status='Ordered' AND expected_delivery<=?", addDays(d, 1))) { const late = p.expected_delivery < d; notify(late ? [...usersWith('Purchase Manager'), ...managersOf(p.project)] : usersWith('Purchase Manager'), `${late ? 'Delivery delayed' : 'Delivery due'}: ${p.id} from ${titleOf('Supplier', p.supplier)}`, 'Purchase Order', p.id, { tone: late ? 'danger' : 'info', dedupe: key(`del:${p.id}`) }); }
    for (const p of find('Payment', "status IN ('Due','Partly Paid') AND due_date<?", d)) { update('Payment', p.id, { status: 'Overdue' }, SYSTEM); notify(usersWith('Sales Manager'), `Payment overdue: ${titleOf('Customer', p.customer)}`, 'Payment', p.id, { tone: 'danger', dedupe: `pay:${p.id}` }); }
    for (const f of ticks) f({ at, t, d, key, before });
  });
}
