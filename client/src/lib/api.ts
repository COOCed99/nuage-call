import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Portal,
  InsertPortal,
  User,
  InsertUser,
  PortalUser,
  InsertPortalUser,
  NumberAssignment,
  InsertNumberAssignment,
  UsageLog,
  BillingConfig,
  InsertBillingConfig,
  CallEvent,
  SmsEvent,
  RoutingRule,
  InsertRoutingRule,
} from "@shared/schema";

// Fetch helpers
async function fetchAPI(endpoint: string, options?: RequestInit) {
  const response = await fetch(`/api${endpoint}`, {
    ...options,
    credentials: "include", // Include session cookies
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: "Request failed" }));
    throw new Error(error.error || "Request failed");
  }
  if (response.status === 204) return null;
  return response.json();
}

// ===== PORTALS =====
export function usePortals(activeOrgId?: string | null) {
  return useQuery({
    queryKey: ["portals", activeOrgId],
    queryFn: () => fetchAPI("/portals"),
    enabled: Boolean(activeOrgId),
  });
}

export function useCreatePortal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: InsertPortal) =>
      fetchAPI("/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portals"] });
    },
  });
}

export function useUpdatePortal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<InsertPortal> }) =>
      fetchAPI(`/portals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portals"] });
    },
  });
}

export function useDeletePortal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchAPI(`/portals/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portals"] });
    },
  });
}

// ===== USERS =====
export function useUsers(organizationId?: string | null) {
  return useQuery({
    queryKey: ["/api/org/members", organizationId],
    queryFn: () => fetchAPI(`/org/${organizationId}/members`),
    enabled: Boolean(organizationId),
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: InsertUser) =>
      fetchAPI("/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, organizationId, data }: { membershipId: string; organizationId: string; data: { name?: string; email?: string; role?: string } }) =>
      fetchAPI(`/org/${organizationId}/members/${membershipId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/members", variables.organizationId] });
    },
  });
}

export function useDeleteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchAPI(`/users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

// ===== PORTAL USER MAPPINGS =====
export function usePortalUsers() {
  return useQuery({
    queryKey: ["portal-users"],
    queryFn: () => fetchAPI("/portal-users"),
  });
}

export function useCreatePortalUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: InsertPortalUser) =>
      fetchAPI("/portal-users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-users"] });
    },
  });
}

export function useDeletePortalUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchAPI(`/portal-users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-users"] });
    },
  });
}

// ===== NUMBER ASSIGNMENTS =====
export function useNumberAssignments(activeOrgId?: string | null) {
  return useQuery({
    queryKey: ["numbers", activeOrgId],
    queryFn: () => fetchAPI("/numbers"),
    enabled: Boolean(activeOrgId),
  });
}

export function useCreateNumberAssignment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: InsertNumberAssignment) =>
      fetchAPI("/numbers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
    },
  });
}

export function useUpdateNumberAssignment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<InsertNumberAssignment> }) =>
      fetchAPI(`/numbers/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
    },
  });
}

export function useDeleteNumberAssignment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchAPI(`/numbers/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
    },
  });
}

// ===== TWILIO PHONE NUMBERS =====
export function useTwilioNumbers(enabled: boolean = true) {
  return useQuery({
    queryKey: ["twilio", "numbers"],
    queryFn: () => fetchAPI("/twilio/numbers"),
    enabled,
    retry: false,
    staleTime: 0, // Always fetch fresh data
  });
}

export function useSearchTwilioNumbers(areaCode?: string) {
  return useQuery({
    queryKey: ["twilio", "search", areaCode],
    queryFn: () => {
      const params = new URLSearchParams();
      if (areaCode) params.append("areaCode", areaCode);
      return fetchAPI(`/twilio/search?${params.toString()}`);
    },
    enabled: false, // Only run when manually triggered
    retry: false,
  });
}

export function usePurchaseTwilioNumber() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (phoneNumber: string) =>
      fetchAPI("/twilio/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["twilio", "numbers"] });
    },
  });
}

// ===== USAGE LOGS =====
export function useUsageLogs(portalId?: string) {
  return useQuery({
    queryKey: ["usage-logs", portalId],
    queryFn: () => fetchAPI(`/usage-logs${portalId ? `?portalId=${portalId}` : ""}`),
  });
}

export function useUsageStats(startDate?: string, endDate?: string) {
  return useQuery({
    queryKey: ["usage-stats", startDate, endDate],
    queryFn: () => {
      const params = new URLSearchParams();
      if (startDate) params.append("startDate", startDate);
      if (endDate) params.append("endDate", endDate);
      return fetchAPI(`/usage-logs/stats?${params}`);
    },
  });
}

// ===== BILLING CONFIG =====
export function useBillingConfig() {
  return useQuery({
    queryKey: ["billing-config"],
    queryFn: () => fetchAPI("/billing-config"),
  });
}

export function useUpdateBillingConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<InsertBillingConfig>) =>
      fetchAPI("/billing-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["billing-config"] });
    },
  });
}

// ===== ORGANIZATION BILLING SETTINGS =====
export function useOrgBillingSettings(orgId?: string | null) {
  return useQuery({
    queryKey: ["org-billing-settings", orgId],
    queryFn: () => fetchAPI(`/org/${orgId}/billing-settings`),
    enabled: Boolean(orgId),
  });
}

// ===== TWILIO USAGE (Real costs from Twilio API) =====
// Platform admin only - shows master account usage across all organizations
export function useTwilioUsage(year?: number, month?: number) {
  const now = new Date();
  const queryYear = year ?? now.getFullYear();
  const queryMonth = month ?? (now.getMonth() + 1);
  
  return useQuery({
    queryKey: ["twilio-usage", queryYear, queryMonth],
    queryFn: () => fetchAPI(`/twilio/usage?year=${queryYear}&month=${queryMonth}`),
    enabled: year !== undefined && month !== undefined, // Only fetch when explicitly enabled
    retry: false, // Don't retry on 403 errors
  });
}

// ===== CALL EVENTS =====
export function useCallEvents(activeOrgId?: string | null, limit: number = 100) {
  return useQuery({
    queryKey: ["call-events", limit, activeOrgId],
    queryFn: () => fetchAPI(`/calls?limit=${limit}`),
    enabled: Boolean(activeOrgId),
  });
}

// ===== SMS EVENTS =====
export function useSmsEvents(activeOrgId?: string | null, limit: number = 100) {
  return useQuery({
    queryKey: ["sms-events", limit, activeOrgId],
    queryFn: () => fetchAPI(`/sms?limit=${limit}`),
    enabled: Boolean(activeOrgId),
  });
}

// ===== DASHBOARD STATS =====
export function useDashboardStats(activeOrgId?: string | null) {
  return useQuery({
    queryKey: ["dashboard-stats", activeOrgId],
    queryFn: () => fetchAPI(`/dashboard/stats${activeOrgId ? `?organizationId=${activeOrgId}` : ''}`),
    enabled: Boolean(activeOrgId),
  });
}

// ===== ROUTING RULES =====
export function useRoutingRules(brand?: string) {
  return useQuery({
    queryKey: ["routing-rules", brand],
    queryFn: () => fetchAPI(`/routing-rules${brand ? `?brand=${brand}` : ""}`),
  });
}

export function useRoutingRule(id: string) {
  return useQuery({
    queryKey: ["routing-rules", id],
    queryFn: () => fetchAPI(`/routing-rules/${id}`),
    enabled: !!id,
  });
}

export function useCreateRoutingRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: InsertRoutingRule) =>
      fetchAPI("/routing-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
    },
  });
}

export function useUpdateRoutingRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<InsertRoutingRule> }) =>
      fetchAPI(`/routing-rules/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
    },
  });
}

export function useDeleteRoutingRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      fetchAPI(`/routing-rules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
    },
  });
}

// ===== SOFTPHONE - CALLS & SMS =====

export function useMakeCall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { to: string; from: string; portalId?: string; userId?: string; record?: boolean }) =>
      fetchAPI("/calls/make", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["call-events"] });
    },
  });
}

export function useSendSms() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { to: string; from: string; message: string; portalId?: string; userId?: string; mediaUrl?: string[] }) =>
      fetchAPI("/sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["sms-events"] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      if (variables.portalId) {
        queryClient.invalidateQueries({ queryKey: ["conversations", variables.portalId] });
      }
    },
  });
}

export function useHangupCall() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (callSid: string) =>
      fetchAPI(`/calls/${callSid}/hangup`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["call-events"] });
    },
  });
}

export function useCallStatus(callSid: string | null) {
  return useQuery({
    queryKey: ["call-status", callSid],
    queryFn: () => (callSid ? fetchAPI(`/calls/${callSid}/status`) : null),
    enabled: !!callSid,
    refetchInterval: 2000,
  });
}

export async function getVoiceToken(phoneNumber: string, portalId?: string) {
  return fetchAPI("/voice/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phoneNumber, portalId }),
  });
}

export async function getAllVoiceTokens(): Promise<{
  tokens: Array<{
    membershipId: string;
    organizationId: string;
    identity: string;
    token: string;
    phoneNumber: string | null;
  }>;
}> {
  return fetchAPI("/voice/tokens-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
}

// ===== CONVERSATIONS & MESSAGES =====

export function useConversations(portalId?: string) {
  return useQuery({
    queryKey: ["conversations", portalId],
    queryFn: () => fetchAPI(`/conversations${portalId ? `?portalId=${portalId}` : ''}`),
  });
}

export function useConversation(id: string) {
  return useQuery({
    queryKey: ["conversations", id],
    queryFn: () => fetchAPI(`/conversations/${id}`),
    enabled: !!id,
  });
}

export function useMessages(conversationId: string, limit?: number) {
  return useQuery({
    queryKey: ["messages", conversationId, limit],
    queryFn: () => fetchAPI(`/conversations/${conversationId}/messages${limit ? `?limit=${limit}` : ''}`),
    enabled: !!conversationId,
  });
}

export function useSendMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ conversationId, data }: { conversationId: string; data: any }) =>
      fetchAPI(`/conversations/${conversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["messages", variables.conversationId] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      if (variables.data.portalId) {
        queryClient.invalidateQueries({ queryKey: ["conversations", variables.data.portalId] });
      }
    },
  });
}

export function useMarkConversationAsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: string) =>
      fetchAPI(`/conversations/${conversationId}/read`, {
        method: "PATCH",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

export function useMarkConversationAsUnread() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: string) =>
      fetchAPI(`/conversations/${conversationId}/unread`, {
        method: "PATCH",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
}

// ===== TEAMS =====
export function useTeams(activeOrgId?: string | null, portalId?: string) {
  return useQuery({
    queryKey: ["/api/teams", activeOrgId, portalId],
    queryFn: () => fetchAPI("/teams"),
    enabled: Boolean(activeOrgId),
  });
}
