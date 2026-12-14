/**
 * Registers (or updates) Nuage Call as a calling provider for the HubSpot app,
 * so "Nuage Call" appears in HubSpot's call provider picker and its widget loads
 * {BASE_URL}/hubspot/calling.
 *
 *   HUBSPOT_APP_ID=... HUBSPOT_DEVELOPER_API_KEY=... BASE_URL=https://... \
 *     npx tsx scripts/register-hubspot-calling.ts [--ready]
 *
 * Without --ready the provider is only visible to the developer test account
 * (isReady=false). Pass --ready once you are ready for production installs.
 *
 * Endpoint per HubSpot's Calling SDK docs. supportsInboundCalling and
 * usesCallingWindow are sent too; if HubSpot rejects them, remove them and
 * enable inbound calling in the app's calling settings instead.
 */
const appId = process.env.HUBSPOT_APP_ID;
const apiKey = process.env.HUBSPOT_DEVELOPER_API_KEY;
const baseUrl = (process.env.BASE_URL || '').replace(/\/+$/, '');

if (!appId || !apiKey || !baseUrl) {
  console.error('Set HUBSPOT_APP_ID, HUBSPOT_DEVELOPER_API_KEY and BASE_URL');
  process.exit(1);
}

const settings = {
  name: 'Nuage Call',
  url: `${baseUrl}/hubspot/calling`,
  width: 400,
  height: 600,
  isReady: process.argv.includes('--ready'),
  supportsCustomObjects: false,
  supportsInboundCalling: true,
  usesCallingWindow: true,
  // HubSpot defaults this to true and then loads a second copy of the widget
  // in its in-page "remote" panel. Nuage Call has no remote view (that copy
  // 404s and inbound calls can't be answered), so keep the calling window only.
  usesRemote: false,
};

const endpoint = `https://api.hubapi.com/crm/extensions/calling/2026-09/${appId}/settings?hapikey=${encodeURIComponent(apiKey)}`;

async function main() {
  const existing = await fetch(endpoint);
  const method = existing.ok ? 'PATCH' : 'POST';
  const response = await fetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  const body = await response.text();
  if (!response.ok) {
    console.error(`${method} failed: ${response.status} ${body}`);
    process.exit(1);
  }
  console.log(`${method} ok:`, body);
}

main();
