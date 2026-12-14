import { storage } from "./storage";
import { hubspotService } from "./hubspot-service";

export class RetryService {
  private isRunning = false;
  private intervalId: NodeJS.Timeout | null = null;

  start(intervalMs: number = 60000) {
    if (this.isRunning) {
      console.log('Retry service already running');
      return;
    }

    this.isRunning = true;
    console.log('Starting retry service...');

    this.intervalId = setInterval(() => {
      this.processFailedEvents().catch(error => {
        console.error('Error processing failed events:', error);
      });
    }, intervalMs);

    this.processFailedEvents().catch(error => {
      console.error('Error in initial retry processing:', error);
    });
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isRunning = false;
    console.log('Retry service stopped');
  }

  private async processFailedEvents() {
    try {
      const failedEvents = await storage.getAllFailedEvents('pending');
      const now = new Date();

      for (const event of failedEvents) {
        if (event.nextRetryAt && new Date(event.nextRetryAt) > now) {
          continue;
        }

        if (event.retryCount >= 5) {
          await storage.updateFailedEvent(event.id, event.organizationId, {
            status: 'failed',
            errorMessage: 'Max retry attempts reached',
          });
          continue;
        }

        try {
          await this.retryEvent(event);
          
          await storage.updateFailedEvent(event.id, event.organizationId, {
            status: 'completed',
          });
          
          console.log(`Successfully retried event ${event.id}`);
        } catch (error: any) {
          const newRetryCount = event.retryCount + 1;
          const backoffMinutes = Math.pow(2, newRetryCount);
          const nextRetry = new Date(Date.now() + backoffMinutes * 60 * 1000);

          await storage.updateFailedEvent(event.id, event.organizationId, {
            retryCount: newRetryCount,
            nextRetryAt: nextRetry,
            errorMessage: error.message || 'Unknown error',
          });

          console.log(`Failed to retry event ${event.id}. Next retry at ${nextRetry}`);
        }
      }
    } catch (error) {
      console.error('Error in processFailedEvents:', error);
    }
  }

  private async retryEvent(event: any) {
    const portal = await storage.getPortal(event.portalId, event.organizationId);
    if (!portal || !portal.accessToken) {
      throw new Error('Portal not found or not authenticated');
    }

    const payload = JSON.parse(event.payload);

    switch (event.eventType) {
      case 'CALL_ENGAGEMENT':
        return await hubspotService.createCallEngagement(
          portal,
          payload.contactId,
          payload.callData
        );

      case 'SMS_NOTE':
        return await hubspotService.createSmsNote(
          portal,
          payload.contactId,
          payload.smsData
        );

      case 'CREATE_CONTACT':
        return await hubspotService.createContact(
          portal,
          { phone: payload.phone }
        );

      default:
        throw new Error(`Unknown event type: ${event.eventType}`);
    }
  }
}

export const retryService = new RetryService();
