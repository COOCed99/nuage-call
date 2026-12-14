import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, Send, Users, Hash, AlertCircle, Eye, User, ChevronDown, ChevronUp, Image, X, Search, Check, ChevronsUpDown } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { FileUploadButton } from "@/components/FileUploadButton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Alert, AlertDescription } from "@/components/ui/alert";

type ContactProperty = {
  name: string;
  label: string;
  type: string;
  fieldType: string;
};

type HubSpotList = {
  listId: string;
  name: string;
  processingType: string;
  listSize?: number;
};

type SampleContact = {
  id: string;
  properties: Record<string, string>;
};

export default function BulkSmsPage() {
  const { activeOrgId, memberships } = useAuth();
  const [selectedPortal, setSelectedPortal] = useState<string>("");
  const [selectedList, setSelectedList] = useState<string>("");
  const [selectedFromNumber, setSelectedFromNumber] = useState<string>("");
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [phoneFieldPreference, setPhoneFieldPreference] = useState<"any" | "phone" | "mobilephone">("any");
  const [mergeFieldsOpen, setMergeFieldsOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [bulkMediaUrl, setBulkMediaUrl] = useState("");
  const [listSearchOpen, setListSearchOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Fetch portals from all organizations (so platform admins can see Globex + Acme)
  const { data: portals = [] } = useQuery({
    queryKey: ["/api/portals/all", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/portals/all");
      if (!response.ok) throw new Error("Failed to fetch portals");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });

  // Fetch HubSpot contact lists
  const { data: hubspotLists = [], error: listsError } = useQuery<HubSpotList[]>({
    queryKey: ["/api/portals/hubspot-lists", selectedPortal, activeOrgId],
    queryFn: async () => {
      if (!selectedPortal) return [];
      const response = await fetch(`/api/portals/${selectedPortal}/hubspot-lists`);
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Portal connection expired. Please reconnect the portal.");
        }
        throw new Error("Failed to fetch HubSpot lists");
      }
      return response.json();
    },
    enabled: Boolean(selectedPortal) && Boolean(activeOrgId),
    retry: false,
  });

  // Fetch contact properties for merge fields
  const { data: contactProperties = [], error: propertiesError } = useQuery<ContactProperty[]>({
    queryKey: ["/api/portals/contact-properties", selectedPortal, activeOrgId],
    queryFn: async () => {
      if (!selectedPortal) return [];
      const response = await fetch(`/api/portals/${selectedPortal}/contact-properties`);
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Portal connection expired. Please reconnect the portal.");
        }
        throw new Error("Failed to fetch contact properties");
      }
      return response.json();
    },
    enabled: Boolean(selectedPortal) && Boolean(activeOrgId),
    retry: false,
  });

  // Fetch number assignments from all orgs (for platform admins sending from SO numbers)
  const { data: numbers = [] } = useQuery({
    queryKey: ["/api/numbers/all", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/numbers/all");
      if (response.ok) return response.json();
      // Fallback to current-org numbers if /all endpoint doesn't exist
      const fallback = await fetch("/api/numbers");
      if (!fallback.ok) throw new Error("Failed to fetch numbers");
      return fallback.json();
    },
    enabled: Boolean(activeOrgId),
  });

  // Fetch sample contacts for preview (limit to 10 for scrolling)
  const { data: sampleContacts = [], isLoading: loadingSamples } = useQuery<SampleContact[]>({
    queryKey: ["/api/portals/sample-contacts", selectedPortal, selectedList, activeOrgId],
    queryFn: async () => {
      if (!selectedPortal || !selectedList) return [];
      console.log(`[Preview] Fetching contacts for portal=${selectedPortal}, list=${selectedList}`);
      const response = await fetch(`/api/portals/${selectedPortal}/hubspot-lists/${selectedList}/contacts?limit=10`);
      if (!response.ok) {
        console.error("Failed to fetch sample contacts:", response.status, response.statusText);
        return [];
      }
      const data = await response.json();
      console.log(`[Preview] Got ${data.length} contacts:`, data.slice(0, 2));
      return data;
    },
    enabled: Boolean(selectedPortal) && Boolean(selectedList) && Boolean(activeOrgId),
    staleTime: 60000, // Cache for 1 minute
  });

  // Helper function to replace merge fields with contact data
  const replaceMergeFields = (text: string, contact: SampleContact): string => {
    return text.replace(/\{\{(\w+)\}\}/g, (match, fieldName) => {
      const value = contact.properties?.[fieldName];
      if (value && value.trim()) {
        return value;
      }
      return match; // Keep original if no value
    });
  };

  // Auto-select first portal
  useEffect(() => {
    if (portals.length > 0 && !selectedPortal && portals[0]?.id) {
      setSelectedPortal(portals[0].id);
    }
  }, [portals, selectedPortal]);

  // Auto-select the user's own assigned number (not first in list)
  const currentMembershipId = memberships?.find((m: any) => m.organizationId === activeOrgId)?.id;
  useEffect(() => {
    if (numbers.length > 0 && !selectedFromNumber) {
      // Prefer the number assigned to the current user
      const myNumber = currentMembershipId 
        ? numbers.find((n: any) => n.membershipId === currentMembershipId && !n.isTeamNumber)
        : null;
      if (myNumber) {
        setSelectedFromNumber(myNumber.phoneNumber);
      } else {
        setSelectedFromNumber(numbers[0].phoneNumber);
      }
    }
  }, [numbers, selectedFromNumber, currentMembershipId]);

  // Insert merge field at cursor position
  const insertMergeField = (fieldName: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const mergeTag = `{{${fieldName}}}`;
    const newMessage = message.substring(0, start) + mergeTag + message.substring(end);
    
    setMessage(newMessage);
    setMergeFieldsOpen(false);

    // Set cursor position after the inserted merge field
    setTimeout(() => {
      textarea.focus();
      const newCursorPos = start + mergeTag.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  // Get merge fields used in message
  const usedMergeFields = message.match(/\{\{(\w+)\}\}/g)?.map(field => field.replace(/[{}]/g, '')) || [];

  const handleSendBulkSms = async () => {
    if (!selectedPortal) {
      toast.error("Please select a HubSpot portal");
      return;
    }
    if (!selectedList) {
      toast.error("Please select a contact list");
      return;
    }
    if (!selectedFromNumber) {
      toast.error("Please select a from number");
      return;
    }
    if (!message.trim()) {
      toast.error("Please enter a message");
      return;
    }

    setIsSending(true);
    try {
      const payload: any = {
        portalId: selectedPortal,
        listId: selectedList,
        fromNumber: selectedFromNumber,
        message: message,
        phoneField: phoneFieldPreference,
      };
      if (bulkMediaUrl) {
        payload.mediaUrl = bulkMediaUrl;
      }
      const response = await fetch("/api/bulk-sms/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to send bulk SMS");
      }

      const result = await response.json();
      toast.success(`Successfully sent ${result.sent} messages (${result.failed} failed)`);
      setMessage("");
      setSelectedList("");
      setBulkMediaUrl("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send bulk SMS");
    } finally {
      setIsSending(false);
    }
  };

  const selectedListData = hubspotLists.find(list => list.listId === selectedList);

  return (
    <div className="p-6 max-w-5xl mx-auto" data-testid="page-bulk-sms">
      <div className="mb-6">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <MessageSquare className="w-8 h-8" />
          Bulk SMS
        </h1>
        <p className="text-muted-foreground mt-1">
          Send SMS messages to HubSpot contact lists with dynamic merge fields
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Send Bulk SMS</CardTitle>
          <CardDescription>
            Select a HubSpot list and compose your message with personalized merge fields
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Portal Selection */}
          <div className="space-y-2">
            <Label htmlFor="portal-select">HubSpot Portal</Label>
            <Select value={selectedPortal} onValueChange={setSelectedPortal}>
              <SelectTrigger id="portal-select" data-testid="select-portal">
                <SelectValue placeholder="Select portal" />
              </SelectTrigger>
              <SelectContent>
                {portals.map((portal: any) => (
                  <SelectItem key={portal.id} value={portal.id} data-testid={`option-portal-${portal.id}`}>
                    {portal.name}
                    {portal.status === 'connected' ? (
                      <Badge className="ml-2" variant="default">Connected</Badge>
                    ) : (
                      <Badge className="ml-2" variant="secondary">Disconnected</Badge>
                    )}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Error Messages */}
          {(listsError || propertiesError) && (
            <Alert variant="destructive" data-testid="alert-portal-error">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {listsError?.message || propertiesError?.message}
                {" "}
                Go to Portal Management to reconnect this portal.
              </AlertDescription>
            </Alert>
          )}

          {/* Contact List Selection with Search */}
          <div className="space-y-2">
            <Label>Contact List / Segment</Label>
            <Popover open={listSearchOpen} onOpenChange={setListSearchOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={listSearchOpen}
                  disabled={!selectedPortal}
                  className="w-full justify-between font-normal"
                  data-testid="select-list"
                >
                  {selectedList
                    ? hubspotLists.find((l) => l.listId === selectedList)?.name || "Select list..."
                    : "Search or select a list..."}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[400px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Search lists and segments..." data-testid="input-search-lists" />
                  <CommandList className="max-h-[300px]">
                    <CommandEmpty>No lists found.</CommandEmpty>
                    <CommandGroup>
                      {hubspotLists.map((list) => (
                        <CommandItem
                          key={list.listId}
                          value={list.name}
                          onSelect={() => {
                            setSelectedList(list.listId);
                            setListSearchOpen(false);
                          }}
                          data-testid={`option-list-${list.listId}`}
                        >
                          <Check className={`mr-2 h-4 w-4 ${selectedList === list.listId ? "opacity-100" : "opacity-0"}`} />
                          <span className="flex-1 truncate">{list.name}</span>
                          {list.listSize !== undefined && (
                            <span className="ml-2 text-xs text-muted-foreground">({list.listSize})</span>
                          )}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {selectedListData && (
              <p className="text-sm text-muted-foreground flex items-center gap-1">
                <Users className="w-4 h-4" />
                {selectedListData.listSize !== undefined 
                  ? `${selectedListData.listSize} contacts in this list`
                  : 'Contact count unavailable'}
              </p>
            )}
          </div>

          {/* From Number Selection */}
          <div className="space-y-2">
            <Label htmlFor="from-number-select">From Number</Label>
            <Select value={selectedFromNumber} onValueChange={setSelectedFromNumber}>
              <SelectTrigger id="from-number-select" data-testid="select-from-number">
                <SelectValue placeholder="Select from number" />
              </SelectTrigger>
              <SelectContent>
                {numbers.map((num: any) => (
                  <SelectItem key={num.id} value={num.phoneNumber} data-testid={`option-number-${num.id}`}>
                    {num.phoneNumber}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Phone Field Selection */}
          <div className="space-y-2">
            <Label htmlFor="phone-field-select">Send To</Label>
            <Select value={phoneFieldPreference} onValueChange={(value) => setPhoneFieldPreference(value as "any" | "phone" | "mobilephone")}>
              <SelectTrigger id="phone-field-select" data-testid="select-phone-field">
                <SelectValue placeholder="Select phone field" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any" data-testid="option-phone-any">
                  Any Available (Phone first, then Mobile)
                </SelectItem>
                <SelectItem value="phone" data-testid="option-phone-main">
                  Phone Only (Main number)
                </SelectItem>
                <SelectItem value="mobilephone" data-testid="option-phone-mobile">
                  Mobile Only
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Choose which contact phone field to use for sending SMS
            </p>
          </div>

          {/* Message Composer */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="message-text">Message</Label>
              <Popover open={mergeFieldsOpen} onOpenChange={setMergeFieldsOpen}>
                <PopoverTrigger asChild>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    disabled={!selectedPortal}
                    data-testid="button-insert-merge-field"
                  >
                    <Hash className="w-4 h-4 mr-1" />
                    Insert Merge Field
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="p-0 w-80" align="end">
                  <Command>
                    <CommandInput placeholder="Search merge fields..." />
                    <CommandList>
                      <CommandEmpty>No merge fields found.</CommandEmpty>
                      <CommandGroup heading="Contact Properties">
                        {contactProperties
                          .filter(prop => ['string', 'number', 'enumeration', 'phone_number'].includes(prop.type))
                          .map((prop) => (
                            <CommandItem
                              key={prop.name}
                              value={prop.name}
                              onSelect={() => insertMergeField(prop.name)}
                              data-testid={`merge-field-${prop.name}`}
                            >
                              <div className="flex flex-col">
                                <span className="font-medium">{prop.label}</span>
                                <span className="text-xs text-muted-foreground">
                                  {`{{${prop.name}}}`}
                                </span>
                              </div>
                            </CommandItem>
                          ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            <Textarea
              ref={textareaRef}
              id="message-text"
              placeholder="Enter your message here. Use merge fields like {{firstname}}, {{lastname}}, {{company}} to personalize each message."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={6}
              className="font-mono text-sm"
              data-testid="textarea-message"
            />
            <div className="text-sm text-muted-foreground">
              {message.length} characters
              {usedMergeFields.length > 0 && (
                <span className="ml-2">
                  • {usedMergeFields.length} merge field{usedMergeFields.length !== 1 ? 's' : ''} used
                </span>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Image Attachment (Optional)</Label>
            <div className="flex items-center gap-3">
              <FileUploadButton
                onUploadComplete={(url) => {
                  setBulkMediaUrl(url);
                  toast.success("Image uploaded and ready to send with bulk SMS");
                }}
                accept="image/*"
                maxSizeMB={5}
              />
              {bulkMediaUrl && (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800">
                  <Image className="w-4 h-4 text-green-600" />
                  <span className="text-sm text-green-700 dark:text-green-300">Image attached</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-5 w-5 p-0 text-muted-foreground hover:text-destructive"
                    onClick={() => setBulkMediaUrl("")}
                    data-testid="button-clear-bulk-media"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Attach an image to send as MMS with every message (max 5MB). Same image goes to all contacts.
            </p>
          </div>

          {/* Merge Fields Preview */}
          {usedMergeFields.length > 0 && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                <div className="font-medium mb-1">Merge fields in this message:</div>
                <div className="flex flex-wrap gap-1">
                  {usedMergeFields.map((field, idx) => (
                    <Badge key={idx} variant="secondary" data-testid={`badge-merge-field-${field}`}>
                      {field}
                    </Badge>
                  ))}
                </div>
              </AlertDescription>
            </Alert>
          )}

          {/* Contact Preview Section */}
          {selectedList && message.trim() && (
            <Collapsible open={previewOpen} onOpenChange={setPreviewOpen}>
              <div className="border border-white/10 rounded-xl bg-gradient-to-br from-blue-500/5 to-purple-500/5 backdrop-blur-sm overflow-hidden">
                <CollapsibleTrigger asChild>
                  <button
                    className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-colors"
                    data-testid="button-toggle-preview"
                  >
                    <div className="flex items-center gap-2">
                      <Eye className="w-5 h-5 text-blue-400" />
                      <span className="font-medium">Message Preview</span>
                      <Badge variant="secondary" className="text-xs">
                        {sampleContacts.length} sample{sampleContacts.length !== 1 ? 's' : ''}
                      </Badge>
                    </div>
                    {previewOpen ? (
                      <ChevronUp className="w-4 h-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-muted-foreground" />
                    )}
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="px-4 pb-4">
                    {loadingSamples ? (
                      <div className="space-y-3">
                        {[1, 2, 3].map((i) => (
                          <div key={i} className="p-3 rounded-lg bg-background/50 border border-white/5">
                            <Skeleton className="h-4 w-24 mb-2" />
                            <Skeleton className="h-16 w-full" />
                          </div>
                        ))}
                      </div>
                    ) : sampleContacts.length === 0 ? (
                      <div className="p-4 text-center text-muted-foreground">
                        <User className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        <p className="text-sm">No contacts found in this list</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="max-h-80 overflow-y-auto space-y-3 pr-2 scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
                          {sampleContacts.map((contact, idx) => {
                            const contactName = [
                              contact.properties?.firstname,
                              contact.properties?.lastname
                            ].filter(Boolean).join(' ') || contact.properties?.email || `Contact ${idx + 1}`;
                            
                            const previewMessage = replaceMergeFields(message, contact);
                            const hasMissingFields = previewMessage.includes('{{');
                            
                            return (
                              <div
                                key={contact.id || idx}
                                className="p-3 rounded-lg bg-background/50 border border-white/5 hover:border-blue-500/20 transition-colors"
                                data-testid={`preview-contact-${idx}`}
                              >
                                <div className="flex items-center gap-2 mb-2">
                                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center text-white text-xs font-medium shrink-0">
                                    {(contact.properties?.firstname?.[0] || contact.properties?.email?.[0] || '?').toUpperCase()}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <span className="font-medium text-sm block truncate">{contactName}</span>
                                    {contact.properties?.phone && (
                                      <span className="text-xs text-muted-foreground">
                                        {contact.properties.phone}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-xs text-muted-foreground shrink-0">#{idx + 1}</span>
                                </div>
                                <div className={`text-sm p-2 rounded bg-muted/30 whitespace-pre-wrap ${hasMissingFields ? 'text-amber-400' : 'text-foreground'}`}>
                                  {previewMessage}
                                </div>
                                {hasMissingFields && (
                                  <p className="text-xs text-amber-400 mt-1 flex items-center gap-1">
                                    <AlertCircle className="w-3 h-3" />
                                    Some merge fields have no data for this contact
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <p className="text-xs text-muted-foreground text-center pt-2 border-t border-white/5">
                          Showing {sampleContacts.length} of {selectedListData?.listSize || 'unknown'} contacts • Scroll to see more
                        </p>
                      </div>
                    )}
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>
          )}

          {/* Send Button */}
          <div className="flex justify-end">
            <Button
              onClick={handleSendBulkSms}
              disabled={isSending || !selectedPortal || !selectedList || !selectedFromNumber || !message.trim()}
              className="min-w-[150px]"
              data-testid="button-send-bulk-sms"
            >
              {isSending ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Sending...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 mr-2" />
                  Send Bulk SMS
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Help Section */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-lg">How to Use Merge Fields</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            <strong>What are merge fields?</strong>
            <p className="text-muted-foreground mt-1">
              Merge fields allow you to personalize each message by inserting contact-specific information from HubSpot.
            </p>
          </div>
          <div>
            <strong>How to insert merge fields:</strong>
            <ol className="list-decimal list-inside text-muted-foreground mt-1 space-y-1">
              <li>Click "Insert Merge Field" button</li>
              <li>Search and select a contact property</li>
              <li>The merge tag will be inserted at your cursor position</li>
            </ol>
          </div>
          <div>
            <strong>Example message:</strong>
            <div className="bg-muted p-3 rounded-md font-mono text-xs mt-1">
              Hi {`{{firstname}}`}, thanks for your interest in our services! We'll reach out to you at {`{{company}}`} soon.
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
