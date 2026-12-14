import { memo } from "react";
import { Handle, Position, NodeProps } from "reactflow";
import { Phone, Menu, MessageSquare, PhoneForwarded, Voicemail, Users, PhoneOff, GitBranch, PlayCircle, BookUser } from "lucide-react";

type NodeData = {
  label: string;
  nodeType: "start" | "menu" | "prompt" | "forward" | "voicemail" | "queue" | "hangup" | "condition" | "directory";
  config?: Record<string, any>;
};

const nodeStyles = {
  start: {
    bg: "bg-green-500",
    border: "border-green-600",
    icon: PlayCircle,
  },
  menu: {
    bg: "bg-blue-500",
    border: "border-blue-600",
    icon: Menu,
  },
  prompt: {
    bg: "bg-purple-500",
    border: "border-purple-600",
    icon: MessageSquare,
  },
  forward: {
    bg: "bg-orange-500",
    border: "border-orange-600",
    icon: PhoneForwarded,
  },
  voicemail: {
    bg: "bg-pink-500",
    border: "border-pink-600",
    icon: Voicemail,
  },
  queue: {
    bg: "bg-yellow-500",
    border: "border-yellow-600",
    icon: Users,
  },
  directory: {
    bg: "bg-teal-500",
    border: "border-teal-600",
    icon: BookUser,
  },
  hangup: {
    bg: "bg-red-500",
    border: "border-red-600",
    icon: PhoneOff,
  },
  condition: {
    bg: "bg-indigo-500",
    border: "border-indigo-600",
    icon: GitBranch,
  },
};

function CustomNode({ data, selected }: NodeProps<NodeData>) {
  const style = nodeStyles[data.nodeType] || nodeStyles.start;
  const Icon = style.icon;

  return (
    <div
      className={`px-4 py-3 rounded-lg border-2 shadow-lg min-w-[180px] transition-all ${
        selected ? "ring-2 ring-offset-2 ring-primary" : ""
      } ${style.bg} ${style.border} text-white`}
      data-testid={`node-${data.nodeType}`}
    >
      <Handle type="target" position={Position.Top} className="w-3 h-3 bg-gray-400" />
      <Handle type="source" position={Position.Top} className="w-3 h-3 bg-gray-400" style={{ marginTop: 4 }} />
      <Handle type="target" position={Position.Left} className="w-3 h-3 bg-gray-400" />
      <Handle type="source" position={Position.Left} className="w-3 h-3 bg-gray-400" style={{ marginLeft: 4 }} />
      
      <div className="flex items-center gap-2">
        <Icon className="w-5 h-5" />
        <div className="flex-1">
          <div className="font-semibold text-sm">{data.label}</div>
          <div className="text-xs opacity-90 capitalize">{data.nodeType}</div>
        </div>
      </div>

      {data.config && (
        <div className="mt-2 text-xs opacity-75 space-y-1">
          {data.nodeType === "menu" && data.config.prompt && (
            <div className="truncate">"{data.config.prompt.substring(0, 30)}..."</div>
          )}
          {data.nodeType === "forward" && data.config.phoneNumber && (
            <div>{data.config.phoneNumber}</div>
          )}
          {data.nodeType === "prompt" && data.config.message && (
            <div className="truncate">"{data.config.message.substring(0, 30)}..."</div>
          )}
          {data.nodeType === "queue" && data.config.queueName && (
            <div>Queue: {data.config.queueName}</div>
          )}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-gray-400" />
      <Handle type="target" position={Position.Bottom} className="w-3 h-3 bg-gray-400" style={{ marginTop: 4 }} />
      <Handle type="source" position={Position.Right} className="w-3 h-3 bg-gray-400" />
      <Handle type="target" position={Position.Right} className="w-3 h-3 bg-gray-400" style={{ marginLeft: 4 }} />
    </div>
  );
}

export default memo(CustomNode);
