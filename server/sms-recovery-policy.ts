// Fixed outage window, in UTC. October 5 started at 07:00 UTC in Los Angeles.
export const RECOVERY_START = new Date("2026-10-05T07:00:00Z");
export const RECOVERY_END = new Date("2026-10-06T14:36:54.121Z");
export const RECOVERY_EXPIRES = new Date("2026-10-13T14:36:54.121Z");

export interface RecoveryCandidate {
  sid: string;
  direction: string;
  from: string;
  to: string;
  body: string | null;
  dateSent: Date | null;
  dateCreated: Date;
  numMedia: string;
}

export function selectRecoveryCandidates<T extends RecoveryCandidate>(
  messages: T[],
  assignedNumbers: Set<string>,
  existingSids: Set<string>,
): T[] {
  const seen = new Set(existingSids);
  return messages
    .filter((message) => {
      const timestamp = message.dateSent || message.dateCreated;
      if (
        message.direction !== "inbound" ||
        !assignedNumbers.has(message.to) ||
        timestamp < RECOVERY_START ||
        timestamp > RECOVERY_END ||
        seen.has(message.sid)
      ) return false;
      seen.add(message.sid);
      return true;
    })
    .sort((a, b) =>
      (a.dateSent || a.dateCreated).getTime() - (b.dateSent || b.dateCreated).getTime()
    );
}
