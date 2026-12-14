import { createContext, useContext, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./AuthProvider";

interface NotificationCounts {
  missedCalls: number;
  unreadSms: number;
}

interface NotificationContextType {
  counts: NotificationCounts;
  isLoading: boolean;
  refetch: () => void;
}

const NotificationContext = createContext<NotificationContextType>({
  counts: { missedCalls: 0, unreadSms: 0 },
  isLoading: false,
  refetch: () => {},
});

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { activeOrgId, isAuthenticated } = useAuth();

  const { data: counts = { missedCalls: 0, unreadSms: 0 }, isLoading, refetch } = useQuery<NotificationCounts>({
    queryKey: ["/api/notifications/counts", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/notifications/counts");
      if (!response.ok) {
        return { missedCalls: 0, unreadSms: 0 };
      }
      return response.json();
    },
    enabled: Boolean(activeOrgId) && isAuthenticated,
    refetchInterval: 30000,
    staleTime: 10000,
  });

  return (
    <NotificationContext.Provider value={{ counts, isLoading, refetch }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}
