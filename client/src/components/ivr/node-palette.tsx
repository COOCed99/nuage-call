import { PlayCircle, Menu, MessageSquare, PhoneForwarded, Voicemail, Users, PhoneOff, GitBranch, BookUser } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const nodeTypes = [
  { type: "start", label: "Start", icon: PlayCircle, color: "text-green-500", description: "Entry point" },
  { type: "menu", label: "Menu", icon: Menu, color: "text-blue-500", description: "Interactive menu" },
  { type: "prompt", label: "Prompt", icon: MessageSquare, color: "text-purple-500", description: "Play message" },
  { type: "forward", label: "Forward", icon: PhoneForwarded, color: "text-orange-500", description: "Transfer call" },
  { type: "voicemail", label: "Voicemail", icon: Voicemail, color: "text-pink-500", description: "Record message" },
  { type: "queue", label: "Queue", icon: Users, color: "text-yellow-600", description: "Hold queue" },
  { type: "directory", label: "Directory", icon: BookUser, color: "text-teal-500", description: "Dial by name" },
  { type: "hangup", label: "Hangup", icon: PhoneOff, color: "text-red-500", description: "End call" },
  { type: "condition", label: "Condition", icon: GitBranch, color: "text-indigo-500", description: "Conditional branch" },
];

interface NodePaletteProps {
  onAddNode: (type: string) => void;
}

export function NodePalette({ onAddNode }: NodePaletteProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Node Palette</CardTitle>
        <CardDescription>Click to add nodes to your flow</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {nodeTypes.map((node) => {
          const Icon = node.icon;
          return (
            <button
              key={node.type}
              onClick={() => onAddNode(node.type)}
              className="w-full flex items-center gap-3 p-3 rounded-lg border border-border hover:bg-accent hover:border-primary transition-all text-left"
              data-testid={`palette-${node.type}`}
            >
              <Icon className={`w-5 h-5 ${node.color}`} />
              <div className="flex-1">
                <div className="font-medium text-sm">{node.label}</div>
                <div className="text-xs text-muted-foreground">{node.description}</div>
              </div>
            </button>
          );
        })}
      </CardContent>
    </Card>
  );
}
