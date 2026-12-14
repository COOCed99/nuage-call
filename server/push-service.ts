import webpush from 'web-push';
import { db } from './db';
import { pushSubscriptions } from '@shared/schema';
import { eq } from 'drizzle-orm';

class PushNotificationService {
  private initialized = false;

  constructor() {
    this.initialize();
  }

  private initialize() {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || 'mailto:support@example.com';

    if (publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      this.initialized = true;
      console.log('[PushService] Initialized with VAPID keys');
    } else {
      console.warn('[PushService] VAPID keys not configured - push notifications disabled');
    }
  }

  isConfigured(): boolean {
    return this.initialized;
  }

  getPublicKey(): string | null {
    return process.env.VAPID_PUBLIC_KEY || null;
  }

  async subscribe(authUserId: string, subscription: {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  }, userAgent?: string) {
    const existing = await db.query.pushSubscriptions.findFirst({
      where: eq(pushSubscriptions.endpoint, subscription.endpoint),
    });

    if (existing) {
      await db.update(pushSubscriptions)
        .set({
          p256dhKey: subscription.keys.p256dh,
          authKey: subscription.keys.auth,
          userAgent,
          updatedAt: new Date(),
        })
        .where(eq(pushSubscriptions.id, existing.id));
      return existing.id;
    }

    const [result] = await db.insert(pushSubscriptions).values({
      authUserId,
      endpoint: subscription.endpoint,
      p256dhKey: subscription.keys.p256dh,
      authKey: subscription.keys.auth,
      userAgent,
    }).returning();

    return result.id;
  }

  async unsubscribe(endpoint: string) {
    await db.delete(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
  }

  async sendToUser(authUserId: string, notification: {
    title: string;
    body: string;
    icon?: string;
    badge?: string;
    tag?: string;
    data?: Record<string, any>;
  }) {
    if (!this.initialized) {
      console.log('[PushService] Not initialized, skipping notification');
      return { sent: 0, failed: 0 };
    }

    const subscriptions = await db.query.pushSubscriptions.findMany({
      where: eq(pushSubscriptions.authUserId, authUserId),
    });

    let sent = 0;
    let failed = 0;

    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dhKey,
              auth: sub.authKey,
            },
          },
          JSON.stringify(notification)
        );
        sent++;
      } catch (error: any) {
        console.error('[PushService] Failed to send to subscription:', sub.id, error.statusCode);
        
        if (error.statusCode === 410 || error.statusCode === 404) {
          await db.delete(pushSubscriptions)
            .where(eq(pushSubscriptions.id, sub.id));
          console.log('[PushService] Removed expired subscription:', sub.id);
        }
        failed++;
      }
    }

    return { sent, failed };
  }

  async sendSmsNotification(authUserId: string, from: string, body: string, contactName?: string) {
    const displayName = contactName || from;
    const truncatedBody = body.length > 100 ? body.substring(0, 97) + '...' : body;

    return this.sendToUser(authUserId, {
      title: `SMS from ${displayName}`,
      body: truncatedBody,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: `sms-${from}`,
      data: {
        type: 'sms',
        from,
        url: '/mobile/messages',
      },
    });
  }

  async sendCallNotification(authUserId: string, from: string, contactName?: string) {
    const displayName = contactName || from;

    return this.sendToUser(authUserId, {
      title: 'Incoming Call',
      body: `Call from ${displayName}`,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: `call-${from}`,
      data: {
        type: 'call',
        from,
        url: '/mobile/dialer',
      },
    });
  }
}

export const pushService = new PushNotificationService();
