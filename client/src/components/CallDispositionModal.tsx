import { useState, useEffect, useRef } from "react";
import { useSoftphone } from "@/providers/SoftphoneProvider";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export function CallDispositionModal() {
  const {
    callState,
    callDuration,
    remoteNumber,
    remoteContact,
    incomingCallerNumber,
    selectedPortal,
    pendingCallContact,
    setPendingCallContact,
  } = useSoftphone();

  const [dispositionModalOpen, setDispositionModalOpen] = useState(false);
  const [dispositionData, setDispositionData] = useState({
    outcome: "",
    notes: "",
    duration: 0,
    contactId: "",
    contactName: "",
    phoneNumber: "",
    portalId: "",
  });
  const [isSavingDisposition, setIsSavingDisposition] = useState(false);

  const prevCallStateRef = useRef<string>("idle");
  const lastCallDurationRef = useRef<number>(0);
  const lastRemoteNumberRef = useRef<string>("");
  const lastRemoteContactRef = useRef<any>(null);

  useEffect(() => {
    if (callState === "active") {
      lastCallDurationRef.current = callDuration;
      if (remoteNumber) {
        lastRemoteNumberRef.current = remoteNumber;
      }
      if (remoteContact) {
        lastRemoteContactRef.current = remoteContact;
      } else if (pendingCallContact && !lastRemoteContactRef.current) {
        lastRemoteContactRef.current = pendingCallContact;
      }
    }
  }, [callState, callDuration, remoteNumber, remoteContact, pendingCallContact]);

  useEffect(() => {
    const wasInCall = prevCallStateRef.current === "active";
    const isNowIdle = callState === "idle";

    if (wasInCall && isNowIdle) {
      const finalDuration = lastCallDurationRef.current;
      const phoneNumber =
        lastRemoteNumberRef.current || incomingCallerNumber || "";
      const contact = lastRemoteContactRef.current || pendingCallContact;

      if (finalDuration >= 1 && selectedPortal) {
        const contactName =
          contact?.properties?.firstname && contact?.properties?.lastname
            ? `${contact.properties.firstname} ${contact.properties.lastname}`.trim()
            : contact?.properties?.firstname || "Unknown Contact";

        setDispositionData({
          outcome: "",
          notes: "",
          duration: finalDuration,
          contactId: contact?.id || "",
          contactName: contactName,
          phoneNumber: phoneNumber,
          portalId: selectedPortal,
        });
        setDispositionModalOpen(true);
      }

      lastCallDurationRef.current = 0;
      lastRemoteNumberRef.current = "";
      lastRemoteContactRef.current = null;
      setPendingCallContact(null);
    }

    prevCallStateRef.current = callState;
  }, [callState, selectedPortal, incomingCallerNumber, pendingCallContact, setPendingCallContact]);

  async function handleSaveDisposition() {
    if (!dispositionData.outcome) {
      toast.error("Please select a call outcome");
      return;
    }

    setIsSavingDisposition(true);

    try {
      const response = await fetch(
        `/api/portals/${dispositionData.portalId}/calls/log`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            contactId: dispositionData.contactId,
            phoneNumber: dispositionData.phoneNumber,
            duration: dispositionData.duration,
            outcome: dispositionData.outcome,
            notes: dispositionData.notes,
          }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to log call");
      }

      toast.success("Call logged to HubSpot successfully");
      setDispositionModalOpen(false);
    } catch (error: any) {
      console.error("Failed to log call:", error);
      toast.error(error.message || "Failed to log call to HubSpot");
    } finally {
      setIsSavingDisposition(false);
    }
  }

  function handleSkipDisposition() {
    setDispositionModalOpen(false);
  }

  return (
    <Dialog open={dispositionModalOpen} onOpenChange={setDispositionModalOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Log Call</DialogTitle>
          <DialogDescription>
            Record the outcome of your call with{" "}
            {dispositionData.contactName || dispositionData.phoneNumber}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="flex justify-between items-center text-sm">
            <div>
              <p className="font-medium">
                {dispositionData.contactName || "Unknown"}
              </p>
              <p className="text-muted-foreground">
                {dispositionData.phoneNumber}
              </p>
            </div>
            <div className="text-right text-muted-foreground">
              {Math.floor(dispositionData.duration / 60)}:
              {String(dispositionData.duration % 60).padStart(2, "0")}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Call Outcome</Label>
            <Select
              value={dispositionData.outcome}
              onValueChange={(value) =>
                setDispositionData((prev) => ({ ...prev, outcome: value }))
              }
            >
              <SelectTrigger data-testid="select-outcome">
                <SelectValue placeholder="Select outcome..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CONNECTED">Connected</SelectItem>
                <SelectItem value="LEFT_VOICEMAIL">Left Voicemail</SelectItem>
                <SelectItem value="NO_ANSWER">No Answer</SelectItem>
                <SelectItem value="BUSY">Busy</SelectItem>
                <SelectItem value="WRONG_NUMBER">Wrong Number</SelectItem>
                <SelectItem value="SCHEDULED_CALLBACK">
                  Scheduled Callback
                </SelectItem>
                <SelectItem value="NOT_INTERESTED">Not Interested</SelectItem>
                <SelectItem value="QUALIFIED">Qualified</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Notes (optional)</Label>
            <Textarea
              placeholder="Add notes about the call..."
              value={dispositionData.notes}
              onChange={(e) =>
                setDispositionData((prev) => ({
                  ...prev,
                  notes: e.target.value,
                }))
              }
              data-testid="input-notes"
            />
          </div>
        </div>

        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1"
            onClick={handleSkipDisposition}
            data-testid="button-skip-disposition"
          >
            Skip
          </Button>
          <Button
            className="flex-1"
            onClick={handleSaveDisposition}
            disabled={isSavingDisposition || !dispositionData.outcome}
            data-testid="button-save-disposition"
          >
            {isSavingDisposition ? "Saving..." : "Log to HubSpot"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
