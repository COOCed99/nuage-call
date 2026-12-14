import { describe, it, expect, vi } from "vitest";
import { BackgroundLookupCache } from "../server/background-lookup-cache";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

describe("background conversation contact enrichment", () => {
  it("returns without waiting for a slow CRM and deduplicates concurrent refreshes", async () => {
    let finish!: (value: string) => void;
    const lookup = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    const cache = new BackgroundLookupCache<string>();
    expect(cache.getOrSchedule("org:phone", lookup)).toBeUndefined();
    expect(cache.getOrSchedule("org:phone", lookup)).toBeUndefined();
    expect(lookup).not.toHaveBeenCalled();
    await tick();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(cache.isSettledOrPending("org:phone")).toBe(true);
    finish("Contact name");
    await tick();
    expect(cache.getOrSchedule("org:phone", lookup)).toBe("Contact name");
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("caches misses and permits a retry after their TTL", async () => {
    let now = 1000;
    const cache = new BackgroundLookupCache<string>({ now: () => now, missTtlMs: 100 });
    const lookup = vi.fn(async () => null);
    cache.getOrSchedule("missing", lookup);
    await tick();
    expect(cache.getOrSchedule("missing", lookup)).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(1);
    now += 101;
    expect(cache.isSettledOrPending("missing")).toBe(false);
    cache.getOrSchedule("missing", lookup);
    await tick();
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("backs off failed lookups instead of retrying on every refresh", async () => {
    let now = 1000;
    const onError = vi.fn();
    const cache = new BackgroundLookupCache<string>({ now: () => now, errorTtlMs: 50, onError });
    const lookup = vi.fn(async () => { throw new Error("CRM unavailable"); });
    cache.getOrSchedule("failed", lookup);
    await tick();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(cache.getOrSchedule("failed", lookup)).toBeNull();
    now += 51;
    cache.getOrSchedule("failed", lookup);
    await tick();
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("uses a single worker and rejects excess queued work", async () => {
    let finish!: (value: string) => void;
    const first = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    const second = vi.fn(async () => "second");
    const overflow = vi.fn(async () => "overflow");
    const cache = new BackgroundLookupCache<string>({ maxPending: 2 });
    cache.getOrSchedule("first", first);
    cache.getOrSchedule("second", second);
    cache.getOrSchedule("third", overflow);
    await tick();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(overflow).not.toHaveBeenCalled();
    finish("first");
    await tick();
    expect(second).toHaveBeenCalledTimes(1);
    expect(overflow).not.toHaveBeenCalled();
  });

  it("keeps results separate for different organization/portal scopes", async () => {
    const cache = new BackgroundLookupCache<string>();
    cache.getOrSchedule("org-a:portal-a:phone", async () => "A");
    cache.getOrSchedule("org-b:portal-b:phone", async () => "B");
    await tick();
    expect(cache.getOrSchedule("org-a:portal-a:phone", async () => "wrong")).toBe("A");
    expect(cache.getOrSchedule("org-b:portal-b:phone", async () => "wrong")).toBe("B");
  });

  it("aborts overdue requests and continues with the next lookup", async () => {
    const cache = new BackgroundLookupCache<string>({ timeoutMs: 10 });
    const slow = vi.fn((signal: AbortSignal) => new Promise<string>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    const next = vi.fn(async () => "next");
    cache.getOrSchedule("slow", slow);
    cache.getOrSchedule("next", next);
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(next).toHaveBeenCalledTimes(1);
    expect(cache.getOrSchedule("slow", slow)).toBeNull();
  });

  it("bounds cached entries while still allowing evicted entries to retry", async () => {
    const cache = new BackgroundLookupCache<string>({ maxCached: 1 });
    const first = vi.fn(async () => "first");
    cache.getOrSchedule("first", first);
    cache.getOrSchedule("second", async () => "second");
    await tick();
    expect(cache.isSettledOrPending("first")).toBe(false);
    expect(cache.isSettledOrPending("second")).toBe(true);
    cache.getOrSchedule("first", first);
    await tick();
    expect(first).toHaveBeenCalledTimes(2);
  });
});
