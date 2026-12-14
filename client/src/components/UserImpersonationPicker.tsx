import { useState } from 'react';
import { useImpersonation, useUserSearch, SearchUser } from '@/hooks/useImpersonation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { UserRoundCog, Search, Loader2 } from 'lucide-react';

interface UserImpersonationPickerProps {
  trigger?: React.ReactNode;
}

export function UserImpersonationPicker({ trigger }: UserImpersonationPickerProps) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<SearchUser | null>(null);
  const [reason, setReason] = useState('');

  const { startImpersonation, isStarting, isImpersonating } = useImpersonation();
  const { data, isLoading } = useUserSearch(searchQuery, open);

  const handleImpersonate = () => {
    if (!selectedUser) return;
    startImpersonation(
      { targetUserId: selectedUser.id, reason: reason || undefined },
      {
        onSuccess: () => {
          setOpen(false);
          setSelectedUser(null);
          setReason('');
          setSearchQuery('');
        },
      }
    );
  };

  if (isImpersonating) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger || (
          <Button 
            variant="outline" 
            size="sm" 
            className="gap-2"
            data-testid="button-open-impersonation"
          >
            <UserRoundCog className="w-4 h-4" />
            Impersonate User
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserRoundCog className="w-5 h-5" />
            Impersonate User
          </DialogTitle>
          <DialogDescription>
            Search for a user to view the platform as they would see it. All impersonation sessions are logged.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search by name or email..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSelectedUser(null);
              }}
              className="pl-10"
              data-testid="input-impersonation-search"
            />
          </div>

          <ScrollArea className="h-[300px] border rounded-lg">
            {isLoading && (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            )}
            
            {!isLoading && data?.users && data.users.length === 0 && searchQuery && (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                No users found matching "{searchQuery}"
              </div>
            )}

            {!isLoading && data?.users && data.users.length > 0 && (
              <div className="p-2 space-y-1">
                {data.users.map((user) => (
                  <button
                    key={user.id}
                    onClick={() => setSelectedUser(user)}
                    className={`w-full text-left p-3 rounded-lg transition-colors ${
                      selectedUser?.id === user.id
                        ? 'bg-primary/10 border-2 border-primary'
                        : 'hover:bg-muted border-2 border-transparent'
                    }`}
                    data-testid={`user-option-${user.id}`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{user.name || 'Unknown'}</div>
                        <div className="text-sm text-muted-foreground truncate">{user.email}</div>
                        {user.memberships.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {user.memberships.slice(0, 3).map((m, i) => (
                              <Badge key={i} variant="secondary" className="text-xs">
                                {m.organization} ({m.role})
                              </Badge>
                            ))}
                            {user.memberships.length > 3 && (
                              <Badge variant="outline" className="text-xs">
                                +{user.memberships.length - 3} more
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {!isLoading && !searchQuery && (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                Start typing to search for users
              </div>
            )}
          </ScrollArea>

          {selectedUser && (
            <div className="space-y-3 p-4 bg-muted/50 rounded-lg">
              <div className="text-sm">
                <strong>Selected:</strong> {selectedUser.name} ({selectedUser.email})
              </div>
              <Input
                placeholder="Reason for impersonation (optional)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                data-testid="input-impersonation-reason"
              />
              <Button
                onClick={handleImpersonate}
                disabled={isStarting}
                className="w-full gap-2"
                data-testid="button-confirm-impersonation"
              >
                {isStarting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Starting...
                  </>
                ) : (
                  <>
                    <UserRoundCog className="w-4 h-4" />
                    Impersonate {selectedUser.name || selectedUser.email}
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
