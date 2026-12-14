import { Link, useLocation } from "wouter";
import { 
  LayoutDashboard, Network, Users, Phone, Route, CreditCard, FileText, 
  Activity, Menu, PhoneCall, GitBranch, Building2, ChevronDown, ChevronRight,
  BookUser, History, MessageSquare, Settings, Send, UserRoundCog, Voicemail, Wallet
} from "lucide-react";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { OrgSwitcher } from "./org-switcher";
import { usePermission } from "@/hooks/usePermission";
import { useState, useEffect } from "react";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { UserImpersonationPicker } from "@/components/UserImpersonationPicker";
import { useImpersonation } from "@/hooks/useImpersonation";
import { useNotifications } from "@/providers/NotificationProvider";
import { NotificationCenter } from "@/components/NotificationCenter";

interface NavItem {
  label: string;
  href: string;
  icon: any;
  badgeKey?: "missedCalls" | "unreadSms";
}

interface NavSection {
  label: string;
  icon: any;
  items: NavItem[];
  requiredRole?: "platform_admin" | "admin" | "salesperson";
  defaultOpen?: boolean;
}

export function SidebarLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const { isPlatformAdmin, isAdmin, role } = usePermission();
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());
  const { isImpersonating } = useImpersonation();
  const { counts } = useNotifications();

  // Define navigation structure based on role
  const getNavSections = (): NavSection[] => {
    // Agent/Salesperson menu
    if (role === 'salesperson') {
      return [
        {
          label: "General",
          icon: LayoutDashboard,
          items: [
            { label: "Dashboard", href: "/", icon: LayoutDashboard },
            { label: "Softphone", href: "/softphone", icon: PhoneCall },
            { label: "Contacts", href: "/contacts", icon: BookUser },
            { label: "Call History", href: "/call-history", icon: History, badgeKey: "missedCalls" },
            { label: "Voicemail Inbox", href: "/voicemails", icon: Voicemail },
            { label: "SMS", href: "/sms", icon: MessageSquare, badgeKey: "unreadSms" },
            { label: "Bulk SMS", href: "/bulk-sms", icon: Send },
            { label: "Teams", href: "/teams", icon: Users },
          ],
          defaultOpen: true,
        },
      ];
    }

    // Organization Admin menu
    if (role === 'admin') {
      return [
        {
          label: "General",
          icon: LayoutDashboard,
          items: [
            { label: "Dashboard", href: "/", icon: LayoutDashboard },
            { label: "Softphone", href: "/softphone", icon: PhoneCall },
            { label: "Contacts", href: "/contacts", icon: BookUser },
            { label: "Call History", href: "/call-history", icon: History, badgeKey: "missedCalls" },
            { label: "Voicemail Inbox", href: "/voicemails", icon: Voicemail },
            { label: "SMS", href: "/sms", icon: MessageSquare, badgeKey: "unreadSms" },
            { label: "Bulk SMS", href: "/bulk-sms", icon: Send },
          ],
          defaultOpen: true,
        },
        {
          label: "Organization Admin",
          icon: Network,
          items: [
            { label: "Organization", href: "/settings", icon: Building2 },
            { label: "Users", href: "/users", icon: Users },
            { label: "Teams", href: "/teams", icon: Users },
            { label: "Numbers", href: "/numbers", icon: Phone },
            { label: "Texting registration", href: "/texting", icon: MessageSquare },
            { label: "Routing Rules", href: "/routing", icon: Route },
            { label: "IVR Builder", href: "/ivr-builder", icon: GitBranch },
            { label: "Queue & Voicemail", href: "/voicemail-settings", icon: Voicemail },
            { label: "Plan & billing", href: "/subscription", icon: Wallet },
            { label: "Usage reports", href: "/billing", icon: CreditCard },
            { label: "Event Logs", href: "/logs", icon: FileText },
          ],
          defaultOpen: true,
        },
        {
          label: "Tools",
          icon: Activity,
          items: [
            { label: "Simulator", href: "/simulation", icon: Activity },
          ],
          defaultOpen: false,
        },
      ];
    }

    // Platform Admin menu
    if (role === 'platform_admin') {
      return [
        {
          label: "General",
          icon: LayoutDashboard,
          items: [
            { label: "Dashboard", href: "/", icon: LayoutDashboard },
            { label: "Softphone", href: "/softphone", icon: PhoneCall },
            { label: "Contacts", href: "/contacts", icon: BookUser },
            { label: "Call History", href: "/call-history", icon: History, badgeKey: "missedCalls" },
            { label: "Voicemail Inbox", href: "/voicemails", icon: Voicemail },
            { label: "SMS", href: "/sms", icon: MessageSquare, badgeKey: "unreadSms" },
            { label: "Bulk SMS", href: "/bulk-sms", icon: Send },
          ],
          defaultOpen: true,
        },
        {
          label: "Organization Admin",
          icon: Network,
          items: [
            { label: "Organization", href: "/settings", icon: Building2 },
            { label: "Users", href: "/users", icon: Users },
            { label: "Teams", href: "/teams", icon: Users },
            { label: "Numbers", href: "/numbers", icon: Phone },
            { label: "Texting registration", href: "/texting", icon: MessageSquare },
            { label: "Routing Rules", href: "/routing", icon: Route },
            { label: "IVR Builder", href: "/ivr-builder", icon: GitBranch },
            { label: "Queue & Voicemail", href: "/voicemail-settings", icon: Voicemail },
            { label: "Plan & billing", href: "/subscription", icon: Wallet },
            { label: "Usage reports", href: "/billing", icon: CreditCard },
            { label: "Event Logs", href: "/logs", icon: FileText },
          ],
          defaultOpen: true,
        },
        {
          label: "Platform Admin",
          icon: Building2,
          items: [
            { label: "Admin Dashboard", href: "/platform-admin", icon: LayoutDashboard },
            { label: "Organizations", href: "/organizations", icon: Building2 },
            { label: "All Users", href: "/platform-admin/users", icon: Users },
            { label: "Impersonate User", href: "#impersonate", icon: UserRoundCog },
            { label: "Customer billing", href: "/customer-billing", icon: Wallet },
            { label: "Usage reports", href: "/billing", icon: CreditCard },
            { label: "Event Logs", href: "/logs", icon: FileText },
          ],
          defaultOpen: true,
        },
        {
          label: "Tools",
          icon: Activity,
          items: [
            { label: "Simulator", href: "/simulation", icon: Activity },
          ],
          defaultOpen: false,
        },
      ];
    }

    // Fallback to basic menu
    return [
      {
        label: "General",
        icon: LayoutDashboard,
        items: [
          { label: "Dashboard", href: "/", icon: LayoutDashboard },
          { label: "Softphone", href: "/softphone", icon: PhoneCall },
        ],
        defaultOpen: true,
      },
    ];
  };

  const NAV_SECTIONS = getNavSections();
  const visibleSections = NAV_SECTIONS;

  // Initialize open sections on mount
  useEffect(() => {
    const defaultOpen = visibleSections.filter(s => s.defaultOpen).map(s => s.label);
    if (defaultOpen.length > 0) {
      setOpenSections(new Set(defaultOpen));
    }
  }, [role]);

  const toggleSection = (label: string) => {
    setOpenSections(prev => {
      const next = new Set(prev);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  };

  const NavContent = () => {
    return (
      <div className="flex flex-col h-full bg-gradient-to-b from-sidebar via-sidebar to-sidebar/95 backdrop-blur-xl text-sidebar-foreground">
        <div className="p-5 border-b border-white/5 bg-gradient-to-br from-blue-500/5 to-purple-500/5">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600 text-white flex items-center justify-center shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/30 transition-all duration-300">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                </svg>
              </div>
              <span className="bg-gradient-to-r from-white to-white/80 bg-clip-text text-transparent font-bold">Nuage Call</span>
            </h1>
            <NotificationCenter />
          </div>
          <p className="text-[11px] text-sidebar-foreground/50 mt-1.5 pl-10">Cloud Calling Platform</p>
        </div>
        
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
          {visibleSections.map((section) => {
            const isOpen = openSections.has(section.label);
            
            return (
              <Collapsible
                key={section.label}
                open={isOpen}
                onOpenChange={() => toggleSection(section.label)}
              >
                <CollapsibleTrigger asChild>
                  <button
                    className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60 hover:text-blue-600 dark:hover:text-blue-400 transition-all duration-200 hover:scale-[1.01]"
                    data-testid={`nav-section-${section.label.toLowerCase().replace(/\s+/g, '-')}`}
                  >
                    <span className="flex items-center gap-2">
                      <section.icon className="w-3.5 h-3.5" />
                      {section.label}
                    </span>
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                </CollapsibleTrigger>
                
                <CollapsibleContent className="space-y-0.5 mt-0.5">
                  {section.items.map((item) => {
                    const isActive = location === item.href;
                    
                    if (item.href === '#impersonate') {
                      return (
                        <UserImpersonationPicker
                          key={item.href}
                          trigger={
                            <div
                              className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer duration-200 hover:scale-[1.02] text-sidebar-foreground/80 hover:bg-gradient-to-r hover:from-sidebar-accent hover:to-sidebar-accent/50 hover:text-blue-600 dark:hover:text-blue-400 hover:shadow-sm"
                              data-testid="nav-item-impersonate"
                            >
                              <item.icon className="w-[18px] h-[18px]" />
                              <span>{item.label}</span>
                            </div>
                          }
                        />
                      );
                    }
                    
                    const badgeCount = item.badgeKey ? counts[item.badgeKey] : 0;
                    
                    return (
                      <Link key={item.href} href={item.href}>
                        <div
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer duration-200 hover:scale-[1.02]
                            ${isActive 
                              ? "bg-gradient-to-r from-blue-500/20 via-indigo-500/15 to-purple-500/20 text-blue-400 shadow-lg shadow-blue-500/10 border border-blue-400/30 backdrop-blur-sm" 
                              : "text-sidebar-foreground/70 hover:bg-white/5 hover:text-white hover:shadow-md transition-all duration-200"
                            }`}
                          data-testid={`nav-item-${item.href.replace('/', '') || 'home'}`}
                        >
                          <item.icon className={`w-[18px] h-[18px] ${isActive ? 'text-blue-600 dark:text-blue-400' : ''}`} />
                          <span className="flex-1">{item.label}</span>
                          {badgeCount > 0 && (
                            <span className="ml-auto flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-bold text-white bg-red-500 rounded-full animate-pulse">
                              {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </nav>
        
        <div className="px-3 pb-3">
          <a
            href="https://nuageconcepts.com/contact"
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-lg border border-white/10 bg-white/5 p-3 hover:bg-white/10 transition-colors"
            data-testid="card-hubspot-help"
          >
            <p className="text-[13px] font-semibold text-white">Need help with HubSpot?</p>
            <p className="text-[11px] leading-snug text-sidebar-foreground/60 mt-1">
              Nuage Concepts builds HubSpot workflows, routing, reporting and integrations.
            </p>
            <p className="text-[11px] font-medium text-blue-400 mt-2">Talk to us ↗</p>
          </a>
        </div>

        <div className="p-3 border-t border-white/5 bg-gradient-to-t from-black/20 to-transparent">
          <OrgSwitcher />
        </div>
      </div>
    );
  };

  return (
    <>
      <ImpersonationBanner />
      <div className={`min-h-screen bg-background flex ${isImpersonating ? 'pt-12' : ''}`}>
        {/* Desktop Sidebar */}
        <aside className={`hidden md:block w-64 border-r border-white/5 fixed h-full z-30 shadow-2xl ${isImpersonating ? 'top-12' : ''}`}>
          <NavContent />
        </aside>

        {/* Mobile Sidebar */}
        <div className={`md:hidden fixed left-4 z-50 ${isImpersonating ? 'top-16' : 'top-4'}`}>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="shadow-sm">
                <Menu className="w-4 h-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0 w-64 bg-sidebar border-white/5">
              <NavContent />
            </SheetContent>
          </Sheet>
        </div>

        {/* Main Content */}
        <main className="flex-1 md:ml-64 p-6 md:p-10 max-w-[1600px] mx-auto w-full animate-in fade-in duration-300">
          {children}
        </main>
      </div>
    </>
  );
}
