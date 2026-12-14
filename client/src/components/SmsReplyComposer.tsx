import { useEffect, useRef, useState } from "react";
import { Image, Send } from "lucide-react";
import { toast } from "sonner";
import { useSendMessage } from "@/lib/api";
import { readSmsDraft, writeSmsDraft } from "@/lib/sms-drafts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FileUploadButton } from "@/components/FileUploadButton";

type Props = {
  conversationId: string;
  phoneNumber: string;
  contactName?: string;
  fromNumber: string;
  portalId: string;
};

// Keep typing state here: it must not rerender the inbox or message history.
export function SmsReplyComposer({ conversationId, phoneNumber, contactName, fromNumber, portalId }: Props) {
  const [text, setText] = useState(() => readSmsDraft(conversationId));
  const [mediaUrl, setMediaUrl] = useState("");
  const latestText = useRef(text);
  const sending = useRef(false);
  const sendMessage = useSendMessage();
  const storageWarningShown = useRef(false);

  const saveDraft = (value: string) => {
    if (!writeSmsDraft(conversationId, value) && !storageWarningShown.current) {
      storageWarningShown.current = true;
      toast.error("Your browser could not save this draft. Keep this page open until you send it.");
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(text), 400);
    return () => window.clearTimeout(timer);
  }, [text, conversationId]);

  useEffect(() => {
    const flush = () => saveDraft(latestText.current);
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [conversationId]);

  const send = async () => {
    if (sending.current) return;
    if ((!text.trim() && !mediaUrl) || !fromNumber) {
      toast.error("Please enter a message and select a number");
      return;
    }
    sending.current = true;
    const sentText = text;
    const sentMedia = mediaUrl;
    try {
      await sendMessage.mutateAsync({
        conversationId,
        data: {
          fromNumber,
          toNumber: phoneNumber,
          body: sentText || (sentMedia ? "📷" : ""),
          portalId,
          ...(sentMedia ? { mediaUrls: [{ url: sentMedia, contentType: "image/jpeg" }] } : {}),
        },
      });
      // Do not discard a new draft typed while the send request was in flight.
      if (latestText.current === sentText) {
        latestText.current = "";
        setText("");
        saveDraft("");
      }
      setMediaUrl(current => current === sentMedia ? "" : current);
      toast.success("Message sent");
    } catch {
      toast.error("Failed to send message");
    } finally {
      sending.current = false;
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor="reply-message" className="text-base font-semibold">
        Message to {contactName || phoneNumber}
      </Label>
      <div className="flex items-center gap-2 mb-1">
        <FileUploadButton onUploadComplete={url => {
          setMediaUrl(url);
          toast.success("File uploaded and ready to send");
        }} accept="image/*,video/*" maxSizeMB={10} />
        {mediaUrl && (
          <div className="flex items-center gap-1">
            <Image className="w-4 h-4 text-green-600" />
            <span className="text-xs text-green-600">Attached</span>
            <Button variant="ghost" size="sm" className="h-5 px-1 text-xs" onClick={() => setMediaUrl("")}>Clear</Button>
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <Textarea id="reply-message" value={text} onChange={event => {
          latestText.current = event.target.value;
          setText(event.target.value);
        }} onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
          }
        }} placeholder="Type a message... (Press Enter to send, Shift+Enter for new line)"
          className="min-h-[100px] max-h-[200px] resize-y" data-testid="input-reply-message" />
        <Button onClick={() => void send()} disabled={sendMessage.isPending} data-testid="button-send-reply">
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
