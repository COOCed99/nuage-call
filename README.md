# Nuage Call

Calling and texting for HubSpot. Twilio voice and SMS, multiple HubSpot portals on one deployment, an AI IVR builder, and a mobile PWA. Every call and text is logged to the HubSpot portal where the contact lives.

Open source under Apache 2.0. Built and maintained by [Nuage Concepts](https://nuageconcepts.com).

## Need it running in your org?

Nuage Concepts is a technical change firm. We build what we propose, then make it stick.

**Who we work with**

* Sales and service teams on HubSpot, Salesforce or Dynamics 365 paying per seat for calling they could own
* Nonprofits that keep donor data onshore and need calling, texting and CRM logging under their control
* Mid market companies replacing a licensed contact center. Last one: a $150,000 first year quote, replaced with a custom build for $60,000. The client owns the app, the data and the hosting.

**What we do**

* Deploy Nuage Call on your infrastructure, your Twilio account, your CRM
* Custom routing, IVR, queues and CRM logging rules
* New CRM connectors: Salesforce, Dynamics 365, Zoho
* Change management, training and adoption
* Ongoing support retainer

**First four hours are free.** Send us what is broken. You choose strategy or execution.

Dr. Cedrick Holmes, Principal Advisor, Technical Change
Book a call: https://calendar.app.google/hA5qV6CbuzCMkzuF9
Email: c.holmes@nuageconcepts.com
Phone: 909.714.0581
Web: https://nuageconcepts.com
LinkedIn: https://linkedin.com/in/drcedrickholmes

## What it does

| Area | Features |
|---|---|
| Voice | Browser softphone (Twilio Voice SDK), inbound routing by number, call queues, forwarding, voicemail boxes, recordings |
| SMS | Shared inbox, conversations, bulk SMS, inbound SMS alerts, A2P 10DLC texting registration |
| HubSpot | Calling widget inside HubSpot, contact record card, OAuth install, call and SMS logging, disposition sync |
| Multi tenant | Organizations, multiple HubSpot portals per org, number assignment by brand, teams, roles, platform admin, impersonation |
| IVR | Visual IVR builder (React Flow), natural language flow generation, Twilio Studio export |
| Mobile | Installable PWA: dialer, contacts, recent calls, messages, push notifications |
| Billing | Per org billing config, usage logs, Twilio subaccount per org |

## Status

Working code pulled from production use. Audited and fixed December 2026: every page loaded as a platform admin against a fresh database, every GET endpoint called, every client API call matched against the server.

| Area | Status |
|---|---|
| All 33 app pages | Load without crashing |
| Sign in, sessions, org memberships, invites, org approval, password reset | Work |
| Admin pages, portal settings, queue and voicemail settings | Work |
| Automated tests (`npx vitest run`) | 55 of 55 pass |
| Production build (`npm run build`) | Passes |
| Twilio voice and SMS, HubSpot sync, IVR call flows | Code reviewed and fixed. Not exercised end to end: needs live Twilio and HubSpot credentials |

### Fixed in the December 2026 audit

1. Failed HubSpot call and text logs are now saved for retry. Before, the retry record failed to save and the log was lost.
2. Voicemail email alerts now send. The email function they called did not exist.
3. Approving a join request no longer crashes.
4. Salespeople now see their team's HubSpot contacts, not only their own.
5. Connecting a HubSpot portal through the private app flow no longer returns "portal not found".
6. The IVR menu error fallback now plays "returning to main menu" instead of failing the call.
7. Admin Invites page lists pending requests.
8. Admin Orgs page lists pending organizations.
9. Forgot password posts to the right endpoint.
10. Settings, "Make primary" portal works.
11. Queue and Voicemail settings shows the users who can answer the queue.
12. Password reset and email verification tokens are no longer returned in API responses in development mode.

### Known gaps

* `npm run check` reports 103 TypeScript errors. They are typing gaps in `server/routes.ts` and `server/storage.ts`, mostly Drizzle insert types. None break the build or a feature found in the audit.

Pull requests welcome.

## Stack

React 18, TypeScript, Vite, Tailwind, shadcn/ui on the client. Express, Drizzle ORM, PostgreSQL, Passport on the server. Twilio for voice and SMS. HubSpot public app via `hubspot-project/`.

## Run it

Requires Node.js 20 and PostgreSQL.

```sh
npm ci
cp .env.example .env    # fill in values; the app reads env vars, it does not load .env on its own
npm run db:push         # new, empty database only
npm run dev             # http://localhost:5000
```

Minimum to start: `DATABASE_URL`, `HMAC_SECRET`. Production also needs `SESSION_SECRET` and `BASE_URL`.

**Set `BASE_URL` on every deployment.** Twilio webhooks and SMS status callbacks are built from it. Without it they fall back to `http://localhost:5000`.

### Twilio

1. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`.
2. Create a TwiML app for your deployment: `BASE_URL=https://your-host npx tsx create-twiml-app.ts`
3. Put the returned SID in `TWIML_APP_SID`.

### HubSpot

See [docs/HUBSPOT_APP_GUIDE.md](docs/HUBSPOT_APP_GUIDE.md). Replace every `REPLACE_WITH_BASE_URL` in `hubspot-project/` before uploading the project.

## Docs

* [HubSpot app guide](docs/HUBSPOT_APP_GUIDE.md)
* [Mobile app guide](docs/MOBILE_APP_GUIDE.md)
* [Multi org requirements](docs/MULTI_ORG_REQUIREMENTS.md)
* [User stories](docs/USER_STORIES.md)
* [QA testing guide](docs/QA_TESTING_GUIDE.md)
* [Contact center plan](docs/contact-center-plan.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: see [SECURITY.md](SECURITY.md).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

Provided as is, without warranty. "Nuage Call" and "Nuage Concepts" are names of Nuage Concepts LLC. The license covers the code, not the names.
