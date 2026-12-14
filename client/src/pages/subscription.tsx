import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { usePermission } from "@/hooks/usePermission";
import { AlertTriangle, CreditCard, Phone, MessageSquare, Wallet } from "lucide-react";

type Plan = "starter" | "pro";
type Interval = "month" | "year";

const PLANS: Record<Plan, { name: string; month: number; year: number; minutes: number; texts: number; features: string[] }> = {
  starter: {
    name: "Starter", month: 29, year: 24, minutes: 1000, texts: 250,
    features: ["Call and text from HubSpot", "Calls, outcomes and texts logged to HubSpot", "Recording and voicemail", "1 local number per user"],
  },
  pro: {
    name: "Pro", month: 49, year: 39, minutes: 2500, texts: 1000,
    features: ["Everything in Starter", "Phone menu (IVR) and routing", "Ring groups and shared numbers", "Bulk texting and voicemail transcription"],
  },
};

interface Tx { id: string; kind: string; amountCents: number; balanceAfterCents: number; description: string | null; createdAt: string }
interface Summary {
  billed: boolean;
  stripeConfigured: boolean;
  stripeMode: "test" | "live" | null;
  plan?: Plan; planName?: string; interval?: Interval; status?: string;
  seats?: number; activeUsers?: number; period?: string;
  usage?: { minutes: number; texts: number; overageCents: number };
  allowance?: { minutes: number; texts: number };
  balanceCents?: number; hasCard?: boolean; hasCustomer?: boolean;
  autoTopupEnabled?: boolean; topupThresholdCents?: number; topupAmountCents?: number;
  lastTopupError?: string | null;
  transactions?: Tx[];
}

const money = (cents: number) =>
  (cents < 0 ? "−" : "") + "$" + (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function postJson(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || json.message || `Request failed (${res.status})`);
  return json;
}

const STATUS_LABEL: Record<string, string> = {
  active: "Active", past_due: "Payment overdue", incomplete: "No plan yet", canceled: "Canceled", exempt: "Managed by Nuage Concepts",
};

export default function Subscription() {
  const { toast } = useToast();
  const { isAdmin } = usePermission();
  const canManage = isAdmin();
  const [interval, setBillingInterval] = useState<Interval>("month");
  const [funds, setFunds] = useState("50");

  const { data, isLoading } = useQuery<Summary>({ queryKey: ["/api/subscription"] });

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("checkout") === "success") toast({ title: "Plan started", description: "Thanks! Your plan and usage balance will show here in a moment." });
    if (q.get("funds") === "success") toast({ title: "Funds added", description: "Your usage balance will update in a moment." });
    if (q.get("checkout") || q.get("funds")) {
      window.history.replaceState({}, "", "/subscription");
      const t = setTimeout(() => queryClient.invalidateQueries({ queryKey: ["/api/subscription"] }), 3000);
      return () => clearTimeout(t);
    }
  }, [toast]);

  const go = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown }) => postJson(url, body),
    onSuccess: (res: any) => {
      if (res?.url) { window.location.href = res.url; return; }
      queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
      toast({ title: "Saved" });
    },
    onError: (err: Error) => toast({ title: "Something went wrong", description: err.message, variant: "destructive" }),
  });

  const saveTopup = useMutation({
    mutationFn: (body: unknown) => apiRequest("PATCH", "/api/subscription/topup-settings", body),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/subscription"] }); toast({ title: "Top-up settings saved" }); },
    onError: (err: Error) => toast({ title: "Couldn't save", description: err.message, variant: "destructive" }),
  });

  if (isLoading || !data) {
    return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64 w-full" /></div>;
  }

  const header = (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-3xl font-bold tracking-tight">Plan &amp; billing</h1>
      {data.stripeMode === "test" && <Badge variant="outline" className="border-amber-500 text-amber-600">Stripe test mode</Badge>}
    </div>
  );

  if (!data.billed || data.status === "exempt") {
    return (
      <div className="space-y-6">
        {header}
        <Card>
          <CardHeader>
            <CardTitle>Managed account</CardTitle>
            <CardDescription>Your Nuage Call account is billed directly by Nuage Concepts. Contact us with any billing questions.</CardDescription>
          </CardHeader>
          <CardContent>
            <a className="text-blue-500 hover:underline" href="https://nuageconcepts.com/contact" target="_blank" rel="noopener noreferrer">Contact Nuage Concepts ↗</a>
          </CardContent>
        </Card>
      </div>
    );
  }

  const hasPlan = data.status === "active" || data.status === "past_due";

  // ------------------------------------------------------------ Choose a plan
  if (!hasPlan) {
    return (
      <div className="space-y-6">
        {header}
        {!data.stripeConfigured && (
          <Card className="border-amber-500/50"><CardContent className="pt-6 text-sm">Payments aren't switched on yet. You can keep using Nuage Call; we'll let you know when plans are available.</CardContent></Card>
        )}
        <p className="text-muted-foreground max-w-2xl">
          Choose a plan to start calling and texting. You pay per user, each user adds minutes and texts to your team's monthly total,
          and a $50 usage balance covers anything beyond your plan. No contract, cancel any time.
        </p>
        <div className="inline-flex rounded-lg border p-1" role="group">
          {(["month", "year"] as Interval[]).map((i) => (
            <button key={i} onClick={() => setBillingInterval(i)} data-testid={`button-interval-${i}`}
              className={`px-4 py-1.5 text-sm rounded-md ${interval === i ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
              {i === "month" ? "Monthly" : "Annual (save ~18%)"}
            </button>
          ))}
        </div>
        <div className="grid gap-6 md:grid-cols-2 max-w-4xl">
          {(Object.keys(PLANS) as Plan[]).map((id) => {
            const p = PLANS[id];
            return (
              <Card key={id} className={id === "pro" ? "border-primary" : ""}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">{p.name}{id === "pro" && <Badge>Most popular</Badge>}</CardTitle>
                  <div className="text-4xl font-bold">${interval === "month" ? p.month : p.year}<span className="text-base font-normal text-muted-foreground"> /user/month</span></div>
                  <CardDescription>{interval === "year" ? "Billed annually" : "Billed monthly"}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-sm rounded-md bg-muted p-3">Each user adds <strong>{p.minutes.toLocaleString()} minutes</strong> and <strong>{p.texts.toLocaleString()} texts</strong> a month to your team's total.</p>
                  <ul className="text-sm space-y-1 list-disc pl-5">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                  <Button className="w-full" disabled={!canManage || !data.stripeConfigured || go.isPending} data-testid={`button-choose-${id}`}
                    onClick={() => go.mutate({ url: "/api/subscription/checkout", body: { plan: id, interval } })}>
                    {canManage ? `Choose ${p.name}` : "Ask an admin to choose a plan"}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground">
          Your first payment includes the plan for {data.activeUsers ?? 1} active user{(data.activeUsers ?? 1) === 1 ? "" : "s"} and the $50 usage balance.
          Beyond your plan: 2¢ per minute or text.
        </p>
      </div>
    );
  }

  // ------------------------------------------------------------- Active plan
  const usage = data.usage!;
  const allowance = data.allowance!;
  const balance = data.balanceCents ?? 0;
  const low = balance < (data.topupThresholdCents ?? 1000);
  const pct = (used: number, total: number) => Math.min(100, total ? (used / total) * 100 : 0);
  const otherPlan: Plan = data.plan === "pro" ? "starter" : "pro";

  return (
    <div className="space-y-6">
      {header}

      {data.status === "past_due" && (
        <Card className="border-red-500/50"><CardContent className="pt-6 flex gap-3 text-sm"><AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          Your last plan payment failed. Update your card under Manage billing to avoid interruption.</CardContent></Card>
      )}
      {data.lastTopupError && (
        <Card className="border-red-500/50"><CardContent className="pt-6 flex gap-3 text-sm"><AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          The automatic top-up didn't go through: {data.lastTopupError}. Add funds or update your card.</CardContent></Card>
      )}
      {!data.lastTopupError && balance <= 0 && (usage.minutes >= allowance.minutes || usage.texts >= allowance.texts) && (
        <Card className="border-red-500/50"><CardContent className="pt-6 flex gap-3 text-sm"><AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          Your team has used this month's included usage and the balance is empty, so outgoing calls and texts are paused. Add funds to continue.</CardContent></Card>
      )}

      <Card>
        <CardContent className="pt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>Your plan includes a free 45-minute guided setup: we connect your numbers, routing and voicemail with you.</span>
          <a className="text-blue-500 hover:underline whitespace-nowrap" href="https://calendar.app.google/y1tVWoLEmFHAAnSz6" target="_blank" rel="noopener noreferrer" data-testid="link-book-setup">Book your setup ↗</a>
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardDescription>Plan</CardDescription>
            <CardTitle className="text-2xl">{data.planName} <span className="text-base font-normal text-muted-foreground">· {data.interval === "year" ? "annual" : "monthly"}</span></CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-1">
            <div>{data.seats} user{data.seats === 1 ? "" : "s"} · {STATUS_LABEL[data.status!] || data.status}</div>
            {data.activeUsers !== data.seats && <div className="text-muted-foreground">Updating to {data.activeUsers} active users</div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" />Minutes this month</CardDescription>
            <CardTitle className="text-2xl">{usage.minutes.toLocaleString()} <span className="text-base font-normal text-muted-foreground">of {allowance.minutes.toLocaleString()}</span></CardTitle>
          </CardHeader>
          <CardContent><Progress value={pct(usage.minutes, allowance.minutes)} /></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription className="flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" />Texts this month</CardDescription>
            <CardTitle className="text-2xl">{usage.texts.toLocaleString()} <span className="text-base font-normal text-muted-foreground">of {allowance.texts.toLocaleString()}</span></CardTitle>
          </CardHeader>
          <CardContent><Progress value={pct(usage.texts, allowance.texts)} /></CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Wallet className="w-5 h-5" />Usage balance</CardTitle>
            <CardDescription>Only used for minutes and texts beyond your plan (2¢ each). It never expires.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className={`text-4xl font-bold ${low ? "text-amber-600" : ""}`} data-testid="text-balance">{money(balance)}</div>
            {usage.overageCents > 0 && <p className="text-sm text-muted-foreground">{money(usage.overageCents)} used beyond your plan this month.</p>}
            {canManage && (
              <div className="flex items-end gap-2">
                <div className="space-y-1"><Label htmlFor="funds">Add funds ($)</Label>
                  <Input id="funds" type="number" min={10} max={1000} value={funds} onChange={(e) => setFunds(e.target.value)} className="w-28" /></div>
                <Button disabled={go.isPending} data-testid="button-add-funds"
                  onClick={() => go.mutate({ url: "/api/subscription/add-funds", body: { amountCents: Math.round(Number(funds) * 100) } })}>Add funds</Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Automatic top-up</CardTitle>
            <CardDescription>{data.hasCard ? "We charge your saved card when the balance runs low." : "Add a card under Manage billing to turn this on."}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <TopupForm data={data} disabled={!canManage || saveTopup.isPending} onSave={(b) => saveTopup.mutate(b)} />
          </CardContent>
        </Card>
      </div>

      {canManage && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><CreditCard className="w-5 h-5" />Manage billing</CardTitle>
            <CardDescription>Update your card, download invoices, or cancel.</CardDescription></CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button variant="outline" disabled={go.isPending} onClick={() => go.mutate({ url: "/api/subscription/portal" })} data-testid="button-portal">Manage billing</Button>
            <Button variant="outline" disabled={go.isPending} data-testid="button-switch-plan"
              onClick={() => { if (confirm(`Switch to ${PLANS[otherPlan].name}? Changes are prorated.`)) go.mutate({ url: "/api/subscription/change-plan", body: { plan: otherPlan, interval: data.interval } }); }}>
              Switch to {PLANS[otherPlan].name}
            </Button>
            <Button variant="outline" disabled={go.isPending}
              onClick={() => { const i: Interval = data.interval === "year" ? "month" : "year"; if (confirm(`Switch to ${i === "year" ? "annual" : "monthly"} billing? Changes are prorated.`)) go.mutate({ url: "/api/subscription/change-plan", body: { plan: data.plan, interval: i } }); }}>
              Switch to {data.interval === "year" ? "monthly" : "annual"}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Balance activity</CardTitle></CardHeader>
        <CardContent>
          {data.transactions && data.transactions.length > 0 ? (
            <Table>
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Balance</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.transactions.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{new Date(t.createdAt).toLocaleString()}</TableCell>
                    <TableCell>{t.description || t.kind}</TableCell>
                    <TableCell className={`text-right ${t.amountCents < 0 ? "" : "text-green-600"}`}>{t.amountCents > 0 ? "+" : ""}{money(t.amountCents)}</TableCell>
                    <TableCell className="text-right">{money(t.balanceAfterCents)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <p className="text-sm text-muted-foreground">No activity yet.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function TopupForm({ data, disabled, onSave }: { data: Summary; disabled: boolean; onSave: (b: unknown) => void }) {
  const [enabled, setEnabled] = useState(!!data.autoTopupEnabled);
  const [threshold, setThreshold] = useState(String((data.topupThresholdCents ?? 1000) / 100));
  const [amount, setAmount] = useState(String((data.topupAmountCents ?? 5000) / 100));
  return (
    <>
      <div className="flex items-center gap-3"><Switch checked={enabled} onCheckedChange={setEnabled} disabled={disabled} id="auto-topup" /><Label htmlFor="auto-topup">Top up automatically</Label></div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1"><Label>When below ($)</Label><Input type="number" min={0} value={threshold} onChange={(e) => setThreshold(e.target.value)} className="w-24" disabled={disabled} /></div>
        <div className="space-y-1"><Label>Add ($)</Label><Input type="number" min={10} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-24" disabled={disabled} /></div>
        <Button variant="outline" disabled={disabled}
          onClick={() => onSave({ autoTopupEnabled: enabled, topupThresholdCents: Math.round(Number(threshold) * 100), topupAmountCents: Math.round(Number(amount) * 100) })}>Save</Button>
      </div>
    </>
  );
}

// ------------------------------------------------------- Platform admin view --
interface AdminRow {
  organizationId: string; name: string; orgStatus: string; billed: boolean; status: string;
  plan: string | null; interval: string | null; seats: number | null; balanceCents: number | null;
  minutes: number; texts: number; overageCents: number; allowance: { minutes: number; texts: number } | null; lastTopupError: string | null;
}

export function CustomerBilling() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<{ stripeConfigured: boolean; orgs: AdminRow[] }>({ queryKey: ["/api/subscription/admin/overview"] });
  const act = useMutation({
    mutationFn: ({ url, body }: { url: string; body: unknown }) => postJson(url, body),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/subscription/admin/overview"] }); toast({ title: "Saved" }); },
    onError: (err: Error) => toast({ title: "Something went wrong", description: err.message, variant: "destructive" }),
  });

  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  const credit = (r: AdminRow) => {
    const v = prompt(`Credit ${r.name}'s usage balance by how many dollars? (negative to charge)`);
    if (!v) return;
    const cents = Math.round(Number(v) * 100);
    if (!Number.isFinite(cents) || cents === 0) return;
    const note = prompt("Note (shown to the customer)") || "";
    act.mutate({ url: `/api/subscription/admin/${r.organizationId}/credit`, body: { amountCents: cents, note } });
  };
  const setMode = (r: AdminRow, mode: string) => act.mutate({ url: `/api/subscription/admin/${r.organizationId}/mode`, body: { mode } });

  const billed = data.orgs.filter((o) => o.billed && o.status !== "exempt");
  const mrrHint = billed.filter((o) => o.status === "active").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Customer billing</h1>
        <p className="text-muted-foreground">
          {data.stripeConfigured ? `${mrrHint} paying customer${mrrHint === 1 ? "" : "s"}.` : "Stripe isn't configured yet, so nothing is blocked or charged."}
          {" "}Unmetered and exempt accounts are never charged or blocked.
        </p>
      </div>
      <Card>
        <CardContent className="pt-6 overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Organization</TableHead><TableHead>Billing</TableHead><TableHead>Plan</TableHead><TableHead className="text-right">Users</TableHead>
              <TableHead className="text-right">Minutes</TableHead><TableHead className="text-right">Texts</TableHead><TableHead className="text-right">Balance</TableHead><TableHead></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {data.orgs.map((r) => (
                <TableRow key={r.organizationId}>
                  <TableCell className="font-medium">{r.name}{r.lastTopupError && <div className="text-xs text-red-500">Top-up failed</div>}</TableCell>
                  <TableCell><Badge variant={r.status === "active" ? "default" : "outline"}>{STATUS_LABEL[r.status] || (r.status === "unmetered" ? "Unmetered" : r.status)}</Badge></TableCell>
                  <TableCell>{r.plan ? `${r.plan}${r.interval === "year" ? " (annual)" : ""}` : "—"}</TableCell>
                  <TableCell className="text-right">{r.seats ?? "—"}</TableCell>
                  <TableCell className="text-right">{r.minutes.toLocaleString()}{r.allowance ? ` / ${r.allowance.minutes.toLocaleString()}` : ""}</TableCell>
                  <TableCell className="text-right">{r.texts.toLocaleString()}{r.allowance ? ` / ${r.allowance.texts.toLocaleString()}` : ""}</TableCell>
                  <TableCell className="text-right">{r.balanceCents === null ? "—" : money(r.balanceCents)}</TableCell>
                  <TableCell className="whitespace-nowrap space-x-1">
                    {r.billed && <Button size="sm" variant="ghost" onClick={() => credit(r)}>Credit</Button>}
                    {r.status !== "exempt" && r.billed && <Button size="sm" variant="ghost" onClick={() => setMode(r, "exempt")}>Exempt</Button>}
                    {(!r.billed || r.status === "exempt") && <Button size="sm" variant="ghost" onClick={() => setMode(r, "billed")}>Require plan</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
