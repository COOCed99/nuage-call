# Nuage Call Contact Center Platform
## Architecture Plan & Build Roadmap

---

## Vision

Build a reusable, telephony-agnostic contact center platform that can be resold and deployed against any phone system — Avaya IP Office, Twilio, Vonage, 3CX, Genesys, or others — without rebuilding the core product each time.

Pedro's Avaya IP Office engagement is Phase 1 and becomes the blueprint for every future deployment.

---

## Core Architecture: Telephony Abstraction Layer

The platform is split into two layers:

```
┌─────────────────────────────────────────────────────────────┐
│                   Nuage Call Contact Center Core                   │
│                                                             │
│   Screen Pop  │  Disposition  │  IVR Builder (AI-powered)  │
│   Dashboard   │  Call History │  HubSpot Sync / Logging    │
│   Contacts    │  Voicemails   │  Agent Stats               │
└─────────────────────────┬───────────────────────────────────┘
                          │
              Standard events and commands
              ─────────────────────────────
              Events:  call.inbound
                       call.outbound.initiated
                       call.answered
                       call.ended
                       call.recording
                       call.transcript

              Commands: makeCall(to, from)
                        hangup()
                        hold() / unhold()
                        transfer(target)
                          │
              ┌───────────┴───────────┐
              │   Telephony Adapter   │
              └────┬─────────────┬────┘
                   │             │
          ┌────────┴──┐   ┌──────┴──────┐   ┌─────────────┐
          │  Twilio   │   │    Avaya    │   │  Future...  │
          │  Adapter  │   │   Adapter  │   │ Vonage/3CX  │
          └───────────┘   └─────────────┘   └─────────────┘
```

The core platform never knows which telephony system is underneath. It consumes a standard event bus and issues standard commands. Each adapter translates between the provider's native protocol and the platform's interface.

---

## What Already Exists (Reuse As-Is)

All of the following is production-ready code from the current Nuage Call platform:

### HubSpot Layer (100% reusable)
| File | What it does |
|---|---|
| `server/hubspot-service.ts` | Full HubSpot API client: contact search by phone, get/create contact, call engagement logging, disposition logging, owner lookups, rate-limit handling, token retry |
| `server/hubspot-auth-service.ts` | OAuth flow, authorization URL, token exchange, refresh-token background refresh, expiry-buffer validation, portal credential persistence |
| `server/routing-service.ts` | HubSpot owner/portal resolution for inbound routing; maps phone number to HubSpot contact and owner |

### Screen Pop & Disposition UI (100% reusable)
| File | What it does |
|---|---|
| `client/src/components/IncomingCallBanner.tsx` | Incoming call banner: phone lookup, contact name/company display, HubSpot deep link |
| `client/src/components/CallDispositionModal.tsx` | Post-call disposition form: outcome, notes, logged back to HubSpot contact timeline |
| `client/src/pages/softphone.tsx` | Contact search across portals, call initiation UI, inbound call screen pop trigger |
| `client/src/pages/contacts.tsx` | HubSpot contact/list browser, click-to-call |
| `client/src/pages/call-history.tsx` | Call log with HubSpot contact deep links |

### IVR Builder & AI Flow Generation (100% reusable)
| File | What it does |
|---|---|
| `client/src/components/ivr/` | Full drag-and-drop IVR builder UI: node palette, canvas, properties panel |
| `server/twiml-generator.ts` | Runtime IVR engine: resolves published flows and executes nodes |
| `server/ivr-validator.ts` | IVR graph validation |
| `server/ivr-normalizer.ts` | IVR node normalization/defaults |
| `server/routes.ts` (IVR section) | IVR REST API, AI flow generation via OpenAI, live IVR webhook handlers |
| `shared/schema.ts` (IVR section) | IVR flows, versions, nodes, edges database schema |

### Dashboard & Stats (100% reusable)
- Call history, voicemails, agent activity, call volume stats — keep all of it

---

## What Gets Refactored: Twilio into a Twilio Adapter

The existing Twilio code is refactored (not deleted) into a clean adapter that implements the standard interface.

```typescript
// The standard adapter interface every provider implements
interface TelephonyAdapter {
  // Softphone
  initializeSoftphone(token: string): Promise<void>;
  getAccessToken(identity: string): Promise<string>;

  // Outbound
  makeCall(to: string, from: string, metadata?: CallMetadata): Promise<string>;

  // Call control
  hangup(callId: string): Promise<void>;
  hold(callId: string): Promise<void>;
  transfer(callId: string, target: string): Promise<void>;

  // Inbound webhook registration
  handleInboundWebhook(req: Request, res: Response): Promise<void>;

  // Event stream
  on(event: 'call.inbound', handler: (call: InboundCallEvent) => void): void;
  on(event: 'call.answered', handler: (call: CallAnsweredEvent) => void): void;
  on(event: 'call.ended', handler: (call: CallEndedEvent) => void): void;
  on(event: 'call.recording', handler: (call: CallRecordingEvent) => void): void;
}

// Standard event shapes
interface InboundCallEvent {
  callId: string;
  from: string;        // caller phone number
  to: string;          // DID that was dialed
  timestamp: Date;
}

interface CallEndedEvent {
  callId: string;
  duration: number;    // seconds
  recording?: string;  // URL if recorded
  transcript?: string;
}
```

---

## What Gets Built New: Avaya IP Office Adapter

### How Avaya IP Office Integrates

Avaya IP Office fires CTI events when calls arrive, are answered, or end. These hit a webhook endpoint in the platform. The platform translates them into standard events and the screen pop fires exactly as it does today.

```
Avaya IP Office
      │
      │  CTI event: "call arrived on extension 1234
      │  from +12065551234, UCID: abc-123"
      ▼
POST /webhooks/avaya/cti-event
      │
      │  Avaya Adapter translates to:
      │  { event: 'call.inbound', from: '+12065551234',
      │    to: '+12065550100', callId: 'abc-123' }
      ▼
Platform event bus
      │
      ├── HubSpot lookup by phone number
      ├── Screen pop fires in agent browser
      └── Call record created in DB
```

### Avaya Adapter Components

**1. CTI Event Receiver (new, server-side)**
- `POST /webhooks/avaya/cti-event` receives Avaya IP Office CTI events
- Parses Avaya event format (call arrived, answered, ended, transferred)
- Translates to standard platform events
- Avaya IP Office REST API is the preferred interface for modern installs

**2. Avaya Outbound Call Control (new, server-side)**
- Uses Avaya IP Office REST API to initiate outbound calls
- `makeCall(extension, externalNumber)` tells Avaya to dial out from an agent's extension
- Replaces the Twilio REST API call in the outbound flow

**3. Browser Softphone - Two Options (new, client-side)**

Option A: SIP/WebRTC softphone (agents take calls in the browser)
- Replace Twilio Device SDK with JsSIP or SIP.js
- Browser registers as a SIP endpoint directly to Avaya IP Office
- Agent answers, holds, transfers from the browser

Option B: No browser softphone (agents use Avaya Workplace desktop client)
- Strip the softphone from the web app entirely
- Web app handles: screen pop, disposition, call history, dashboard
- Avaya Workplace handles the actual call audio
- Screen pop triggered by CTI event, not by the softphone itself

Pedro's deployment will start with Option B with Option A as a future upgrade path.

---

## Database Schema Changes

The existing schema is largely portable. Changes needed:

| Table | Change |
|---|---|
| `portals` | Add `telephony_provider` field ('twilio' or 'avaya') |
| `call_logs` | Make Twilio SID nullable, add generic `provider_call_id` field |
| `number_assignments` | Add `avaya_extension` field for agent mapping |
| New: `telephony_configs` | Per-org Avaya IP Office connection settings |

---

## IVR Considerations

The IVR builder UI and AI flow generation are fully reusable regardless of provider.

| | Twilio | Avaya |
|---|---|---|
| IVR execution | `twiml-generator.ts` emits TwiML | Avaya handles IVR natively |
| AI flow generation | OpenAI generates node/edge graph | Same code, provider-agnostic |
| Recommended path for Pedro MVP | N/A | Let Avaya handle IVR; add Nuage Call IVR builder in later phase |

---

## Phased Build Plan

### Phase 1: Pedro's Avaya MVP
**Goal:** Agents get screen pop, disposition logging to HubSpot, call history, and dashboard when calls arrive via Avaya IP Office.

1. Define `TelephonyAdapter` interface
2. Build Avaya CTI event receiver (`/webhooks/avaya/cti-event`)
3. Wire CTI events into existing screen pop and HubSpot lookup flow
4. Build Avaya outbound call control via REST API
5. Strip Twilio-specific UI, softphone optional (Option B for Pedro)
6. HubSpot OAuth setup for Pedro's portal
7. Deploy and configure for Pedro's org

**Deliverable:** Working contact center for Pedro's client, zero Twilio dependency.

### Phase 2: Twilio Adapter Refactor
**Goal:** Wrap existing Twilio code into the standard adapter so existing clients are unaffected and the platform is cleanly dual-provider.

1. Extract `TwilioAdapter` class implementing `TelephonyAdapter`
2. Move Twilio Device SDK initialization into adapter
3. Route all Twilio webhooks through adapter event bus
4. Test existing deployments against new adapter layer

**Deliverable:** Twilio and Avaya running from same codebase.

### Phase 3: Resale Packaging
**Goal:** Easy onboarding for any new client on any provider.

1. Provider selection in onboarding flow
2. Adapter configuration UI
3. Per-org telephony config storage
4. Adapter documentation

### Phase 4: Transcription, Sentiment, Analytics
**Goal:** Close Pedro's Phase 2 roadmap items; add to resale platform.

1. Call transcription logged to HubSpot contact timeline
2. Sentiment analysis scored and seeded to HubSpot custom properties
3. Analytics dashboard: call volume, outcomes, agent performance

---

## Feature Matrix by Adapter

| Feature | Twilio Adapter | Avaya Adapter |
|---|---|---|
| Screen pop | Built | Via CTI events (new) |
| Disposition logging | Built | Same code |
| HubSpot sync | Built | Same code |
| Browser softphone | Twilio Device SDK (built) | JsSIP/SIP.js (Phase 1 optional) |
| IVR builder UI | Built | Built, reusable |
| AI IVR generation | Built | Same code |
| Call recording | Twilio | Avaya recording API (new) |
| Transcription | Phase 4 | Phase 4 |
| Sentiment analysis | Phase 4 | Phase 4 |
| SMS campaigns | Twilio only | Not applicable |

---

## Files Included in This Package

### Reuse Directly
```
server/hubspot-service.ts           HubSpot API client (contacts, calls, dispositions)
server/hubspot-auth-service.ts      OAuth, token refresh, portal credential storage
server/routing-service.ts           Inbound routing, HubSpot owner/portal resolution
server/twiml-generator.ts           IVR runtime engine
server/ivr-validator.ts             IVR graph validation
server/ivr-normalizer.ts            IVR node normalization
server/twilio-service.ts            Twilio service (wrap into TwilioAdapter)
shared/schema.ts                    Full database schema
client/src/components/IncomingCallBanner.tsx      Screen pop UI
client/src/components/CallDispositionModal.tsx    Disposition form
client/src/components/ivr/custom-node.tsx         IVR node renderer
client/src/components/ivr/node-palette.tsx        IVR node palette
client/src/components/ivr/properties-panel.tsx   IVR properties editor
client/src/pages/softphone.tsx      Contact search, screen pop trigger
client/src/pages/contacts.tsx       HubSpot contact browser
client/src/pages/call-history.tsx   Call log UI
client/src/pages/ivr-builder.tsx    IVR builder page
```

### Build New (Avaya Adapter)
```
server/adapters/telephony-adapter.ts       Interface definition
server/adapters/twilio-adapter.ts          Wraps existing Twilio code
server/adapters/avaya-adapter.ts           Avaya IP Office adapter
server/webhooks/avaya-cti-receiver.ts      CTI event endpoint
client/src/providers/TelephonyProvider.tsx Replaces Twilio Device SDK coupling
```

---

## Estimated Effort (at $200/hr)

| Phase | Hours | Cost |
|---|---|---|
| Phase 1: Pedro Avaya MVP | 40 - 60 hrs | $8,000 - $12,000 |
| Phase 2: Twilio adapter refactor | 15 - 20 hrs | $3,000 - $4,000 |
| Phase 3: Resale packaging | 20 - 30 hrs | $4,000 - $6,000 |
| Phase 4: Transcription + Sentiment | 25 - 35 hrs | $5,000 - $7,000 |
| **Total platform** | **100 - 145 hrs** | **$20,000 - $29,000** |

Pedro's engagement (Phase 1) is a standalone deliverable. Phases 2-4 are the investment to turn it into a resaleable platform product.

---

*Document prepared: August 2026*
*Nuage Call Project Partners*
