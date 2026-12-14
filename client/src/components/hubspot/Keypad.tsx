/**
 * Phone keypad. Before a call it types into the number; during a call the
 * parent sends each key as a touch-tone (for phone menus).
 */
import { Button } from '@/components/ui/button';

const KEYS: Array<[string, string]> = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
  ['*', ''], ['0', '+'], ['#', ''],
];

export function Keypad({ onKey, compact }: { onKey: (key: string) => void; compact?: boolean }) {
  return (
    <div className="grid grid-cols-3 gap-2" data-testid="keypad">
      {KEYS.map(([key, letters]) => (
        <Button
          key={key}
          type="button"
          variant="outline"
          className={compact ? 'h-10 flex-col gap-0' : 'h-12 flex-col gap-0'}
          onClick={() => onKey(key)}
          data-testid={`key-${key}`}
        >
          <span className="text-lg leading-none">{key}</span>
          {!compact && <span className="text-[9px] leading-none text-muted-foreground">{letters || ' '}</span>}
        </Button>
      ))}
    </div>
  );
}
