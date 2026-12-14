// A bounded, single-worker queue. getOrSchedule never waits for external I/O.
// Cache misses and failures too, so page refreshes cannot create a retry storm.
export class BackgroundLookupCache<T> {
  private cache = new Map<string, { value: T | null; expires: number }>();
  private pending = new Set<string>();
  private queue: Array<{ key: string; task: (signal: AbortSignal) => Promise<T | null> }> = [];
  private running = false;

  constructor(private options: {
    now?: () => number;
    successTtlMs?: number;
    missTtlMs?: number;
    errorTtlMs?: number;
    timeoutMs?: number;
    maxPending?: number;
    maxCached?: number;
    onError?: (error: unknown) => void;
  } = {}) {}

  isSettledOrPending(key: string): boolean {
    const now = this.options.now?.() ?? Date.now();
    return this.pending.has(key) || (this.cache.get(key)?.expires ?? 0) > now;
  }

  getOrSchedule(key: string, task: (signal: AbortSignal) => Promise<T | null>): T | null | undefined {
    const now = this.options.now?.() ?? Date.now();
    const entry = this.cache.get(key);
    if (entry && entry.expires > now) return entry.value;
    if (entry) this.cache.delete(key);
    if (this.pending.has(key) || this.pending.size >= (this.options.maxPending ?? 64)) return undefined;
    this.pending.add(key);
    this.queue.push({ key, task });
    if (!this.running) {
      this.running = true;
      setImmediate(() => { void this.drain(); });
    }
    return undefined;
  }

  private async drain(): Promise<void> {
    try {
      while (this.queue.length) {
        const job = this.queue.shift()!;
        let value: T | null = null;
        let ttl = this.options.missTtlMs ?? 5 * 60_000;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 5000);
        try {
          // Tasks must pass the signal to their external requests.
          value = await job.task(controller.signal);
          if (value) ttl = this.options.successTtlMs ?? 10 * 60_000;
        } catch (error) {
          ttl = this.options.errorTtlMs ?? 30_000;
          this.options.onError?.(error);
        } finally {
          clearTimeout(timer);
          this.pending.delete(job.key);
        }
        while (this.cache.size >= (this.options.maxCached ?? 2048)) {
          this.cache.delete(this.cache.keys().next().value!);
        }
        this.cache.set(job.key, {
          value, expires: (this.options.now?.() ?? Date.now()) + ttl,
        });
      }
    } finally {
      this.running = false;
    }
  }
}
