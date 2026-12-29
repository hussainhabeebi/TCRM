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

## Deploy to Cloudflare

Needs Node.js 22.19 or later on your computer. Static pages run on Workers, and the app and its data (uploads included) run in one Durable Object with its own SQLite database. Settings are in `wrangler.jsonc`.

```bash
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD
```

Sign in at `https://talenmark-one.<your-subdomain>.workers.dev/login`, then remove both admin secrets with `npx wrangler secret delete`. Add the connection values below the same way, with `npx wrangler secret put NAME`. Later updates only need `npm run deploy`; data is kept.

**Automatic updates:** `.github/workflows/deploy.yml` tests and publishes every push to `main`. In GitHub, under Settings > Secrets and variables > Actions, add `CLOUDFLARE_API_TOKEN` (made with Cloudflare's "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`. The Worker must already exist under the `name` in `wrangler.jsonc`, so do the first deployment by hand. Don't also connect the repository under the Worker's Build settings, or each update is published twice.

For a demo instead, use the secret `DEMO_PASSWORD` (at least 10 characters) in place of the admin secrets, and deploy with `npm run deploy -- --var DEMO_DATA:1`. Demo data loads only into an empty database, so use a different `name` in `wrangler.jsonc` for the demo.

`npm run cf:dev` runs the Cloudflare version locally.

Never rename or delete the `Talenmark` class or its migration in `wrangler.jsonc`, and don't delete the Worker: the data goes with it.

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

The home screen is an assistant: staff ask questions or say what to add or change, in plain words. It prepares the record, checks it against their access and the field rules, and saves only when they confirm. On any other page, **Ask AI** (Ctrl J) opens the same assistant beside the record they are viewing, and that record's details are sent with the question. A briefing is written when the home screen opens and kept for up to 30 minutes.

AI advises and people decide: it never approves, rejects or sends a draft by itself. The enquiry agent replies on its own, but always hands over for price negotiation, complaints, payments or when someone asks for a person. Users only get answers from records they can open. Applicants' names and contact fields are not sent to the AI.

## Connections

Set these in `.env` and restart (on Cloudflare, as secrets). Setup > Settings shows what is connected and what is missing.

- **AI:** `ANTHROPIC_API_KEY`. The model is Claude Haiku 5.5 unless `AI_MODEL` names another. Without a key, AI screens use built-in rules and say so.
- **ERPNext:** `ERPNEXT_URL`, `ERPNEXT_API_KEY`, `ERPNEXT_API_SECRET`. Customers, suppliers and items sync both ways; the other mapped records are sent to ERPNext. Try it on a test site first, since custom mandatory fields can cause rejections (see the sync log).
- **WhatsApp and Meta lead forms:** the `WHATSAPP_*` and `META_*` values. Webhook: `https://<your-domain>/api/webhooks/meta`.

## Limits

- On your own server, data is in one SQLite file under `DATA_DIR`, using Node's built-in SQLite, which is still marked experimental. Run one server process, and back up the whole folder including `files/`.
- On your own server, serve it over HTTPS behind a reverse proxy and set `TRUST_PROXY`.
- HR does not include payroll, and payments are recorded here, not collected online.
- The customer app is a web app, not an App Store or Play Store listing.

## Code

`server/meta.js` defines every record type, field and permission; the database, API, lists and forms follow from it. Rules between departments are in `server/automation.js`, AI in `server/ai.js`, ERPNext in `server/erpnext.js`, storage in `server/store.js` (`cloudflare/store.js` on Cloudflare), and the interface in `web/src`.
