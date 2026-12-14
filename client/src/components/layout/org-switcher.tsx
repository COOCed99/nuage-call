import { useAuth } from "@/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu";
import { Check, ChevronsUpDown, LogOut } from "lucide-react";
import { useState } from "react";

export function OrgSwitcher() {
  const { user, memberships, activeOrgId, role, logout, switchOrg } = useAuth();
  const [isLoading, setIsLoading] = useState(false);

  if (!user) return null;

  const activeMembership = memberships.find(m => m.organizationId === activeOrgId);
  const hasMultipleOrgs = memberships.length > 1;

  const handleSwitchOrg = async (orgId: string) => {
    if (orgId === activeOrgId) return;
    setIsLoading(true);
    try {
      await switchOrg(orgId);
    } catch (error) {
      console.error("Failed to switch org:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const getRoleLabel = (role: string) => {
    switch (role) {
      case "platform_admin":
        return "Platform Admin";
      case "admin":
        return "Admin";
      case "salesperson":
        return "Salesperson";
      default:
        return "User";
    }
  };

  const getOrgDisplayName = (orgId: string) => {
    const membership = memberships.find(m => m.organizationId === orgId);
    return membership?.organizationName || `Organization ${orgId.substring(0, 8)}...`;
  };

  const getUserInitials = () => {
    if (user.firstName && user.lastName) {
      return `${user.firstName[0]}${user.lastName[0]}`.toUpperCase();
    }
    if (user.firstName) {
      return user.firstName.substring(0, 2).toUpperCase();
    }
    if (user.email) {
      return user.email.substring(0, 2).toUpperCase();
    }
    return "U";
  };

  const getUserDisplayName = () => {
    if (user.firstName && user.lastName) {
      return `${user.firstName} ${user.lastName}`;
    }
    if (user.firstName) {
      return user.firstName;
    }
    return user.email || "User";
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <div 
          className="flex items-center gap-2.5 px-3 py-2 rounded hover:bg-sidebar-accent/50 transition-colors cursor-pointer group"
          data-testid="org-switcher-trigger"
        >
          {user.profileImageUrl ? (
            <img 
              src={user.profileImageUrl} 
              alt={getUserDisplayName()}
              className="w-7 h-7 rounded-full"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-sidebar-accent text-sidebar-accent-foreground flex items-center justify-center text-[11px] font-semibold">
              {getUserInitials()}
            </div>
          )}
          <div className="text-[13px] flex-1 min-w-0">
            <p className="font-medium truncate" data-testid="user-display-name">
              {getUserDisplayName()}
            </p>
            <p className="text-[11px] text-sidebar-foreground/60 truncate" data-testid="active-org-name">
              {activeMembership?.organizationName || "No organization"} · {role ? getRoleLabel(role) : "Loading..."}
            </p>
          </div>
          <ChevronsUpDown className="w-4 h-4 text-sidebar-foreground/40 group-hover:text-sidebar-foreground/60" />
        </div>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" data-testid="org-switcher-menu">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {user.email || "No email"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {hasMultipleOrgs ? "Switch Organization" : "Organization"}
        </DropdownMenuLabel>
        {memberships.map((membership) => (
          <DropdownMenuItem
            key={membership.organizationId}
            onClick={() => handleSwitchOrg(membership.organizationId)}
            disabled={isLoading}
            className="cursor-pointer"
            data-testid={`org-option-${membership.organizationId}`}
          >
            <div className="flex items-center justify-between w-full">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">
                  {getOrgDisplayName(membership.organizationId)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {getRoleLabel(membership.role)}
                </p>
              </div>
              {membership.organizationId === activeOrgId && (
                <Check className="w-4 h-4 text-primary ml-2 flex-shrink-0" />
              )}
            </div>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        
        <DropdownMenuItem 
          onClick={logout} 
          className="cursor-pointer text-destructive focus:text-destructive"
          data-testid="button-logout"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sign Out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
