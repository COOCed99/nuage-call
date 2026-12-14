import { Switch, Route, useLocation, Redirect } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { SidebarLayout } from "@/components/layout/sidebar-layout";
import { AuthProvider, useAuth } from "@/providers/AuthProvider";
import { SoftphoneProvider } from "@/providers/SoftphoneProvider";
import { SmsNotificationProvider } from "@/providers/SmsNotificationProvider";
import { NotificationProvider } from "@/providers/NotificationProvider";
import { IncomingCallBanner } from "@/components/IncomingCallBanner";
import { IncomingSmsBanner } from "@/components/IncomingSmsBanner";
import { FloatingSmsChatWindow } from "@/components/FloatingSmsChatWindow";
import { Button } from "@/components/ui/button";

// Pages
import Dashboard from "@/pages/dashboard";
import Softphone from "@/pages/softphone";
import Organizations from "@/pages/organizations";
import PlatformAdminDashboard from "@/pages/platform-admin-dashboard";
import PlatformAdminUsers from "@/pages/platform-admin-users";
import Portals from "@/pages/portals";
import Users from "@/pages/users";
import Teams from "@/pages/teams";
import Numbers from "@/pages/numbers";
import TextingRegistration from "@/pages/texting-registration";
import Routing from "@/pages/routing";
import Billing from "@/pages/billing";
import Subscription, { CustomerBilling } from "@/pages/subscription";
import Logs from "@/pages/logs";
import Simulation from "@/pages/simulation";
import IvrBuilder from "@/pages/ivr-builder";
import Contacts from "@/pages/contacts";
import CallHistory from "@/pages/call-history";
import Sms from "@/pages/sms";
import BulkSms from "@/pages/bulk-sms";
import Voicemails from "@/pages/voicemails";
import Settings from "@/pages/settings";
import VoicemailSettings from "@/pages/voicemail-settings";

// Mobile Pages
import { MobileLayout } from "@/components/layout/mobile-layout";
import MobileDialer from "@/pages/mobile/dialer";
import MobileContacts from "@/pages/mobile/contacts";
import MobileRecent from "@/pages/mobile/recent";
import MobileMessages from "@/pages/mobile/messages";

// Auth Pages
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import ResetPasswordRequest from "@/pages/ResetPasswordRequest";
import ResetPassword from "@/pages/ResetPassword";
import Onboarding from "@/pages/Onboarding";
import NewOrg from "@/pages/NewOrg";
import JoinOrg from "@/pages/JoinOrg";
import PendingApproval from "@/pages/PendingApproval";
import AdminInvites from "@/pages/AdminInvites";
import AdminOrgs from "@/pages/AdminOrgs";

// Pages embedded inside HubSpot
import HubSpotCallingWidget from "@/pages/hubspot/calling-widget";
import HubSpotSmsThread from "@/pages/hubspot/sms-thread";
import { isEmbeddedRoute } from "@/lib/embed";
import PublicSite, { isPublicSitePath } from "@/pages/public/PublicSite";

function AuthGate({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated, login } = useAuth();

  // Show loading while auth state is being resolved
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  // Show login prompt if not authenticated
  if (!isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50">
        <div className="text-center max-w-md p-10 bg-white/80 backdrop-blur-sm rounded-2xl shadow-2xl border border-white/20">
          <div className="mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-2xl mb-4 shadow-lg">
              <svg className="w-9 h-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
              </svg>
            </div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent mb-2">
              Nuage Call
            </h1>
            <p className="text-gray-600 text-lg">
              Cloud Calling Platform
            </p>
          </div>
          <p className="text-gray-700 mb-8 text-base leading-relaxed">
            Please sign in to access your multi-tenant cloud calling and messaging system
          </p>
          <Button 
            onClick={login} 
            size="lg" 
            className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold py-6 rounded-xl shadow-lg transition-all duration-200 hover:shadow-xl hover:scale-105"
          >
            Sign In
          </Button>
          <p className="mt-6 text-sm text-gray-500">
            Secure authentication with OAuth support
          </p>
        </div>
      </div>
    );
  }

  // Render protected content
  return <>{children}</>;
}

function Router() {
  const [location] = useLocation();
  const isMobile = location.startsWith('/mobile');
  
  // Public routes (auth pages)
  const publicPaths = [
    '/login',
    '/register',
    '/reset-password',
    '/reset-password/request',
    '/onboarding',
    '/onboarding/new-org',
    '/onboarding/join-org',
    '/pending-approval',
  ];
  
  const isPublicRoute = publicPaths.some(path => location.startsWith(path));

  // Render public routes without AuthGate
  if (isPublicRoute) {
    return (
      <Switch>
        <Route path="/login" component={Login} />
        <Route path="/register" component={Register} />
        <Route path="/reset-password/request" component={ResetPasswordRequest} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route path="/onboarding/new-org" component={NewOrg} />
        <Route path="/onboarding/join-org" component={JoinOrg} />
        <Route path="/onboarding" component={Onboarding} />
        <Route path="/pending-approval" component={PendingApproval} />
        <Route component={NotFound} />
      </Switch>
    );
  }

  return (
    <AuthGate>
      {isMobile ? (
        <MobileLayout>
          <Switch>
            <Route path="/mobile">
              <Redirect to="/mobile/dialer" />
            </Route>
            <Route path="/mobile/dialer" component={MobileDialer} />
            <Route path="/mobile/contacts" component={MobileContacts} />
            <Route path="/mobile/recent" component={MobileRecent} />
            <Route path="/mobile/messages" component={MobileMessages} />
            <Route component={NotFound} />
          </Switch>
        </MobileLayout>
      ) : (
        <SidebarLayout>
          <Switch>
            <Route path="/" component={Dashboard} />
            <Route path="/softphone" component={Softphone} />
            <Route path="/contacts" component={Contacts} />
            <Route path="/call-history" component={CallHistory} />
            <Route path="/voicemails" component={Voicemails} />
            <Route path="/sms" component={Sms} />
            <Route path="/bulk-sms" component={BulkSms} />
            <Route path="/organizations" component={Organizations} />
            <Route path="/platform-admin" component={PlatformAdminDashboard} />
            <Route path="/platform-admin/users" component={PlatformAdminUsers} />
            <Route path="/portals" component={Portals} />
            <Route path="/users" component={Users} />
            <Route path="/teams" component={Teams} />
            <Route path="/numbers" component={Numbers} />
            <Route path="/texting" component={TextingRegistration} />
            <Route path="/routing" component={Routing} />
            <Route path="/ivr-builder" component={IvrBuilder} />
            <Route path="/billing" component={Billing} />
            <Route path="/subscription" component={Subscription} />
            <Route path="/customer-billing" component={CustomerBilling} />
            <Route path="/logs" component={Logs} />
            <Route path="/settings" component={Settings} />
            <Route path="/voicemail-settings" component={VoicemailSettings} />
            <Route path="/simulation" component={Simulation} />
            <Route path="/admin/invites" component={AdminInvites} />
            <Route path="/admin/orgs" component={AdminOrgs} />
            <Route component={NotFound} />
          </Switch>
        </SidebarLayout>
      )}
    </AuthGate>
  );
}

/**
 * Minimal shell for pages HubSpot embeds (calling widget, CRM card modals):
 * no sidebar, banners, floating windows or login redirects. Each page handles
 * its own "Sign in with HubSpot" popup.
 */
function EmbeddedApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <SonnerToaster position="top-center" duration={3000} />
          <Switch>
            <Route path="/hubspot/calling">
              {/* Only the calling widget registers a Twilio Device */}
              <SoftphoneProvider>
                <HubSpotCallingWidget />
              </SoftphoneProvider>
            </Route>
            <Route path="/hubspot/sms" component={HubSpotSmsThread} />
            <Route component={NotFound} />
          </Switch>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function App() {
  // Public Nuage Call pages (setup guide, support, privacy, terms): no sign-in.
  if (isPublicSitePath(window.location.pathname)) {
    return <PublicSite pathname={window.location.pathname} />;
  }
  if (isEmbeddedRoute()) {
    return <EmbeddedApp />;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <NotificationProvider>
          <SoftphoneProvider>
            <SmsNotificationProvider>
              <TooltipProvider>
                <Toaster />
                <SonnerToaster position="top-center" duration={3000} style={{ zIndex: 9999 }} />
                <IncomingCallBanner />
                <IncomingSmsBanner />
                <FloatingSmsChatWindow />
                <Router />
              </TooltipProvider>
            </SmsNotificationProvider>
          </SoftphoneProvider>
        </NotificationProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
