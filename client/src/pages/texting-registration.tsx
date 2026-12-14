import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, AlertTriangle, MessageSquare, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/providers/AuthProvider";

type Status = "not_started" | "submitting" | "in_review" | "approved" | "failed";
interface RegResponse {
  status: Status;
  stage?: string;
  error?: string | null;
  submittedAt?: string;
  updatedAt?: string;
  form?: Partial<Form>;
  options: { businessTypes: string[]; industries: string[]; jobPositions: string[] };
  privacyUrl: string;
}
interface Form {
  legalName: string; businessType: string; ein: string; industry: string; website: string;
  street: string; city: string; state: string; postalCode: string;
  companyType: string; stockExchange: string; stockTicker: string;
  repFirstName: string; repLastName: string; repTitle: string; repJobPosition: string; repEmail: string; repPhone: string;
  description: string; messageFlow: string; sample1: string; sample2: string; hasLinks: boolean; hasPhone: boolean;
}

const EMPTY: Form = {
  legalName: "", businessType: "Limited Liability Corporation", ein: "", industry: "TECHNOLOGY", website: "",
  street: "", city: "", state: "", postalCode: "",
  companyType: "private", stockExchange: "", stockTicker: "",
  repFirstName: "", repLastName: "", repTitle: "", repJobPosition: "CEO", repEmail: "", repPhone: "",
  description: "Our sales and support team texts customers and prospects one-to-one about their inquiries, appointments, quotes and orders.",
  messageFlow: "",
  sample1: "Hi Jordan, this is Sam from Acme. Thanks for your call today. Does Tuesday at 2pm work for a quick follow-up? Reply STOP to opt out.",
  sample2: "Hi Jordan, your quote is ready. Reply here with any questions and I'll get right back to you. Reply STOP to opt out.",
  hasLinks: false, hasPhone: false,
};

const pretty = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`/api${path}`, { credentials: "include", ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || body?.message || "Request failed");
  return body;
}

const selectCls = "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm";

export default function TextingRegistration() {
  const { role } = useAuth();
  const isAdmin = role === "admin" || role === "platform_admin";
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery<RegResponse>({ queryKey: ["texting-registration"], queryFn: () => api("/texting-registration") });
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!data) return;
    setForm((f) => ({
      ...f,
      ...(data.form || {}),
      ein: "",
      messageFlow: data.form?.messageFlow || f.messageFlow ||
        "Customers give us their mobile number on our website contact form (which has a checkbox to agree to texts), by phone, or in person, and agree to receive texts from us. We only text people who contacted us first. Every conversation offers \"Reply STOP to opt out\".",
    }));
  }, [data]);

  const submit = useMutation({
    mutationFn: () => api("/texting-registration", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }),
    onSuccess: () => {
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["texting-registration"] });
      toast({ title: "Submitted for review", description: "Carriers usually approve within a few days. We'll turn texting on automatically." });
    },
    onError: (err: any) => {
      queryClient.invalidateQueries({ queryKey: ["texting-registration"] });
      toast({ title: "Not submitted", description: err.message, variant: "destructive" });
    },
  });

  const set = (k: keyof Form) => (e: any) => setForm({ ...form, [k]: e?.target ? e.target.value : e });
  const field = (k: keyof Form, label: string, props: any = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} value={form[k] as string} onChange={set(k)} data-testid={`input-${k}`} {...props} />
    </div>
  );
  const select = (k: keyof Form, label: string, options: string[], fmt = pretty) => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <select id={k} className={selectCls} value={form[k] as string} onChange={set(k)} data-testid={`select-${k}`}>
        {options.map((o) => <option key={o} value={o}>{fmt(o)}</option>)}
      </select>
    </div>
  );

  if (isLoading || !data) return <div className="p-6 text-muted-foreground">Loading…</div>;

  const status = data.status;
  const showForm = isAdmin && (status === "not_started" || status === "failed" || editing);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Texting registration</h2>
        <p className="text-muted-foreground mt-1">
          US carriers require every business to register before texting customers. Fill this in once; we submit it for you and turn texting on when it's approved.
        </p>
      </div>

      <Card data-testid="card-texting-status">
        <CardHeader className="flex flex-row items-center gap-3 space-y-0">
          {status === "approved" ? <CheckCircle2 className="w-6 h-6 text-green-600" />
            : status === "failed" ? <AlertTriangle className="w-6 h-6 text-destructive" />
            : status === "not_started" ? <MessageSquare className="w-6 h-6 text-muted-foreground" />
            : <Clock className="w-6 h-6 text-amber-500" />}
          <div>
            <CardTitle className="text-lg">
              {status === "approved" ? "Texting is on"
                : status === "failed" ? "Needs changes"
                : status === "not_started" ? "Not registered yet"
                : status === "submitting" ? "Submitting…"
                : data.stage === "campaign" ? "Business approved, texting use in review" : "In review with carriers"}
            </CardTitle>
            <CardDescription>
              {status === "approved" ? "Your numbers can text customers."
                : status === "failed" ? data.error
                : status === "not_started" ? (isAdmin ? "Calling works now. Register below to text." : "Ask your admin to register your business for texting.")
                : "This usually takes a few days, sometimes up to two weeks. You don't need to do anything."}
            </CardDescription>
          </div>
        </CardHeader>
      </Card>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>Your business</CardTitle>
            <CardDescription>Use the exact legal name and EIN on your IRS records, or carriers will reject it.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {field("legalName", "Legal business name")}
              {field("ein", "EIN (9 digits)", { inputMode: "numeric", placeholder: "12-3456789" })}
              {select("businessType", "Business type", data.options.businessTypes, (s) => s)}
              {select("industry", "Industry", data.options.industries)}
              {field("website", "Website", { placeholder: "https://" })}
              {select("companyType", "Ownership", ["private", "public", "non-profit", "government"])}
              {form.companyType === "public" && field("stockExchange", "Stock exchange", { placeholder: "NASDAQ" })}
              {form.companyType === "public" && field("stockTicker", "Ticker")}
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="sm:col-span-4">{field("street", "Street address")}</div>
              <div className="sm:col-span-2">{field("city", "City")}</div>
              {field("state", "State", { maxLength: 2, placeholder: "CA" })}
              {field("postalCode", "ZIP")}
            </div>

            <h3 className="font-semibold pt-2">Authorized contact</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("repFirstName", "First name")}
              {field("repLastName", "Last name")}
              {field("repTitle", "Title")}
              {select("repJobPosition", "Position", data.options.jobPositions, (s) => s)}
              {field("repEmail", "Email", { type: "email" })}
              {field("repPhone", "Phone", { placeholder: "+19095551234" })}
            </div>

            <h3 className="font-semibold pt-2">How you text</h3>
            <div className="space-y-1.5">
              <Label htmlFor="description">What you text people about</Label>
              <Textarea id="description" rows={3} value={form.description} onChange={set("description")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="messageFlow">How people agree to get your texts</Label>
              <Textarea id="messageFlow" rows={4} value={form.messageFlow} onChange={set("messageFlow")} />
              <p className="text-xs text-muted-foreground">
                The most common reason for rejection. Say where people give you their number (a web form with a texting checkbox, a call, in person) and that they agree to texts. If it's a web form, include its address.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sample1">Sample message 1</Label>
                <Textarea id="sample1" rows={3} value={form.sample1} onChange={set("sample1")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sample2">Sample message 2</Label>
                <Textarea id="sample2" rows={3} value={form.sample2} onChange={set("sample2")} />
              </div>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.hasLinks} onCheckedChange={(v) => setForm({ ...form, hasLinks: v === true })} /> Messages may include links
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.hasPhone} onCheckedChange={(v) => setForm({ ...form, hasPhone: v === true })} /> Messages may include phone numbers
              </label>
            </div>
            <Button onClick={() => submit.mutate()} disabled={submit.isPending} data-testid="button-submit-texting">
              {submit.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting… this takes about a minute</> : "Submit for approval"}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
