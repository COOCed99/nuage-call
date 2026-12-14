# Nuage Call – Multi-Organization User Access + Role-Based Menu + Org Switcher System
## Full Technical Requirements (Replit Implementation Specification)

## 1. System Overview

Nuage Call is a multi-tenant cloud calling + SMS platform that integrates with CRM systems.
- Users may belong to one or more organizations.
- Platform Admins can view and administer across all organizations.
- Agents may switch between organizations but always use the same phone number for outbound communication.
- CRM sync, routing, contact visibility, and logs are all determined by the active organization the user switches into.

This document defines:
- Role-based menu structure
- Organization switcher behavior
- Multi-organization access rules
- CRM routing logic
- UI/UX requirements
- Backend state requirements
- Security requirements
- Data models needed
- Integration notes

## 2. User Roles

There are three system roles:

### 2.1 Platform Admin
- Has full access to all organizations
- Can impersonate/switch into any organization
- Can access "All Organizations" view
- Can manage all users, org settings, provisioning, and platform settings

### 2.2 Organization Admin
- Administers their own organization
- Manages users, routing, IVR, teams, integrations
- Cannot see or interact with other organizations

### 2.3 Agent
- Uses the softphone, SMS, and CRM functionality
- May belong to one or multiple organizations
- Always uses one outbound phone number regardless of organization
- CRM sync, contacts, and activity logs all depend on active organization

## 3. Organization Switching Requirements

### 3.1 Purpose
Allows users (especially agents) to operate in separate organizations without mixing CRM data, routing behavior, or contact visibility.

### 3.2 Switcher Location
- Bottom-left corner of the UI
- Replaces the existing "Default Organization" concept
- Shows current organization name + logo (if any)
- Dropdown reveals list of organizations the user belongs to
- Platform Admin sees All Organizations option

### 3.3 Visibility Logic
- If user belongs to one org → hide switcher
- If user belongs to multiple orgs → show switcher
- Platform Admin → always show switcher + "All Organizations"

### 3.4 Behavior When Switching
Switching organizations must:
- Update active organization state
- Reload CRM mapping for that org
- Reload CRM contacts for that org
- Reload routing rules
- Reload IVR flow
- Reload call logs / SMS logs
- Reload team assignments
- Reload UI visibility based on org role
- NOT change the outbound phone number
- NOT reload the entire app — only reload scoped data
- Switching is instant and acts like Slack's workspace switch.

## 4. Phone Number Logic (Multi-Org Agent Behavior)

### 4.1 Outbound Number (Single Number Model)
- Each user has one assigned phone number
- This number is used regardless of which organization they switch into
- Caller ID does not change
- SMS "from" number does not change

### 4.2 CRM Sync Routing
Based on the active organization, not the phone number.

**Example:**
Cedrick has access to both:
- Acme
- Globex

He uses +1 555-444-8888 for both.

When active org = Acme:
- Calls/SMS sync to Acme CRM
- Contacts visible = Acme
- Logs stored under Acme

When active org = Globex:
- CRM sync to Globex
- Contacts visible = Globex
- Logs stored under Globex

## 5. Data Isolation Rules

To prevent data leakage:

### 5.1 Contacts
Agents see only:
- Contacts of the currently active org
- Filtered by CRM owner/team rules if applicable

### 5.2 Call Logs / SMS Logs
- Only logs belonging to the active organization
- "All Organizations" logs only for Platform Admin

### 5.3 CRM Data
- API tokens are org-specific
- CRM owner mapping is org-specific
- CRM write operations are org-routed
- No data mixing across CRMs

### 5.4 Teams
Teams must be scoped by organization.

## 6. Left Menu Requirements (Role + Org Context Aware)

The menu changes based on:
- User role
- Active organization
- Permission level

Below are the final approved menus.

### 6.1 AGENT MENU
```
GENERAL
  Dashboard
  Softphone
  Contacts (org-scoped)
  Call History
  SMS
  Voicemail
  Teams

SWITCHER
  Organization Switcher
```

Agents DO NOT see:
- Routing Rules
- IVR Builder
- Billing
- Numbers
- Other admin-level features

### 6.2 ORGANIZATION ADMIN MENU

Visible ONLY when active org is the org they administer.

```
GENERAL
  Dashboard
  Softphone

ORGANIZATION ADMIN
  Users
  Teams
  Routing Rules
  IVR Builder
  Integrations
  Billing
  Logs
  Settings
```

Admins never see "All Organizations."

### 6.3 PLATFORM ADMIN MENU
```
GENERAL
  Dashboard
  Softphone

PLATFORM ADMIN
  All Organizations
  All Users
  Provisioning
  Billing
  Event Logs
  System Health
  API Keys
  Webhooks

SWITCHER
  Organization Switcher (includes "All Organizations")
```

Platform Admin can switch to any specific org but also has a special "All Organizations" mode.

## 7. UI Requirements

### 7.1 Org Switcher UI
Dropdown with list of organizations

Entry format:
```
● Acme       (Active)
○ Globex
○ ACME Labs
---
○ All Organizations (platform admin only)
```

### 7.2 Header Branding
Top of dashboard should show:
- Organization name
- Organization icon/logo if available
- This visually reinforces the active org

### 7.3 No Default Organization
Delete this concept entirely — replaced by:
- Active Org
- All Organizations (platform admin)

## 8. Backend Requirements (Replit/Node)

### 8.1 Database Fields

**Users Table:**
```
user_id
email
name
role (platform_admin | org_admin | agent)
primary_number
active_org_id
org_ids[]  (array of orgs user belongs to)
```

**CRM Mappings Table:**
```
user_id
org_id
crm_owner_id
crm_token_status
crm_last_sync
```

**Organizations Table:**
```
org_id
org_name
logo_url
twilio_credentials
crm_settings
routing_rules
```

## 9. API Requirements

### 9.1 Switch Organization Endpoint
```
POST /api/switch-org
{
  "user_id": 123,
  "org_id": "acme"
}

Response:
200 OK
{
  "active_org_id": "acme",
  "permissions": [...],
  "crm_mapping": {...},
  "routing_rules": {...}
}
```

### 9.2 Enforcement
Every API route must validate:
- active_org_id
- user role
- membership in org_ids[]

## 10. CRM Sync Requirements

### 10.1 Outgoing Calls/SMS
Use same phone number → resolve org using:
- user.active_org_id
- crm_mapping[user][org]

### 10.2 Incoming Calls
Inbound routing is based on the phone number's assigned org(s):
- If a number is shared across multiple orgs → use user.active_org_id
- Otherwise follow inbound routing rules

### 10.3 CRM Writes
Always use:
- CRM token tied to active org
- CRM owner mapping tied to active org
- CRM rules tied to active org

## 11. Security Requirements
- Users cannot access organizations not in org_ids[]
- Agents cannot view admin menus
- Admins cannot view platform admin menus
- Platform admin can override but must have a system guardrail
- Org switching must purge cached CRM data
- CRM writes must validate org token availability
- Routing must always use active org context

## 12. Edge Cases & Special Rules

### 12.1 User belongs to 1 org
- Hide org switcher
- Always load that org's context

### 12.2 User belongs to 0 orgs
- Platform admin only scenario
- Only "All Organizations" available

### 12.3 Platform admin acting inside org
- Has full admin rights
- Must be visually indicated (e.g., "Platform Admin acting in Acme")

## 13. Deliverables for Replit Implementation

**Frontend:**
- Org Switcher (React or vanilla JS)
- Dynamic left menu
- Org-aware CRM panels
- Context-aware softphone
- Scoped logs UI

**Backend:**
- Updated DB schema
- /switch-org endpoint
- Role/permission middleware
- Org-scoped CRM services
- Org-scoped routing logic
- Event logging per org

**QA Must Validate:**
- No cross-org data leakage
- CRM sync respects org context
- Agent sees only scoped data
- Platform admin sees everything
- Switching org updates UI instantly
