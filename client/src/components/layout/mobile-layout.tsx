import { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { Phone, Users, Clock, MessageSquare, WifiOff, RefreshCw, Bell, X } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { OrgSwitcher } from "./org-switcher";
import { Button } from "@/components/ui/button";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { CallDispositionModal } from "@/components/CallDispositionModal";
import { useImpersonation } from "@/hooks/useImpersonation";
import { usePushNotifications } from "@/hooks/usePushNotifications";

interface MobileLayoutProps {
  children: React.ReactNode;
}

function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const wasOfflineRef = useRef(false);
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        setShowReconnected(true);
        setTimeout(() => setShowReconnected(false), 3000);
      }
      wasOfflineRef.current = false;
    };
    
    const handleOffline = () => {
      setIsOnline(false);
      wasOfflineRef.current = true;
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return { isOnline, showReconnected };
}

export function MobileLayout({ children }: MobileLayoutProps) {
  const [location] = useLocation();
  const { isOnline, showReconnected } = useOnlineStatus();
  const { isImpersonating } = useImpersonation();
  const { isSupported, isSubscribed, permission, subscribe } = usePushNotifications();
  const [showPushPrompt, setShowPushPrompt] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);

  useEffect(() => {
    if (isSupported && !isSubscribed && permission === 'default' && !promptDismissed) {
      const timer = setTimeout(() => setShowPushPrompt(true), 3000);
      return () => clearTimeout(timer);
    }
  }, [isSupported, isSubscribed, permission, promptDismissed]);

  const handleEnableNotifications = async () => {
    await subscribe();
    setShowPushPrompt(false);
  };

  const handleDismissPrompt = () => {
    setShowPushPrompt(false);
    setPromptDismissed(true);
  };

  const tabs = [
    { label: "Dialer", path: "/mobile/dialer", icon: Phone },
    { label: "Contacts", path: "/mobile/contacts", icon: Users },
    { label: "Recent", path: "/mobile/recent", icon: Clock },
    { label: "Messages", path: "/mobile/messages", icon: MessageSquare },
  ];

  const isActive = (path: string) => location === path;

  const handleRetry = () => {
    window.location.reload();
  };

  return (
    <>
      <ImpersonationBanner />
      <div className={`h-screen flex flex-col bg-background ${isImpersonating ? 'pt-12' : ''}`} data-testid="mobile-layout">
      {/* Mobile Header */}
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="flex h-14 items-center px-4">
          <div className="flex-1 flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
              </svg>
            </div>
            <h1 className="text-lg font-semibold">Nuage Call</h1>
          </div>
          <OrgSwitcher />
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-destructive text-destructive-foreground px-4 py-3 flex items-center justify-between" data-testid="offline-banner">
          <div className="flex items-center gap-2">
            <WifiOff className="h-5 w-5" />
            <span className="text-sm font-medium">No internet connection</span>
          </div>
          <Button 
            size="sm" 
            variant="secondary"
            onClick={handleRetry}
            className="h-8"
          >
            <RefreshCw className="h-4 w-4 mr-1" />
            Retry
          </Button>
        </div>
      )}

      {/* Reconnected Banner */}
      {isOnline && showReconnected && (
        <div className="bg-green-600 text-white px-4 py-2 flex items-center justify-center gap-2" data-testid="reconnected-banner">
          <span className="text-sm font-medium">Connection restored</span>
        </div>
      )}

      {/* Push Notification Prompt */}
      {showPushPrompt && (
        <div className="bg-blue-600 text-white px-4 py-3 flex items-center justify-between" data-testid="push-prompt">
          <div className="flex items-center gap-2 flex-1">
            <Bell className="h-5 w-5 flex-shrink-0" />
            <span className="text-sm">Enable notifications to never miss a message</span>
          </div>
          <div className="flex items-center gap-2">
            <Button 
              size="sm" 
              variant="secondary"
              onClick={handleEnableNotifications}
              className="h-8"
              data-testid="button-enable-notifications"
            >
              Enable
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={handleDismissPrompt}
              className="h-8 w-8 p-0 text-white hover:text-white hover:bg-blue-700"
              data-testid="button-dismiss-push"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Main Content Area - scrollable */}
      <main className="flex-1 overflow-y-auto pb-16">
        {!isOnline ? (
          <div className="flex flex-col items-center justify-center h-full p-8 text-center">
            <WifiOff className="h-16 w-16 text-muted-foreground mb-4" />
            <h2 className="text-xl font-semibold mb-2">You're offline</h2>
            <p className="text-muted-foreground mb-6">
              Please check your internet connection and try again
            </p>
            <Button onClick={handleRetry} size="lg">
              <RefreshCw className="h-5 w-5 mr-2" />
              Retry Connection
            </Button>
          </div>
        ) : (
          children
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <nav 
        className="fixed bottom-0 left-0 right-0 z-50 bg-background border-t"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        data-testid="mobile-bottom-nav"
      >
        <div className="flex items-center justify-around h-16">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = isActive(tab.path);
            
            return (
              <Link key={tab.path} href={tab.path}>
                <button
                  className={`flex flex-col items-center justify-center min-w-[60px] h-full px-2 transition-colors ${
                    active 
                      ? 'text-primary' 
                      : 'text-muted-foreground hover:text-foreground'
                  } ${!isOnline ? 'opacity-50' : ''}`}
                  disabled={!isOnline}
                  data-testid={`tab-${tab.label.toLowerCase()}`}
                >
                  <Icon className={`h-5 w-5 mb-1 ${active ? 'fill-current' : ''}`} />
                  <span className="text-xs font-medium">{tab.label}</span>
                </button>
              </Link>
            );
          })}
        </div>
      </nav>

      <CallDispositionModal />
      </div>
    </>
  );
}
