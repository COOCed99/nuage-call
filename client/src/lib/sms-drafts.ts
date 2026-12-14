// Read storage only when a composer opens, never on each render or keystroke.
export function readSmsDraft(conversationId: string): string {
  try {
    const drafts = JSON.parse(localStorage.getItem("sms_drafts") || "{}");
    return typeof drafts?.[conversationId] === "string" ? drafts[conversationId] : "";
  } catch {
    return "";
  }
}

export function writeSmsDraft(conversationId: string, text: string): boolean {
  try {
    const parsed = JSON.parse(localStorage.getItem("sms_drafts") || "{}");
    const drafts = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    if (text) drafts[conversationId] = text;
    else delete drafts[conversationId];
    localStorage.setItem("sms_drafts", JSON.stringify(drafts));
    return true;
  } catch {
    return false;
  }
}
