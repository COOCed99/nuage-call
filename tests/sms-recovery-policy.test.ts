import { describe, expect, it } from "vitest";
import {
  RECOVERY_START, RECOVERY_END, selectRecoveryCandidates, type RecoveryCandidate,
} from "../server/sms-recovery-policy";

const number = "+12065550100";
const candidate = (overrides: Partial<RecoveryCandidate> = {}): RecoveryCandidate => ({
  sid: "SM-test", direction: "inbound", from: "+12065550101", to: number,
  body: "Original message", dateSent: new Date("2026-10-05T20:00:00Z"),
  dateCreated: new Date("2026-10-05T20:00:00Z"), numMedia: "0", ...overrides,
});
const select = (items: RecoveryCandidate[], existing = new Set<string>()) =>
  selectRecoveryCandidates(items, new Set([number]), existing);

describe("outage SMS import policy", () => {
  it("includes the complete Los Angeles outage day, including exact bounds", () => {
    expect(select([
      candidate({ sid: "start", dateSent: RECOVERY_START }),
      candidate({ sid: "end", dateSent: RECOVERY_END }),
    ])).toHaveLength(2);
  });
  it("excludes messages outside the fixed recovery period", () => {
    expect(select([
      candidate({ dateSent: new Date(RECOVERY_START.getTime() - 1) }),
      candidate({ dateSent: new Date(RECOVERY_END.getTime() + 1) }),
    ])).toHaveLength(0);
  });
  it("never selects outgoing messages", () => {
    expect(select([candidate({ direction: "outbound-api" })])).toHaveLength(0);
  });
  it("ignores unassigned destination numbers", () => {
    expect(select([candidate({ to: "+12065550999" })])).toHaveLength(0);
  });
  it("skips stored SIDs and duplicate Twilio records", () => {
    expect(select([candidate(), candidate()], new Set(["SM-test"]))).toHaveLength(0);
    expect(select([candidate(), candidate()])).toHaveLength(1);
  });
  it("preserves empty-body MMS and original chronological order", () => {
    const mms = candidate({ sid: "mms", body: "", numMedia: "1" });
    const earlier = candidate({ sid: "early", dateSent: RECOVERY_START });
    expect(select([mms, earlier]).map(m => m.sid)).toEqual(["early", "mms"]);
  });
  it("uses the creation timestamp when Twilio has no sent timestamp", () => {
    expect(select([candidate({ dateSent: null })])).toHaveLength(1);
  });
});
