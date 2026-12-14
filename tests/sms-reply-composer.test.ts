// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SmsReplyComposer } from "../client/src/components/SmsReplyComposer";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
  useSendMessage: () => ({ mutateAsync: mocks.send, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/components/FileUploadButton", () => ({
  FileUploadButton: ({ onUploadComplete }: any) => h("button", {
    "data-testid": "upload",
    onClick: () => onUploadComplete("/test-image.jpg"),
  }, "Upload"),
}));

let root: Root;
let host: HTMLDivElement;
const props = {
  conversationId: "thread-one",
  phoneNumber: "+15555550001",
  fromNumber: "+15555550002",
  portalId: "portal-one",
};
const render = async (id = props.conversationId) => {
  await act(async () => root.render(h(SmsReplyComposer, { ...props, conversationId: id, key: id })));
};
const type = async (value: string) => {
  const input = host.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const clickSend = async () => {
  await act(async () => (host.querySelector('[data-testid="button-send-reply"]') as HTMLButtonElement).click());
};

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  localStorage.clear();
  mocks.send.mockReset().mockResolvedValue({});
  mocks.success.mockClear();
  mocks.error.mockClear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SMS typing and draft regressions", () => {
  it("does not rerender the containing inbox or touch storage on each keystroke", async () => {
    let inboxRenders = 0;
    function Inbox() {
      inboxRenders++;
      return h("div", null,
        h("div", null, ...Array.from({ length: 1000 }, (_, index) => h("span", { key: index }, `Conversation ${index}`))),
        h(SmsReplyComposer, props));
    }
    await act(async () => root.render(h(Inbox)));
    const reads = vi.spyOn(Storage.prototype, "getItem");
    const writes = vi.spyOn(Storage.prototype, "setItem");
    for (const value of ["h", "he", "hel", "hell", "hello"]) await type(value);
    expect(host.querySelector("textarea")!.value).toBe("hello");
    expect(inboxRenders).toBe(1);
    expect(reads).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(400));
    expect(writes).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("sms_drafts")!)).toEqual({ "thread-one": "hello" });
  });

  it("flushes when switching threads and restores both drafts", async () => {
    await render();
    await type("First draft");
    await render("thread-two");
    expect(host.querySelector("textarea")!.value).toBe("");
    await type("Second draft");
    await render();
    expect(host.querySelector("textarea")!.value).toBe("First draft");
    expect(JSON.parse(localStorage.getItem("sms_drafts")!)).toEqual({
      "thread-one": "First draft", "thread-two": "Second draft",
    });
  });

  it("flushes a pending draft when leaving the page", async () => {
    await render();
    await type("Keep this");
    window.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(localStorage.getItem("sms_drafts")!)[props.conversationId]).toBe("Keep this");
  });

  it("sends the selected number, recipient and portal, then clears only this draft", async () => {
    localStorage.setItem("sms_drafts", JSON.stringify({ "other-thread": "Do not erase" }));
    await render();
    await type("Message body");
    await clickSend();
    expect(mocks.send).toHaveBeenCalledWith({
      conversationId: props.conversationId,
      data: { fromNumber: props.fromNumber, toNumber: props.phoneNumber, portalId: props.portalId, body: "Message body" },
    });
    expect(host.querySelector("textarea")!.value).toBe("");
    expect(JSON.parse(localStorage.getItem("sms_drafts")!)).toEqual({ "other-thread": "Do not erase" });
  });

  it("retains text when sending fails", async () => {
    mocks.send.mockRejectedValue(new Error("network error"));
    await render();
    await type("Retry me");
    await clickSend();
    expect(host.querySelector("textarea")!.value).toBe("Retry me");
    expect(mocks.error).toHaveBeenCalledWith("Failed to send message");
  });

  it("does not duplicate sends or erase text typed while a send is in flight", async () => {
    let resolve!: (value: unknown) => void;
    mocks.send.mockImplementation(() => new Promise(done => { resolve = done; }));
    await render();
    await type("First message");
    await clickSend();
    await clickSend();
    expect(mocks.send).toHaveBeenCalledTimes(1);
    await type("Next message");
    await act(async () => resolve({}));
    expect(host.querySelector("textarea")!.value).toBe("Next message");
    await act(async () => vi.advanceTimersByTime(400));
    expect(JSON.parse(localStorage.getItem("sms_drafts")!)[props.conversationId]).toBe("Next message");
  });

  it("allows media-only sends and Enter, but not Shift+Enter", async () => {
    await render();
    await act(async () => (host.querySelector('[data-testid="upload"]') as HTMLButtonElement).click());
    const input = host.querySelector("textarea")!;
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })));
    expect(mocks.send).not.toHaveBeenCalled();
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ mediaUrls: [{ url: "/test-image.jpg", contentType: "image/jpeg" }] }),
    }));
  });

  it("keeps typing usable and warns if browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    await render();
    await type("Still editable");
    await act(async () => vi.advanceTimersByTime(400));
    expect(host.querySelector("textarea")!.value).toBe("Still editable");
    expect(mocks.error).toHaveBeenCalledTimes(1);
  });
});
