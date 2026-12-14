import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Phone, MessageSquare, Mail, Search, User } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useSoftphone } from "@/providers/SoftphoneProvider";
import { toast } from "sonner";
import { useLocation } from "wouter";

type Contact = {
  id: string;
  portalId?: string;
  portalName?: string;
  properties: {
    firstname?: string;
    lastname?: string;
    phone?: string;
    mobilephone?: string;
    email?: string;
    company?: string;
  };
};

export default function MobileContacts() {
  const { activeOrgId } = useAuth();
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const { makeCall, deviceReady, callState } = useSoftphone();
  const [isDialing, setIsDialing] = useState(false);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Fetch ALL portals across all orgs user has access to
  const { data: portals = [] } = useQuery({
    queryKey: ["/api/portals/all"],
    queryFn: async () => {
      const response = await fetch("/api/portals/all");
      if (!response.ok) throw new Error("Failed to fetch portals");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });

  // Fetch numbers (organization's phone number assignments)
  const { data: numbers = [] } = useQuery({
    queryKey: ["/api/numbers", activeOrgId],
    queryFn: async () => {
      const response = await fetch("/api/numbers");
      if (!response.ok) throw new Error("Failed to fetch numbers");
      return response.json();
    },
    enabled: Boolean(activeOrgId),
  });

  // Fetch all contacts from ALL portals (default view)
  const { data: allContacts = [], isLoading: isLoadingAll } = useQuery<Contact[]>({
    queryKey: ["/api/portals/contacts/all", portals, activeOrgId],
    queryFn: async () => {
      if (portals.length === 0) return [];
      
      // Fetch contacts from all portals in parallel
      const results = await Promise.all(
        portals.map(async (portal: any) => {
          try {
            const response = await fetch(`/api/portals/${portal.id}/contacts`);
            if (!response.ok) return [];
            const contacts = await response.json();
            // Add portal info to each contact
            return contacts.map((c: Contact) => ({
              ...c,
              portalId: portal.id,
              portalName: portal.name,
            }));
          } catch {
            return [];
          }
        })
      );
      
      // Merge and flatten all contacts
      return results.flat();
    },
    enabled: portals.length > 0,
  });

  // Search contacts across ALL portals using cross-portal search endpoint
  const { data: searchResults = [], isLoading: isLoadingSearch } = useQuery<Contact[]>({
    queryKey: ["/api/contacts/search-all", debouncedQuery, activeOrgId],
    queryFn: async () => {
      if (!debouncedQuery || debouncedQuery.length < 2) {
        return [];
      }
      
      const response = await fetch(
        `/api/contacts/search-all?q=${encodeURIComponent(debouncedQuery)}`
      );
      if (!response.ok) return [];
      return response.json();
    },
    enabled: debouncedQuery.length >= 2,
  });

  // Use search results if searching, otherwise show all contacts
  const contacts = debouncedQuery.length >= 2 ? searchResults : allContacts;
  const isLoading = debouncedQuery.length >= 2 ? isLoadingSearch : isLoadingAll;

  const getContactName = (contact: Contact) => {
    const firstName = contact.properties.firstname || "";
    const lastName = contact.properties.lastname || "";
    return `${firstName} ${lastName}`.trim() || "No name";
  };

  const getContactPhone = (contact: Contact) => {
    return contact.properties.phone || contact.properties.mobilephone || "";
  };

  const handleCall = async (contact: Contact) => {
    const phone = getContactPhone(contact);
    if (!phone) {
      toast.error("No phone number for this contact");
      return;
    }

    if (callState !== 'idle') {
      toast.error("Already on a call");
      return;
    }

    // If softphone isn't ready, navigate to dialer with the number pre-filled
    if (!deviceReady) {
      console.log('[Contacts] Softphone not ready, navigating to dialer with number');
      setLocation(`/mobile?call=${encodeURIComponent(phone)}&contact=${encodeURIComponent(JSON.stringify({ id: contact.id, properties: contact.properties }))}`);
      return;
    }

    try {
      setIsDialing(true);
      // Pass the contact info for HubSpot logging
      await makeCall(phone, {
        id: contact.id,
        properties: contact.properties,
      });
      // Navigate to dialer to see the call in progress
      setLocation("/mobile");
    } catch (error: any) {
      toast.error(error.message || "Failed to make call");
    } finally {
      setIsDialing(false);
    }
  };

  const handleSMS = (contact: Contact) => {
    // Navigate to messages tab with this contact pre-selected
    setLocation("/mobile/messages");
  };

  return (
    <div className="flex flex-col h-full bg-background" data-testid="page-mobile-contacts">
      {/* Search Bar */}
      <div className="sticky top-0 z-10 bg-background p-4 border-b">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search all contacts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 h-12 text-base"
            data-testid="input-contact-search"
          />
        </div>
        {portals.length > 1 && (
          <p className="text-xs text-muted-foreground mt-2 text-center">
            Showing contacts from all {portals.length} portals
          </p>
        )}
      </div>

      {/* Contacts List */}
      <div className="flex-1 overflow-y-auto">
        {isLoading && debouncedQuery.length >= 2 && (
          <div className="flex items-center justify-center p-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        )}

        {!isLoading && contacts.length === 0 && debouncedQuery.length < 2 && (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <User className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">No Contacts</h3>
            <p className="text-sm text-muted-foreground">
              No contacts available
            </p>
          </div>
        )}

        {!isLoading && contacts.length === 0 && debouncedQuery.length >= 2 && (
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <User className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">No contacts found</h3>
            <p className="text-sm text-muted-foreground">
              Try a different search term
            </p>
          </div>
        )}

        <div className="divide-y">
          {contacts.map((contact) => {
            const phone = getContactPhone(contact);
            const hasPhone = Boolean(phone);

            return (
              <Card
                key={contact.id}
                className="rounded-none border-0 border-b hover:bg-accent transition-colors"
                data-testid={`contact-card-${contact.id}`}
              >
                <div className="p-4">
                  {/* Contact Info */}
                  <div className="mb-3">
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="font-medium text-base">
                        {getContactName(contact)}
                      </h3>
                      {contact.portalName && (
                        <Badge variant="secondary" className="text-xs">
                          {contact.portalName}
                        </Badge>
                      )}
                    </div>
                    {contact.properties.company && (
                      <p className="text-sm text-muted-foreground mb-1">
                        {contact.properties.company}
                      </p>
                    )}
                    {phone && (
                      <p className="text-sm text-muted-foreground">
                        {phone}
                      </p>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="default"
                      className="flex-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCall(contact);
                      }}
                      disabled={!hasPhone || isDialing || callState !== 'idle'}
                      data-testid={`button-call-${contact.id}`}
                    >
                      <Phone className="h-4 w-4 mr-1" />
                      {isDialing ? "Dialing..." : "Call"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSMS(contact);
                      }}
                      disabled={!hasPhone}
                      data-testid={`button-sms-${contact.id}`}
                    >
                      <MessageSquare className="h-4 w-4 mr-1" />
                      SMS
                    </Button>
                    {contact.properties.email && (
                      <Button
                        size="sm"
                        variant="outline"
                        asChild
                      >
                        <a href={`mailto:${contact.properties.email}`}>
                          <Mail className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
