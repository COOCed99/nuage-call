import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Phone, Search, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/providers/AuthProvider";
import { useNumberAssignments } from "@/lib/api";

type Available = { phoneNumber: string; friendlyName: string };

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`/api${path}`, { credentials: "include", ...init });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || body?.message || "Request failed");
  return body;
}

const pretty = (e164: string) => {
  const d = e164.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : e164;
};

/** Search by area code and pick a number. With `replace`, swaps out that number. */
export function ChooseNumberDialog({
  open, onOpenChange, replace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  replace?: { id: string; phoneNumber: string } | null;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [areaCode, setAreaCode] = useState("");
  const [results, setResults] = useState<Available[] | null>(null);
  const [searching, setSearching] = useState(false);

  const search = async () => {
    if (!/^\d{3}$/.test(areaCode)) {
      toast({ title: "Enter a 3-digit area code", variant: "destructive" });
      return;
    }
    setSearching(true);
    try {
      setResults(await api(`/twilio/search?areaCode=${areaCode}`));
    } catch (err: any) {
      toast({ title: "Search failed", description: err.message, variant: "destructive" });
    } finally {
      setSearching(false);
    }
  };

  const claim = useMutation({
    mutationFn: (phoneNumber: string) =>
      api("/numbers/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber, replaceAssignmentId: replace?.id }),
      }),
    onSuccess: (_d, phoneNumber) => {
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
      toast({
        title: replace ? "Number changed" : "Your number is ready",
        description: replace
          ? `${pretty(phoneNumber)} replaces ${pretty(replace.phoneNumber)}, which was released.`
          : `${pretty(phoneNumber)} is yours. You can call from it now.`,
      });
      setResults(null);
      setAreaCode("");
      onOpenChange(false);
    },
    onError: (err: any) => toast({ title: "Could not get that number", description: err.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{replace ? `Change ${pretty(replace.phoneNumber)}` : "Choose your phone number"}</DialogTitle>
          <DialogDescription>
            {replace
              ? "Pick the new number. The old one is released right away and can't be recovered."
              : "Pick a local number for calling and texting. Your plan includes one per user."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input
            inputMode="numeric"
            maxLength={3}
            placeholder="Area code, e.g. 909"
            value={areaCode}
            onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && search()}
            data-testid="input-choose-area-code"
          />
          <Button onClick={search} disabled={searching} data-testid="button-choose-search">
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          </Button>
        </div>
        {results && results.length === 0 && (
          <p className="text-sm text-muted-foreground">No numbers left in {areaCode}. Try a nearby area code.</p>
        )}
        {results && results.length > 0 && (
          <div className="max-h-72 overflow-y-auto divide-y rounded-md border">
            {results.map((n) => (
              <div key={n.phoneNumber} className="flex items-center justify-between px-3 py-2">
                <span className="font-medium">{pretty(n.phoneNumber)}</span>
                <Button
                  size="sm"
                  disabled={claim.isPending}
                  onClick={() => claim.mutate(n.phoneNumber)}
                  data-testid={`button-choose-${n.phoneNumber}`}
                >
                  {claim.isPending && claim.variables === n.phoneNumber ? <Loader2 className="w-4 h-4 animate-spin" /> : "Choose"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Dashboard prompt shown until the signed-in user has their own number. */
export function ChooseNumberCard() {
  const { activeOrgId, memberships, role } = useAuth();
  const { data: numbers, isLoading } = useNumberAssignments(activeOrgId);
  const [open, setOpen] = useState(false);
  const membershipId = memberships.find((m) => m.organizationId === activeOrgId)?.id;
  if (isLoading || !membershipId || !Array.isArray(numbers)) return null;
  const mine = numbers.filter((n: any) => n.membershipId === membershipId);
  if (mine.length > 0) return null;

  return (
    <Card className="border-primary/40" data-testid="card-choose-number">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Phone className="w-5 h-5" /> Choose your phone number</CardTitle>
        <CardDescription>
          Pick a local number to start calling from HubSpot. It takes a few seconds.
          {(role === "admin" || role === "platform_admin") && (
            <> To text customers, also <Link href="/texting" className="underline">register for texting</Link>.</>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button onClick={() => setOpen(true)} data-testid="button-open-choose-number">Choose a number</Button>
        <ChooseNumberDialog open={open} onOpenChange={setOpen} />
      </CardContent>
    </Card>
  );
}
