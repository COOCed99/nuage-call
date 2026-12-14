import { useImpersonation } from '@/hooks/useImpersonation';
import { Button } from '@/components/ui/button';
import { UserRoundCog, X, AlertTriangle } from 'lucide-react';

export function ImpersonationBanner() {
  const { isImpersonating, originalUser, targetUser, stopImpersonation, isStopping } = useImpersonation();

  if (!isImpersonating) {
    return null;
  }

  return (
    <div 
      className="fixed top-0 left-0 right-0 z-[100] bg-gradient-to-r from-amber-500 via-orange-500 to-red-500 text-white shadow-lg"
      data-testid="impersonation-banner"
    >
      <div className="max-w-7xl mx-auto px-4 py-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-white/20 rounded-full px-3 py-1">
            <AlertTriangle className="w-4 h-4" />
            <span className="text-xs font-semibold uppercase tracking-wider">Impersonation Mode</span>
          </div>
          <div className="flex items-center gap-2">
            <UserRoundCog className="w-5 h-5" />
            <span className="text-sm">
              Viewing as <strong className="font-semibold">{targetUser?.name || targetUser?.email}</strong>
            </span>
            {originalUser && (
              <span className="text-xs opacity-80">
                (logged in as {originalUser.name || originalUser.email})
              </span>
            )}
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => stopImpersonation()}
          disabled={isStopping}
          className="bg-white/20 hover:bg-white/30 text-white border-white/30 gap-2"
          data-testid="button-stop-impersonation"
        >
          <X className="w-4 h-4" />
          {isStopping ? 'Exiting...' : 'Exit Impersonation'}
        </Button>
      </div>
    </div>
  );
}
