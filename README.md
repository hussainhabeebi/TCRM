# Talenmark One

One workspace for Talenmark Developers: sales CRM, marketing, HR, projects, purchasing, a management dashboard, the public website and a customer app, with AI assistance in each department. The interface follows ERPNext's current look and it can sync with an ERPNext site.

## Run it

Needs Node.js 22.13 or later.

```bash
npm install
npm run build
npm run seed     # optional: fictional demo data, for an empty database only
npm start        # http://localhost:3000
```

For real use, skip the seed. Copy `.env.example` to `.env`, set `ADMIN_EMAIL` and `ADMIN_PASSWORD`, and start. The first administrator is created once.

While developing, run `npm run dev` (server) and `npm run dev:web` (interface with live reload). `npm test` runs the automated tests.

| Address | For |
| --- | --- |
| `/` | Public website, enquiry form, job applications, AI chat |
| `/app` | Staff |
| `/portal` | Customers and investors (can be added to a phone's home screen) |

Demo accounts all use the password `talenmark-demo`: `admin`, `management`, `sales.manager`, `arjun`, `meera`, `marketing`, `hr`, `projects`, `site`, `purchase` and `customer`, each `@demo.example`. Never seed a public server.

## Modules

| Module | Covers | AI |
| --- | --- | --- |
| Sales CRM | Leads, follow-ups, customers, quotations, units, bookings, payments, targets, assignment rules | Score a lead, draft a follow-up |
| Marketing | Campaigns, content calendar, cost per lead | Analyse performance, write copy |
| HR | Employees, attendance, leave, hiring, onboarding | Check team coverage, write job descriptions, compare an applicant with the job |
| Projects | Projects, milestones, tasks, site reports, updates | Assess delay risk, summarise site reports |
| Purchasing | Material requests, vendors, vendor quotations, purchase orders, delivery | Compare quotations, review vendor history |
| AI & Enquiries | Website and WhatsApp conversations, knowledge, test cases, playground | Answers enquiries, collects details, hands over to a person |
| Management | Figures and approvals across departments | Daily briefing, Ask AI |

AI advises and people decide: it never approves, rejects or sends a draft by itself. The enquiry agent replies on its own, but always hands over for price negotiation, complaints, payments or when someone asks for a person. Users only get answers from records they can open. Applicants' names and contact fields are not sent to the AI.

## Connections

Set these in `.env` and restart. Setup > Settings shows what is connected and what is missing.

- **AI:** `ANTHROPIC_API_KEY` and `AI_MODEL`. Without both, AI screens use built-in rules and say so.
- **ERPNext:** `ERPNEXT_URL`, `ERPNEXT_API_KEY`, `ERPNEXT_API_SECRET`. Customers, suppliers and items sync both ways; the other mapped records are sent to ERPNext. Try it on a test site first, since custom mandatory fields can cause rejections (see the sync log).
- **WhatsApp and Meta lead forms:** the `WHATSAPP_*` and `META_*` values. Webhook: `https://<your-domain>/api/webhooks/meta`.

## Limits

- Data is in one SQLite file under `DATA_DIR`, using Node's built-in SQLite, which is still marked experimental. Run one server process, and back up the whole folder including `files/`.
- Serve it over HTTPS behind a reverse proxy and set `TRUST_PROXY`.
- HR does not include payroll, and payments are recorded here, not collected online.
- The customer app is a web app, not an App Store or Play Store listing.

## Code

`server/meta.js` defines every record type, field and permission; the database, API, lists and forms follow from it. Rules between departments are in `server/automation.js`, AI in `server/ai.js`, ERPNext in `server/erpnext.js`, and the interface in `web/src`.
