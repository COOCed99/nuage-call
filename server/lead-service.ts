/**
 * Sends new Nuage Call signups to Nuage Concepts' Zoho CRM as Leads, through a
 * Zoho "Web-to-Lead" form. The form's ids are public (Zoho puts them in the
 * form's HTML), so they live here, not in secrets. Set ZOHO_LEADS_DISABLED=true
 * to stop sending, for example on a test deployment.
 */

import fs from 'fs';
import path from 'path';

/** Form ids from env, or from server/zoho-webform.json ({ "xnQsjsdp": "...", "xmIwtLD": "..." }). */
function loadWebformIds(): { xnQsjsdp: string; xmIwtLD: string } {
  let file: any = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'server', 'zoho-webform.json'), 'utf8'));
  } catch {
    // not configured
  }
  return {
    xnQsjsdp: process.env.ZOHO_WEBFORM_XNQSJSDP || file.xnQsjsdp || '',
    xmIwtLD: process.env.ZOHO_WEBFORM_XMIWTLD || file.xmIwtLD || '',
  };
}

const ZOHO_WEBFORM = { url: 'https://crm.zoho.com/crm/WebToLeadForm', ...loadWebformIds() };

export interface NewLead {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  website?: string | null;
  /** How they signed up, for example "HubSpot install". */
  source: string;
  details?: string;
}

/** Fire-and-forget: never throws, never blocks a signup. */
export function sendLead(lead: NewLead): void {
  if (process.env.ZOHO_LEADS_DISABLED === 'true') return;
  if (!ZOHO_WEBFORM.xnQsjsdp || !ZOHO_WEBFORM.xmIwtLD || !lead.email) return;

  const lastName = lead.lastName?.trim() || lead.email.split('@')[0];
  const form = new URLSearchParams({
    xnQsjsdp: ZOHO_WEBFORM.xnQsjsdp,
    xmIwtLD: ZOHO_WEBFORM.xmIwtLD,
    actionType: 'TGVhZHM=', // "Leads"
    returnURL: 'https://call.nuageconcepts.com',
    'First Name': lead.firstName?.trim() || '',
    'Last Name': lastName,
    Email: lead.email,
    Company: lead.company?.trim() || lead.website || lead.email.split('@')[1] || 'Unknown',
    Website: lead.website || '',
    Description: [`Signed up for Nuage Call: ${lead.source}`, lead.details].filter(Boolean).join('\n'),
  });

  fetch(ZOHO_WEBFORM.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    redirect: 'manual',
  })
    .then((r) => {
      if (r.status >= 400) console.error(`[Leads] Zoho returned ${r.status} for ${lead.email}`);
      else console.log(`[Leads] Sent ${lead.email} (${lead.source}) to Zoho`);
    })
    .catch((err) => console.error('[Leads] Could not reach Zoho:', err?.message));
}
