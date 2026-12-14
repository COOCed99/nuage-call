import { db } from "./db";
import { eq } from "drizzle-orm";
import { ivrFlows, ivrNodes, ivrEdges } from "@shared/schema";
import type { IvrNode, IvrEdge } from "@shared/schema";
import { normalizeIvrNodeConfig } from "./ivr-normalizer";

export interface ValidationError {
  type: 'error' | 'warning';
  message: string;
  nodeId?: string;
  edgeId?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationError[];
}

export class IVRValidator {
  async validateFlow(flowId: string): Promise<ValidationResult> {
    const errors: ValidationError[] = [];
    const warnings: ValidationError[] = [];
    const nodesToUpdate: IvrNode[] = [];

    const nodes = await db.query.ivrNodes.findMany({
      where: eq(ivrNodes.flowId, flowId),
    });

    const edges = await db.query.ivrEdges.findMany({
      where: eq(ivrEdges.flowId, flowId),
    });

    if (nodes.length === 0) {
      errors.push({
        type: 'error',
        message: 'Flow has no nodes',
      });
      return { valid: false, errors, warnings };
    }

    this.validateStartNode(nodes, errors);
    this.validateNodeConfigurations(nodes, errors, warnings, nodesToUpdate);
    this.validateDeadEnds(nodes, edges, errors, warnings);
    this.validateReachability(nodes, edges, errors, warnings);
    this.validateEdgeConfigurations(nodes, edges, errors, warnings);

    // Persist auto-fixed nodes back to the database in a transaction
    if (nodesToUpdate.length > 0) {
      await db.transaction(async (tx) => {
        for (const node of nodesToUpdate) {
          await tx.update(ivrNodes)
            .set({ config: node.config })
            .where(eq(ivrNodes.id, node.id));
        }
      });
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  private validateStartNode(nodes: IvrNode[], errors: ValidationError[]): void {
    const startNodes = nodes.filter(n => n.nodeType === 'start');
    
    if (startNodes.length === 0) {
      errors.push({
        type: 'error',
        message: 'Flow must have a start node',
      });
    } else if (startNodes.length > 1) {
      errors.push({
        type: 'error',
        message: 'Flow has multiple start nodes',
      });
    }
  }

  private validateNodeConfigurations(
    nodes: IvrNode[],
    errors: ValidationError[],
    warnings: ValidationError[],
    nodesToUpdate: IvrNode[]
  ): void {
    for (const node of nodes) {
      switch (node.nodeType) {
        case 'menu':
          this.validateMenuNode(node, errors, warnings, nodesToUpdate);
          break;
        case 'forward':
          this.validateForwardNode(node, errors, warnings);
          break;
        case 'voicemail':
          this.validateVoicemailNode(node, errors, warnings);
          break;
        case 'queue':
          this.validateQueueNode(node, errors, warnings);
          break;
        case 'prompt':
          this.validatePromptNode(node, errors, warnings);
          break;
      }
    }
  }

  private validateMenuNode(
    node: IvrNode,
    errors: ValidationError[],
    warnings: ValidationError[],
    nodesToUpdate: IvrNode[]
  ): void {
    const config = node.config as { 
      prompt?: string; 
      numDigits?: number; 
      timeout?: number;
      options?: Array<{ digit: string; label: string }> 
    };
    
    if (!config.prompt || config.prompt.trim() === '') {
      warnings.push({
        type: 'warning',
        message: `Menu node "${node.label}" has no prompt message`,
        nodeId: node.id,
      });
    }

    // Auto-fix: Use shared normalizer to ensure menu nodes have required fields
    const normalizedConfig = normalizeIvrNodeConfig(node.nodeType, config);
    
    // Check if normalization made changes
    const autoFixed = JSON.stringify(config) !== JSON.stringify(normalizedConfig);
    
    if (autoFixed) {
      // Mark this node for database update
      node.config = normalizedConfig;
      nodesToUpdate.push(node);
      warnings.push({
        type: 'warning',
        message: `Menu node "${node.label}" auto-fixed with default numDigits (${normalizedConfig.numDigits}) and timeout (${normalizedConfig.timeout})`,
        nodeId: node.id,
      });
    }
  }

  private validateForwardNode(
    node: IvrNode,
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const config = node.config as { phoneNumber?: string };
    
    if (!config.phoneNumber || config.phoneNumber.trim() === '') {
      errors.push({
        type: 'error',
        message: `Forward node "${node.label}" has no phone number configured`,
        nodeId: node.id,
      });
    }
  }

  private validateVoicemailNode(
    node: IvrNode,
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const config = node.config as { prompt?: string };
    
    if (!config.prompt || config.prompt.trim() === '') {
      warnings.push({
        type: 'warning',
        message: `Voicemail node "${node.label}" has no prompt message`,
        nodeId: node.id,
      });
    }
  }

  private validateQueueNode(
    node: IvrNode,
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const config = node.config as { queueName?: string };
    
    if (!config.queueName || config.queueName.trim() === '') {
      warnings.push({
        type: 'warning',
        message: `Queue node "${node.label}" has no queue name (will use default)`,
        nodeId: node.id,
      });
    }
  }

  private validatePromptNode(
    node: IvrNode,
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const config = node.config as { message?: string };
    
    if (!config.message || config.message.trim() === '') {
      errors.push({
        type: 'error',
        message: `Prompt node "${node.label}" has no message`,
        nodeId: node.id,
      });
    }
  }

  private validateDeadEnds(
    nodes: IvrNode[],
    edges: IvrEdge[],
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const terminalTypes = ['hangup', 'forward', 'voicemail', 'queue'];
    
    for (const node of nodes) {
      if (terminalTypes.includes(node.nodeType)) {
        continue;
      }

      const outgoingEdges = edges.filter(e => e.sourceNodeId === node.id);
      
      if (outgoingEdges.length === 0) {
        errors.push({
          type: 'error',
          message: `Node "${node.label}" is a dead end (no outgoing connections)`,
          nodeId: node.id,
        });
      }
    }
  }

  private validateReachability(
    nodes: IvrNode[],
    edges: IvrEdge[],
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const startNode = nodes.find(n => n.nodeType === 'start');
    if (!startNode) {
      return;
    }

    const reachable = new Set<string>();
    const queue = [startNode.id];

    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      if (reachable.has(nodeId)) {
        continue;
      }

      reachable.add(nodeId);

      const outgoingEdges = edges.filter(e => e.sourceNodeId === nodeId);
      for (const edge of outgoingEdges) {
        if (!reachable.has(edge.targetNodeId)) {
          queue.push(edge.targetNodeId);
        }
      }
    }

    for (const node of nodes) {
      if (!reachable.has(node.id)) {
        warnings.push({
          type: 'warning',
          message: `Node "${node.label}" is unreachable from the start node`,
          nodeId: node.id,
        });
      }
    }
  }

  private validateEdgeConfigurations(
    nodes: IvrNode[],
    edges: IvrEdge[],
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    for (const node of nodes) {
      if (node.nodeType === 'menu') {
        this.validateMenuEdges(node, edges, errors, warnings);
      }
    }
  }

  private validateMenuEdges(
    node: IvrNode,
    edges: IvrEdge[],
    errors: ValidationError[],
    warnings: ValidationError[]
  ): void {
    const config = node.config as { options?: Array<{ digit: string; label: string }> };
    const outgoingEdges = edges.filter(e => e.sourceNodeId === node.id);

    if (outgoingEdges.length === 0) {
      errors.push({
        type: 'error',
        message: `Menu node "${node.label}" has no menu options configured`,
        nodeId: node.id,
      });
      return;
    }

    const edgeDigits = outgoingEdges
      .map(e => {
        const condition = e.condition as { digit?: string } | null;
        return condition?.digit;
      })
      .filter((d): d is string => d !== undefined && d !== null);

    const uniqueDigits = new Set(edgeDigits);

    if (edgeDigits.length !== uniqueDigits.size) {
      warnings.push({
        type: 'warning',
        message: `Menu node "${node.label}" has duplicate digit mappings`,
        nodeId: node.id,
      });
    }
  }
}

export const ivrValidator = new IVRValidator();
