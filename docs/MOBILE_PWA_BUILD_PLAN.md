# Nuage Call Mobile PWA - Build Plan

## Executive Summary
Build a Progressive Web App (PWA) for outside sales reps to make outbound calls, manage contacts, and have all activity automatically logged to HubSpot CRM and the main Nuage Call dashboard.

## Project Goals
1. Enable mobile outbound calling via Twilio
2. Provide mobile-optimized contact management
3. Ensure all call/SMS activity syncs to HubSpot
4. Create installable app experience on iOS devices
5. Maintain feature parity with web softphone where applicable

## Technical Architecture

### Technology Stack
- **Frontend**: React 18 + TypeScript (existing stack)
- **Routing**: Wouter
- **UI Framework**: Tailwind CSS + Radix UI (mobile-optimized)
- **State Management**: TanStack Query
- **Voice SDK**: Twilio Client SDK (browser-based WebRTC)
- **Backend**: Existing Express API (no changes required)
- **PWA Features**: Service Worker, Web App Manifest, offline caching

### Key Capabilities
✅ **Works:**
- Outbound calling via Twilio
- Contact search and management
- SMS conversations
- Call history viewing
- Activity logging to HubSpot
- Installable on iOS home screen
- Works offline (cached data)

⚠️ **Limitations:**
- Inbound calls only work when app is open/active
- No true background push notifications (iOS Safari limitation)
- Camera/file upload may have restrictions

### Architecture Overview
```
┌─────────────────────────────────────────┐
│         Mobile PWA (React)              │
│  ┌───────────────────────────────────┐  │
│  │  Mobile-Optimized UI Components   │  │
│  │  - Bottom Navigation              │  │
│  │  - Touch-Optimized Controls       │  │
│  │  - Gesture Support                │  │
│  └───────────────────────────────────┘  │
│  ┌───────────────────────────────────┐  │
│  │  Twilio Voice Client (WebRTC)     │  │
│  │  - Device.setup()                 │  │
│  │  - Audio controls                 │  │
│  │  - Connection management          │  │
│  └───────────────────────────────────┘  │
│  ┌───────────────────────────────────┐  │
│  │  Service Worker + Cache           │  │
│  │  - Offline contact cache          │  │
│  │  - App shell caching              │  │
│  │  - Background sync queue          │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
                  ↓ HTTPS
┌─────────────────────────────────────────┐
│      Existing Nuage Call Backend           │
│  - Auth (Replit Auth)                   │
│  - /api/contacts                        │
│  - /api/calls/make                      │
│  - /api/sms/send                        │
│  - /api/conversations                   │
│  - HubSpot logging                      │
└─────────────────────────────────────────┘
```

## Feature Set

### Phase 1 - Core Features (Week 1-2)
1. **Mobile Navigation**
   - Bottom tab bar (Contacts, Dialer, Recent, Messages)
   - Mobile-optimized header
   - Touch-friendly UI components

2. **Outbound Calling**
   - Tap-to-call from contacts
   - Manual dialer with number pad
   - In-call controls (mute, hold, keypad, hang up)
   - Call timer
   - Auto-logging to HubSpot

3. **Contact Management**
   - Search HubSpot contacts
   - View contact details (name, company, phone, email)
   - Recent contacts list
   - Favorites/starred contacts
   - Tap to call/SMS

4. **Call History**
   - View all calls (inbound/outbound)
   - Call recordings playback
   - Call duration and timestamps
   - Filter by date/type
   - Tap to redial

5. **SMS Conversations**
   - View conversation threads
   - Send text messages
   - View message history
   - Auto-sync to HubSpot

6. **PWA Installation**
   - Web app manifest
   - Service worker for offline support
   - Add to home screen instructions
   - App icons (iOS/Android)

### Phase 2 - Enhanced Features (Optional Future)
- Quick notes after calls
- Offline activity queue
- Push notification fallbacks
- Voice recording upload
- Contact creation/editing

## Implementation Plan

### Step 1: Mobile Layout Foundation
- [ ] Create mobile-specific layout component
- [ ] Implement bottom navigation bar
- [ ] Add responsive breakpoints for mobile/tablet/desktop
- [ ] Mobile-optimized header with org switcher
- [ ] Touch-friendly button sizes (min 44px tap targets)

### Step 2: Mobile Softphone
- [ ] Port existing softphone to mobile layout
- [ ] Optimize dialer for touch input
- [ ] Large, touch-friendly number pad
- [ ] In-call UI with clear, large controls
- [ ] Visual feedback for call states (ringing, connected, on hold)
- [ ] Mobile-optimized audio controls

### Step 3: Mobile Contacts View
- [ ] List view with contact cards
- [ ] Search bar at top
- [ ] Pull-to-refresh
- [ ] Infinite scroll/pagination
- [ ] Contact detail modal/page
- [ ] Quick actions (call, SMS, email)

### Step 4: Call History Mobile View
- [ ] Timeline view of all calls
- [ ] Filter controls
- [ ] Expandable call details
- [ ] Recording playback controls
- [ ] Redial button on each entry

### Step 5: SMS Mobile View
- [ ] Conversation list view
- [ ] Thread view for messages
- [ ] Mobile keyboard-optimized message input
- [ ] Send button
- [ ] Delivery status indicators

### Step 6: PWA Configuration
- [ ] Create web app manifest (manifest.json)
- [ ] Add app icons (192x192, 512x512)
- [ ] iOS splash screens
- [ ] Service worker for caching
- [ ] Offline page
- [ ] Install prompts

### Step 7: Mobile Optimizations
- [ ] Touch gesture support (swipe to delete, pull to refresh)
- [ ] Haptic feedback where appropriate
- [ ] Mobile-specific error handling
- [ ] Network state detection
- [ ] Battery-efficient polling
- [ ] Optimize for 3G/4G connections

### Step 8: Testing & QA
- [ ] Test on iPhone Safari (primary target)
- [ ] Test installation flow
- [ ] Test offline capabilities
- [ ] Test calling on cellular/WiFi
- [ ] Test with different HubSpot portals
- [ ] Battery usage testing
- [ ] Audio quality testing

## UI/UX Design Principles

### Mobile-First Design
- **Thumb Zone Optimization**: Primary actions in bottom third of screen
- **Large Touch Targets**: Minimum 44x44px for all interactive elements
- **High Contrast**: Ensure readability in outdoor/bright conditions
- **Single Column Layout**: Optimize for portrait orientation
- **Progressive Disclosure**: Hide complexity, show details on demand

### Navigation Structure
```
Bottom Tabs:
├── 📞 Dialer (Default)
│   ├── Number pad
│   ├── Recent contacts
│   └── Call button
├── 👥 Contacts
│   ├── Search
│   ├── Contact list
│   └── Contact details
├── 🕐 Recent
│   ├── Call history
│   └── Recordings
└── 💬 Messages
    ├── Conversation list
    └── Message threads
```

### Key Mobile UI Components

#### Bottom Navigation Bar
- Fixed position
- Icons + labels
- Active state indicators
- Safe area insets for iPhone

#### Mobile Dialer
- Full-screen number display
- Large numeric keypad (3x4 grid)
- Green call button (prominent)
- Backspace/clear buttons
- Contact suggestions below number

#### In-Call Screen
- Large contact name/number
- Call duration timer
- Action buttons (mute, hold, keypad, speaker)
- Large red hang-up button
- Minimal distractions

#### Contact Card
- Avatar/initials
- Name + company
- Phone number(s)
- Quick actions bar (call, SMS, email)
- Expandable details

## PWA Manifest Configuration

```json
{
  "name": "Nuage Call Mobile",
  "short_name": "Nuage Call",
  "description": "Cloud calling and messaging for sales teams",
  "start_url": "/mobile",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#2563eb",
  "orientation": "portrait",
  "icons": [
    {
      "src": "/icons/icon-192.png",
      "sizes": "192x192",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-512.png",
      "sizes": "512x512",
      "type": "image/png"
    }
  ]
}
```

## Service Worker Strategy

### Caching Strategy
1. **App Shell**: Cache-first for HTML, CSS, JS
2. **API Responses**: Network-first with cache fallback
3. **Contact Data**: Stale-while-revalidate
4. **Images/Assets**: Cache-first with expiration

### Offline Functionality
- Cache recent contacts for offline viewing
- Queue outbound calls when offline (attempt when online)
- Show offline indicator
- Graceful degradation

## Installation Instructions for Users

### iPhone (iOS Safari)
1. Open Safari and visit `https://your-app-url.com/mobile`
2. Tap the Share button (box with arrow)
3. Scroll down and tap "Add to Home Screen"
4. Tap "Add" in the top right
5. App icon appears on home screen

### Android (Chrome)
1. Visit `https://your-app-url.com/mobile`
2. Tap the three-dot menu
3. Tap "Add to Home screen"
4. Confirm installation

## Backend Requirements

### Existing APIs (No Changes Needed)
✅ All required endpoints already exist:
- `POST /api/calls/make` - Make outbound calls
- `GET /api/contacts/search` - Search contacts
- `GET /api/call-history` - View call history
- `POST /api/sms/send` - Send SMS
- `GET /api/conversations` - View conversations
- `GET /api/number-assignments` - Get user's numbers

### Mobile-Specific Enhancements (Optional)
- Token refresh for long sessions
- Reduced payload sizes for mobile
- Mobile user-agent detection
- Analytics for mobile usage

## Security Considerations

### Authentication
- Reuse existing Replit Auth
- Session management via cookies
- Auto-refresh on resume
- Logout on app close (optional)

### Secure Communication
- HTTPS only (required for PWA)
- Secure WebSocket for Twilio
- Token-based API calls
- No credential storage in service worker

### Privacy
- Clear cache on logout
- Secure cookie settings
- No sensitive data in localStorage
- Respect Do Not Track

## Performance Targets

### Load Time
- First Contentful Paint: < 1.5s
- Time to Interactive: < 3s on 3G
- App Shell Cache: < 100KB

### Runtime Performance
- 60fps scrolling
- < 100ms touch response
- Battery efficient polling
- Minimal memory footprint

## Success Metrics

### Adoption
- Number of PWA installations
- Daily active users on mobile
- Session duration mobile vs. desktop

### Functionality
- Call completion rate
- Average call duration
- Contact search usage
- SMS message volume

### Performance
- Page load times
- Error rates
- Offline usage patterns
- Battery impact

## Rollout Plan

### Phase 1: Internal Testing (Week 1-2)
- Build core features
- Test with development team
- Gather initial feedback
- Fix critical bugs

### Phase 2: Beta Testing (Week 3)
- Deploy to staging environment
- Invite 5-10 sales reps
- Collect usage data
- Iterate based on feedback

### Phase 3: Full Release (Week 4)
- Production deployment
- Distribute installation instructions
- Monitor performance and errors
- Provide user support

## Risk Mitigation

### Technical Risks
| Risk | Mitigation |
|------|------------|
| iOS Safari PWA limitations | Clear communication of capabilities, plan native app if needed |
| Poor cellular performance | Optimize API calls, implement aggressive caching |
| Audio quality issues | Test on multiple networks, provide troubleshooting guide |
| Battery drain | Optimize polling intervals, use efficient WebSocket connections |

### Business Risks
| Risk | Mitigation |
|------|------------|
| Low adoption | Provide clear installation guide, in-person training |
| Missing critical features | Gather requirements upfront, prioritize ruthlessly |
| Confusion with web app | Clear branding, separate mobile URL |

## Future Enhancements

### Native App Migration (If Needed)
- React Native with shared TypeScript code
- True push notifications
- Background call handling
- App Store distribution
- Offline-first architecture

### Additional Features
- Calendar integration
- Task management
- Route planning for field visits
- Voice notes
- Team presence/status
- In-app chat with team

## Timeline Summary

**Week 1:**
- Mobile layout and navigation
- Mobile softphone
- Basic contact list

**Week 2:**
- Call history mobile view
- SMS mobile view
- PWA configuration
- Testing and polish

**Total Estimate:** 1-2 weeks for MVP, 3-4 weeks for polished release

## Deliverables

1. ✅ Mobile-optimized web application
2. ✅ PWA manifest and service worker
3. ✅ App icons and splash screens
4. ✅ Installation instructions document
5. ✅ User guide for mobile features
6. ✅ Testing checklist
7. ✅ Performance monitoring dashboard

## Approval & Sign-off

- [ ] Technical architecture approved
- [ ] UI/UX design approved
- [ ] Feature set confirmed
- [ ] Timeline accepted
- [ ] Ready to begin development

---

**Document Version:** 1.0  
**Last Updated:** November 26, 2025  
**Status:** Ready for Development
