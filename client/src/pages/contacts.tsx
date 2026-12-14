import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  BookUser, Search, Phone, Mail, MessageSquare, Filter, Star, Clock, 
  PhoneIncoming, PhoneOutgoing, X, ChevronRight, Calendar, AlertCircle,
  Check, ChevronsUpDown
} from "lucide-react";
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
import { useAuth } from "@/providers/AuthProvider";
import { useNumberAssignments, useSendSms } from "@/lib/api";
import { toast } from "sonner";
import { format, formatDistanceToNow } from "date-fns";

interface HubSpotContact {
  id: string;
  properties: {
    firstname?: string;
    lastname?: string;
    email?: string;
    phone?: string;
    mobilephone?: string;
    hubspot_owner_id?: string;
    company?: string;
  };
}

interface HubSpotList {
  listId: string;
  name: string;
  processingType: string;
  listSize?: number;
}

interface ContactActivity {
  calls: any[];
  sms: any[];
  stats: {
    totalCalls: number;
    totalSms: number;
    lastContactedAt: string | null;
    firstContactedAt: string | null;
  };
}

// SMS Templates
const SMS_TEMPLATES = [
  { id: "intro", name: "Introduction", text: "Hi! This is [Your Name] from [Company]. I wanted to reach out regarding..." },
  { id: "followup", name: "Follow-up", text: "Following up on our conversation. Let me know if you have any questions!" },
  { id: "meeting", name: "Meeting Confirmation", text: "Looking forward to our meeting on [Date] at [Time]. See you then!" },
  { id: "thankyou", name: "Thank You", text: "Thank you for your time today! Feel free to reach out if you need anything." },
];

export default function ContactsPage() {
  const { activeOrgId, role } = useAuth();
  const isPlatformAdmin = role === 'platform_admin';
  const queryClient = useQueryClient();
  const lastOrgIdRef = useRef<string | null>(null);
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPortal, setSelectedPortal] = useState<string>("");
  const [selectedList, setSelectedList] = useState<string>(""); // HubSpot list selection
  const [listSearchOpen, setListSearchOpen] = useState(false);
  const [selectedFromNumber, setSelectedFromNumber] = useState("");
  const [smsMessage, setSmsMessage] = useState("");
  const [smsDialogOpen, setSmsDialogOpen] = useState(false);
  const [selectedContactForSms, setSelectedContactForSms] = useState<HubSpotContact | null>(null);
  const [selectedContactForDetail, setSelectedContactForDetail] = useState<HubSpotContact | null>(null);
  const [detailPanelOpen, setDetailPanelOpen] = useState(false);
  const [selectedToNumber, setSelectedToNumber] = useState("");
  const [phoneChoiceDialogOpen, setPhoneChoiceDialogOpen] = useState(false);
  const [phoneChoiceContact, setPhoneChoiceContact] = useState<HubSpotContact | null>(null);
  const [phoneChoiceAction, setPhoneChoiceAction] = useState<"call" | "sms">("call");
  
  // Filters
  const [showFilters, setShowFilters] = useState(false);
  const [engagementFilter, setEngagementFilter] = useState<string>("all");

  const { data: numbers } = useNumberAssignments(activeOrgId);
  const sendSms = useSendSms();

  // Fetch portals (regular endpoint for current org)
  const { data: portals = [] } = useQuery({
    queryKey: ["/api/portals", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/portals");
      if (!response.ok) throw new Error("Failed to fetch portals");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });

  // Fetch all portals across orgs for platform admins
  const { data: allPortals = [] } = useQuery({
    queryKey: ["/api/portals/all"],
    queryFn: async () => {
      const response = await fetch("/api/portals/all");
      if (!response.ok) return [];
      return response.json();
    },
    enabled: isPlatformAdmin,
  });

  // Combined portals list - show all portals for platform admins
  const availablePortals = isPlatformAdmin && allPortals.length > 0 ? allPortals : portals;

  // Fetch HubSpot contact lists (only when a single portal is selected)
  const { data: hubspotLists = [], isLoading: listsLoading, error: listsError } = useQuery<HubSpotList[]>({
    queryKey: ["/api/portals/hubspot-lists", selectedPortal, activeOrgId],
    queryFn: async () => {
      if (!selectedPortal || selectedPortal === "all") return [];
      const response = await fetch(`/api/portals/${selectedPortal}/hubspot-lists`);
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Portal connection expired. Please reconnect the portal.");
        }
        throw new Error("Failed to fetch HubSpot lists");
      }
      return response.json();
    },
    enabled: Boolean(selectedPortal) && selectedPortal !== "all" && Boolean(activeOrgId),
    retry: false,
  });

  // Reset state when organization changes
  useEffect(() => {
    if (lastOrgIdRef.current !== activeOrgId) {
      setSelectedPortal("");
      setSelectedList("");
      setSearchQuery("");
      setSelectedContactForSms(null);
      setSelectedContactForDetail(null);
      setDetailPanelOpen(false);
      queryClient.invalidateQueries({ queryKey: ["/api/contacts/search"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contacts/activity"] });
      lastOrgIdRef.current = activeOrgId;
    }
  }, [activeOrgId, queryClient]);

  // Reset selected list when portal changes
  useEffect(() => {
    setSelectedList("");
  }, [selectedPortal]);

  // Auto-select first portal when portals load for the correct org
  // For platform admins with multiple portals, default to "all"
  useEffect(() => {
    if (availablePortals.length > 0 && !selectedPortal) {
      if (isPlatformAdmin && availablePortals.length > 1) {
        setSelectedPortal("all");
      } else if (availablePortals[0]?.id) {
        setSelectedPortal(availablePortals[0].id);
      }
    }
  }, [availablePortals, selectedPortal, isPlatformAdmin]);

  // Load contacts from selected HubSpot list or search
  const { data: contacts = [], isLoading, refetch, error: contactsError } = useQuery<HubSpotContact[]>({
    queryKey: ["/api/contacts", selectedPortal, selectedList, searchQuery, activeOrgId, availablePortals],
    queryFn: async () => {
      // If search query provided (2+ chars), use cross-org search-all endpoint
      // This searches across all orgs the user belongs to, not just the active one
      // NOTE: no selectedPortal guard here - cross-org search works even without a portal selected
      if (searchQuery && searchQuery.length >= 2) {
        const response = await fetch(`/api/contacts/search-all?q=${encodeURIComponent(searchQuery)}`);
        if (!response.ok) {
          if (response.status === 401) {
            throw new Error("Portal connection expired. Please reconnect the portal in Portal Management.");
          }
          throw new Error("Failed to search contacts");
        }
        const contacts = await response.json();
        // Results already include portalId and portalName from the search-all endpoint
        return contacts.map((c: any) => ({ ...c, _portalName: c.portalName, _portalId: c.portalId }));
      }
      
      // For non-search paths (list browsing, recent contacts), selectedPortal is required
      if (!selectedPortal) {
        return [];
      }

      // If a list is selected, load contacts from that list
      if (selectedList) {
        const response = await fetch(`/api/portals/${selectedPortal}/hubspot-lists/${selectedList}/contacts`);
        if (!response.ok) {
          if (response.status === 401) {
            throw new Error("Portal connection expired. Please reconnect the portal in Portal Management.");
          }
          throw new Error("Failed to load list contacts");
        }
        return response.json();
      }
      
      // "All" portals selected but no search query - show message to search
      if (selectedPortal === "all") {
        return [];
      }
      
      // No list selected - load recent contacts as default
      const response = await fetch(`/api/portals/${selectedPortal}/contacts`);
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Portal connection expired. Please reconnect the portal in Portal Management.");
        }
        throw new Error("Failed to load contacts");
      }
      return response.json();
    },
    enabled: Boolean(selectedPortal) && Boolean(activeOrgId),
    retry: false,
  });

  // Fetch contact activity for selected contact
  const { data: contactActivity } = useQuery<ContactActivity>({
    queryKey: ["/api/contacts/activity", selectedContactForDetail, activeOrgId],
    queryFn: async () => {
      if (!selectedContactForDetail) return null;
      const phoneNumber = getContactPhone(selectedContactForDetail);
      if (phoneNumber === "No phone") return null;
      
      const response = await fetch(`/api/contacts/${encodeURIComponent(phoneNumber)}/activity`);
      if (!response.ok) throw new Error("Failed to fetch activity");
      return response.json();
    },
    enabled: Boolean(selectedContactForDetail) && Boolean(activeOrgId),
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.length >= 2) {
      refetch();
    }
  };

  const getContactName = (contact: HubSpotContact) => {
    const firstName = contact.properties.firstname || "";
    const lastName = contact.properties.lastname || "";
    if (firstName || lastName) {
      return `${firstName} ${lastName}`.trim();
    }
    return contact.properties.email || "Unknown Contact";
  };

  const getContactPhone = (contact: HubSpotContact) => {
    return contact.properties.phone || contact.properties.mobilephone || "No phone";
  };

  const getContactPhoneNumbers = (contact: HubSpotContact) => {
    const numbers: { type: string; number: string }[] = [];
    if (contact.properties.phone) {
      numbers.push({ type: "Main", number: contact.properties.phone });
    }
    if (contact.properties.mobilephone) {
      numbers.push({ type: "Mobile", number: contact.properties.mobilephone });
    }
    return numbers;
  };

  const hasMultiplePhones = (contact: HubSpotContact) => {
    return Boolean(contact.properties.phone && contact.properties.mobilephone);
  };

  const handleCallClick = (contact: HubSpotContact) => {
    const phones = getContactPhoneNumbers(contact);
    if (phones.length === 0) return;
    
    if (phones.length === 1) {
      navigateToSoftphone(contact, phones[0].number);
    } else {
      setPhoneChoiceContact(contact);
      setPhoneChoiceAction("call");
      setPhoneChoiceDialogOpen(true);
    }
  };

  const handleSmsClick = (contact: HubSpotContact) => {
    const phones = getContactPhoneNumbers(contact);
    if (phones.length === 0) return;
    
    setSelectedContactForSms(contact);
    if (phones.length === 1) {
      setSelectedToNumber(phones[0].number);
    } else {
      setSelectedToNumber("");
    }
    setSmsDialogOpen(true);
  };

  const navigateToSoftphone = (contact: HubSpotContact, phoneNumber: string) => {
    const contactName = getContactName(contact);
    const contactEmail = contact.properties.email || '';
    const contactCompany = contact.properties.company || '';
    const contactId = contact.id || '';
    setLocation(`/softphone?call=${encodeURIComponent(phoneNumber)}&name=${encodeURIComponent(contactName)}&email=${encodeURIComponent(contactEmail)}&company=${encodeURIComponent(contactCompany)}&contactId=${encodeURIComponent(contactId)}`);
  };

  // Calculate engagement level based on activity
  const getEngagementLevel = (contact: HubSpotContact): { level: string; color: string; daysSince: number | null } => {
    // This is a placeholder - in real implementation, fetch from activity
    // For now, return mock data
    return { level: "warm", color: "bg-yellow-100 text-yellow-800", daysSince: null };
  };

  // Filter contacts based on selected filters
  const filteredContacts = contacts.filter(contact => {
    if (engagementFilter !== "all") {
      const { level } = getEngagementLevel(contact);
      if (level !== engagementFilter) return false;
    }
    return true;
  });

  // Get selected list info
  const selectedListInfo = hubspotLists.find(list => list.listId === selectedList);

  const useSmsTemplate = (templateId: string) => {
    const template = SMS_TEMPLATES.find(t => t.id === templateId);
    if (template) {
      setSmsMessage(template.text);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <BookUser className="w-8 h-8 text-blue-600" />
            Contacts
          </h1>
          <p className="text-muted-foreground mt-1">
            Select a calling list from HubSpot to view and contact leads
          </p>
        </div>
        
        {/* Portal and List Selectors */}
        <div className="flex items-center gap-3">
          {/* Portal Selector */}
          <Select 
            value={selectedPortal} 
            onValueChange={setSelectedPortal}
          >
            <SelectTrigger className="w-[200px]" data-testid="select-portal">
              <SelectValue placeholder="Select portal" />
            </SelectTrigger>
            <SelectContent>
              {isPlatformAdmin && availablePortals.length > 1 && (
                <SelectItem value="all" data-testid="portal-option-all">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">All Portals</span>
                    <Badge variant="secondary" className="text-xs">{availablePortals.length}</Badge>
                  </div>
                </SelectItem>
              )}
              {availablePortals.map((portal: any) => (
                <SelectItem key={portal.id} value={portal.id} data-testid={`portal-option-${portal.id}`}>
                  {portal.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          
          {/* HubSpot List Selector - only show when single portal selected */}
          {selectedPortal && selectedPortal !== "all" && (
            <Popover open={listSearchOpen} onOpenChange={setListSearchOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={listSearchOpen}
                  className="w-[280px] justify-between font-normal"
                  data-testid="select-hubspot-list"
                >
                  {selectedList
                    ? hubspotLists.find((l) => l.listId === selectedList)?.name || "All Recent Contacts"
                    : listsLoading ? "Loading lists..." : "All Recent Contacts"}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[350px] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Search lists and segments..." />
                  <CommandList className="max-h-[300px]">
                    <CommandEmpty>No lists found.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="All Recent Contacts"
                        onSelect={() => {
                          setSelectedList("");
                          setListSearchOpen(false);
                        }}
                      >
                        <Check className={`mr-2 h-4 w-4 ${!selectedList ? "opacity-100" : "opacity-0"}`} />
                        All Recent Contacts
                      </CommandItem>
                      {hubspotLists.map((list) => (
                        <CommandItem
                          key={list.listId}
                          value={list.name}
                          onSelect={() => {
                            setSelectedList(list.listId);
                            setListSearchOpen(false);
                          }}
                          data-testid={`list-option-${list.listId}`}
                        >
                          <Check className={`mr-2 h-4 w-4 ${selectedList === list.listId ? "opacity-100" : "opacity-0"}`} />
                          <span className="flex-1 truncate">{list.name}</span>
                          {list.listSize !== undefined && (
                            <Badge variant="secondary" className="ml-2 text-xs">{list.listSize}</Badge>
                          )}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          )}
          {selectedListInfo && (
            <Badge variant="outline" className="text-sm">
              {selectedListInfo.listSize || 0} contacts
            </Badge>
          )}
        </div>
      </div>

      {/* List Loading Error */}
      {listsError && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="py-4">
            <div className="flex items-center gap-2 text-red-800">
              <AlertCircle className="w-5 h-5" />
              <span>{listsError instanceof Error ? listsError.message : "Failed to load HubSpot lists"}</span>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Search Contacts</CardTitle>
              <CardDescription>
                Search by name, email, or company
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFilters(!showFilters)}
            >
              <Filter className="w-4 h-4 mr-2" />
              {showFilters ? "Hide" : "Show"} Filters
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Portal Selector */}
          {portals.length > 1 && (
            <div className="flex gap-2">
              {portals.map((portal: any) => (
                <Button
                  key={portal.id}
                  variant={selectedPortal === portal.id ? "default" : "outline"}
                  onClick={() => setSelectedPortal(portal.id)}
                  data-testid={`button-select-portal-${portal.name.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  {portal.name}
                </Button>
              ))}
            </div>
          )}

          {/* Advanced Filters */}
          {showFilters && (
            <Card className="bg-muted/30">
              <CardContent className="pt-6">
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <Label>Engagement Level</Label>
                    <Select value={engagementFilter} onValueChange={setEngagementFilter}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Levels</SelectItem>
                        <SelectItem value="hot">Hot (&lt; 7 days)</SelectItem>
                        <SelectItem value="warm">Warm (7-30 days)</SelectItem>
                        <SelectItem value="cold">Cold (&gt; 30 days)</SelectItem>
                        <SelectItem value="never">Never Contacted</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Search Form */}
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Search contacts..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
                data-testid="input-search-contacts"
              />
            </div>
            <Button type="submit" disabled={searchQuery.length < 2} data-testid="button-search">
              Search
            </Button>
          </form>

          {/* Results */}
          <div className="space-y-2">
            {isLoading && (
              <div className="text-center py-8 text-muted-foreground">
                Searching contacts...
              </div>
            )}

            {!isLoading && filteredContacts.length === 0 && (
              <div className="text-center py-8 text-muted-foreground">
                {selectedPortal === "all" && searchQuery.length < 2 
                  ? 'Enter a search term to find contacts across all portals' 
                  : searchQuery.length >= 2 
                    ? 'No contacts found matching your search' 
                    : 'No contacts found'}
              </div>
            )}

            {filteredContacts.map((contact) => {
              const { level, color, daysSince } = getEngagementLevel(contact);
              const firstName = contact.properties.firstname || '';
              const lastName = contact.properties.lastname || '';
              const company = contact.properties.company || '';
              
              return (
                <Card key={contact.id} data-testid={`card-contact-${contact.id}`} className="hover:bg-muted/50 transition-colors">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between gap-6">
                      {/* Left: Contact Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-2">
                          <div>
                            <div className="font-semibold text-lg" data-testid={`text-contact-name-${contact.id}`}>
                              {firstName} {lastName}
                            </div>
                            {company && (
                              <div className="text-sm text-muted-foreground mt-0.5">
                                {company}
                              </div>
                            )}
                          </div>
                          <Badge variant="outline" className={`${color} text-xs`}>
                            {level}
                          </Badge>
                          {(contact as any)._portalName && (
                            <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
                              {(contact as any)._portalName}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-4 text-sm">
                          {(contact.properties.phone || contact.properties.mobilephone) && (
                            <div className="flex items-center gap-3" data-testid={`text-contact-phone-${contact.id}`}>
                              {contact.properties.phone && (
                                <div className="flex items-center gap-1.5">
                                  <Phone className="w-4 h-4 text-muted-foreground" />
                                  <span className="font-mono text-sm">{contact.properties.phone}</span>
                                  <Badge variant="outline" className="text-[10px] px-1 py-0">Main</Badge>
                                </div>
                              )}
                              {contact.properties.mobilephone && (
                                <div className="flex items-center gap-1.5">
                                  <Phone className="w-4 h-4 text-muted-foreground" />
                                  <span className="font-mono text-sm">{contact.properties.mobilephone}</span>
                                  <Badge variant="outline" className="text-[10px] px-1 py-0">Mobile</Badge>
                                </div>
                              )}
                            </div>
                          )}
                          {contact.properties.email && (
                            <div className="flex items-center gap-1.5" data-testid={`text-contact-email-${contact.id}`}>
                              <Mail className="w-4 h-4 text-muted-foreground" />
                              <span className="truncate">{contact.properties.email}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      
                      {/* Right: Activity Stats & Actions */}
                      <div className="flex items-center gap-6">
                        {/* Activity Summary */}
                        <div className="flex gap-4 text-sm text-muted-foreground">
                          <div className="text-center">
                            <div className="flex items-center gap-1">
                              <PhoneIncoming className="w-4 h-4" />
                              <span className="font-semibold">0</span>
                            </div>
                            <div className="text-xs">Calls</div>
                          </div>
                          <div className="text-center">
                            <div className="flex items-center gap-1">
                              <MessageSquare className="w-4 h-4" />
                              <span className="font-semibold">0</span>
                            </div>
                            <div className="text-xs">SMS</div>
                          </div>
                          <div className="text-center">
                            <div className="flex items-center gap-1">
                              <Clock className="w-4 h-4" />
                              <span className="font-semibold text-xs">Never</span>
                            </div>
                            <div className="text-xs">Last Contact</div>
                          </div>
                        </div>
                        
                        {/* Action Buttons */}
                        <div className="flex gap-2">
                          {(contact.properties.phone || contact.properties.mobilephone) && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleCallClick(contact)}
                                data-testid={`button-call-${contact.id}`}
                              >
                                <Phone className="w-4 h-4 mr-1" />
                                Call
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleSmsClick(contact)}
                                data-testid={`button-sms-${contact.id}`}
                              >
                                <MessageSquare className="w-4 h-4 mr-1" />
                                SMS
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSelectedContactForDetail(contact);
                                  setDetailPanelOpen(true);
                                }}
                                data-testid={`button-view-${contact.id}`}
                              >
                                <ChevronRight className="w-4 h-4" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* SMS Dialog with Templates */}
      <Dialog open={smsDialogOpen} onOpenChange={setSmsDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Send SMS</DialogTitle>
            <DialogDescription>
              Send a text message to {selectedContactForSms && getContactName(selectedContactForSms)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* SMS Templates */}
            <div className="space-y-2">
              <Label>Quick Templates</Label>
              <div className="flex flex-wrap gap-2">
                {SMS_TEMPLATES.map(template => (
                  <Button
                    key={template.id}
                    variant="outline"
                    size="sm"
                    onClick={() => useSmsTemplate(template.id)}
                  >
                    {template.name}
                  </Button>
                ))}
              </div>
            </div>
            
            <Separator />
            
            <div className="space-y-2">
              <Label htmlFor="sms-from">Your Number</Label>
              <Select value={selectedFromNumber} onValueChange={setSelectedFromNumber}>
                <SelectTrigger id="sms-from" data-testid="select-sms-from">
                  <SelectValue placeholder="Select your number" />
                </SelectTrigger>
                <SelectContent>
                  {numbers?.map((num: any) => (
                    <SelectItem key={num.id} value={num.phoneNumber}>
                      {num.phoneNumber} ({num.brand})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sms-to">To Number</Label>
              {selectedContactForSms && hasMultiplePhones(selectedContactForSms) ? (
                <Select value={selectedToNumber} onValueChange={setSelectedToNumber}>
                  <SelectTrigger id="sms-to" data-testid="select-sms-to">
                    <SelectValue placeholder="Select phone number" />
                  </SelectTrigger>
                  <SelectContent>
                    {getContactPhoneNumbers(selectedContactForSms).map((phone) => (
                      <SelectItem key={phone.number} value={phone.number}>
                        {phone.number} ({phone.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="sms-to"
                  value={selectedToNumber || (selectedContactForSms ? getContactPhone(selectedContactForSms) : "")}
                  disabled
                  data-testid="input-sms-to"
                />
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="sms-message">Message</Label>
              <Textarea
                id="sms-message"
                value={smsMessage}
                onChange={(e) => setSmsMessage(e.target.value)}
                placeholder="Type your message..."
                rows={6}
                data-testid="textarea-sms-message"
              />
              <p className="text-xs text-muted-foreground">{smsMessage.length} / 160 characters</p>
            </div>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setSmsDialogOpen(false)} data-testid="button-cancel-sms">
                Cancel
              </Button>
              <Button
                onClick={async () => {
                  // Validate portal selection - allow "all" since we'll use contact's portal
                  if (!selectedPortal) {
                    toast.error("No portal configured");
                    return;
                  }
                  // When "all" is selected, verify contact has portal info
                  if (selectedPortal === "all" && !(selectedContactForSms as any)?._portalId) {
                    toast.error("Contact is missing portal information");
                    return;
                  }
                  if (!selectedFromNumber || !smsMessage || !selectedContactForSms) {
                    toast.error("Please fill in all fields");
                    return;
                  }
                  const toNumber = selectedToNumber || getContactPhone(selectedContactForSms);
                  if (!toNumber || toNumber === "No phone") {
                    toast.error("Please select a phone number");
                    return;
                  }

                  try {
                    // Use contact's portal when in "All Portals" mode
                    const effectivePortalId = selectedPortal === "all" 
                      ? (selectedContactForSms as any)?._portalId 
                      : selectedPortal;
                    
                    if (!effectivePortalId) {
                      toast.error("Unable to determine portal for this contact");
                      return;
                    }
                    
                    await sendSms.mutateAsync({
                      to: toNumber,
                      from: selectedFromNumber,
                      message: smsMessage,
                      portalId: effectivePortalId,
                    });
                    toast.success(`SMS sent to ${getContactName(selectedContactForSms)}`);
                    setSmsMessage("");
                    setSmsDialogOpen(false);
                  } catch (error) {
                    toast.error("Failed to send SMS");
                  }
                }}
                disabled={!selectedFromNumber || !smsMessage || sendSms.isPending || (selectedContactForSms && hasMultiplePhones(selectedContactForSms) && !selectedToNumber)}
                data-testid="button-send-sms"
              >
                {sendSms.isPending ? "Sending..." : "Send SMS"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Phone Choice Dialog for Calls */}
      <Dialog open={phoneChoiceDialogOpen} onOpenChange={setPhoneChoiceDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Select Phone Number</DialogTitle>
            <DialogDescription>
              {phoneChoiceContact && getContactName(phoneChoiceContact)} has multiple phone numbers. Which would you like to call?
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {phoneChoiceContact && getContactPhoneNumbers(phoneChoiceContact).map((phone) => (
              <Button
                key={phone.number}
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  setPhoneChoiceDialogOpen(false);
                  navigateToSoftphone(phoneChoiceContact, phone.number);
                }}
                data-testid={`button-select-phone-${phone.type.toLowerCase()}`}
              >
                <Phone className="w-4 h-4 mr-2" />
                {phone.number}
                <Badge variant="secondary" className="ml-auto">{phone.type}</Badge>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Contact Detail Panel */}
      <Sheet open={detailPanelOpen} onOpenChange={setDetailPanelOpen}>
        <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{selectedContactForDetail && getContactName(selectedContactForDetail)}</SheetTitle>
            <SheetDescription>
              Contact activity and communication history
            </SheetDescription>
          </SheetHeader>
          
          {selectedContactForDetail && (
            <div className="mt-6 space-y-6">
              {/* Contact Info */}
              <div className="space-y-2">
                <h3 className="font-semibold">Contact Information</h3>
                <div className="space-y-1 text-sm">
                  {selectedContactForDetail.properties.company && (
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Company:</span>
                      <span>{selectedContactForDetail.properties.company}</span>
                    </div>
                  )}
                  {selectedContactForDetail.properties.phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4 text-muted-foreground" />
                      <span>{selectedContactForDetail.properties.phone}</span>
                      <Badge variant="outline" className="text-xs">Main</Badge>
                    </div>
                  )}
                  {selectedContactForDetail.properties.mobilephone && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-4 h-4 text-muted-foreground" />
                      <span>{selectedContactForDetail.properties.mobilephone}</span>
                      <Badge variant="outline" className="text-xs">Mobile</Badge>
                    </div>
                  )}
                  {selectedContactForDetail.properties.email && (
                    <div className="flex items-center gap-2">
                      <Mail className="w-4 h-4 text-muted-foreground" />
                      <span>{selectedContactForDetail.properties.email}</span>
                    </div>
                  )}
                </div>
              </div>

              <Separator />

              {/* Activity Stats */}
              {contactActivity && (
                <div className="grid grid-cols-2 gap-4">
                  <Card>
                    <CardContent className="pt-6">
                      <div className="text-2xl font-bold">{contactActivity.stats.totalCalls}</div>
                      <p className="text-xs text-muted-foreground">Total Calls</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-6">
                      <div className="text-2xl font-bold">{contactActivity.stats.totalSms}</div>
                      <p className="text-xs text-muted-foreground">Total Messages</p>
                    </CardContent>
                  </Card>
                  <Card className="col-span-2">
                    <CardContent className="pt-6">
                      <div className="text-sm font-medium">
                        {contactActivity.stats.lastContactedAt 
                          ? `Last contacted ${formatDistanceToNow(new Date(contactActivity.stats.lastContactedAt), { addSuffix: true })}`
                          : "Never contacted"}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}

              <Separator />

              {/* Activity Timeline */}
              <div>
                <h3 className="font-semibold mb-4">Activity Timeline</h3>
                {contactActivity && (
                  <Tabs defaultValue="all">
                    <TabsList className="grid w-full grid-cols-3">
                      <TabsTrigger value="all">All ({contactActivity.stats.totalCalls + contactActivity.stats.totalSms})</TabsTrigger>
                      <TabsTrigger value="calls">Calls ({contactActivity.stats.totalCalls})</TabsTrigger>
                      <TabsTrigger value="sms">SMS ({contactActivity.stats.totalSms})</TabsTrigger>
                    </TabsList>
                    <TabsContent value="all" className="space-y-3 mt-4">
                      {[...contactActivity.calls.map(c => ({ ...c, type: 'call' })), 
                        ...contactActivity.sms.map(s => ({ ...s, type: 'sms' }))]
                        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                        .map((activity, idx) => (
                          <div key={idx} className="flex gap-3 p-3 rounded-lg border">
                            {activity.type === 'call' ? (
                              activity.direction === 'inbound' ? (
                                <PhoneIncoming className="w-5 h-5 text-blue-600 mt-0.5" />
                              ) : (
                                <PhoneOutgoing className="w-5 h-5 text-green-600 mt-0.5" />
                              )
                            ) : (
                              <MessageSquare className="w-5 h-5 text-purple-600 mt-0.5" />
                            )}
                            <div className="flex-1 space-y-1">
                              <div className="flex items-center justify-between">
                                <p className="text-sm font-medium">
                                  {activity.type === 'call' 
                                    ? `${activity.direction === 'inbound' ? 'Incoming' : 'Outgoing'} Call`
                                    : `${activity.direction === 'inbound' ? 'Received' : 'Sent'} SMS`}
                                </p>
                                <span className="text-xs text-muted-foreground">
                                  {format(new Date(activity.timestamp), 'MMM d, h:mm a')}
                                </span>
                              </div>
                              {activity.type === 'call' && (
                                <p className="text-sm text-muted-foreground">
                                  Duration: {Math.floor(activity.duration / 60)}:{(activity.duration % 60).toString().padStart(2, '0')} • Status: {activity.status}
                                </p>
                              )}
                              {activity.type === 'sms' && activity.body && (
                                <p className="text-sm text-muted-foreground line-clamp-2">{activity.body}</p>
                              )}
                            </div>
                          </div>
                        ))}
                      {contactActivity.calls.length === 0 && contactActivity.sms.length === 0 && (
                        <div className="text-center py-8 text-muted-foreground">
                          <AlertCircle className="w-12 h-12 mx-auto mb-2 opacity-50" />
                          <p>No activity yet</p>
                        </div>
                      )}
                    </TabsContent>
                    <TabsContent value="calls" className="space-y-3 mt-4">
                      {contactActivity.calls.map((call, idx) => (
                        <div key={idx} className="flex gap-3 p-3 rounded-lg border">
                          {call.direction === 'inbound' ? (
                            <PhoneIncoming className="w-5 h-5 text-blue-600 mt-0.5" />
                          ) : (
                            <PhoneOutgoing className="w-5 h-5 text-green-600 mt-0.5" />
                          )}
                          <div className="flex-1 space-y-1">
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-medium">
                                {call.direction === 'inbound' ? 'Incoming' : 'Outgoing'} Call
                              </p>
                              <span className="text-xs text-muted-foreground">
                                {format(new Date(call.timestamp), 'MMM d, h:mm a')}
                              </span>
                            </div>
                            <p className="text-sm text-muted-foreground">
                              Duration: {Math.floor(call.duration / 60)}:{(call.duration % 60).toString().padStart(2, '0')} • Status: {call.status}
                            </p>
                          </div>
                        </div>
                      ))}
                      {contactActivity.calls.length === 0 && (
                        <div className="text-center py-8 text-muted-foreground">
                          <Phone className="w-12 h-12 mx-auto mb-2 opacity-50" />
                          <p>No calls yet</p>
                        </div>
                      )}
                    </TabsContent>
                    <TabsContent value="sms" className="space-y-3 mt-4">
                      {contactActivity.sms.map((sms, idx) => (
                        <div key={idx} className="flex gap-3 p-3 rounded-lg border">
                          <MessageSquare className="w-5 h-5 text-purple-600 mt-0.5" />
                          <div className="flex-1 space-y-1">
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-medium">
                                {sms.direction === 'inbound' ? 'Received' : 'Sent'} SMS
                              </p>
                              <span className="text-xs text-muted-foreground">
                                {format(new Date(sms.timestamp), 'MMM d, h:mm a')}
                              </span>
                            </div>
                            {sms.body && (
                              <p className="text-sm text-muted-foreground">{sms.body}</p>
                            )}
                          </div>
                        </div>
                      ))}
                      {contactActivity.sms.length === 0 && (
                        <div className="text-center py-8 text-muted-foreground">
                          <MessageSquare className="w-12 h-12 mx-auto mb-2 opacity-50" />
                          <p>No messages yet</p>
                        </div>
                      )}
                    </TabsContent>
                  </Tabs>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
