import { useState, useRef, useEffect } from "react";
import { useSmsNotification } from "@/providers/SmsNotificationProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { 
  MessageSquare, 
  X, 
  Send, 
  ExternalLink, 
  User, 
  Building, 
  Mail,
  Minimize2,
  Maximize2
} from "lucide-react";
import { useLocation } from "wouter";
import { format } from "date-fns";

export function FloatingSmsChatWindow() {
  const [, setLocation] = useLocation();
  const [messageText, setMessageText] = useState("");
  const [isMinimized, setIsMinimized] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  const { 
    floatingChatOpen, 
    closeFloatingChat, 
    floatingMessages, 
    floatingConversation, 
    floatingContact,
    sendFloatingMessage
  } = useSmsNotification();

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [floatingMessages]);

  if (!floatingChatOpen || !floatingConversation) return null;

  const contactName = floatingContact?.properties?.firstname 
    ? `${floatingContact.properties.firstname} ${floatingContact.properties.lastname || ''}`.trim()
    : floatingConversation.contactPhone;

  const contactCompany = floatingContact?.properties?.company;
  const contactEmail = floatingContact?.properties?.email;
  const hubspotUrl = floatingContact?.url;

  const handleSend = async () => {
    if (!messageText.trim() || isSending) return;
    
    setIsSending(true);
    try {
      await sendFloatingMessage(messageText);
      setMessageText("");
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleGoToFullView = () => {
    setLocation('/sms');
    closeFloatingChat();
  };

  const handleViewInHubSpot = () => {
    if (hubspotUrl) {
      window.open(hubspotUrl, '_blank');
    }
  };

  if (isMinimized) {
    return (
      <div 
        className="fixed bottom-4 right-4 z-[9998] cursor-pointer"
        onClick={() => setIsMinimized(false)}
        data-testid="floating-sms-minimized"
      >
        <div className="bg-blue-600 text-white rounded-full p-4 shadow-xl hover:bg-blue-700 transition-colors">
          <MessageSquare className="w-6 h-6" />
        </div>
      </div>
    );
  }

  return (
    <Card className="fixed bottom-4 right-4 z-[9998] w-96 max-h-[600px] shadow-2xl border-2 border-blue-200 flex flex-col"
          data-testid="floating-sms-chat">
      <CardHeader className="bg-blue-600 text-white rounded-t-lg py-3 px-4 flex-shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">{contactName}</CardTitle>
              <p className="text-xs text-blue-200">{floatingConversation.contactPhone}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {hubspotUrl && (
              <Button 
                size="sm" 
                variant="ghost" 
                onClick={handleViewInHubSpot}
                className="text-white hover:bg-blue-500 h-8 w-8 p-0"
                data-testid="button-hubspot-floating"
              >
                <ExternalLink className="w-4 h-4" />
              </Button>
            )}
            <Button 
              size="sm" 
              variant="ghost" 
              onClick={handleGoToFullView}
              className="text-white hover:bg-blue-500 h-8 w-8 p-0"
              data-testid="button-fullview-floating"
            >
              <Maximize2 className="w-4 h-4" />
            </Button>
            <Button 
              size="sm" 
              variant="ghost" 
              onClick={() => setIsMinimized(true)}
              className="text-white hover:bg-blue-500 h-8 w-8 p-0"
              data-testid="button-minimize-floating"
            >
              <Minimize2 className="w-4 h-4" />
            </Button>
            <Button 
              size="sm" 
              variant="ghost" 
              onClick={closeFloatingChat}
              className="text-white hover:bg-blue-500 h-8 w-8 p-0"
              data-testid="button-close-floating"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </CardHeader>

      {(contactCompany || contactEmail) && (
        <div className="bg-blue-50 border-b px-4 py-2 flex-shrink-0">
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            {contactCompany && (
              <div className="flex items-center gap-1">
                <Building className="w-3 h-3" />
                <span>{contactCompany}</span>
              </div>
            )}
            {contactEmail && (
              <div className="flex items-center gap-1">
                <Mail className="w-3 h-3" />
                <span>{contactEmail}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <CardContent className="flex-1 overflow-y-auto p-4 min-h-[200px] max-h-[350px]">
        <div className="space-y-3">
          {floatingMessages.map((msg: any) => (
            <div 
              key={msg.id}
              className={`flex ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
            >
              <div 
                className={`max-w-[80%] rounded-lg px-3 py-2 ${
                  msg.direction === 'outbound' 
                    ? 'bg-blue-600 text-white' 
                    : 'bg-gray-100 text-gray-900'
                }`}
              >
                <p className="text-sm whitespace-pre-wrap">{msg.body}</p>
                <p className={`text-xs mt-1 ${
                  msg.direction === 'outbound' ? 'text-blue-200' : 'text-gray-500'
                }`}>
                  {msg.timestamp ? format(new Date(msg.timestamp), 'HH:mm') : ''}
                </p>
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>
      </CardContent>

      <div className="p-3 border-t bg-white rounded-b-lg flex-shrink-0">
        <div className="flex gap-2">
          <Input
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="Type a message..."
            className="flex-1"
            disabled={isSending}
            data-testid="input-floating-message"
          />
          <Button 
            onClick={handleSend}
            disabled={!messageText.trim() || isSending}
            className="bg-blue-600 hover:bg-blue-700"
            data-testid="button-send-floating"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </Card>
  );
}
