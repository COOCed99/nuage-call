import { WebSocketServer, WebSocket } from 'ws';
import { Server, IncomingMessage } from 'http';
import { storage } from './storage';
import { randomBytes, createHash } from 'crypto';

interface SmsNotification {
  type: 'sms_received';
  data: {
    fromNumber: string;
    toNumber: string;
    body: string;
    messageSid: string;
    contactName?: string;
    contactId?: string;
    portalId?: string;
    conversationId?: string;
    timestamp: string;
  };
}

interface ConnectionInfo {
  ws: WebSocket;
  authUserId: string;
  organizationId: string;
  role: string;
  membershipId: string;
  phoneNumbers: string[];
}

interface PendingConnection {
  ws: WebSocket;
  timeout: NodeJS.Timeout;
}

// Token store: token -> auth info (expires after 30 seconds)
const tokenStore = new Map<string, {
  authUserId: string;
  organizationId: string;
  role: string;
  membershipId: string;
  expiresAt: number;
}>();

class WebSocketNotificationService {
  private wss: WebSocketServer | null = null;
  private connections: Map<WebSocket, ConnectionInfo> = new Map();
  private pendingConnections: Map<WebSocket, PendingConnection> = new Map();

  initialize(server: Server) {
    this.wss = new WebSocketServer({ server, path: '/ws/notifications' });

    this.wss.on('connection', async (ws: WebSocket, req: IncomingMessage) => {
      console.log('[WebSocket] New connection - waiting for auth message');

      // Set a timeout for authentication
      const authTimeout = setTimeout(() => {
        console.log('[WebSocket] Auth timeout - closing connection');
        this.pendingConnections.delete(ws);
        ws.close(4001, 'Authentication timeout');
      }, 10000); // 10 second timeout

      this.pendingConnections.set(ws, { ws, timeout: authTimeout });

      ws.on('message', async (data) => {
        try {
          const message = JSON.parse(data.toString());
          
          if (message.type === 'authenticate' && message.token) {
            await this.handleAuthentication(ws, message.token);
          }
        } catch (error) {
          console.error('[WebSocket] Message parse error:', error);
        }
      });

      ws.on('close', () => {
        const pending = this.pendingConnections.get(ws);
        if (pending) {
          clearTimeout(pending.timeout);
          this.pendingConnections.delete(ws);
        }
        this.connections.delete(ws);
        console.log('[WebSocket] Connection closed');
      });

      ws.on('error', (error) => {
        console.error('[WebSocket] Error:', error);
        const pending = this.pendingConnections.get(ws);
        if (pending) {
          clearTimeout(pending.timeout);
          this.pendingConnections.delete(ws);
        }
        this.connections.delete(ws);
      });

      // Send ready message to client
      ws.send(JSON.stringify({ type: 'ready', message: 'Send authentication token' }));
    });

    console.log('[WebSocket] Notification service initialized');
  }

  private async handleAuthentication(ws: WebSocket, token: string) {
    const pending = this.pendingConnections.get(ws);
    if (!pending) {
      ws.close(4001, 'Connection not pending');
      return;
    }

    clearTimeout(pending.timeout);
    this.pendingConnections.delete(ws);

    // Validate token
    const authInfo = tokenStore.get(token);
    if (!authInfo || authInfo.expiresAt < Date.now()) {
      console.log('[WebSocket] Invalid or expired token');
      tokenStore.delete(token);
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid or expired token' }));
      ws.close(4001, 'Invalid token');
      return;
    }

    // Token is valid - remove it (one-time use)
    tokenStore.delete(token);

    const phoneNumbers = await this.getUserPhoneNumbers(authInfo);

    const connectionInfo: ConnectionInfo = {
      ws,
      authUserId: authInfo.authUserId,
      organizationId: authInfo.organizationId,
      role: authInfo.role,
      membershipId: authInfo.membershipId,
      phoneNumbers,
    };

    this.connections.set(ws, connectionInfo);

    console.log('[WebSocket] Authenticated connection:', {
      organizationId: authInfo.organizationId,
      role: authInfo.role,
      phoneNumbers: phoneNumbers.length
    });

    ws.send(JSON.stringify({ type: 'connected', success: true }));
  }

  // Generate a one-time auth token for WebSocket connection
  generateAuthToken(authUserId: string, organizationId: string, role: string, membershipId: string): string {
    const token = randomBytes(32).toString('hex');
    
    tokenStore.set(token, {
      authUserId,
      organizationId,
      role,
      membershipId,
      expiresAt: Date.now() + 30000, // 30 second expiry
    });

    // Cleanup old tokens periodically
    this.cleanupExpiredTokens();

    return token;
  }

  private cleanupExpiredTokens() {
    const now = Date.now();
    for (const [token, info] of tokenStore.entries()) {
      if (info.expiresAt < now) {
        tokenStore.delete(token);
      }
    }
  }

  private async getUserPhoneNumbers(authInfo: {
    organizationId: string;
    role: string;
    membershipId: string;
  }): Promise<string[]> {
    if (authInfo.role === 'platform_admin' || authInfo.role === 'admin') {
      return [];
    }

    try {
      const userNumbers = await storage.getNumbersByMembershipId(authInfo.membershipId);
      const allNumbers = await storage.getNumberAssignments(authInfo.organizationId);
      const teamNumbers = allNumbers
        .filter((n: any) => n.isTeamNumber)
        .map((n: any) => n.phoneNumber);

      return [...new Set([...userNumbers, ...teamNumbers])];
    } catch (error) {
      console.error('[WebSocket] Error getting phone numbers:', error);
      return [];
    }
  }

  notifyIncomingSms(notification: SmsNotification['data'], organizationId: string) {
    const toNumber = notification.toNumber;
    let notifiedCount = 0;
    const totalConnections = this.connections.size;

    console.log(`[WebSocket] SMS notification triggered - Total connections: ${totalConnections}, OrgId: ${organizationId}, To: ${toNumber}`);

    this.connections.forEach((info, ws) => {
      console.log(`[WebSocket] Checking connection - OrgId: ${info.organizationId}, Role: ${info.role}, ReadyState: ${ws.readyState}`);
      
      if (ws.readyState !== WebSocket.OPEN) {
        console.log(`[WebSocket] Skipping - connection not open`);
        return;
      }

      if (info.organizationId !== organizationId) {
        console.log(`[WebSocket] Skipping - org mismatch (${info.organizationId} !== ${organizationId})`);
        return;
      }

      const hasAccess = info.phoneNumbers.length === 0 ||
                        info.phoneNumbers.includes(toNumber);

      if (hasAccess) {
        console.log(`[WebSocket] Sending SMS notification to client`);
        ws.send(JSON.stringify({
          type: 'sms_received',
          data: notification,
        }));
        notifiedCount++;
      } else {
        console.log(`[WebSocket] Skipping - no access to number ${toNumber}`);
      }
    });

    console.log(`[WebSocket] Notified ${notifiedCount}/${totalConnections} clients of incoming SMS from ${notification.fromNumber}`);
  }

  getConnectionCount(): number {
    return this.connections.size;
  }
}

export const wsNotificationService = new WebSocketNotificationService();
