import { useState, useCallback, useEffect, useRef } from "react";
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  NodeChange,
  EdgeChange,
} from "reactflow";
import "reactflow/dist/style.css";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Save, CheckCircle, FileCode, AlertCircle, Sparkles, Trash2, History, Clock, Pencil } from "lucide-react";
import CustomNode from "@/components/ivr/custom-node";
import { NodePalette } from "@/components/ivr/node-palette";
import { PropertiesPanel } from "@/components/ivr/properties-panel";
import { useAuth } from "@/providers/AuthProvider";

const fetchAPI = async (endpoint: string, options?: RequestInit) => {
  const response = await fetch(`/api${endpoint}`, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(error.error || response.statusText);
  }
  return response.json();
};

type IvrFlow = {
  id: string;
  name: string;
  description: string | null;
  portalId: string | null;
  phoneNumber: string | null;
  status: "draft" | "published" | "archived";
  publishedVersion: number | null;
  createdAt: string;
  updatedAt: string;
};

const nodeTypes = {
  custom: CustomNode,
};

export default function IvrBuilder() {
  const { activeOrgId } = useAuth();
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [isEdgeDialogOpen, setIsEdgeDialogOpen] = useState(false);
  const [edgeLabel, setEdgeLabel] = useState("");
  const [edgeEventType, setEdgeEventType] = useState<string>("");
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [newFlowName, setNewFlowName] = useState("");
  const [newFlowDescription, setNewFlowDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isAiDialogOpen, setIsAiDialogOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiMode, setAiMode] = useState<"replace" | "modify">("replace");
  const [isVersionPanelOpen, setIsVersionPanelOpen] = useState(false);
  const [isDeployDialogOpen, setIsDeployDialogOpen] = useState(false);
  const [selectedPhoneNumber, setSelectedPhoneNumber] = useState("");
  const [validationResult, setValidationResult] = useState<{ valid: boolean; errors: any[]; warnings: any[] } | null>(null);
  const [isValidationDialogOpen, setIsValidationDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [flowToDelete, setFlowToDelete] = useState<string | null>(null);
  const [isRenameDialogOpen, setIsRenameDialogOpen] = useState(false);
  const [renameFlowName, setRenameFlowName] = useState("");
  const [renameFlowDescription, setRenameFlowDescription] = useState("");

  const queryClient = useQueryClient();

  const { data: flows } = useQuery<IvrFlow[]>({
    queryKey: ["ivr-flows", activeOrgId],
    queryFn: () => fetchAPI("/ivr/flows"),
    enabled: Boolean(activeOrgId),
  });

  const { data: selectedFlow } = useQuery({
    queryKey: ["ivr-flow", selectedFlowId, activeOrgId],
    queryFn: () => fetchAPI(`/ivr/flows/${selectedFlowId}`),
    enabled: !!selectedFlowId && Boolean(activeOrgId),
  });

  const { data: flowVersions = [] } = useQuery<any[]>({
    queryKey: ["ivr-flow-versions", selectedFlowId, activeOrgId],
    queryFn: () => fetchAPI(`/ivr/flows/${selectedFlowId}/versions`),
    enabled: !!selectedFlowId && Boolean(activeOrgId),
  });

  // Reset selected flow and clear cached queries when organization changes
  const lastOrgIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastOrgIdRef.current !== activeOrgId) {
      setSelectedFlowId(null);
      setNodes([]);
      setEdges([]);
      setSelectedNodeId(null);
      queryClient.invalidateQueries({ queryKey: ["ivr-flows"] });
      queryClient.invalidateQueries({ queryKey: ["ivr-flow"] });
      lastOrgIdRef.current = activeOrgId;
    }
  }, [activeOrgId, setNodes, setEdges, queryClient]);

  useEffect(() => {
    if (selectedFlow?.nodes && selectedFlow?.edges) {
      const flowNodes = selectedFlow.nodes.map((node: any) => ({
        id: node.id,
        type: "custom",
        position: { x: parseFloat(node.positionX), y: parseFloat(node.positionY) },
        data: {
          label: node.label,
          nodeType: node.nodeType,
          config: node.config,
        },
      }));

      const flowEdges = selectedFlow.edges.map((edge: any) => ({
        id: edge.id,
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
        label: edge.label || undefined,
        data: {
          eventType: edge.eventType || undefined,
        },
      }));

      setNodes(flowNodes);
      setEdges(flowEdges);
    }
  }, [selectedFlow, setNodes, setEdges]);

  const createFlow = useMutation({
    mutationFn: (data: { name: string; description: string }) =>
      fetchAPI("/ivr/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, status: "draft" }),
      }),
    onSuccess: (flow: IvrFlow) => {
      queryClient.invalidateQueries({ queryKey: ["ivr-flows"] });
      setSelectedFlowId(flow.id);
      setIsCreateDialogOpen(false);
      setNewFlowName("");
      setNewFlowDescription("");
      toast.success("Flow created successfully");
    },
  });

  const publishFlow = useMutation({
    mutationFn: () => fetchAPI(`/ivr/flows/${selectedFlowId}/publish`, { method: "PATCH" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ivr-flows"] });
      queryClient.invalidateQueries({ queryKey: ["ivr-flow", selectedFlowId] });
      toast.success("Flow published successfully");
    },
    onError: (error: Error) => {
      toast.error(`Publish failed: ${error.message}`);
    },
  });

  const deleteFlow = useMutation({
    mutationFn: (flowId: string) =>
      fetchAPI(`/ivr/flows/${flowId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ivr-flows"] });
      if (flowToDelete === selectedFlowId) {
        setSelectedFlowId(null);
        setNodes([]);
        setEdges([]);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      }
      setIsDeleteDialogOpen(false);
      setFlowToDelete(null);
      toast.success("Flow deleted successfully");
    },
    onError: (error: Error) => {
      toast.error(`Delete failed: ${error.message}`);
    },
  });

  const renameFlow = useMutation({
    mutationFn: (data: { flowId: string; name: string; description: string }) =>
      fetchAPI(`/ivr/flows/${data.flowId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.name, description: data.description }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ivr-flows"] });
      queryClient.invalidateQueries({ queryKey: ["ivr-flow", selectedFlowId] });
      setIsRenameDialogOpen(false);
      setRenameFlowName("");
      setRenameFlowDescription("");
      toast.success("Flow renamed successfully");
    },
    onError: (error: Error) => {
      toast.error(`Rename failed: ${error.message}`);
    },
  });

  const revertToVersion = useMutation({
    mutationFn: (versionId: string) =>
      fetchAPI(`/ivr/flows/versions/${versionId}/revert`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ivr-flow", selectedFlowId] });
      queryClient.invalidateQueries({ queryKey: ["ivr-flow-versions", selectedFlowId] });
      setIsVersionPanelOpen(false);
      toast.success("Flow reverted successfully");
    },
    onError: (error: Error) => {
      toast.error(`Revert failed: ${error.message}`);
    },
  });

  const { data: phoneNumbers} = useQuery({
    queryKey: ["numbers", activeOrgId],
    queryFn: () => fetchAPI("/numbers"),
    enabled: Boolean(activeOrgId),
  });

  const deployFlow = useMutation({
    mutationFn: (data: { flowId: string; phoneNumber: string }) =>
      fetchAPI("/ivr/deploy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ivr-flows"] });
      queryClient.invalidateQueries({ queryKey: ["ivr-flow", selectedFlowId] });
      setIsDeployDialogOpen(false);
      setSelectedPhoneNumber("");
      toast.success("Flow deployed to Studio successfully");
    },
    onError: (error: Error) => {
      toast.error(`Deploy failed: ${error.message}`);
    },
  });

  const validateFlow = useMutation({
    mutationFn: () => fetchAPI(`/ivr/flows/${selectedFlowId}/validate`),
    onSuccess: (result) => {
      setValidationResult(result);
      setIsValidationDialogOpen(true);
      if (result.valid) {
        toast.success("Flow validation passed!");
      } else {
        toast.error(`Validation failed: ${result.errors.length} error(s), ${result.warnings.length} warning(s)`);
      }
    },
  });

  const onConnect = useCallback(async (params: Connection) => {
    if (!selectedFlowId) return;
    
    const newEdge = {
      id: `edge-${Date.now()}`,
      source: params.source!,
      target: params.target!,
      label: undefined,
      data: { eventType: undefined },
    };
    
    setEdges((eds) => addEdge({ ...params, id: newEdge.id }, eds));
    
    try {
      const result = await fetchAPI("/ivr/edges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flowId: selectedFlowId,
          sourceNodeId: params.source,
          targetNodeId: params.target,
          label: null,
          eventType: null,
          condition: null,
        }),
      });
      
      setEdges((eds) =>
        eds.map((e) => (e.id === newEdge.id ? { ...e, id: result.id } : e))
      );
      
      toast.success("Connection created");
    } catch (error) {
      setEdges((eds) => eds.filter((e) => e.id !== newEdge.id));
      toast.error("Failed to create connection");
    }
  }, [selectedFlowId, setEdges]);

  const onNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  }, []);

  const onEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
    setEdgeLabel(edge.label as string || "");
    setEdgeEventType((edge.data?.eventType as string) || "");
    setIsEdgeDialogOpen(true);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, []);

  const handleUpdateEdge = () => {
    if (!selectedEdgeId) return;

    setEdges((eds) =>
      eds.map((edge) =>
        edge.id === selectedEdgeId
          ? { 
              ...edge, 
              label: edgeLabel || undefined,
              data: { ...edge.data, eventType: edgeEventType || undefined }
            }
          : edge
      )
    );
    setIsEdgeDialogOpen(false);
    toast.success("Edge updated");
  };

  const getEventTypeOptions = (sourceNodeId: string): string[] => {
    const sourceNode = nodes.find(n => n.id === sourceNodeId);
    if (!sourceNode) return [];

    const nodeType = sourceNode.data.nodeType;
    switch (nodeType) {
      case 'forward':
        return ['answered', 'busy', 'noAnswer', 'failed'];
      case 'queue':
        return ['callCompleted', 'failedToEnqueue', 'callAccepted', 'callDequeued'];
      case 'voicemail':
        return ['recordingComplete', 'noAudioDetected', 'hangup'];
      case 'menu':
        return ['timeout'];
      default:
        return [];
    }
  };

  const handleAddNode = async (nodeType: string) => {
    if (!selectedFlowId) {
      toast.error("Please select a flow first");
      return;
    }

    const initialConfig = normalizeNodeConfig(nodeType, {});

    const tempId = `node-${Date.now()}`;
    const newNode: Node = {
      id: tempId,
      type: "custom",
      position: { x: Math.random() * 400, y: Math.random() * 400 },
      data: {
        label: nodeType.charAt(0).toUpperCase() + nodeType.slice(1),
        nodeType,
        config: initialConfig,
      },
    };

    setNodes((nds) => [...nds, newNode]);

    try {
      const createdNode = await fetchAPI("/ivr/nodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flowId: selectedFlowId,
          nodeType,
          label: nodeType.charAt(0).toUpperCase() + nodeType.slice(1),
          config: initialConfig,
          positionX: newNode.position.x.toString(),
          positionY: newNode.position.y.toString(),
        }),
      });

      setNodes((nds) =>
        nds.map((n) => (n.id === tempId ? { ...n, id: createdNode.id } : n))
      );

      toast.success("Node added");
    } catch (error) {
      setNodes((nds) => nds.filter((n) => n.id !== tempId));
      toast.error("Failed to add node");
    }
  };

  const normalizeNodeConfig = (nodeType: string, config: Record<string, any>): Record<string, any> => {
    if (nodeType === "menu") {
      return {
        ...config,
        numDigits: config.numDigits || 1,
        timeout: config.timeout || 5,
      };
    }
    return config;
  };

  const handleUpdateNode = async (label: string, config: Record<string, any>) => {
    if (!selectedNodeId) return;

    const node = nodes.find((n) => n.id === selectedNodeId);
    if (!node) return;

    const normalizedConfig = normalizeNodeConfig(node.data.nodeType, config);

    setNodes((nds) =>
      nds.map((n) =>
        n.id === selectedNodeId
          ? { ...n, data: { ...n.data, label, config: normalizedConfig } }
          : n
      )
    );

    try {
      await fetchAPI(`/ivr/nodes/${selectedNodeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          config: normalizedConfig,
          positionX: node.position.x.toString(),
          positionY: node.position.y.toString(),
        }),
      });

      toast.success("Node saved");
    } catch (error) {
      toast.error("Failed to save node");
    }
  };

  const handleSaveFlow = async () => {
    if (!selectedFlowId || isSaving) return;

    setIsSaving(true);
    try {
      const existingFlow = await fetchAPI(`/ivr/flows/${selectedFlowId}`);
      const existingNodes = existingFlow.nodes || [];
      const existingEdges = existingFlow.edges || [];

      const existingNodeIds = new Set(existingNodes.map((n: any) => n.id));
      const existingEdgeIds = new Set(existingEdges.map((e: any) => e.id));
      const currentNodeIds = new Set(nodes.map((n) => n.id));
      const currentEdgeIds = new Set(edges.map((e) => e.id));

      const edgesToDelete = existingEdges.filter((e: any) => !currentEdgeIds.has(e.id));
      for (const edge of edgesToDelete) {
        await fetchAPI(`/ivr/edges/${edge.id}`, { method: "DELETE" });
      }

      const nodesToDelete = existingNodes.filter((n: any) => !currentNodeIds.has(n.id));
      for (const node of nodesToDelete) {
        await fetchAPI(`/ivr/nodes/${node.id}`, { method: "DELETE" });
      }

      const clientToServerIdMap = new Map<string, string>();

      for (const node of nodes) {
        if (existingNodeIds.has(node.id)) {
          await fetchAPI(`/ivr/nodes/${node.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              label: node.data.label,
              config: node.data.config || {},
              positionX: node.position.x.toString(),
              positionY: node.position.y.toString(),
            }),
          });
          clientToServerIdMap.set(node.id, node.id);
        } else {
          const createdNode = await fetchAPI("/ivr/nodes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              flowId: selectedFlowId,
              nodeType: node.data.nodeType,
              label: node.data.label,
              config: node.data.config || {},
              positionX: node.position.x.toString(),
              positionY: node.position.y.toString(),
            }),
          });
          clientToServerIdMap.set(node.id, createdNode.id);
        }
      }

      for (const edge of edges) {
        const sourceId = clientToServerIdMap.get(edge.source) || edge.source;
        const targetId = clientToServerIdMap.get(edge.target) || edge.target;

        if (existingEdgeIds.has(edge.id)) {
          await fetchAPI(`/ivr/edges/${edge.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sourceNodeId: sourceId,
              targetNodeId: targetId,
              label: edge.label || null,
              eventType: edge.data?.eventType || null,
            }),
          });
        } else {
          await fetchAPI("/ivr/edges", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              flowId: selectedFlowId,
              sourceNodeId: sourceId,
              targetNodeId: targetId,
              label: edge.label || null,
              eventType: edge.data?.eventType || null,
              condition: null,
            }),
          });
        }
      }

      setSelectedNodeId(null);
      await queryClient.invalidateQueries({ queryKey: ["ivr-flow", selectedFlowId] });
      await queryClient.refetchQueries({ queryKey: ["ivr-flow", selectedFlowId] });
      
      toast.success("Flow saved successfully");
    } catch (error) {
      toast.error("Failed to save flow");
      console.error(error);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreviewTwiML = async () => {
    if (!selectedFlowId) return;

    try {
      const response = await fetch(`/api/ivr/preview/${selectedFlowId}`);
      const twiml = await response.text();
      
      const blob = new Blob([twiml], { type: "text/xml" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
      
      toast.success("TwiML preview opened in new tab");
    } catch (error) {
      toast.error("Failed to generate TwiML preview");
    }
  };

  const handleGenerateFlow = async () => {
    if (!aiPrompt.trim()) {
      toast.error("Please describe your IVR flow");
      return;
    }

    setIsGenerating(true);
    try {
      const currentFlow = aiMode === "modify" ? {
        nodes: nodes.map(n => ({
          id: n.id,
          label: n.data.label,
          nodeType: n.data.nodeType,
          config: n.data.config,
          positionX: n.position.x,
          positionY: n.position.y,
        })),
        edges: edges.map(e => ({
          id: e.id,
          sourceNodeId: e.source,
          targetNodeId: e.target,
          label: e.label,
          eventType: e.data?.eventType,
        })),
      } : undefined;

      const response = await fetchAPI("/ivr/flows/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          description: aiPrompt,
          mode: aiMode,
          currentFlow
        }),
      });

      if (response.mode === "modify") {
        // Apply diff-style modifications
        let updatedNodes = [...nodes];
        let updatedEdges = [...edges];

        // Delete nodes
        if (response.deleteNodes && response.deleteNodes.length > 0) {
          const deleteIds = new Set(response.deleteNodes);
          updatedNodes = updatedNodes.filter(n => !deleteIds.has(n.id));
          updatedEdges = updatedEdges.filter(e => !deleteIds.has(e.source) && !deleteIds.has(e.target));
        }

        // Update nodes
        if (response.updateNodes && response.updateNodes.length > 0) {
          for (const update of response.updateNodes) {
            const nodeIndex = updatedNodes.findIndex(n => n.id === update.id);
            if (nodeIndex !== -1) {
              updatedNodes[nodeIndex] = {
                ...updatedNodes[nodeIndex],
                data: {
                  ...updatedNodes[nodeIndex].data,
                  ...(update.label && { label: update.label }),
                  ...(update.nodeType && { nodeType: update.nodeType }),
                  ...(update.config && { config: { ...updatedNodes[nodeIndex].data.config, ...update.config } }),
                },
                ...(update.positionX && update.positionY && {
                  position: { x: update.positionX, y: update.positionY }
                }),
              };
            }
          }
        }

        // Create new nodes
        const newIdMap = new Map<string, string>();
        if (response.createNodes && response.createNodes.length > 0) {
          for (const newNode of response.createNodes) {
            const realId = `node-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
            newIdMap.set(newNode.id, realId);
            updatedNodes.push({
              id: realId,
              type: "custom",
              position: { x: newNode.positionX || 100, y: newNode.positionY || 200 },
              data: {
                label: newNode.label,
                nodeType: newNode.nodeType,
                config: newNode.config || {},
              },
            });
          }
        }

        // Delete edges
        if (response.deleteEdges && response.deleteEdges.length > 0) {
          const deleteEdgeIds = new Set(response.deleteEdges);
          updatedEdges = updatedEdges.filter(e => !deleteEdgeIds.has(e.id));
        }

        // Create new edges
        if (response.createEdges && response.createEdges.length > 0) {
          for (const newEdge of response.createEdges) {
            const sourceId = newEdge.sourceId.startsWith('new_') ? newIdMap.get(newEdge.sourceId) : newEdge.sourceId;
            const targetId = newEdge.targetId.startsWith('new_') ? newIdMap.get(newEdge.targetId) : newEdge.targetId;
            
            if (sourceId && targetId) {
              updatedEdges.push({
                id: `edge-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                source: sourceId,
                target: targetId,
                label: newEdge.label || undefined,
                data: {
                  eventType: newEdge.eventType || undefined,
                },
              });
            }
          }
        }

        setNodes(updatedNodes);
        setEdges(updatedEdges);
        toast.success("Flow modified successfully! Review and save when ready.");
      } else {
        // Replace mode (original logic)
        if (!response.nodes || !Array.isArray(response.nodes) || response.nodes.length === 0) {
          toast.error("AI returned invalid flow structure");
          return;
        }

        const labelToIdMap = new Map<string, string>();
        const generatedNodes: Node[] = [];

        for (const node of response.nodes) {
          if (!node.label || !node.nodeType) {
            toast.error("AI returned incomplete node data");
            return;
          }

          const nodeId = `node-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          labelToIdMap.set(node.label.trim(), nodeId);

          generatedNodes.push({
            id: nodeId,
            type: "custom",
            position: { x: node.positionX || 100, y: node.positionY || 200 },
            data: {
              label: node.label,
              nodeType: node.nodeType,
              config: node.config || {},
            },
          });
        }

        const generatedEdges: Edge[] = [];
        const edgeErrors: string[] = [];

        for (const edge of response.edges || []) {
          const sourceId = labelToIdMap.get(edge.sourceLabel?.trim());
          const targetId = labelToIdMap.get(edge.targetLabel?.trim());

          if (!sourceId) {
            edgeErrors.push(`Cannot find source node: "${edge.sourceLabel}"`);
            continue;
          }
          if (!targetId) {
            edgeErrors.push(`Cannot find target node: "${edge.targetLabel}"`);
            continue;
          }

          generatedEdges.push({
            id: `edge-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            source: sourceId,
            target: targetId,
            label: edge.label || undefined,
          });
        }

        if (edgeErrors.length > 0) {
          console.error("Edge mapping errors:", edgeErrors);
          toast.error(`Flow generated with ${edgeErrors.length} connection error(s). Check the console.`);
        }

        setNodes(generatedNodes);
        setEdges(generatedEdges);
        toast.success("Flow generated successfully! Review and save when ready.");
      }

      setIsAiDialogOpen(false);
      setAiPrompt("");
      setAiMode("replace");
    } catch (error) {
      toast.error("Failed to generate flow");
      console.error(error);
    } finally {
      setIsGenerating(false);
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">IVR Builder</h2>
          <p className="text-muted-foreground">Design and manage interactive voice response flows</p>
        </div>
        {selectedFlow && (
          <div className="flex gap-2">
            <Dialog open={isAiDialogOpen} onOpenChange={setIsAiDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" data-testid="button-ai-generate">
                  <Sparkles className="w-4 h-4 mr-2" />
                  AI Generate
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>AI-Powered Flow Generation</DialogTitle>
                  <DialogDescription>
                    Describe your IVR flow in plain language and AI will generate the complete node graph for you.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Mode</Label>
                    <ToggleGroup 
                      type="single" 
                      value={aiMode} 
                      onValueChange={(value) => value && setAiMode(value as "replace" | "modify")}
                      className="justify-start"
                      data-testid="toggle-ai-mode"
                    >
                      <ToggleGroupItem value="replace" aria-label="Replace entire flow" data-testid="toggle-replace-mode">
                        Replace
                      </ToggleGroupItem>
                      <ToggleGroupItem value="modify" aria-label="Modify existing flow" data-testid="toggle-modify-mode" disabled={nodes.length === 0}>
                        Modify
                      </ToggleGroupItem>
                    </ToggleGroup>
                    <p className="text-sm text-muted-foreground">
                      {aiMode === "replace" 
                        ? "Generate a new flow from scratch (replaces current flow)" 
                        : "Modify the current flow based on your instructions"}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ai-prompt">
                      {aiMode === "replace" ? "Describe your IVR flow" : "Describe the modifications"}
                    </Label>
                    <Textarea
                      id="ai-prompt"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder={
                        aiMode === "replace"
                          ? "Example: Create an IVR that greets customers, then lets them press 1 for sales (forward to +1-555-0100), press 2 for support (forward to +1-555-0200), or press 0 to leave a voicemail."
                          : "Example: Add a new menu option 3 that forwards to +1-555-0300 for billing inquiries"
                      }
                      className="min-h-[120px]"
                      data-testid="textarea-ai-prompt"
                    />
                  </div>
                  <div className="bg-muted p-3 rounded-md text-sm">
                    <p className="font-medium mb-1">Tips:</p>
                    <ul className="list-disc list-inside space-y-1 text-muted-foreground">
                      <li>Be specific about menu options and what each does</li>
                      <li>Include phone numbers for forwarding</li>
                      <li>Mention any voicemail or queue requirements</li>
                      <li>Describe the customer journey from start to end</li>
                    </ul>
                  </div>
                  <Button
                    onClick={handleGenerateFlow}
                    disabled={isGenerating}
                    className="w-full"
                    data-testid="button-submit-ai-generate"
                  >
                    {isGenerating ? (
                      <>Generating flow...</>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 mr-2" />
                        Generate Flow
                      </>
                    )}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            <Button variant="outline" size="sm" onClick={handleSaveFlow} disabled={isSaving} data-testid="button-save-flow">
              <Save className="w-4 h-4 mr-2" />
              {isSaving ? "Saving..." : "Save"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => validateFlow.mutate()} data-testid="button-validate-flow">
              <AlertCircle className="w-4 h-4 mr-2" />
              Validate
            </Button>
            <Button variant="outline" size="sm" onClick={handlePreviewTwiML} data-testid="button-preview-twiml">
              <FileCode className="w-4 h-4 mr-2" />
              Preview TwiML
            </Button>
            <Button size="sm" onClick={() => publishFlow.mutate()} data-testid="button-publish-flow">
              <CheckCircle className="w-4 h-4 mr-2" />
              Publish
            </Button>
            <Sheet open={isVersionPanelOpen} onOpenChange={setIsVersionPanelOpen}>
              <SheetTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm" 
                  disabled={!flowVersions || flowVersions.length === 0}
                  data-testid="button-version-history"
                >
                  <History className="w-4 h-4 mr-2" />
                  History ({flowVersions?.length || 0})
                </Button>
              </SheetTrigger>
              <SheetContent className="w-[400px] sm:w-[540px] overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>Version History</SheetTitle>
                  <SheetDescription>
                    View and restore previous versions of this flow
                  </SheetDescription>
                </SheetHeader>
                <div className="mt-6 space-y-4">
                  {flowVersions && flowVersions.length > 0 ? (
                    flowVersions.map((version: any, index: number) => (
                      <Card key={version.id} className="border-2" data-testid={`version-card-${index}`}>
                        <CardHeader>
                          <div className="flex items-start justify-between">
                            <div>
                              <CardTitle className="text-base">
                                Version {version.versionNumber}
                                {index === 0 && (
                                  <span className="ml-2 text-xs font-normal text-muted-foreground">(Current)</span>
                                )}
                              </CardTitle>
                              <CardDescription className="mt-1">
                                <div className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {new Date(version.createdAt).toLocaleString()}
                                </div>
                              </CardDescription>
                            </div>
                            {index !== 0 && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => revertToVersion.mutate(version.id)}
                                disabled={revertToVersion.isPending}
                                data-testid={`button-revert-version-${index}`}
                              >
                                Restore
                              </Button>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent>
                          <div className="text-sm space-y-2">
                            <div>
                              <span className="font-medium">Name:</span> {version.flowName}
                            </div>
                            {version.flowDescription && (
                              <div>
                                <span className="font-medium">Description:</span> {version.flowDescription}
                              </div>
                            )}
                            <div>
                              <span className="font-medium">Status:</span>{" "}
                              <span className="capitalize">{version.flowStatus}</span>
                            </div>
                            <div>
                              <span className="font-medium">Nodes:</span> {version.nodes?.length || 0}
                            </div>
                            <div>
                              <span className="font-medium">Edges:</span> {version.edges?.length || 0}
                            </div>
                            {version.notes && (
                              <div>
                                <span className="font-medium">Notes:</span> {version.notes}
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))
                  ) : (
                    <div className="text-center text-muted-foreground py-8">
                      <History className="w-12 h-12 mx-auto mb-2 opacity-50" />
                      <p>No version history yet</p>
                      <p className="text-sm">Publish this flow to create the first version</p>
                    </div>
                  )}
                </div>
              </SheetContent>
            </Sheet>
            <Dialog open={isDeployDialogOpen} onOpenChange={setIsDeployDialogOpen}>
              <DialogTrigger asChild>
                <Button 
                  size="sm" 
                  variant="default" 
                  disabled={selectedFlow?.status !== "published"}
                  data-testid="button-deploy-studio"
                >
                  Deploy to Studio
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Deploy to Twilio Studio</DialogTitle>
                  <DialogDescription>
                    Deploy this IVR flow to Twilio Studio and assign it to a phone number
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="deploy-phone">Phone Number</Label>
                    <Select value={selectedPhoneNumber} onValueChange={setSelectedPhoneNumber}>
                      <SelectTrigger id="deploy-phone" data-testid="select-deploy-phone">
                        <SelectValue placeholder="Select a phone number" />
                      </SelectTrigger>
                      <SelectContent>
                        {phoneNumbers?.map((number: any) => (
                          <SelectItem key={number.id} value={number.phoneNumber}>
                            {number.phoneNumber}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setIsDeployDialogOpen(false)} data-testid="button-cancel-deploy">
                      Cancel
                    </Button>
                    <Button 
                      onClick={() => {
                        if (selectedFlowId && selectedPhoneNumber) {
                          deployFlow.mutate({ flowId: selectedFlowId, phoneNumber: selectedPhoneNumber });
                        }
                      }}
                      disabled={!selectedPhoneNumber || deployFlow.isPending}
                      data-testid="button-confirm-deploy"
                    >
                      {deployFlow.isPending ? "Deploying..." : "Deploy"}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>

      {/* Edge Properties Dialog */}
      <Dialog open={isEdgeDialogOpen} onOpenChange={setIsEdgeDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edge Properties</DialogTitle>
            <DialogDescription>Configure the connection between nodes</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edge-label">Label (Optional)</Label>
              <Input
                id="edge-label"
                value={edgeLabel}
                onChange={(e) => setEdgeLabel(e.target.value)}
                placeholder="e.g., Yes, No, 1, 2, etc."
                data-testid="input-edge-label"
              />
              <p className="text-xs text-muted-foreground">
                For menu nodes: Use the digit or option (e.g., "1", "2", "support")
              </p>
            </div>
            {selectedEdgeId && (() => {
              const selectedEdge = edges.find(e => e.id === selectedEdgeId);
              const sourceNode = selectedEdge ? nodes.find(n => n.id === selectedEdge.source) : null;
              const eventOptions = selectedEdge ? getEventTypeOptions(selectedEdge.source) : [];
              
              return eventOptions.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="edge-event-type">Event Type *</Label>
                    <span className="text-xs text-muted-foreground">Required</span>
                  </div>
                  <Select value={edgeEventType} onValueChange={setEdgeEventType}>
                    <SelectTrigger id="edge-event-type" data-testid="select-event-type">
                      <SelectValue placeholder="Select event type" />
                    </SelectTrigger>
                    <SelectContent>
                      {eventOptions.map(option => (
                        <SelectItem key={option} value={option} data-testid={`option-${option}`}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {sourceNode && (
                    <div className="bg-blue-50 dark:bg-blue-950 p-3 rounded-md text-xs">
                      <p className="font-medium text-blue-900 dark:text-blue-100 mb-1">
                        Studio Flow Deployment Requirement
                      </p>
                      <p className="text-blue-700 dark:text-blue-300">
                        {sourceNode.data.nodeType === 'forward' && 
                          "Forward nodes require all edges to have event types (answered, busy, noAnswer, failed) for proper call routing."}
                        {sourceNode.data.nodeType === 'queue' && 
                          "Queue nodes require all edges to have event types (callCompleted, failedToEnqueue, callAccepted, callDequeued) for proper queue handling."}
                        {sourceNode.data.nodeType === 'voicemail' && 
                          "Voicemail nodes require all edges to have event types (recordingComplete, noAudioDetected, hangup) for proper recording handling."}
                        {sourceNode.data.nodeType === 'menu' && 
                          "Menu nodes may use timeout events for fallback behavior."}
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}
            <div className="flex gap-2">
              <Button
                onClick={handleUpdateEdge}
                className="flex-1"
                data-testid="button-update-edge"
              >
                Update Edge
              </Button>
              <Button
                variant="outline"
                onClick={() => setIsEdgeDialogOpen(false)}
                data-testid="button-cancel-edge"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Validation Results Dialog */}
      <Dialog open={isValidationDialogOpen} onOpenChange={setIsValidationDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Validation Results</DialogTitle>
            <DialogDescription>
              {validationResult?.valid 
                ? "Your flow passed validation and is ready to publish!" 
                : "Please fix the issues below before publishing"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {validationResult?.errors && validationResult.errors.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold text-red-600 flex items-center gap-2">
                  <AlertCircle className="w-5 h-5" />
                  Errors ({validationResult.errors.length})
                </h3>
                <div className="space-y-2">
                  {validationResult.errors.map((error: any, index: number) => (
                    <div 
                      key={index} 
                      className="p-3 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-md"
                      data-testid={`validation-error-${index}`}
                    >
                      <p className="text-sm text-red-800 dark:text-red-200">{error.message}</p>
                      {error.nodeId && (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-1">Node ID: {error.nodeId}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {validationResult?.warnings && validationResult.warnings.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold text-yellow-600 flex items-center gap-2">
                  <AlertCircle className="w-5 h-5" />
                  Warnings ({validationResult.warnings.length})
                </h3>
                <div className="space-y-2">
                  {validationResult.warnings.map((warning: any, index: number) => (
                    <div 
                      key={index} 
                      className="p-3 bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800 rounded-md"
                      data-testid={`validation-warning-${index}`}
                    >
                      <p className="text-sm text-yellow-800 dark:text-yellow-200">{warning.message}</p>
                      {warning.nodeId && (
                        <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-1">Node ID: {warning.nodeId}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {validationResult?.valid && (
              <div className="p-4 bg-green-50 dark:bg-green-950 border border-green-200 dark:border-green-800 rounded-md">
                <div className="flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-green-600" />
                  <p className="text-sm text-green-800 dark:text-green-200 font-medium">
                    Flow validation successful! Your flow is ready to publish.
                  </p>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button onClick={() => setIsValidationDialogOpen(false)} data-testid="button-close-validation">
                Close
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Flow</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this flow? This action cannot be undone and will permanently delete the flow and all its nodes and edges.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 mt-4">
            <Button
              variant="outline"
              onClick={() => {
                setIsDeleteDialogOpen(false);
                setFlowToDelete(null);
              }}
              data-testid="button-cancel-delete"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (flowToDelete) {
                  deleteFlow.mutate(flowToDelete);
                }
              }}
              disabled={deleteFlow.isPending}
              data-testid="button-confirm-delete"
            >
              {deleteFlow.isPending ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rename Flow Dialog */}
      <Dialog open={isRenameDialogOpen} onOpenChange={setIsRenameDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Flow</DialogTitle>
            <DialogDescription>
              Update the name and description of your IVR flow
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="rename-flow-name">Flow Name *</Label>
              <Input
                id="rename-flow-name"
                value={renameFlowName}
                onChange={(e) => setRenameFlowName(e.target.value)}
                placeholder="Flow Name"
                data-testid="input-rename-flow-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rename-flow-description">Description</Label>
              <Input
                id="rename-flow-description"
                value={renameFlowDescription}
                onChange={(e) => setRenameFlowDescription(e.target.value)}
                placeholder="Description"
                data-testid="input-rename-flow-description"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button
              variant="outline"
              onClick={() => {
                setIsRenameDialogOpen(false);
                setRenameFlowName("");
                setRenameFlowDescription("");
              }}
              data-testid="button-cancel-rename"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!renameFlowName.trim()) {
                  toast.error("Please enter a flow name");
                  return;
                }
                if (selectedFlowId) {
                  renameFlow.mutate({
                    flowId: selectedFlowId,
                    name: renameFlowName,
                    description: renameFlowDescription,
                  });
                }
              }}
              disabled={renameFlow.isPending}
              data-testid="button-confirm-rename"
            >
              {renameFlow.isPending ? "Saving..." : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 flex-1">
        {/* Flows List */}
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>Flows</span>
              <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" data-testid="button-create-flow">
                    <Plus className="w-4 h-4" />
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create IVR Flow</DialogTitle>
                    <DialogDescription>Create a new interactive voice response flow</DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="flow-name">Flow Name *</Label>
                      <Input
                        id="flow-name"
                        value={newFlowName}
                        onChange={(e) => setNewFlowName(e.target.value)}
                        placeholder="Main Menu"
                        data-testid="input-flow-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="flow-description">Description</Label>
                      <Input
                        id="flow-description"
                        value={newFlowDescription}
                        onChange={(e) => setNewFlowDescription(e.target.value)}
                        placeholder="Primary IVR menu for incoming calls"
                        data-testid="input-flow-description"
                      />
                    </div>
                    <Button
                      onClick={() => {
                        if (!newFlowName.trim()) {
                          toast.error("Please enter a flow name");
                          return;
                        }
                        createFlow.mutate({ name: newFlowName, description: newFlowDescription });
                      }}
                      className="w-full"
                      data-testid="button-submit-flow"
                    >
                      Create Flow
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y max-h-[600px] overflow-y-auto">
              {flows?.map((flow) => (
                <div
                  key={flow.id}
                  className={`p-4 cursor-pointer hover:bg-muted transition-colors ${
                    selectedFlowId === flow.id ? "bg-muted" : ""
                  }`}
                  data-testid={`flow-item-${flow.id}`}
                >
                  <div className="flex items-center justify-between" onClick={() => setSelectedFlowId(flow.id)}>
                    <div className="flex-1">
                      <div className="font-medium text-sm">{flow.name}</div>
                      <div className="text-xs text-muted-foreground capitalize mt-1">{flow.status}</div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFlowToDelete(flow.id);
                        setIsDeleteDialogOpen(true);
                      }}
                      data-testid={`button-delete-flow-${flow.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {(!flows || flows.length === 0) && (
                <div className="p-8 text-center text-muted-foreground">
                  <p className="text-sm">No flows yet</p>
                  <p className="text-xs mt-1">Click + to create one</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Node Palette */}
        <div className="md:col-span-2">
          <NodePalette onAddNode={handleAddNode} />
        </div>

        {/* Flow Canvas */}
        <Card className="md:col-span-5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>{selectedFlow?.name || "Select a flow"}</CardTitle>
              {selectedFlow && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0"
                  onClick={() => {
                    setRenameFlowName(selectedFlow.name);
                    setRenameFlowDescription(selectedFlow.description || "");
                    setIsRenameDialogOpen(true);
                  }}
                  data-testid="button-rename-flow"
                >
                  <Pencil className="h-4 w-4" />
                </Button>
              )}
            </div>
            <CardDescription>{selectedFlow?.description || "Choose a flow from the list to edit"}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {selectedFlowId ? (
              <div className="h-[650px] bg-muted/20">
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onConnect={onConnect}
                  onNodeClick={onNodeClick}
                  onEdgeClick={onEdgeClick}
                  onPaneClick={onPaneClick}
                  nodeTypes={nodeTypes}
                  fitView
                >
                  <Controls />
                  <MiniMap />
                  <Background gap={12} size={1} />
                </ReactFlow>
              </div>
            ) : (
              <div className="h-[650px] flex items-center justify-center text-muted-foreground">
                <div className="text-center">
                  <p className="text-lg font-medium">No flow selected</p>
                  <p className="text-sm mt-2">Select a flow from the list or create a new one</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Properties Panel */}
        <div className="md:col-span-3">
          <PropertiesPanel
            nodeId={selectedNodeId}
            nodeType={selectedNode?.data.nodeType || null}
            nodeLabel={selectedNode?.data.label || ""}
            nodeConfig={selectedNode?.data.config || {}}
            onClose={() => setSelectedNodeId(null)}
            onUpdate={handleUpdateNode}
          />
        </div>
      </div>
    </div>
  );
}
