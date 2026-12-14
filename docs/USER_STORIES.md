# User Stories & Acceptance Criteria

This document defines the functional requirements for the Multi-Portal HubSpot Telephony System.

## Epic 1: System Configuration & Administration
**As an Admin, I need to configure portals and users so that the system knows how to route data.**

### Story 1.1: Portal Management
**User Story**: As an Admin, I want to add and authenticate HubSpot portals (Globex, Acme) so the system can access their data.
**Acceptance Criteria**:
- UI to input Client ID, Client Secret.
- Button to initiate OAuth flow.
- Successful callback stores Encrypted Refresh Token.
- Status indicator shows "Connected".

### Story 1.2: User & Role Mapping
**User Story**: As an Admin, I want to map an internal User to their specific Owner IDs in both HubSpot portals.
**Acceptance Criteria**:
- UI to create an Internal User (Name, Email, Role).
- Interface to input `HubSpot Owner ID` for Portal A and Portal B for that user.
- Validation to ensure one internal user can be linked to both.

### Story 1.3: Number Provisioning & Assignment
**User Story**: As an Admin, I want to assign Twilio phone numbers to specific Users or Teams.
**Acceptance Criteria**:
- List of available Twilio numbers (synced from Twilio account).
- Form to assign Number X to User Y or Team Z.
- Ability to tag a number with a "Brand" (e.g., Globex).

---

## Epic 2: Inbound Telephony Routing
**As a Caller, I want to reach the right representative regardless of which brand I am calling.**

### Story 2.1: Intelligent Contact Recognition
**User Story**: When a customer calls, the system should identify which Portal they belong to.
**Acceptance Criteria**:
- System queries Portal A API for the caller's number.
- System queries Portal B API for the caller's number.
- If found in A, the call context is set to Brand A.
- If found in B, the call context is set to Brand B.

### Story 2.2: Dynamic Call Routing
**User Story**: Once identified, the call should route to the Contact's assigned owner.
**Acceptance Criteria**:
- If Contact is owned by Rep A (in HubSpot), call is forwarded to Rep A's device/SIP.
- If Contact is unowned, call routes to the "Team Number" or "Routing Rule" for that Brand.
- Fallback: If Rep doesn't answer, route to Brand-specific Voicemail.

---

## Epic 3: Messaging (SMS)
**As a Rep, I want to text clients from my business number and have it logged automatically.**

### Story 3.1: Inbound SMS Handling
**User Story**: When a customer texts a business number, it should appear in their HubSpot timeline.
**Acceptance Criteria**:
- Incoming SMS triggers lookup (similar to Voice).
- Message body is logged as a "Note" or "SMS Engagement" in the correct HubSpot Contact record.
- If Contact doesn't exist, create a new Lead in the default Portal for that Number's brand.

### Story 3.2: Outbound SMS (API Triggered)
**User Story**: As a Rep, I want to trigger SMS from within HubSpot (Workflow or UI) that sends via Twilio.
**Acceptance Criteria**:
- Middleware endpoint `/sms/send` accepts payload from HubSpot.
- Validates the sender has permission to use the `from_number`.
- Sends message via Twilio.
- Logs delivery status back to HubSpot.

---

## Epic 4: Data Logging & Integrity
**As a Sales Manager, I need accurate logs of all interactions for reporting.**

### Story 4.1: Unified Call Logging
**User Story**: All calls (inbound/outbound) must be logged to the database and CRM.
**Acceptance Criteria**:
- Call Start, End, Duration, Status (Completed, No Answer, Busy) are recorded in Supabase `call_events`.
- A matching Engagement object is created in HubSpot on the Contact's timeline.
- Recording URL is attached to the log if applicable.

### Story 4.2: Cross-Portal Isolation
**User Story**: Data from Brand A must never appear in Brand B's logs.
**Acceptance Criteria**:
- The system strictly respects the `portal_id` determined at the start of the flow.
- Logging functions require a valid `portal_id` context to execute.

### Story 4.3: Retry Mechanism
**User Story**: If HubSpot API is down, the log should not be lost.
**Acceptance Criteria**:
- Failed HubSpot API calls are stored in `failed_events`.
- A background job retries these events with exponential backoff.

---

## Epic 5: Cost Management & Billing
**As an Administrator, I want to strictly separate "Fixed Licensing" from "Variable Usage" so the client pays for their exact Twilio consumption.**

### Story 5.1: Usage Dashboard
**User Story**: As an Admin, I want to see a dashboard of current month usage costs (Voice & SMS) separate from the license fee.
**Acceptance Criteria**:
- "Settings > Billing" page displays "Current Month Usage Bill".
- Shows breakdown: Total Voice Cost + Total SMS Cost = Total Variable Usage.
- clearly distinguishes this from the recurring "Platform License Fee".

### Story 5.2: Rate Configuration
**User Story**: As an Admin, I want to define the "Billable Rate" for usage.
**Acceptance Criteria**:
- Settings form to input "Voice Rate" and "SMS Rate" (can be set to equal Twilio cost for direct pass-through).
- Ability to set the "Monthly License Fee" amount for display purposes.

### Story 5.3: Reconciliation Report
**User Story**: As an Admin, I want to generate a billing report that sums up all API usage for the invoice.
**Acceptance Criteria**:
- Exportable CSV report.
- Rows: Date, Event Type, Usage Amount, Billable Cost.
- Summary Footer: Total Usage Cost + License Fee = Grand Total.
