import { db } from './db';
import { portals, Portal } from '@shared/schema';
import { eq } from 'drizzle-orm';
import {
  credentialsForPortal,
  hubspotAppConfig,
  HUBSPOT_REQUIRED_SCOPES,
  HUBSPOT_OPTIONAL_SCOPES,
} from './hubspot-app-config';

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/** Response of GET /oauth/v1/access-tokens/:token */
export interface HubSpotTokenInfo {
  token: string;
  user: string; // email of the HubSpot user who authorized
  hub_domain: string;
  hub_id: number;
  app_id: number;
  user_id: number;
  scopes: string[];
  expires_in: number;
  token_type: string;
}

export class HubSpotAuthService {
  private static readonly TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;
  private static readonly HUBSPOT_TOKEN_URL = 'https://api.hubapi.com/oauth/v1/token';

  async getValidToken(portal: Portal): Promise<string> {
    if (!portal.accessToken) {
      throw new Error('No access token available for portal ' + portal.name);
    }

    if (!portal.refreshToken) {
      return portal.accessToken;
    }

    const now = new Date();
    const expiresAt = portal.tokenExpiresAt;

    if (expiresAt && expiresAt.getTime() - now.getTime() < HubSpotAuthService.TOKEN_REFRESH_BUFFER_MS) {
      return await this.refreshToken(portal);
    }

    return portal.accessToken;
  }

  async refreshToken(portal: Portal): Promise<string> {
    if (!portal.refreshToken) {
      await this.updatePortalStatus(portal.id, 'disconnected', 'No refresh token available');
      throw new Error('No refresh token available for portal ' + portal.name);
    }

    try {
      const { clientId, clientSecret } = credentialsForPortal(portal);
      const response = await fetch(HubSpotAuthService.HUBSPOT_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: portal.refreshToken,
        }).toString(),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Token refresh failed: ${response.status} ${errorText}`);
      }

      const data: TokenResponse = await response.json();

      const expiresAt = new Date(Date.now() + data.expires_in * 1000);

      await db.update(portals)
        .set({
          accessToken: data.access_token,
          refreshToken: data.refresh_token || portal.refreshToken,
          tokenExpiresAt: expiresAt,
          lastTokenRefresh: new Date(),
          status: 'connected',
          lastError: null,
        })
        .where(eq(portals.id, portal.id));

      console.log(`✓ Refreshed token for portal ${portal.name}, expires at ${expiresAt.toISOString()}`);

      return data.access_token;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error refreshing token for portal ${portal.name}:`, error);

      await this.updatePortalStatus(portal.id, 'disconnected', errorMessage);
      throw error;
    }
  }

  /** Legacy per-portal "Connect" flow from the Portals admin page. */
  async exchangeCodeForTokens(code: string, redirectUri: string, portal: Portal): Promise<void> {
    try {
      const { clientId, clientSecret } = credentialsForPortal(portal);
      const response = await fetch(HubSpotAuthService.HUBSPOT_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          code: code,
        }).toString(),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OAuth exchange failed: ${response.status} ${errorText}`);
      }

      const data: TokenResponse = await response.json();

      // Make sure the admin authorized the HubSpot account this portal row
      // represents, not some other account they happen to be signed in to.
      const info = await this.getTokenInfo(data.access_token);
      if (String(info.hub_id) !== String(portal.hubspotPortalId)) {
        throw new Error(
          `Authorized HubSpot account ${info.hub_id} does not match portal ${portal.hubspotPortalId}`,
        );
      }

      const expiresAt = new Date(Date.now() + data.expires_in * 1000);

      await db.update(portals)
        .set({
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          tokenExpiresAt: expiresAt,
          lastTokenRefresh: new Date(),
          status: 'connected',
          lastError: null,
        })
        .where(eq(portals.id, portal.id));

      console.log(`✓ OAuth complete for portal ${portal.name}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error exchanging code for portal ${portal.name}:`, error);

      await this.updatePortalStatus(portal.id, 'disconnected', errorMessage);
      throw error;
    }
  }

  /** Per-portal reconnect URL (admin "Connect" button). */
  getAuthorizationUrl(portal: Portal, redirectUri: string, state: string): string {
    return this.buildAuthorizeUrl(credentialsForPortal(portal).clientId, redirectUri, state);
  }

  /** App-level authorize URL used for marketplace install and "Sign in with HubSpot". */
  getAppAuthorizationUrl(state: string): string {
    return this.buildAuthorizeUrl(hubspotAppConfig.clientId, hubspotAppConfig.redirectUri, state);
  }

  private buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: HUBSPOT_REQUIRED_SCOPES.join(' '),
      state,
    });
    if (HUBSPOT_OPTIONAL_SCOPES.length) {
      params.set('optional_scope', HUBSPOT_OPTIONAL_SCOPES.join(' '));
    }
    return `https://app.hubspot.com/oauth/authorize?${params.toString()}`;
  }

  /** Exchange an install/login code using the app-level credentials. */
  async exchangeAppCode(code: string): Promise<TokenResponse> {
    const response = await fetch(HubSpotAuthService.HUBSPOT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: hubspotAppConfig.clientId,
        client_secret: hubspotAppConfig.clientSecret,
        redirect_uri: hubspotAppConfig.redirectUri,
        code,
      }).toString(),
    });
    if (!response.ok) {
      throw new Error(`OAuth exchange failed: ${response.status} ${await response.text()}`);
    }
    return response.json();
  }

  /** Who authorized this token, and for which HubSpot account. */
  async getTokenInfo(accessToken: string): Promise<HubSpotTokenInfo> {
    const response = await fetch(
      `https://api.hubapi.com/oauth/v1/access-tokens/${encodeURIComponent(accessToken)}`,
    );
    if (!response.ok) {
      throw new Error(`Token introspection failed: ${response.status} ${await response.text()}`);
    }
    return response.json();
  }

  private async updatePortalStatus(portalId: string, status: 'connected' | 'disconnected', error: string | null): Promise<void> {
    await db.update(portals)
      .set({
        status,
        lastError: error,
      })
      .where(eq(portals.id, portalId));
  }

  async refreshAllPortals(): Promise<void> {
    const allPortals = await db.select().from(portals).where(eq(portals.status, 'connected'));

    console.log(`Background refresh: checking ${allPortals.length} connected portals`);

    for (const portal of allPortals) {
      const now = new Date();
      const expiresAt = portal.tokenExpiresAt;

      if (!expiresAt || expiresAt.getTime() - now.getTime() < 30 * 60 * 1000) {
        try {
          console.log(`Proactively refreshing token for portal ${portal.name}`);
          await this.refreshToken(portal);
        } catch (error) {
          console.error(`Failed to refresh portal ${portal.name}:`, error);
        }
      }
    }
  }
}

export const hubspotAuthService = new HubSpotAuthService();
