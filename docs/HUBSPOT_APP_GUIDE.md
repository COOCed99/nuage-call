# Nuage Call as a HubSpot app

## Where Nuage Call shows up in HubSpot

| Surface | What reps get | Code |
|---|---|---|
| **HubSpot calling widget** (Calling Extensions SDK) | Click-to-call from any contact, company or deal; inbound calls ring inside HubSpot; HubSpot logs the call and shows its own notes/outcome screen | `client/src/pages/hubspot/calling-widget.tsx` → `/hubspot/calling` |
| **Contact record card** (UI extension) | Recent Nuage Call texts, calls and voicemails, plus a **Send text** button that opens an SMS thread in a modal | `hubspot-project/src/app/cards/ContactActivity.jsx`, `/hubspot/sms` |
| **Standalone Nuage Call web app** | Admin work: numbers, IVR builder, routing, teams, billing, the full SMS inbox, mobile PWA | unchanged |

Why not embed everything: HubSpot's own calling widget is how Aircall, Dialpad and RingCentral integrate. It gives click-to-call, automatic call logging and inbound calls without leaving the record. The current standalone softphone makes reps switch tabs and log calls by hand. Admin screens like the IVR builder don't fit in a sidebar card, so they stay in the web app.

## Sign-in

- **Sign in with HubSpot** is the primary login (`/api/auth/hubspot`). That one OAuth flow both installs the app and logs the user in:
  - The first user from a HubSpot account creates the Nuage Call organization and portal, and becomes its admin. The org is `pending` until a platform admin approves it, unless `HUBSPOT_AUTO_APPROVE_INSTALLS=true`.
  - Later users from that HubSpot account join as `salesperson` (active if the plan has a free seat) and are mapped to their HubSpot owner automatically.
- Google and Microsoft still work. **Password sign-in is off** unless `AUTH_PASSWORD_LOGIN_ENABLED=true`. Existing password users sign in with any OAuth provider that uses the same email, and their account is linked automatically.
- Pages embedded in HubSpot can't use cookies (they run in third-party iframes), so they use a popup sign-in and an 8-hour bearer token (`server/embed-auth.ts`).

## Setup

1. **Database:** run `migrations/0002_hubspot_public_app.sql`.
2. **HubSpot project:** in `hubspot-project/`, replace every `REPLACE_WITH_BASE_URL` (in `app-hsmeta.json` and `ContactActivity.jsx`) and the support email. Then:
   ```bash
   cd hubspot-project && hs project install-deps && hs project validate && hs project upload
   ```
3. **Env vars:** copy `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` and `HUBSPOT_APP_ID` from the app's Auth tab. Also set `BASE_URL` and `SESSION_SECRET`. The full list is in `.env.example`.
4. **Calling provider:** `npm run hubspot:register-calling` (requires `HUBSPOT_DEVELOPER_API_KEY`). Run it again with `-- --ready` when you're ready for production.
5. **Existing portals:** each one moves onto the public app the next time someone from that HubSpot account signs in with HubSpot. Until then they keep their old private-app credentials.

## Behaviour changes to know about

- **Cross-org logging is off.** Previously, calls and SMS were logged into *every* connected portal in *every* org where the phone number matched. That would put one customer's activity in another customer's CRM. To keep the old behaviour on a single-company deployment, set `HUBSPOT_CROSS_ORG_LOGGING=true`.
- **The portals API no longer returns access tokens, refresh tokens or client secrets** to the browser. Salespeople could previously read them.
- You can no longer paste a private-app token (`pat-…`) into the Edit Portal dialog. Connections now come only from OAuth.
- Calls answered in the HubSpot widget update HubSpot's engagement instead of creating a second call record.

## Not verified yet (needs a HubSpot developer test account)

- `hs project validate` has not been run against these project files. `hsproject.json` keys and the card config follow HubSpot's 2025.2 docs as best they could be confirmed.
- `supportsInboundCalling` and `usesCallingWindow` in the calling registration script aren't in the docs I could check. If HubSpot rejects them, turn on inbound calling in the app settings instead.
- Microphone and audio inside HubSpot's calling window, and the popup sign-in on Safari.
- Inbound-call deduplication matches the most recent inbound call from the same number within 5 minutes (the browser only sees the child-leg CallSid).
