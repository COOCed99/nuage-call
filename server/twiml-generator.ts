import { eq, and, or, like, sql } from "drizzle-orm";
import { db } from "./db";
import { ivrFlows, ivrNodes, ivrEdges, organizationMemberships, portalUsers, portals, authUsers, numberAssignments } from "@shared/schema";
import type { IvrNode, IvrEdge } from "@shared/schema";

export interface TwiMLGeneratorContext {
  flowId: string;
  currentNodeId?: string;
  userInput?: string;
  callSid?: string;
  from?: string;
  to?: string;
  baseUrl?: string;
}

export class TwiMLGenerator {
  async generateTwiML(context: TwiMLGeneratorContext): Promise<string> {
    const flow = await db.query.ivrFlows.findFirst({
      where: eq(ivrFlows.id, context.flowId),
    });

    if (!flow) {
      throw new Error(`Flow not found: ${context.flowId}`);
    }

    if (flow.status !== 'published') {
      throw new Error(`Flow is not published: ${context.flowId}`);
    }

    let currentNode: IvrNode | undefined;

    if (context.currentNodeId) {
      currentNode = await db.query.ivrNodes.findFirst({
        where: and(
          eq(ivrNodes.flowId, context.flowId),
          eq(ivrNodes.id, context.currentNodeId)
        ),
      });
    } else {
      currentNode = await db.query.ivrNodes.findFirst({
        where: and(
          eq(ivrNodes.flowId, context.flowId),
          eq(ivrNodes.nodeType, 'start')
        ),
      });
    }

    if (!currentNode) {
      throw new Error('No starting node found for flow');
    }

    const twiml = await this.generateNodeTwiML(currentNode, context);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n${twiml}</Response>`;
  }

  private async generateNodeTwiML(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    switch (node.nodeType) {
      case 'start':
        return this.generateStartNode(node, context);
      case 'menu':
        return this.generateMenuNode(node, context);
      case 'prompt':
        return this.generatePromptNode(node, context);
      case 'forward':
        return this.generateForwardNode(node, context);
      case 'voicemail':
        return this.generateVoicemailNode(node, context);
      case 'queue':
        return this.generateQueueNode(node, context);
      case 'hangup':
        return this.generateHangupNode(node, context);
      case 'condition':
        return this.generateConditionNode(node, context);
      case 'directory':
        return this.generateDirectoryNode(node, context);
      default:
        return '  <Say>Invalid node type</Say>\n  <Hangup/>';
    }
  }

  private async generateStartNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as { message?: string };
    let twiml = '';

    if (config.message) {
      twiml += `  <Say>${this.escapeXML(config.message)}</Say>\n`;
    }

    return twiml + await this.generateNextNode(node, context);
  }

  private async generateMenuNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as {
      prompt?: string;
      numDigits?: number;
      timeout?: number;
      options?: Array<{ digit: string; label: string }>;
    };

    if (context.userInput) {
      const edges = await db.query.ivrEdges.findMany({
        where: eq(ivrEdges.sourceNodeId, node.id),
      });

      if (edges.length === 0) {
        return '';
      }

      let nextEdge = edges[0];
      if (edges.length > 1) {
        const matchingEdge = edges.find((edge: IvrEdge) => {
          const condition = edge.condition as { digit?: string; value?: string } | null;
          return condition?.digit === context.userInput || condition?.value === context.userInput;
        });
        
        if (matchingEdge) {
          nextEdge = matchingEdge;
        }
      }

      const nextNode = await db.query.ivrNodes.findFirst({
        where: eq(ivrNodes.id, nextEdge.targetNodeId),
      });

      if (!nextNode) {
        return '';
      }

      const clearedContext = { ...context, userInput: undefined };
      return this.generateNodeTwiML(nextNode, clearedContext);
    }

    const actionUrl = this.buildActionUrl(context.flowId, node.id, context.baseUrl);
    const numDigits = config.numDigits || 1;
    const timeout = config.timeout || 5;

    let twiml = `  <Gather input="dtmf speech" actionOnEmptyResult="true" numDigits="${numDigits}" timeout="${timeout}" action="${actionUrl}">\n`;
    
    if (config.prompt) {
      twiml += `    <Say>${this.escapeXML(config.prompt)}</Say>\n`;
    }

    twiml += '  </Gather>\n';
    twiml += '  <Say>We did not receive any input. Goodbye!</Say>\n';
    twiml += '  <Hangup/>\n';

    return twiml;
  }

  private async generatePromptNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as { message?: string; voice?: string; language?: string };
    let twiml = '';

    if (config.message) {
      const voice = config.voice || 'alice';
      const language = config.language || 'en-US';
      twiml += `  <Say voice="${voice}" language="${language}">${this.escapeXML(config.message)}</Say>\n`;
    }

    return twiml + await this.generateNextNode(node, context);
  }

  private async generateForwardNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as { 
      phoneNumber?: string;
      timeout?: number;
      callerId?: string;
      record?: boolean;
    };

    if (!config.phoneNumber) {
      return '  <Say>No phone number configured</Say>\n  <Hangup/>\n';
    }

    const timeout = config.timeout || 30;
    const callerId = config.callerId || context.to || '';
    const record = config.record ? 'record-from-answer' : undefined;

    let twiml = `  <Dial timeout="${timeout}" callerId="${callerId}"`;
    if (record) {
      twiml += ` record="${record}"`;
    }
    twiml += `>\n`;
    twiml += `    <Number>${this.escapeXML(config.phoneNumber)}</Number>\n`;
    twiml += '  </Dial>\n';

    return twiml;
  }

  private async generateVoicemailNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as {
      prompt?: string;
      maxLength?: number;
      transcribe?: boolean;
      transcribeCallback?: string;
    };

    let twiml = '';

    if (config.prompt) {
      twiml += `  <Say>${this.escapeXML(config.prompt)}</Say>\n`;
    }

    const maxLength = config.maxLength || 120;
    const transcribe = config.transcribe || false;
    const recordingUrl = this.buildRecordingCallback(context.flowId, node.id, context.baseUrl);

    twiml += `  <Record maxLength="${maxLength}" transcribe="${transcribe}" recordingStatusCallback="${recordingUrl}"/>\n`;
    twiml += '  <Say>Thank you for your message. Goodbye!</Say>\n';
    twiml += '  <Hangup/>\n';

    return twiml;
  }

  private async generateQueueNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as {
      queueName?: string;
      waitUrl?: string;
      maxWaitTime?: number;
    };

    const queueName = config.queueName || 'default-queue';
    const maxWaitTime = config.maxWaitTime || 300;

    let twiml = `  <Enqueue waitUrl="${config.waitUrl || ''}" maxWaitTime="${maxWaitTime}">${this.escapeXML(queueName)}</Enqueue>\n`;
    
    return twiml;
  }

  private async generateHangupNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as { message?: string };

    let twiml = '';
    if (config.message) {
      twiml += `  <Say>${this.escapeXML(config.message)}</Say>\n`;
    }
    twiml += '  <Hangup/>\n';

    return twiml;
  }

  private async generateConditionNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as {
      variable?: string;
      operator?: 'equals' | 'contains' | 'greaterThan' | 'lessThan';
      value?: string;
    };

    const edges = await db.query.ivrEdges.findMany({
      where: eq(ivrEdges.sourceNodeId, node.id),
    });

    if (edges.length === 0) {
      return '  <Say>No condition paths configured</Say>\n  <Hangup/>\n';
    }

    const conditionMet = this.evaluateCondition(config, context);
    
    const trueEdge = edges.find((edge: IvrEdge) => {
      const condition = edge.condition as { outcome?: string } | null;
      return condition?.outcome === 'true';
    });

    const falseEdge = edges.find((edge: IvrEdge) => {
      const condition = edge.condition as { outcome?: string } | null;
      return condition?.outcome === 'false';
    });

    const targetEdge = conditionMet ? trueEdge : falseEdge;

    if (!targetEdge) {
      return '  <Say>No valid condition path found</Say>\n  <Hangup/>\n';
    }

    const nextNode = await db.query.ivrNodes.findFirst({
      where: eq(ivrNodes.id, targetEdge.targetNodeId),
    });

    if (!nextNode) {
      return '';
    }

    return this.generateNodeTwiML(nextNode, context);
  }

  private async generateDirectoryNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const config = node.config as {
      prompt?: string;
      searchType?: 'name' | 'both';
      portalId?: string;
      timeout?: number;
      retryPrompt?: string;
    };

    const searchType = config.searchType || 'name';
    const timeout = config.timeout || 10;

    if (context.userInput) {
      const input = context.userInput.trim().toLowerCase();
      
      const flow = await db.query.ivrFlows.findFirst({
        where: eq(ivrFlows.id, context.flowId),
      });

      if (!flow) {
        return '  <Say>Directory service unavailable</Say>\n  <Hangup/>\n';
      }

      const portalId = config.portalId || flow.portalId;

      const usersWithNumbers = await db
        .select({
          membershipId: organizationMemberships.id,
          firstName: authUsers.firstName,
          lastName: authUsers.lastName,
          phoneNumber: numberAssignments.phoneNumber,
        })
        .from(organizationMemberships)
        .innerJoin(authUsers, eq(organizationMemberships.authUserId, authUsers.id))
        .innerJoin(numberAssignments, eq(organizationMemberships.id, numberAssignments.membershipId))
        .where(
          eq(organizationMemberships.organizationId, flow.organizationId)
        );

      let matchedUser = null;

      if (searchType === 'name' || searchType === 'both') {
        matchedUser = usersWithNumbers.find((u) => {
          const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim().toLowerCase();
          return fullName.includes(input) || 
                 u.firstName?.toLowerCase().includes(input) ||
                 u.lastName?.toLowerCase().includes(input);
        });
      }

      if (matchedUser && matchedUser.phoneNumber) {
        const userName = `${matchedUser.firstName || ''} ${matchedUser.lastName || ''}`.trim() || 'your contact';
        let twiml = `  <Say>Connecting you to ${this.escapeXML(userName)}</Say>\n`;
        twiml += `  <Dial timeout="30" callerId="${context.to || ''}">\n`;
        twiml += `    <Number>${this.escapeXML(matchedUser.phoneNumber)}</Number>\n`;
        twiml += '  </Dial>\n';
        return twiml;
      }

      return `  <Say>Sorry, no match found. ${this.escapeXML(config.retryPrompt || 'Please try again.')}</Say>\n` + await this.generateNextNode(node, context);
    }

    const actionUrl = this.buildActionUrl(context.flowId, node.id, context.baseUrl);
    const promptText = config.prompt || 'Please say the name of the person you want to reach';

    let twiml = `  <Gather input="speech dtmf" timeout="${timeout}" action="${actionUrl}" speechTimeout="auto">\n`;
    twiml += `    <Say>${this.escapeXML(promptText)}</Say>\n`;
    twiml += '  </Gather>\n';
    twiml += '  <Say>We did not receive any input. Goodbye!</Say>\n';
    twiml += '  <Hangup/>\n';

    return twiml;
  }

  private evaluateCondition(
    config: {
      variable?: string;
      operator?: 'equals' | 'contains' | 'greaterThan' | 'lessThan';
      value?: string;
    },
    context: TwiMLGeneratorContext
  ): boolean {
    if (!config.variable || !config.operator || config.value === undefined) {
      return false;
    }

    const variableValue = this.getContextVariable(config.variable, context);
    if (variableValue === null) {
      return false;
    }

    switch (config.operator) {
      case 'equals':
        return variableValue === config.value;
      case 'contains':
        return variableValue.includes(config.value);
      case 'greaterThan':
        return parseFloat(variableValue) > parseFloat(config.value);
      case 'lessThan':
        return parseFloat(variableValue) < parseFloat(config.value);
      default:
        return false;
    }
  }

  private getContextVariable(variable: string, context: TwiMLGeneratorContext): string | null {
    switch (variable) {
      case 'from':
        return context.from || null;
      case 'to':
        return context.to || null;
      case 'callSid':
        return context.callSid || null;
      case 'userInput':
        return context.userInput || null;
      default:
        return null;
    }
  }

  private async generateNextNode(node: IvrNode, context: TwiMLGeneratorContext): Promise<string> {
    const edges = await db.query.ivrEdges.findMany({
      where: eq(ivrEdges.sourceNodeId, node.id),
    });

    if (edges.length === 0) {
      return '';
    }

    let nextEdge = edges[0];

    if (context.userInput && edges.length > 1) {
      const matchingEdge = edges.find((edge: IvrEdge) => {
        const condition = edge.condition as { digit?: string; value?: string } | null;
        return condition?.digit === context.userInput || condition?.value === context.userInput;
      });
      
      if (matchingEdge) {
        nextEdge = matchingEdge;
      }
    }

    const nextNode = await db.query.ivrNodes.findFirst({
      where: eq(ivrNodes.id, nextEdge.targetNodeId),
    });

    if (!nextNode) {
      return '';
    }

    return this.generateNodeTwiML(nextNode, context);
  }

  private getBaseUrl(contextBaseUrl?: string): string {
    // Priority: context URL > BASE_URL > REPLIT_DOMAINS (production) > REPLIT_DEV_DOMAIN (dev) > localhost
    if (contextBaseUrl) {
      return contextBaseUrl;
    }
    if (process.env.BASE_URL) {
      return process.env.BASE_URL;
    }
    // REPLIT_DOMAINS is comma-separated list of production domains
    if (process.env.REPLIT_DOMAINS) {
      const domains = process.env.REPLIT_DOMAINS.split(',');
      return `https://${domains[0]}`;
    }
    if (process.env.REPLIT_DEV_DOMAIN) {
      return `https://${process.env.REPLIT_DEV_DOMAIN}`;
    }
    return 'http://localhost:5000';
  }

  private buildActionUrl(flowId: string, nodeId: string, contextBaseUrl?: string): string {
    const baseUrl = this.getBaseUrl(contextBaseUrl);
    return `${baseUrl}/api/ivr/webhook/${flowId}/${nodeId}`;
  }

  private buildRecordingCallback(flowId: string, nodeId: string, contextBaseUrl?: string): string {
    const baseUrl = this.getBaseUrl(contextBaseUrl);
    return `${baseUrl}/api/ivr/recording/${flowId}/${nodeId}`;
  }

  private escapeXML(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
}

export const twimlGenerator = new TwiMLGenerator();
