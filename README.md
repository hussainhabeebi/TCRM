# Talenmark One

One workspace for Talenmark Developers: sales CRM, marketing, HR, projects, site and building work, purchasing, hospitality, a management dashboard, the public website and a customer app, with AI assistance in each department. The interface follows ERPNext's current look and it can sync with an ERPNext site.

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
| `/app/build` | One project on one screen: stages, live building map, today's plan, costs, cash |
| `/app/site` | Site mode for phones. Works without signal |
| `/portal` | Customers and investors (can be added to a phone's home screen) |
| `/v/…` | A vendor's or contractor's private page. Staff make the link on the vendor's record |

Demo accounts all use the password `talenmark-demo`: `admin`, `management`, `sales.manager`, `arjun`, `meera`, `marketing`, `hr`, `projects`, `site`, `purchase`, `resort`, `frontdesk` and `customer`, each `@demo.example`. Never seed a public server.

## Deploy to Cloudflare

Needs Node.js 22.19 or later on your computer. Static pages run on Workers, and the app and its data (uploads included) run in one Durable Object with its own SQLite database. Settings are in `wrangler.jsonc`.

```bash
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD
```

Sign in at `https://tcrm.<your-subdomain>.workers.dev/login`, then remove both admin secrets with `npx wrangler secret delete`. Add the connection values below the same way, with `npx wrangler secret put NAME`. Later updates only need `npm run deploy`; data is kept.

**Automatic updates:** `.github/workflows/deploy.yml` tests and publishes every push to `main`. In GitHub, under Settings > Secrets and variables > Actions, add `CLOUDFLARE_API_TOKEN` (made with Cloudflare's "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`. The Worker must already exist under the `name` in `wrangler.jsonc`, so do the first deployment by hand. Don't also connect the repository under the Worker's Build settings, or each update is published twice.

For a demo instead, use the secret `DEMO_PASSWORD` (at least 10 characters) in place of the admin secrets, and deploy with `npm run deploy -- --var DEMO_DATA:1`. Demo data loads only into an empty database, so use a different `name` in `wrangler.jsonc` for the demo.

`npm run cf:dev` runs the Cloudflare version locally.

Never rename or delete the `Talenmark` class or its migration in `wrangler.jsonc`, and don't delete the Worker: the data goes with it.

## Modules

| Module | Covers | AI |
| --- | --- | --- |
| Sales CRM | Leads, follow-ups, customers, quotations, units, bookings, payments, site visits, promises to customers, targets, assignment rules | Morning contact list, score a lead (using past results), match available units, find promises in chats, flag promises at risk, late payment risk and reminders |
| Marketing | Campaigns, content calendar, cost per lead | Analyse performance, write copy |
| HR | Employees, attendance, leave, hiring, onboarding | Check team coverage, write job descriptions, compare an applicant with the job |
| Projects | Projects, milestones, tasks, site reports, updates | Assess delay risk, summarise site reports, fill a report from a spoken or typed note, draft buyer updates in the buyers' languages |
| Site & Building | Site logs, BOQ, stock at each site, work orders, RA bills with retention, vendor payments, stage payment requests, buyer changes, defects, date changes | Morning plan for each project, "what if" answers, cost watch, 90-day cash, photo check, change prices, vendor scores |
| Purchasing | Material requests, vendors, vendor quotations, purchase orders, delivery | Compare quotations, review vendor history |
| Hospitality | Rooms, seasonal rates, stays, guest requests, venues, event proposals, reviews, investors and monthly statements | WhatsApp concierge for guests in house, event proposal from a message, cause of bad reviews |
| AI & Enquiries | Website and WhatsApp conversations, knowledge, test cases, playground | Answers enquiries, suggests real available homes, books site visits, takes stay and event requests, hands over to a person |
| Management | Figures and approvals across departments | Daily briefing, Ask AI |

The home screen is an assistant: staff ask questions or say what to add or change, in plain words. It prepares the record, checks it against their access and the field rules, and saves only when they confirm. Below it, sales staff see who to contact first, with a message ready to approve. On any other page, **Ask AI** (Ctrl J) opens the same assistant beside the record they are viewing, and that record's details are sent with the question. A briefing is written when the home screen opens and kept for up to 30 minutes.

AI advises and people decide: prices, payments, purchase orders, contractor bills, changes to a buyer's home, project dates, discounts, stays, proposals, updates to buyers and payouts always wait for a person, and drafts are sent only when someone approves them. The enquiry agent replies on its own and can confirm a site visit in a free time (switch this off in Settings). It always hands over for price negotiation, complaints, payments or when someone asks for a person. Users only get answers from records they can open. Applicants' names and contact fields are not sent to the AI.

## How building work connects

| What happens | What the app prepares |
| --- | --- |
| A stage is reported finished, with a photo | The project manager confirms it. A payment request for that tower's buyers and an update are drafted for approval |
| Material is reported low | Stock is checked and a purchase request is drafted with a suggested vendor. Vendors are asked for prices through their link |
| A vendor gives a late date, or a delivery is overdue | New task and stage dates are proposed, with the handover and buyers affected. Dates move only when a manager agrees |
| A contractor sends a bill | The engineer measures the work. Retention and tax are worked out, then a manager approves it |
| A buyer asks for a change | It is priced and approved, then the buyer accepts in the app. The site task, extra material and payment follow |
| A buyer reports a defect | It goes to the contractor for that trade with a deadline, and closes after photo proof and a check |

Site mode keeps every report on the phone until it reaches the server. Open it once with signal on each phone first. Reports stay with the person who wrote them. A check-in kept from an earlier day is refused, so HR corrects it. Recording a voice note needs signal; dictating with the phone keyboard may not.

Dates, costs and cash are worked out by rules from your own records. AI only chooses the order and writes the words, so the numbers are the same without it.

## Connections

Set these in `.env` and restart (on Cloudflare, as secrets). Setup > Settings shows what is connected and what is missing.

- **AI:** `ANTHROPIC_API_KEY`. The model is Claude Haiku 5.5 unless `AI_MODEL` names another. Without a key, AI screens use built-in rules and say so.
- **ERPNext:** `ERPNEXT_URL`, `ERPNEXT_API_KEY`, `ERPNEXT_API_SECRET`. Customers, suppliers and items sync both ways; the other mapped records are sent to ERPNext. Try it on a test site first, since custom mandatory fields can cause rejections (see the sync log).
- **WhatsApp and Meta lead forms:** the `WHATSAPP_*` and `META_*` values. Webhook: `https://<your-domain>/api/webhooks/meta`, subscribed to `messages` and `leadgen`. More than 24 hours after a customer's last message, WhatsApp only accepts approved templates: create them in WhatsApp Manager, then add each one under Setup > Message Template. Messages without one wait in Message Log as "Needs Template".
- **Voice notes:** `SPEECH_URL`, `SPEECH_MODEL` and, if the service needs one, `SPEECH_API_KEY`. Without them, staff can type or dictate with the phone keyboard. Recordings go to the service you choose, so check its terms and its quality in Malayalam.

Visit confirmations and reminders, stay confirmations and guest request replies are sent automatically once WhatsApp is connected. Turn this off in Settings. Vendors who are late with a price or repair get up to two reminders, then the manager is told. This has its own switch in Settings.

## Limits

- The cash forecast starts from the bank balance typed in Settings. It is not linked to a bank, so update it regularly.
- Anyone with a vendor's link can open that vendor's page, so treat it like a password. It lasts 90 days, and staff can replace it at any time.
- Attendance uses the phone's location, which can be wrong by tens of metres and can be faked. Treat a far-away check-in as a question to ask.

- On your own server, data is in one SQLite file under `DATA_DIR`, using Node's built-in SQLite, which is still marked experimental. Run one server process, and back up the whole folder including `files/`.
- On your own server, serve it over HTTPS behind a reverse proxy and set `TRUST_PROXY`.
- Stays are recorded here only. There is no link to Booking.com or other travel sites, so enter those bookings here to avoid selling a room twice. Reviews are also entered by hand.
- Room prices are before tax, and event proposals start with the usual quotation GST rate. Check the rate with your accountant.
- Investor statements use the stays and events recorded here, plus the other income and expenses you enter.
- HR does not include payroll, and payments are recorded here, not collected online.
- The customer app is a web app, not an App Store or Play Store listing.

## Code

`server/meta.js` defines every record type, field and permission; the database, API, lists and forms follow from it. Rules between departments are in `server/automation.js`, building rules in `server/construction.js`, vendor pages and reminders in `server/vendors.js`, the project plan in `server/pm.js`, project screens in `server/build.js`, property and sales rules in `server/property.js`, hospitality in `server/hospitality.js`, the morning list in `server/today.js`, AI in `server/ai.js`, ERPNext in `server/erpnext.js`, storage in `server/store.js` (`cloudflare/store.js` on Cloudflare), and the interface in `web/src`.
