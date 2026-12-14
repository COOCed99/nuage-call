import { useSmsNotification } from "@/providers/SmsNotificationProvider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, X, ExternalLink, User, Building, Mail, Maximize2 } from "lucide-react";
import { useLocation } from "wouter";

export function IncomingSmsBanner() {
  const [, setLocation] = useLocation();
  const { 
    notifications, 
    hasUnread, 
    dismissNotification, 
    openFloatingChat 
  } = useSmsNotification();

  if (!hasUnread) return null;

  const latestNotification = notifications[0];
  if (!latestNotification) return null;

  const { message, conversation, contact } = latestNotification;

  const contactName = contact?.properties?.firstname 
    ? `${contact.properties.firstname} ${contact.properties.lastname || ''}`.trim()
    : null;

  const contactCompany = contact?.properties?.company;
  const contactEmail = contact?.properties?.email;
  const hubspotUrl = contact?.url;

  const handleOpenChat = () => {
    openFloatingChat(conversation.id);
    dismissNotification(latestNotification.id);
  };

  const handleGoToSms = () => {
    setLocation('/sms');
    dismissNotification(latestNotification.id);
  };

  const handleViewInHubSpot = () => {
    if (hubspotUrl) {
      window.open(hubspotUrl, '_blank');
    }
  };

  const handleDismiss = () => {
    dismissNotification(latestNotification.id);
  };

  return (
    <div className="fixed top-4 right-4 z-[9999] w-96 bg-blue-600 text-white rounded-lg shadow-2xl border-2 border-blue-400 animate-in slide-in-from-right duration-300"
         data-testid="incoming-sms-banner">
      <div className="p-4">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-blue-500 rounded-full flex items-center justify-center">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">New SMS</div>
              <div className="text-xs text-blue-200">
                {message.fromNumber}
              </div>
            </div>
          </div>
          {notifications.length > 1 && (
            <Badge variant="secondary" className="bg-blue-500 text-white">
              +{notifications.length - 1} more
            </Badge>
          )}
        </div>

        {(contactName || contactCompany || contactEmail) && (
          <div className="bg-blue-700/50 rounded-lg p-3 mb-3 space-y-1">
            {contactName && (
              <div className="flex items-center gap-2 text-sm">
                <User className="w-4 h-4 text-blue-300" />
                <span className="font-medium">{contactName}</span>
              </div>
            )}
            {contactCompany && (
              <div className="flex items-center gap-2 text-sm text-blue-200">
                <Building className="w-4 h-4 text-blue-300" />
                <span>{contactCompany}</span>
              </div>
            )}
            {contactEmail && (
              <div className="flex items-center gap-2 text-sm text-blue-200">
                <Mail className="w-4 h-4 text-blue-300" />
                <span>{contactEmail}</span>
              </div>
            )}
          </div>
        )}

        <div className="bg-blue-700/50 rounded-lg p-3 mb-3">
          <p className="text-sm line-clamp-3">{message.body}</p>
        </div>

        <div className="flex gap-2">
          <Button 
            size="sm" 
            variant="secondary"
            onClick={handleOpenChat}
            className="flex-1 bg-white text-blue-600 hover:bg-blue-50"
            data-testid="button-open-sms-chat"
          >
            <MessageSquare className="w-4 h-4 mr-1" />
            Reply
          </Button>
          <Button 
            size="sm" 
            variant="secondary"
            onClick={handleGoToSms}
            className="flex-1 bg-blue-500 text-white hover:bg-blue-400"
            data-testid="button-go-to-sms"
          >
            <Maximize2 className="w-4 h-4 mr-1" />
            Full View
          </Button>
          {hubspotUrl && (
            <Button 
              size="sm" 
              variant="ghost"
              onClick={handleViewInHubSpot}
              className="text-white hover:bg-blue-500"
              data-testid="button-view-hubspot-sms"
            >
              <ExternalLink className="w-4 h-4" />
            </Button>
          )}
          <Button 
            size="sm" 
            variant="ghost"
            onClick={handleDismiss}
            className="text-white hover:bg-blue-500"
            data-testid="button-dismiss-sms"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
