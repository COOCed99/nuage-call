# Nuage Call Comprehensive QA Testing Guide

---

## PART 1: DEVELOPER SETUP GUIDE

### What is Nuage Call?

Nuage Call is a **multi-tenant cloud calling and messaging platform** designed for businesses that need to manage phone communications across multiple CRM integrations. Think of it as a complete phone system that lives in the cloud and connects directly to your customer data.

#### Key Features:
- **Multi-Tenant Architecture** - Multiple organizations can use the same platform with complete data isolation
- **HubSpot Integration** - Connects to HubSpot CRM to sync contacts, log calls, and manage customer interactions
- **Voice Calling** - Make and receive phone calls through a web-based softphone or mobile app
- **SMS Messaging** - Send and receive text messages, including bulk SMS campaigns
- **IVR Builder** - Visual drag-and-drop tool to create automated phone menus (Press 1 for Sales, 2 for Support, etc.)
- **AI-Powered** - Uses AI to generate IVR call flows from natural language descriptions
- **Mobile PWA** - Progressive Web App for iOS/Android with dialer, contacts, call history, and messaging
- **Role-Based Access** - Three user leuvels: Platform Admin, Admin, and Salesperson

#### How It Works:
1. **Organizations** are the top-level tenant (e.g., "Globex", "Acme")
2. Each organization has **Portals** connected to their HubSpot CRM instance
3. **Phone Numbers** are assigned to portals for inbound/outbound calling
4. **Users** belong to organizations with specific roles
5. **Teams** group users for call routing and queuing
6. **IVR Flows** define automated call handling logic
7. **Routing Rules** determine where calls go based on conditions

---

### Technology Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | React 18, TypeScript, Vite, TailwindCSS v4, Radix UI, shadcn/ui |
| **Backend** | Node.js, Express, TypeScript |
| **Database** | PostgreSQL (Neon Serverless) with Drizzle ORM |
| **Authentication** | Passport.js (email/password + OAuth) |
| **Telephony** | Twilio (Voice API, SMS API, Phone Numbers) |
| **CRM** | HubSpot API |
| **AI** | OpenAI GPT-4o (via Replit AI Integrations) |
| **State Management** | TanStack Query (React Query) |
| **Routing** | Wouter |
| **Visual Flow Editor** | React Flow |

---

### Installation & Setup

#### Prerequisites
- Node.js 20+
- PostgreSQL database (Neon recommended)
- Twilio account with Voice/SMS capabilities
- HubSpot developer account (for OAuth app)
- OpenAI API access (optional, for AI features)

#### Step 1: Clone and Install Dependencies

```bash
# Clone the repository
git clone <repository-url>
cd nuage-call

# Install dependencies
npm install
```

#### Step 2: Environment Variables

Create or configure the following environment variables:

**Required - Database:**
```
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE
PGHOST=your-postgres-host
PGPORT=5432
PGUSER=your-username
PGPASSWORD=your-password
PGDATABASE=your-database-name
```

**Required - Twilio:**
```
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your-auth-token
TWILIO_API_KEY_SID=SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_API_KEY_SECRET=your-api-key-secret
```

**Required - Session Security:**
```
SESSION_SECRET=your-random-session-secret-at-least-32-characters
```

**Optional - HubSpot OAuth:**
```
HUBSPOT_ACME_ACCESS_TOKEN=your-hubspot-access-token
HUBSPOT_ACME_CLIENT_SECRET=your-hubspot-client-secret
```

**Optional - Google OAuth:**
```
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
```

**Optional - Microsoft OAuth:**
```
MICROSOFT_CLIENT_ID=your-microsoft-client-id
MICROSOFT_CLIENT_SECRET=your-microsoft-client-secret
```

**Optional - Email (SMTP):**
```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
SMTP_FROM_EMAIL=noreply@yourdomain.com
BASE_URL=https://your-app-url.com
```

**Optional - Object Storage:**
```
DEFAULT_OBJECT_STORAGE_BUCKET_ID=your-bucket-id
PUBLIC_OBJECT_SEARCH_PATHS=public
PRIVATE_OBJECT_DIR=.private
```

#### Step 3: Database Setup

```bash
# Push schema to database
npm run db:push

# If you encounter issues, use force mode
npm run db:push --force
```

#### Step 4: Start the Application

```bash
# Development mode
npm run dev

# The app will be available at http://localhost:5000
```

---

### Project Structure

```
nuage-call/
├── client/                    # Frontend React application
│   ├── src/
│   │   ├── components/        # Reusable UI components
│   │   │   ├── auth/          # Permission guards
│   │   │   ├── dialogs/       # Modal dialogs
│   │   │   ├── layout/        # Sidebar, mobile layout, org switcher
│   │   │   └── ui/            # shadcn/ui components
│   │   ├── hooks/             # Custom React hooks
│   │   ├── pages/             # Page components
│   │   │   └── mobile/        # Mobile PWA pages
│   │   ├── providers/         # Context providers (Auth)
│   │   └── lib/               # Utilities
│   └── index.html             # Entry HTML
├── server/                    # Backend Express application
│   ├── app.ts                 # Express app setup
│   ├── routes.ts              # Main API routes
│   ├── auth-routes.ts         # Authentication routes
│   ├── admin-routes.ts        # Admin API routes
│   ├── onboarding-routes.ts   # Onboarding flow routes
│   ├── passport-config.ts     # Passport.js configuration
│   ├── passport-middleware.ts # Auth middleware helpers
│   ├── auth-service.ts        # Authentication business logic
│   ├── email-service.ts       # Email sending service
│   ├── storage.ts             # Database operations (CRUD)
│   ├── db.ts                  # Database connection
│   ├── hubspot-service.ts     # HubSpot API integration
│   ├── hubspot-auth-service.ts# HubSpot OAuth handling
│   ├── twilio-service.ts      # Twilio API integration
│   ├── ivr-service.ts         # IVR flow processing
│   ├── ivr-ai-service.ts      # AI-powered IVR generation
│   └── rbac.ts                # Role-based access control
├── shared/                    # Shared code
│   └── schema.ts              # Drizzle database schema
├── drizzle.config.ts          # Drizzle ORM configuration
├── vite.config.ts             # Vite build configuration
├── tailwind.config.ts         # Tailwind CSS configuration
└── package.json               # Dependencies and scripts
```

---

### Key Files to Understand

| File | Purpose |
|------|---------|
| `shared/schema.ts` | Database table definitions (organizations, users, portals, etc.) |
| `server/storage.ts` | All database CRUD operations |
| `server/routes.ts` | Main API endpoints |
| `server/passport-config.ts` | Authentication strategies (local, Google, Microsoft) |
| `server/rbac.ts` | Role-based access control middleware |
| `client/src/App.tsx` | Frontend routing and layout |
| `client/src/providers/AuthProvider.tsx` | Authentication state management |
| `client/src/hooks/usePermission.ts` | Frontend permission checking |

---

### User Roles Explained

| Role | Description | Access Level |
|------|-------------|--------------|
| **Platform Admin** | System-wide administrator | Full access to ALL organizations, can create/manage orgs |
| **Admin** | Organization administrator | Full access within their organization only |
| **Salesperson** | Sales agent/representative | Read-only config access, can make calls/send SMS |

---

### API Endpoints Overview

**Authentication:**
- `POST /api/auth/login` - Email/password login
- `POST /api/auth/register` - New user registration
- `POST /api/auth/logout` - End session
- `GET /api/auth/user` - Get current user
- `GET /api/auth/google` - Google OAuth
- `GET /api/auth/microsoft` - Microsoft OAuth

**Organizations:**
- `GET /api/org/memberships` - User's organizations
- `GET /api/org/active` - Current active organization
- `POST /api/org/switch` - Switch active organization

**Portals:**
- `GET /api/portals` - List portals
- `POST /api/portals` - Create portal
- `PUT /api/portals/:id` - Update portal
- `DELETE /api/portals/:id` - Delete portal
- `GET /api/portals/:id/contacts` - Get HubSpot contacts

**Users, Teams, Numbers, Routing, IVR, SMS, Billing:**
- Similar RESTful patterns for each resource

---

### Running Tests

The QA testing section below provides comprehensive test cases. To run:

1. Start the application: `npm run dev`
2. Access the app at `http://localhost:5000`
3. Use the test accounts provided below
4. Follow the test cases in each section

---

### Troubleshooting

| Issue | Solution |
|-------|----------|
| Port 5000 in use | Kill existing process: `lsof -i :5000` then `kill -9 <PID>` |
| Database connection failed | Check DATABASE_URL and PostgreSQL is running |
| Twilio calls not working | Verify TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN |
| HubSpot contacts not loading | Check portal has valid access token |
| Session not persisting | Ensure SESSION_SECRET is set and consistent |
| OAuth not working | Verify client IDs/secrets and callback URLs |

---

### Need Help?

- Check the console logs for errors
- Review `server/` files for backend logic
- Review `client/src/` files for frontend logic
- Database schema is in `shared/schema.ts`

---

## PART 2: QA TESTING GUIDE

## Overview
This section provides complete end-to-end testing coverage for ALL features of the Nuage Call platform. Each test case includes detailed steps, expected results, and role-based access validation.

---

## Test Accounts

### Account 1: Platform Admin (Full Access)
| Field | Value |
|-------|-------|
| **Email** | platform.admin@example.com |
| **Password** | (Contact system administrator) |
| **Role** | Platform Admin |
| **Organization** | ALL Organizations |

### Account 2: Organization Admin (Admin Access)
| Field | Value |
|-------|-------|
| **Email** | admin.test@example.com |
| **Password** | (set when you create the account) |
| **Role** | Admin |
| **Organization** | Acme |

### Account 3: Sales Agent (Limited Access)
| Field | Value |
|-------|-------|
| **Email** | agent.test@example.com |
| **Password** | (set when you create the account) |
| **Role** | Salesperson |
| **Organization** | Acme |

---

## Role Permission Matrix

| Feature/Action | Platform Admin | Admin | Salesperson |
|----------------|----------------|-------|-------------|
| **Authentication** |
| Login with email/password | Yes | Yes | Yes |
| Login with Google OAuth | Yes | Yes | Yes |
| Login with Microsoft OAuth | Yes | Yes | Yes |
| Password reset | Yes | Yes | Yes |
| **Dashboard** |
| View dashboard | Yes | Yes | Yes |
| View all organization stats | Yes | No | No |
| View own organization stats | Yes | Yes | Yes |
| **Organizations** |
| View all organizations | Yes | No | No |
| Create organization | Yes | No | No |
| Edit organization | Yes | No | No |
| Delete organization | Yes | No | No |
| Switch between organizations | Yes | No | No |
| **Portals (HubSpot)** |
| View portals | Yes | Yes | Read-only |
| Create portal | Yes | Yes | No |
| Edit portal | Yes | Yes | No |
| Delete portal | Yes | Yes | No |
| Connect HubSpot | Yes | Yes | No |
| Refresh HubSpot token | Yes | Yes | No |
| **Users** |
| View users | Yes | Yes | Read-only |
| Invite user | Yes | Yes | No |
| Edit user role | Yes | Yes (except platform_admin) | No |
| Remove user | Yes | Yes | No |
| **Teams** |
| View teams | Yes | Yes | Read-only |
| Create team | Yes | Yes | No |
| Edit team | Yes | Yes | No |
| Delete team | Yes | Yes | No |
| Add team member | Yes | Yes | No |
| Remove team member | Yes | Yes | No |
| **Phone Numbers** |
| View numbers | Yes | Yes | Read-only |
| Add number | Yes | Yes | No |
| Edit number assignment | Yes | Yes | No |
| Delete number | Yes | Yes | No |
| **Routing Rules** |
| View routing rules | Yes | Yes | Read-only |
| Create routing rule | Yes | Yes | No |
| Edit routing rule | Yes | Yes | No |
| Delete routing rule | Yes | Yes | No |
| **IVR Builder** |
| View IVR flows | Yes | Yes | Read-only |
| Create IVR flow | Yes | Yes | No |
| Edit IVR flow | Yes | Yes | No |
| Delete IVR flow | Yes | Yes | No |
| Generate AI flow | Yes | Yes | No |
| Publish IVR flow | Yes | Yes | No |
| **Calls** |
| Make outbound calls | Yes | Yes | Yes |
| Receive inbound calls | Yes | Yes | Yes |
| View call history | Yes | Yes | Yes (own) |
| View all call history | Yes | Yes | No |
| Listen to recordings | Yes | Yes | Yes (own) |
| **SMS** |
| Send individual SMS | Yes | Yes | Yes |
| Receive SMS | Yes | Yes | Yes |
| View conversations | Yes | Yes | Yes (own) |
| **Bulk SMS** |
| Access Bulk SMS | Yes | Yes | No |
| Send to HubSpot lists | Yes | Yes | No |
| **Contacts** |
| View contacts | Yes | Yes | Yes |
| Search contacts | Yes | Yes | Yes |
| **Billing** |
| View billing | Yes | Yes | No |
| View usage stats | Yes | Yes | No |
| **Settings** |
| View settings | Yes | Yes | Yes |
| Edit profile | Yes | Yes | Yes |
| Set forwarding number | Yes | Yes | Yes |
| **Mobile PWA** |
| Access mobile app | Yes | Yes | Yes |
| Use dialer | Yes | Yes | Yes |
| View contacts | Yes | Yes | Yes |
| View recent calls | Yes | Yes | Yes |
| Send/receive messages | Yes | Yes | Yes |

---

## SECTION 1: AUTHENTICATION TESTING

### AUTH-001: Email/Password Login - Valid Credentials
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to application URL | Login page displays with Nuage Call branding |
| 2 | Enter valid email | Email field accepts input |
| 3 | Enter valid password | Password field shows masked characters |
| 4 | Click "Sign In" button | Loading indicator appears |
| 5 | Wait for response | Redirect to dashboard (or /mobile/dialer on mobile) |
| 6 | Verify dashboard loads | User name/email visible in header |

**Test Data:**
- Platform Admin: platform.admin@example.com
- Admin: admin.test@example.com / (set when you create the account)
- Agent: agent.test@example.com / (set when you create the account)

---

### AUTH-002: Email/Password Login - Invalid Credentials
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to login page | Login page displays |
| 2 | Enter valid email | Email accepted |
| 3 | Enter incorrect password | Password accepted |
| 4 | Click "Sign In" | Loading indicator appears |
| 5 | Wait for response | Error toast: "Invalid email or password" |
| 6 | Verify user stays on login | Login form remains visible |

---

### AUTH-003: Email/Password Login - Nonexistent User
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to login page | Login page displays |
| 2 | Enter nonexistent email (fake@test.com) | Email accepted |
| 3 | Enter any password | Password accepted |
| 4 | Click "Sign In" | Loading indicator appears |
| 5 | Wait for response | Error toast: "Invalid email or password" |

---

### AUTH-004: Password Reset Request
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to login page | Login page displays |
| 2 | Click "Forgot password?" link | Redirect to /reset-password/request |
| 3 | Enter valid email | Email accepted |
| 4 | Click submit | Success message displayed |
| 5 | Check email (if SMTP configured) | Password reset email received |

---

### AUTH-005: Google OAuth Login
**Test for:** All Roles (requires GOOGLE_CLIENT_ID configured)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to login page | Login page displays |
| 2 | Click "Google" button | Redirect to Google OAuth |
| 3 | Complete Google authentication | Redirect back to application |
| 4 | Verify login success | Dashboard displays |

---

### AUTH-006: Microsoft OAuth Login
**Test for:** All Roles (requires MICROSOFT_CLIENT_ID configured)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to login page | Login page displays |
| 2 | Click "Microsoft" button | Redirect to Microsoft OAuth |
| 3 | Complete Microsoft authentication | Redirect back to application |
| 4 | Verify login success | Dashboard displays |

---

### AUTH-007: Logout
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login with valid credentials | Dashboard displays |
| 2 | Click user menu/profile icon | Dropdown menu appears |
| 3 | Click "Logout" or "Sign Out" | Session cleared |
| 4 | Verify redirect | Login page displays |
| 5 | Try accessing protected route (/dashboard) | Redirect to login |

---

### AUTH-008: Session Persistence
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login with valid credentials | Dashboard displays |
| 2 | Close browser tab (not window) | Tab closes |
| 3 | Open new tab to application URL | Dashboard displays (session maintained) |
| 4 | Refresh page | User remains logged in |

---

### AUTH-009: Mobile Login Redirect
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to /mobile/dialer (logged out) | Redirect to login with redirect param |
| 2 | Verify URL contains redirect | URL: /login?redirect=/mobile/dialer |
| 3 | Login with valid credentials | Login succeeds |
| 4 | Verify redirect | Returns to /mobile/dialer (not / dashboard) |

---

### AUTH-010: New User Registration
**Test for:** New Users

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to login page | Login page displays |
| 2 | Click "Sign up" link | Redirect to /register |
| 3 | Enter first name, last name | Fields accepted |
| 4 | Enter valid email | Email accepted |
| 5 | Enter password (min 8 chars) | Password accepted |
| 6 | Click Register | Account created |
| 7 | Verify redirect | Redirect to onboarding page |

---

## SECTION 2: DASHBOARD TESTING

### DASH-001: Dashboard Load - Platform Admin
**Test for:** Platform Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Platform Admin | Dashboard loads |
| 2 | Verify stats cards visible | Total Portals, Connected Portals, Phone Numbers, Team Members |
| 3 | Verify organization switcher | Shows ALL organizations |
| 4 | Switch to "Globex" | Stats update for Globex |
| 5 | Switch to "Acme" | Stats update for Acme |
| 6 | Verify sidebar menu | All menu items visible including "Platform Admin" |

---

### DASH-002: Dashboard Load - Admin
**Test for:** Admin (admin.test@example.com)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Admin | Dashboard loads |
| 2 | Verify stats cards visible | Stats for Acme organization only |
| 3 | Verify organization switcher | Shows ONLY "Acme" |
| 4 | Verify sidebar menu | "Platform Admin" menu item NOT visible |
| 5 | Check for other organizations | No other orgs visible in switcher |

---

### DASH-003: Dashboard Load - Salesperson
**Test for:** Salesperson (agent.test@example.com)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Verify stats cards visible | Limited stats appropriate for agent |
| 3 | Verify organization switcher | Shows ONLY "Acme" |
| 4 | Verify sidebar menu | Limited menu options |
| 5 | Verify "Bulk SMS" | NOT visible or disabled |
| 6 | Verify "Billing" | NOT visible or disabled |

---

## SECTION 3: ORGANIZATION MANAGEMENT (Platform Admin Only)

### ORG-001: View All Organizations
**Test for:** Platform Admin ONLY

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Platform Admin | Dashboard loads |
| 2 | Click "Platform Admin" in sidebar | Platform Admin dashboard opens |
| 3 | View organizations list | All organizations displayed (Globex, Acme) |
| 4 | Verify org details | Name, slug, member count, portal count visible |

**Admin/Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Admin or Salesperson | Dashboard loads |
| 2 | Look for "Platform Admin" menu | NOT visible |
| 3 | Navigate directly to /platform-admin | 403 Forbidden or redirect |

---

### ORG-002: Switch Organizations
**Test for:** Platform Admin ONLY

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Platform Admin | Dashboard loads |
| 2 | Click organization name in header | Dropdown opens |
| 3 | Click "Globex" | Page reloads |
| 4 | Verify current org | Header shows "Globex" |
| 5 | Verify data change | Dashboard stats reflect Globex |
| 6 | Click org switcher again | Dropdown opens |
| 7 | Click "Acme" | Page reloads with Acme data |

**Admin/Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Admin | Dashboard loads |
| 2 | Click organization switcher | Only "Acme" visible |
| 3 | Verify no switch option | Cannot switch to other orgs |

---

### ORG-003: Create New Organization
**Test for:** Platform Admin ONLY

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Platform Admin > Organizations | Org list displays |
| 2 | Click "Create Organization" | Create form/dialog opens |
| 3 | Enter organization name | Field accepts input |
| 4 | Click Save/Create | Organization created |
| 5 | Verify new org in list | New organization appears |
| 6 | Check org switcher | New org available for selection |

---

## SECTION 4: PORTAL MANAGEMENT (HubSpot)

### PORT-001: View Portals List
**Test for:** Platform Admin, Admin (Read), Salesperson (Read)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login with test account | Dashboard loads |
| 2 | Click "Portals" in sidebar | Portals page opens |
| 3 | Verify portal list | Lists portals for current organization |
| 4 | Check portal details | Name, Portal ID, Connection Status visible |

**Role-specific results:**
- Platform Admin: Can see all portals across orgs (when switching)
- Admin: Can see portals for their org only
- Salesperson: Can see portals (read-only, no action buttons)

---

### PORT-002: Create New Portal
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Portals page | Portal list displays |
| 2 | Click "Add Portal" button | Create dialog opens |
| 3 | Enter portal name | Field accepts input |
| 4 | Enter HubSpot Portal ID | Field accepts input |
| 5 | Click Save | Portal created |
| 6 | Verify portal in list | New portal appears |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Navigate to Portals | Portal list displays |
| 3 | Look for "Add Portal" button | Button NOT visible or disabled |

---

### PORT-003: Edit Portal
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Portals page | Portal list displays |
| 2 | Click Edit on existing portal | Edit dialog opens |
| 3 | Modify portal name | Change accepted |
| 4 | Click Save | Changes saved |
| 5 | Verify changes | Updated name displays |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Navigate to Portals | Portal list displays |
| 3 | Look for Edit button | NOT visible or disabled |

---

### PORT-004: Delete Portal
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Portals page | Portal list displays |
| 2 | Click Delete on portal | Confirmation dialog appears |
| 3 | Confirm deletion | Portal deleted |
| 4 | Verify removal | Portal no longer in list |

---

### PORT-005: Connect HubSpot
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Portals page | Portal list displays |
| 2 | Click "Connect HubSpot" on unconnected portal | OAuth flow initiates |
| 3 | Complete HubSpot authorization | Redirect back to app |
| 4 | Verify connection status | Status shows "Connected" |

---

### PORT-006: View Portal Contacts
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Portals page | Portal list displays |
| 2 | Click on connected portal | Portal details/contacts load |
| 3 | Verify contacts display | HubSpot contacts listed |
| 4 | Search for contact | Search returns results |

---

## SECTION 5: USER MANAGEMENT

### USER-001: View Users List
**Test for:** Platform Admin, Admin (own org), Salesperson (read-only)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Users" in sidebar | Users page opens |
| 2 | Verify user list | Users for current organization displayed |
| 3 | Check user details | Name, Email, Role, Status visible |

---

### USER-002: Invite New User
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Users page | User list displays |
| 2 | Click "Invite User" button | Invite dialog opens |
| 3 | Enter email address | Email accepted |
| 4 | Select role (Admin or Salesperson) | Role selected |
| 5 | Click Send Invite | Invite sent |
| 6 | Verify invite appears | Pending invite in list |

**Admin-specific test:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Try to select "Platform Admin" role | Option NOT available |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Navigate to Users | User list displays |
| 3 | Look for "Invite User" button | NOT visible or disabled |

---

### USER-003: Edit User Role
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Users page | User list displays |
| 2 | Click Edit on existing user | Edit dialog opens |
| 3 | Change role | Role dropdown works |
| 4 | Click Save | Changes saved |
| 5 | Verify role change | New role displays |

---

### USER-004: Remove User
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Users page | User list displays |
| 2 | Click Remove on user | Confirmation dialog appears |
| 3 | Confirm removal | User removed |
| 4 | Verify removal | User no longer in list |

---

## SECTION 6: TEAM MANAGEMENT

### TEAM-001: View Teams List
**Test for:** Platform Admin, Admin, Salesperson (read-only)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Teams" in sidebar | Teams page opens |
| 2 | Verify team list | Teams for current organization displayed |
| 3 | Check team details | Name, Member count, Description visible |

---

### TEAM-002: Create New Team
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Teams page | Team list displays |
| 2 | Click "Create Team" button | Create dialog opens |
| 3 | Enter team name | Name accepted |
| 4 | Enter description (optional) | Description accepted |
| 5 | Click Save | Team created |
| 6 | Verify team in list | New team appears |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Navigate to Teams | Team list displays |
| 3 | Look for "Create Team" button | NOT visible or disabled |

---

### TEAM-003: Add Team Member
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Teams page | Team list displays |
| 2 | Click on team to view details | Team details open |
| 3 | Click "Add Member" | Member selection dialog opens |
| 4 | Select user(s) to add | Users selected |
| 5 | Click Add | Members added |
| 6 | Verify members | New members in team list |

---

### TEAM-004: Remove Team Member
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to team details | Team members visible |
| 2 | Click Remove on member | Confirmation appears |
| 3 | Confirm removal | Member removed |
| 4 | Verify removal | Member no longer in team |

---

### TEAM-005: Edit Team
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Teams page | Team list displays |
| 2 | Click Edit on team | Edit dialog opens |
| 3 | Modify team name | Change accepted |
| 4 | Click Save | Changes saved |
| 5 | Verify changes | Updated name displays |

---

### TEAM-006: Delete Team
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Teams page | Team list displays |
| 2 | Click Delete on team | Confirmation dialog appears |
| 3 | Confirm deletion | Team deleted |
| 4 | Verify removal | Team no longer in list |

---

## SECTION 7: PHONE NUMBER MANAGEMENT

### NUM-001: View Numbers List
**Test for:** Platform Admin, Admin, Salesperson (read-only)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Numbers" in sidebar | Numbers page opens |
| 2 | Verify number list | Phone numbers displayed |
| 3 | Check number details | Number, Portal assignment, Status visible |

---

### NUM-002: Add Phone Number
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Numbers page | Number list displays |
| 2 | Click "Add Number" button | Add dialog opens |
| 3 | Enter phone number (E.164 format) | Number accepted |
| 4 | Select portal assignment | Portal selected |
| 5 | Click Save | Number added |
| 6 | Verify number in list | New number appears |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Navigate to Numbers | Number list displays |
| 3 | Look for "Add Number" button | NOT visible or disabled |

---

### NUM-003: Edit Number Assignment
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Numbers page | Number list displays |
| 2 | Click Edit on number | Edit dialog opens |
| 3 | Change portal assignment | New portal selected |
| 4 | Click Save | Changes saved |
| 5 | Verify changes | Updated assignment displays |

---

### NUM-004: Delete Number
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Numbers page | Number list displays |
| 2 | Click Delete on number | Confirmation dialog appears |
| 3 | Confirm deletion | Number deleted |
| 4 | Verify removal | Number no longer in list |

---

## SECTION 8: ROUTING RULES

### ROUTE-001: View Routing Rules
**Test for:** Platform Admin, Admin, Salesperson (read-only)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Routing" in sidebar | Routing page opens |
| 2 | Verify routing rules list | Rules for current organization displayed |
| 3 | Check rule details | Priority, Conditions, Actions visible |

---

### ROUTE-002: Create Routing Rule
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Routing page | Rules list displays |
| 2 | Click "Add Rule" button | Create dialog opens |
| 3 | Enter rule name | Name accepted |
| 4 | Set priority | Priority set |
| 5 | Configure conditions | Conditions configured |
| 6 | Configure actions | Actions configured |
| 7 | Click Save | Rule created |
| 8 | Verify rule in list | New rule appears |

---

### ROUTE-003: Edit Routing Rule
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Routing page | Rules list displays |
| 2 | Click Edit on rule | Edit dialog opens |
| 3 | Modify rule settings | Changes accepted |
| 4 | Click Save | Changes saved |
| 5 | Verify changes | Updated rule displays |

---

### ROUTE-004: Delete Routing Rule
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Routing page | Rules list displays |
| 2 | Click Delete on rule | Confirmation appears |
| 3 | Confirm deletion | Rule deleted |
| 4 | Verify removal | Rule no longer in list |

---

## SECTION 9: IVR BUILDER

### IVR-001: View IVR Flows
**Test for:** Platform Admin, Admin, Salesperson (read-only)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "IVR Builder" in sidebar | IVR Builder page opens |
| 2 | Verify flow list | IVR flows displayed |
| 3 | Check flow details | Name, Status, Last updated visible |

---

### IVR-002: Create New IVR Flow
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to IVR Builder | Flow list displays |
| 2 | Click "Create Flow" button | Create dialog opens |
| 3 | Enter flow name | Name accepted |
| 4 | Select portal assignment | Portal selected |
| 5 | Click Create | Flow created |
| 6 | Verify flow opens | Visual editor displays |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Navigate to IVR Builder | Flow list displays |
| 3 | Look for "Create Flow" button | NOT visible or disabled |

---

### IVR-003: Add IVR Nodes Manually
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open IVR flow in editor | Visual editor displays |
| 2 | Click "Add Node" or drag from toolbar | Node type selection appears |
| 3 | Select "Menu" node | Menu node added to canvas |
| 4 | Configure menu options | Options configured |
| 5 | Add "Prompt" node | Prompt node added |
| 6 | Connect nodes with edges | Nodes connected |
| 7 | Click Save | Flow saved |

---

### IVR-004: Generate IVR with AI
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open IVR flow in editor | Visual editor displays |
| 2 | Click "Generate with AI" button | AI dialog opens |
| 3 | Enter description (e.g., "Create a menu for sales and support") | Text accepted |
| 4 | Click Generate | AI processing indicator shows |
| 5 | Wait for generation | Flow nodes appear on canvas |
| 6 | Review generated flow | Nodes match description |
| 7 | Click Save | Flow saved |

---

### IVR-005: Edit IVR Node
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open IVR flow in editor | Visual editor displays |
| 2 | Click on existing node | Node settings panel opens |
| 3 | Modify node settings | Changes accepted |
| 4 | Click Save Node | Node updated |
| 5 | Save flow | Changes persisted |

---

### IVR-006: Delete IVR Node
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open IVR flow in editor | Visual editor displays |
| 2 | Select node to delete | Node selected |
| 3 | Press Delete or click delete button | Node removed |
| 4 | Verify connected edges removed | Connections cleaned up |
| 5 | Save flow | Changes persisted |

---

### IVR-007: Publish IVR Flow
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open IVR flow in editor | Visual editor displays |
| 2 | Click "Publish" button | Confirmation appears |
| 3 | Confirm publish | Flow published |
| 4 | Verify status | Status shows "Published" |

---

### IVR-008: IVR Node Types
**Test for:** Platform Admin, Admin

Test each node type can be added and configured:

| Node Type | Test Steps |
|-----------|------------|
| Start | Verify flow has start node, cannot delete |
| Menu | Add menu, configure DTMF options (1-9), test voice prompt |
| Prompt | Add prompt, configure TTS text or audio file |
| Forward | Add forward, configure destination number |
| Voicemail | Add voicemail, configure greeting and recipient |
| Queue | Add queue, configure team assignment |
| Directory | Add directory, configure dial-by-name settings |
| Hangup | Add hangup node |
| Condition | Add condition, configure business hours or variable check |

---

## SECTION 10: CALLS AND SOFTPHONE

### CALL-001: Access Softphone
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Softphone" or "Dialer" in sidebar | Softphone/dialer opens |
| 2 | Verify dialer displays | Number pad visible |
| 3 | Check call status | Ready to dial |

---

### CALL-002: Make Outbound Call
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open Softphone | Dialer displays |
| 2 | Enter phone number | Number displays in field |
| 3 | Click Call button | Call initiates |
| 4 | Verify call status | "Calling..." or "Ringing" status |
| 5 | Wait for answer | Call connected |
| 6 | Test audio | Can hear recipient |
| 7 | End call | Call ends, duration shown |

---

### CALL-003: Receive Inbound Call
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Have external phone call assigned number | Incoming call notification |
| 2 | Verify caller ID | Caller number displayed |
| 3 | Click Answer | Call connected |
| 4 | Test audio | Can hear caller |
| 5 | End call | Call ends normally |

---

### CALL-004: View Call History
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Call History" in sidebar | Call history page opens |
| 2 | Verify call list | Previous calls displayed |
| 3 | Check call details | Date, Duration, Direction, Number visible |
| 4 | Filter by date | Results filter correctly |
| 5 | Search by number | Search returns results |

---

### CALL-005: Listen to Call Recording
**Test for:** All Roles (own calls), Admin+ (all calls)

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Call History | Call list displays |
| 2 | Find call with recording | Recording icon visible |
| 3 | Click play/listen button | Audio player opens |
| 4 | Play recording | Audio plays |
| 5 | Pause/stop recording | Controls work |

---

### CALL-006: Click-to-Call from Contact
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Contacts page | Contact list displays |
| 2 | Find contact with phone number | Contact visible |
| 3 | Click call button on contact | Call initiates |
| 4 | Verify correct number dialed | Number matches contact |

---

## SECTION 11: SMS AND MESSAGING

### SMS-001: View SMS Conversations
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "SMS" or "Messages" in sidebar | SMS page opens |
| 2 | Verify conversation list | Previous conversations displayed |
| 3 | Click on conversation | Message thread opens |
| 4 | Verify messages | Messages displayed chronologically |

---

### SMS-002: Send SMS Message
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to SMS page | SMS page opens |
| 2 | Click "New Message" or select contact | Compose area appears |
| 3 | Enter recipient number | Number accepted |
| 4 | Type message | Text entered in field |
| 5 | Click Send | Message sends |
| 6 | Verify in conversation | Sent message appears |

---

### SMS-003: Receive SMS Message
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Have external phone text assigned number | New message notification |
| 2 | Navigate to SMS page | New message visible |
| 3 | Open conversation | Received message displays |

---

### SMS-004: Search SMS Conversations
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to SMS page | SMS page opens |
| 2 | Enter search term | Search field accepts input |
| 3 | Click Search | Results filter |
| 4 | Verify results | Matching conversations displayed |

---

## SECTION 12: BULK SMS

### BULK-001: Access Bulk SMS
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Bulk SMS" in sidebar | Bulk SMS page opens |
| 2 | Verify page loads | HubSpot list selection visible |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Look for "Bulk SMS" in sidebar | NOT visible or disabled |
| 3 | Navigate directly to /bulk-sms | 403 Forbidden or redirect |

---

### BULK-002: Select HubSpot List
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Bulk SMS | Page opens |
| 2 | Select portal from dropdown | HubSpot lists load |
| 3 | Select list from dropdown | List selected |
| 4 | Verify contact count | Number of recipients displayed |

---

### BULK-003: Compose Bulk Message with Merge Fields
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Select HubSpot list | List selected |
| 2 | Click "Add Merge Field" | Merge field options appear |
| 3 | Insert {{firstname}} | Merge field added to message |
| 4 | Type rest of message | Message composed |
| 5 | Preview message | Shows sample personalization |

---

### BULK-004: Send Bulk SMS
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Compose bulk message | Message ready |
| 2 | Click "Send" | Confirmation dialog appears |
| 3 | Confirm send | Sending progress displays |
| 4 | Wait for completion | Success message shown |
| 5 | Verify logs | Messages logged in system |

---

## SECTION 13: CONTACTS

### CONT-001: View Contacts
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Contacts" in sidebar | Contacts page opens |
| 2 | Verify contact list | Contacts from HubSpot displayed |
| 3 | Check contact details | Name, Email, Phone visible |

---

### CONT-002: Search Contacts
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Contacts page | Contact list displays |
| 2 | Enter search term in search box | Text accepted |
| 3 | Press Enter or click Search | Results filter |
| 4 | Verify results | Matching contacts displayed |

---

### CONT-003: View Contact Details
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Contacts page | Contact list displays |
| 2 | Click on contact | Contact details open |
| 3 | Verify details | All contact fields visible |
| 4 | Check action buttons | Call, SMS buttons available |

---

### CONT-004: Filter Contacts by Portal
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Contacts page | Contact list displays |
| 2 | Select portal filter | Filter options appear |
| 3 | Choose specific portal | List filters to portal contacts |

---

## SECTION 14: BILLING

### BILL-001: View Billing Dashboard
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Billing" in sidebar | Billing page opens |
| 2 | Verify billing overview | Current usage stats displayed |
| 3 | Check usage breakdown | Calls, SMS, minutes visible |

**Salesperson Validation:**
| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Salesperson | Dashboard loads |
| 2 | Look for "Billing" in sidebar | NOT visible or disabled |
| 3 | Navigate directly to /billing | 403 Forbidden or redirect |

---

### BILL-002: View Usage History
**Test for:** Platform Admin, Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Billing page | Billing dashboard displays |
| 2 | Click "Usage History" or similar | History view opens |
| 3 | Filter by date range | Results filter correctly |
| 4 | Export data (if available) | Export generates |

---

## SECTION 15: SETTINGS

### SET-001: View Profile Settings
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Click "Settings" in sidebar | Settings page opens |
| 2 | Verify profile section | Name, Email displayed |
| 3 | Check editable fields | Appropriate fields editable |

---

### SET-002: Update Profile
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Settings | Settings page opens |
| 2 | Edit first name | Change accepted |
| 3 | Edit last name | Change accepted |
| 4 | Click Save | Changes saved |
| 5 | Refresh page | Changes persisted |

---

### SET-003: Set Call Forwarding Number
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Settings | Settings page opens |
| 2 | Find "Forwarding Number" field | Field visible |
| 3 | Enter valid phone number (E.164) | Number accepted |
| 4 | Click Save | Setting saved |
| 5 | Verify forwarding | Calls forward to number |

---

### SET-004: Change Password
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Settings | Settings page opens |
| 2 | Find "Change Password" section | Section visible |
| 3 | Enter current password | Password accepted |
| 4 | Enter new password | Password accepted |
| 5 | Confirm new password | Passwords match |
| 6 | Click Save | Password changed |
| 7 | Log out and log in with new password | Login successful |

---

## SECTION 16: MOBILE PWA

### MOB-001: Mobile Login
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open app URL on mobile device | Mobile login page displays |
| 2 | Enter email and password | Credentials entered |
| 3 | Tap "Sign In" | Login processes |
| 4 | Verify redirect | Mobile dialer (/mobile/dialer) opens |
| 5 | Verify bottom navigation | 4 tabs visible (Dialer, Contacts, Recent, Messages) |

---

### MOB-002: Mobile Dialer
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Navigate to Dialer tab | Dialer displays |
| 2 | Tap number keys | Numbers appear in display |
| 3 | Tap backspace | Last digit removed |
| 4 | Tap call button | Call initiates |

---

### MOB-003: Mobile Contacts
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tap "Contacts" tab | Contact list loads |
| 2 | Scroll through contacts | List scrolls smoothly |
| 3 | Tap on contact | Contact details open |
| 4 | Tap call button | Call initiates |
| 5 | Tap SMS button | Message composer opens |

---

### MOB-004: Mobile Recent Calls
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tap "Recent" tab | Call history loads |
| 2 | Verify call list | Recent calls displayed |
| 3 | Check call details | Time, duration, direction visible |
| 4 | Tap on call entry | Call initiates to that number |

---

### MOB-005: Mobile Messages
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tap "Messages" tab | Conversation list loads |
| 2 | Tap on conversation | Message thread opens |
| 3 | Type message | Text entered |
| 4 | Tap send | Message sends |
| 5 | Verify in thread | Sent message appears |

---

### MOB-006: Mobile Organization Switcher (Platform Admin Only)
**Test for:** Platform Admin

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Platform Admin on mobile | Mobile app loads |
| 2 | Tap organization name in header | Dropdown opens |
| 3 | Select different organization | Page reloads |
| 4 | Verify data changes | Contacts/history update |

---

### MOB-007: Mobile Offline Behavior
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login to mobile app | App loads |
| 2 | Disable network connection | Connection lost |
| 3 | Try to make call | Error message displays |
| 4 | Re-enable network | App reconnects |
| 5 | Retry call | Call succeeds |

---

## SECTION 17: ERROR HANDLING

### ERR-001: Invalid Form Submission
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Open any form (create portal, invite user, etc.) | Form displays |
| 2 | Leave required fields empty | Fields remain empty |
| 3 | Click Submit/Save | Validation errors appear |
| 4 | Verify specific errors | Error messages indicate which fields |

---

### ERR-002: Network Error Handling
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login to application | Dashboard loads |
| 2 | Open browser dev tools > Network tab | Network panel opens |
| 3 | Enable "Offline" mode | Network disabled |
| 4 | Try to navigate or perform action | Error message displays |
| 5 | Disable "Offline" mode | Network restored |
| 6 | Retry action | Action succeeds |

---

### ERR-003: Session Timeout
**Test for:** All Roles

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login to application | Dashboard loads |
| 2 | Wait for session timeout (or clear session cookie) | Session expires |
| 3 | Try to navigate or perform action | Redirect to login |
| 4 | Login again | Session restored |

---

### ERR-004: Permission Denied
**Test for:** Admin, Salesperson

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Login as Admin or Salesperson | Dashboard loads |
| 2 | Navigate to restricted URL (e.g., /platform-admin) | 403 Forbidden or redirect |
| 3 | Try API directly (if accessible) | 403 response |

---

## Test Execution Summary

### Pre-Test Checklist
- [ ] Clear browser cache and cookies
- [ ] Verify test accounts are active
- [ ] Ensure network connectivity
- [ ] Have mobile device ready (or browser dev tools)
- [ ] Prepare bug reporting template

### Test Execution Order
1. Authentication Tests (AUTH-001 through AUTH-010)
2. Dashboard Tests (DASH-001 through DASH-003)
3. Organization Tests (ORG-001 through ORG-003) - Platform Admin
4. Portal Tests (PORT-001 through PORT-006)
5. User Tests (USER-001 through USER-004)
6. Team Tests (TEAM-001 through TEAM-006)
7. Number Tests (NUM-001 through NUM-004)
8. Routing Tests (ROUTE-001 through ROUTE-004)
9. IVR Tests (IVR-001 through IVR-008)
10. Call Tests (CALL-001 through CALL-006)
11. SMS Tests (SMS-001 through SMS-004)
12. Bulk SMS Tests (BULK-001 through BULK-004) - Admin+
13. Contact Tests (CONT-001 through CONT-004)
14. Billing Tests (BILL-001 through BILL-002) - Admin+
15. Settings Tests (SET-001 through SET-004)
16. Mobile Tests (MOB-001 through MOB-007)
17. Error Handling Tests (ERR-001 through ERR-004)

### Post-Test Deliverables
- [ ] Completed test case results
- [ ] Bug report list with severity ratings
- [ ] Screenshots of any issues found
- [ ] Summary of pass/fail rates per section

---

## Bug Severity Definitions

| Severity | Definition | Example |
|----------|------------|---------|
| **Critical** | System unusable, data loss, security breach | Cannot login, data deleted unintentionally |
| **High** | Major feature broken, no workaround | Cannot make calls, cannot save IVR flow |
| **Medium** | Feature partially broken, workaround exists | Search filter doesn't work, must scroll to find |
| **Low** | Minor issue, cosmetic | Button slightly misaligned, typo in label |

---

## Bug Report Template

```
Bug ID: [BUG-XXX]
Test Case: [e.g., AUTH-002]
Title: [Brief description]

Account Used: [platform admin / admin.test / agent.test]
Role: [Platform Admin / Admin / Salesperson]
Browser/Device: [Chrome 120 / Safari iOS 17 / etc.]

Steps to Reproduce:
1. [Step 1]
2. [Step 2]
3. [Step 3]

Expected Result:
[What should happen]

Actual Result:
[What actually happened]

Severity: [Critical / High / Medium / Low]
Screenshots: [Attach files]
Console Errors: [If any]
```

---

*Document Version: 2.0 - Comprehensive*  
*Total Test Cases: 80+*  
*Last Updated: November 27, 2025*
