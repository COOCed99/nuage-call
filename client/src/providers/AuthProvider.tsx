import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

type AuthUser = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
};

type OrganizationMembership = {
  id: string;
  organizationId: string;
  authUserId: string;
  role: "platform_admin" | "admin" | "salesperson";
  createdAt: Date;
  organizationName: string;
};

// Fetch helper with credentials
async function fetchAPI(endpoint: string, options?: RequestInit) {
  const response = await fetch(endpoint, {
    ...options,
    credentials: "include",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: "Request failed" }));
    throw new Error(error.error || "Request failed");
  }
  if (response.status === 204) return null;
  return response.json();
}

type AuthContextType = {
  user: AuthUser | null;
  memberships: OrganizationMembership[];
  activeOrgId: string | null;
  role: "platform_admin" | "admin" | "salesperson" | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: () => void;
  logout: () => void;
  switchOrg: (organizationId: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Fetch user data
  const { data: user, isLoading: userLoading } = useQuery<AuthUser>({
    queryKey: ["/api/auth/user"],
    queryFn: async () => {
      const data = await fetchAPI("/api/auth/user");
      return data?.user || data;
    },
    retry: false,
  });

  // Fetch user's organization memberships
  const { data: memberships = [], isLoading: membershipsLoading } = useQuery<OrganizationMembership[]>({
    queryKey: ["/api/org/memberships"],
    queryFn: () => fetchAPI("/api/org/memberships"),
    enabled: Boolean(user),
  });

  // Fetch active organization
  const { data: activeOrgData, isLoading: activeOrgLoading, refetch: refetchActiveOrg } = useQuery<{ organizationId: string }>({
    queryKey: ["/api/org/active"],
    queryFn: () => fetchAPI("/api/org/active"),
    enabled: Boolean(user),
  });

  // Determine active organization ID (either from active org or first membership)
  let activeOrgId: string | null = null;
  let role: "platform_admin" | "admin" | "salesperson" | null = null;

  if (activeOrgData?.organizationId) {
    activeOrgId = activeOrgData.organizationId;
    // Find role from memberships
    const membership = memberships.find(m => m.organizationId === activeOrgId);
    role = membership?.role || null;
  } else if (memberships.length > 0) {
    // Fallback to first membership if no active org set
    activeOrgId = memberships[0].organizationId;
    role = memberships[0].role;
  }

  const isLoading = Boolean(userLoading || (user && (membershipsLoading || activeOrgLoading)));
  const isAuthenticated = Boolean(user);

  const login = () => {
    // Include current path as redirect parameter so users return to their intended destination
    const currentPath = window.location.pathname;
    const redirect = currentPath !== '/' && currentPath !== '/login' 
      ? `?redirect=${encodeURIComponent(currentPath)}` 
      : '';
    window.location.href = `/login${redirect}`;
  };

  const logout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      window.location.href = "/login";
    } catch (error) {
      console.error("Logout error:", error);
      window.location.href = "/login";
    }
  };

  const switchOrg = async (organizationId: string) => {
    const response = await fetch("/api/org/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId }),
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error("Failed to switch organization");
    }

    // Refetch active org to update context
    await refetchActiveOrg();
    
    // Reload page to refresh all org-scoped data
    window.location.reload();
  };

  return (
    <AuthContext.Provider
      value={{
        user: user || null,
        memberships,
        activeOrgId,
        role,
        isLoading,
        isAuthenticated,
        login,
        logout,
        switchOrg,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
