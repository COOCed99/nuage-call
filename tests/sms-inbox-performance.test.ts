// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SmsPage from "../client/src/pages/sms";

const fixtures = vi.hoisted(() => {
  const memberships = [{ id: "membership", organizationId: "org", role: "admin" }];
  const numbers = [{ id: "number", phoneNumber: "+15555550002", brand: "Brand", membershipId: "membership" }];
  const portals = [{ id: "portal", organizationId: "org" }];
  const conversations = Array.from({ length: 1200 }, (_, index) => ({
    id: `thread-${index}`, contactName: `Contact ${index}`, phoneNumber: `+1555555${String(index).padStart(4, "0")}`,
    lastMessagePreview: `Message ${index}`, portalId: "portal", unreadCount: 0,
  }));
  return { memberships, numbers, portals, conversations, invalidate: vi.fn(), numberReads: vi.fn() };
});
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ activeOrgId: "org" }) }));
vi.mock("wouter", () => ({ useLocation: () => ["/sms", vi.fn()], useSearch: () => "" }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: fixtures.invalidate }),
  useQuery: ({ queryKey }: any) => ({
    isLoading: false,
    data: queryKey[0] === "/api/org/memberships" ? fixtures.memberships
      : queryKey[0] === "/api/portals" ? fixtures.portals
      : queryKey[0] === "conversations" ? fixtures.conversations : [],
  }),
}));
vi.mock("@/lib/api", () => ({
  useNumberAssignments: () => { fixtures.numberReads(); return { data: fixtures.numbers }; },
  useSendMessage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSendSms: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useMarkConversationAsRead: () => ({ mutate: vi.fn() }),
  useMarkConversationAsUnread: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/components/FileUploadButton", () => ({ FileUploadButton: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let root: Root;
let host: HTMLDivElement;
async function changeInput(selector: string, value: string) {
  const input = host.querySelector(selector)! as HTMLInputElement | HTMLTextAreaElement;
  await act(async () => {
    const prototype = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  sessionStorage.clear();
  fixtures.numberReads.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(h(SmsPage)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("bounds mounted rows, offers older conversations, and searches the full history", async () => {
  const rows = () => host.querySelectorAll('[data-testid^="conversation-thread-"]');
  expect(rows()).toHaveLength(100);
  await act(async () => (host.querySelector('[data-testid="button-load-more-conversations"]') as HTMLButtonElement).click());
  expect(rows()).toHaveLength(200);
  await changeInput('[data-testid="input-search-conversations"]', "Contact 1199");
  expect(rows()).toHaveLength(1);
  expect(host.querySelector('[data-testid="conversation-thread-1199"]')).not.toBeNull();
});

it("typing in an opened conversation does not rerender the full SMS page", async () => {
  await act(async () => (host.querySelector('[data-testid="conversation-thread-0"]') as HTMLElement).click());
  const pageRendersBeforeTyping = fixtures.numberReads.mock.calls.length;
  await changeInput('[data-testid="input-reply-message"]', "One");
  await changeInput('[data-testid="input-reply-message"]', "One two");
  await changeInput('[data-testid="input-reply-message"]', "One two three");
  expect(fixtures.numberReads.mock.calls.length).toBe(pageRendersBeforeTyping);
  expect((host.querySelector('[data-testid="input-reply-message"]') as HTMLTextAreaElement).value).toBe("One two three");
});
