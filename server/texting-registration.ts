/**
 * US texting registration (A2P 10DLC), done by each customer in the app.
 *
 * The org admin fills in one form. We register, inside the org's own Twilio
 * subaccount:
 *   1. a Secondary Customer Profile (the business), linked to our Primary profile
 *   2. an A2P Trust Product (messaging profile)
 *   3. a Low-Volume Standard brand
 *   4. once the brand is approved: a campaign on the org's messaging service
 * A poller follows the reviews and moves each registration forward. Texting
 * works on the org's numbers once the campaign is VERIFIED.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db } from './db';
import { organizationTwilioConfigs } from '@shared/schema';
import { requireRole } from './rbac';
import { storage } from './storage';
import { ensureOrgSubaccount, getOrgSubaccount, subaccountClient, baseUrl } from './twilio-subaccounts';
import twilio from 'twilio';

const SECONDARY_PROFILE_POLICY = 'RNdfbf3fae0e1107f8aded0e7cead80bf5';
const PRIMARY_PROFILE_POLICY = 'RN6433641899984f951173ef1738c3bdd0';
const A2P_TRUST_POLICY = 'RNb0d4771c2c98518d916a3d4cd70a8f8b';

export const BUSINESS_TYPES = ['Corporation', 'Limited Liability Corporation', 'Partnership', 'Co-operative', 'Non-profit Corporation'] as const;
export const INDUSTRIES = ['AGRICULTURE', 'AUTOMOTIVE', 'BANKING', 'CONSUMER', 'EDUCATION', 'ELECTRONICS', 'ENERGY', 'ENGINEERING', 'FAST_MOVING_CONSUMER_GOODS', 'FINANCIAL', 'FINTECH', 'FOOD_AND_BEVERAGE', 'GOVERNMENT', 'HEALTHCARE', 'HOSPITALITY', 'INSURANCE', 'JEWELRY', 'LEGAL', 'MANUFACTURING', 'MEDIA', 'NOT_FOR_PROFIT', 'OIL_AND_GAS', 'ONLINE', 'RAW_MATERIALS', 'REAL_ESTATE', 'RELIGION', 'RETAIL', 'TECHNOLOGY', 'TELECOMMUNICATIONS', 'TRANSPORTATION', 'TRAVEL'] as const;
export const JOB_POSITIONS = ['CEO', 'CFO', 'Director', 'GM', 'VP', 'General Counsel', 'Other'] as const;

export const registrationFormSchema = z.object({
  legalName: z.string().trim().min(2).max(255),
  businessType: z.enum(BUSINESS_TYPES),
  ein: z.string().trim().transform((v) => v.replace(/\D/g, '')).refine((v) => v.length === 9, 'EIN must be 9 digits'),
  industry: z.enum(INDUSTRIES),
  website: z.string().trim().url(),
  street: z.string().trim().min(3),
  city: z.string().trim().min(2),
  state: z.string().trim().length(2).transform((v) => v.toUpperCase()),
  postalCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/, 'ZIP code'),
  companyType: z.enum(['private', 'public', 'non-profit', 'government']),
  stockExchange: z.string().trim().optional(),
  stockTicker: z.string().trim().optional(),
  repFirstName: z.string().trim().min(1),
  repLastName: z.string().trim().min(1),
  repTitle: z.string().trim().min(2),
  repJobPosition: z.enum(JOB_POSITIONS),
  repEmail: z.string().trim().email(),
  repPhone: z.string().trim().regex(/^\+1\d{10}$/, 'Phone as +1 and 10 digits'),
  description: z.string().trim().min(40).max(4096),
  messageFlow: z.string().trim().min(40).max(2048),
  sample1: z.string().trim().min(20).max(1024),
  sample2: z.string().trim().min(20).max(1024),
  hasLinks: z.boolean(),
  hasPhone: z.boolean(),
}).refine((f) => f.companyType !== 'public' || (f.stockExchange && f.stockTicker), {
  message: 'Public companies need a stock exchange and ticker', path: ['stockTicker'],
});
export type RegistrationForm = z.infer<typeof registrationFormSchema>;

export type RegistrationStatus = 'not_started' | 'submitting' | 'in_review' | 'approved' | 'failed';
export interface TextingRegistration {
  form?: RegistrationForm;
  status: RegistrationStatus;
  stage?: 'profile' | 'brand' | 'campaign' | 'done';
  customerProfileSid?: string;
  trustProductSid?: string;
  brandSid?: string;
  campaignSid?: string;
  error?: string | null;
  submittedAt?: string;
  updatedAt?: string;
}

const complianceEmail = () => process.env.TWILIO_COMPLIANCE_EMAIL || 'support@nuageconcepts.com';
const isMock = () => process.env.TEXTING_REGISTRATION_MOCK === 'true';

async function getRegistration(orgId: string): Promise<TextingRegistration> {
  const config = await storage.getOrganizationTwilioConfig(orgId);
  return (config?.textingRegistration as TextingRegistration) || { status: 'not_started' };
}

async function saveRegistration(orgId: string, reg: TextingRegistration) {
  reg.updatedAt = new Date().toISOString();
  await storage.updateOrganizationTwilioConfig(orgId, { textingRegistration: reg as any });
}

let primaryProfileSid: string | null = null;
async function getPrimaryProfileSid(): Promise<string> {
  if (process.env.TWILIO_PRIMARY_CUSTOMER_PROFILE_SID) return process.env.TWILIO_PRIMARY_CUSTOMER_PROFILE_SID;
  if (primaryProfileSid) return primaryProfileSid;
  const parent = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!);
  const profiles = await parent.trusthub.v1.customerProfiles.list({ policySid: PRIMARY_PROFILE_POLICY, limit: 20 });
  const approved = profiles.find((p) => p.status === 'twilio-approved');
  if (!approved) throw new Error('Nuage Call is still finishing its own Twilio approval. Please try again later.');
  primaryProfileSid = approved.sid;
  return approved.sid;
}

function describeEvaluation(evaluation: any): string {
  const failed: string[] = [];
  for (const r of evaluation?.results || []) {
    for (const f of r?.fields || []) {
      if (f?.passed === false) failed.push(f.friendly_name || f.object_field || 'a field');
    }
  }
  return failed.length ? `Please check: ${Array.from(new Set(failed)).join(', ')}` : 'Some details could not be verified';
}

/** Steps 1-3: business profile, messaging profile, brand. */
async function submit(orgId: string, form: RegistrationForm): Promise<TextingRegistration> {
  const reg: TextingRegistration = { form, status: 'submitting', stage: 'profile', submittedAt: new Date().toISOString(), error: null };
  await saveRegistration(orgId, reg);

  try {
    const sub = getOrgSubaccount(orgId) || await ensureOrgSubaccount(orgId);
    if (!sub) throw new Error('Texting registration for this account is handled by Nuage Call support. Email support@nuageconcepts.com.');
    const client = subaccountClient(sub.accountSid);
    const email = complianceEmail();
    const name = form.legalName.slice(0, 60);

    // 1. Secondary customer profile
    const profile = await client.trusthub.v1.customerProfiles.create({
      friendlyName: `${name} profile`, email, policySid: SECONDARY_PROFILE_POLICY,
    });
    reg.customerProfileSid = profile.sid;
    await saveRegistration(orgId, reg);

    const business = await client.trusthub.v1.endUsers.create({
      friendlyName: `${name} business info`,
      type: 'customer_profile_business_information',
      attributes: {
        business_name: form.legalName,
        business_type: form.businessType,
        business_registration_identifier: 'EIN',
        business_registration_number: form.ein,
        business_identity: 'direct_customer',
        business_industry: form.industry,
        business_regions_of_operation: 'USA_AND_CANADA',
        website_url: form.website,
      },
    });
    const rep = await client.trusthub.v1.endUsers.create({
      friendlyName: `${name} authorized representative`,
      type: 'authorized_representative_1',
      attributes: {
        first_name: form.repFirstName,
        last_name: form.repLastName,
        business_title: form.repTitle,
        job_position: form.repJobPosition,
        email: form.repEmail,
        phone_number: form.repPhone,
      },
    });
    const address = await client.addresses.create({
      customerName: form.legalName, friendlyName: `${name} address`,
      street: form.street, city: form.city, region: form.state, postalCode: form.postalCode, isoCountry: 'US',
    });
    const addressDoc = await client.trusthub.v1.supportingDocuments.create({
      friendlyName: `${name} address`, type: 'customer_profile_address', attributes: { address_sids: address.sid },
    });
    for (const objectSid of [business.sid, rep.sid, addressDoc.sid, await getPrimaryProfileSid()]) {
      await client.trusthub.v1.customerProfiles(profile.sid).customerProfilesEntityAssignments.create({ objectSid });
    }
    const profileEval = await client.trusthub.v1.customerProfiles(profile.sid).customerProfilesEvaluations.create({ policySid: SECONDARY_PROFILE_POLICY });
    if (profileEval.status !== 'compliant') throw new Error(describeEvaluation(profileEval));
    await client.trusthub.v1.customerProfiles(profile.sid).update({ status: 'pending-review' });

    // 2. A2P trust product
    const trust = await client.trusthub.v1.trustProducts.create({
      friendlyName: `${name} A2P messaging profile`, email, policySid: A2P_TRUST_POLICY,
    });
    reg.trustProductSid = trust.sid;
    await saveRegistration(orgId, reg);
    const msgProfileAttrs: Record<string, string> = { company_type: form.companyType };
    if (form.companyType === 'public') {
      msgProfileAttrs.stock_exchange = form.stockExchange!;
      msgProfileAttrs.stock_ticker = form.stockTicker!;
      msgProfileAttrs.brand_contact_email = form.repEmail;
    }
    const msgProfile = await client.trusthub.v1.endUsers.create({
      friendlyName: `${name} messaging profile`, type: 'us_a2p_messaging_profile_information', attributes: msgProfileAttrs,
    });
    for (const objectSid of [msgProfile.sid, profile.sid]) {
      await client.trusthub.v1.trustProducts(trust.sid).trustProductsEntityAssignments.create({ objectSid });
    }
    const trustEval = await client.trusthub.v1.trustProducts(trust.sid).trustProductsEvaluations.create({ policySid: A2P_TRUST_POLICY });
    if (trustEval.status !== 'compliant') throw new Error(describeEvaluation(trustEval));
    await client.trusthub.v1.trustProducts(trust.sid).update({ status: 'pending-review' });

    // 3. Brand (Low-Volume Standard: skips the extra vetting fee)
    const brand = await client.messaging.v1.brandRegistrations.create({
      customerProfileBundleSid: profile.sid,
      a2PProfileBundleSid: trust.sid,
      skipAutomaticSecVet: true,
      ...(isMock() ? { mock: true } : {}),
    });
    reg.brandSid = brand.sid;
    reg.stage = 'brand';
    reg.status = 'in_review';
    await saveRegistration(orgId, reg);
    console.log(`[Texting] Org ${orgId} registration submitted (brand ${brand.sid})`);
  } catch (err: any) {
    reg.status = 'failed';
    reg.error = err?.message || String(err);
    await saveRegistration(orgId, reg);
    console.error(`[Texting] Org ${orgId} registration failed:`, reg.error);
  }
  return reg;
}

/** Follow the reviews: create the campaign once the brand is approved. */
async function advance(orgId: string, reg: TextingRegistration): Promise<TextingRegistration> {
  const sub = getOrgSubaccount(orgId);
  if (!sub || reg.status !== 'in_review' || !reg.brandSid || !reg.form) return reg;
  const client = subaccountClient(sub.accountSid);
  try {
    if (reg.stage === 'brand') {
      const brand = await client.messaging.v1.brandRegistrations(reg.brandSid).fetch();
      if (brand.status === 'FAILED' || brand.status === 'SUSPENDED') {
        reg.status = 'failed';
        reg.error = `Business registration was not approved: ${(brand as any).failureReason || brand.status}`;
      } else if (brand.status === 'APPROVED') {
        if (!sub.messagingServiceSid) throw new Error('Texting service missing for this account');
        const f = reg.form;
        const campaign = await client.messaging.v1.services(sub.messagingServiceSid).usAppToPerson.create({
          brandRegistrationSid: reg.brandSid,
          description: f.description,
          messageFlow: f.messageFlow,
          messageSamples: [f.sample1, f.sample2],
          usAppToPersonUsecase: 'LOW_VOLUME',
          hasEmbeddedLinks: f.hasLinks,
          hasEmbeddedPhone: f.hasPhone,
        });
        reg.campaignSid = campaign.sid;
        reg.stage = 'campaign';
      }
    } else if (reg.stage === 'campaign' && reg.campaignSid && sub.messagingServiceSid) {
      const campaign = await client.messaging.v1.services(sub.messagingServiceSid).usAppToPerson(reg.campaignSid).fetch();
      if (campaign.campaignStatus === 'VERIFIED') {
        reg.status = 'approved';
        reg.stage = 'done';
        reg.error = null;
        await storage.updateOrganizationTwilioConfig(orgId, { a2pBrandSid: reg.brandSid, a2pCampaignSid: reg.campaignSid });
      } else if (campaign.campaignStatus === 'FAILED') {
        reg.status = 'failed';
        const errs = (campaign.errors || []).map((e: any) => e?.description).filter(Boolean);
        reg.error = `Texting use was not approved: ${errs.join(' ') || 'see your answers about how people opt in'}`;
      }
    }
    await saveRegistration(orgId, reg);
  } catch (err: any) {
    console.error(`[Texting] Org ${orgId} advance error:`, err?.message || err);
  }
  return reg;
}

let pollerStarted = false;
export function startTextingRegistrationPoller() {
  if (pollerStarted) return;
  pollerStarted = true;
  const run = async () => {
    try {
      const rows = await db.select().from(organizationTwilioConfigs);
      for (const row of rows) {
        const reg = row.textingRegistration as TextingRegistration | null;
        if (reg?.status === 'in_review') await advance(row.organizationId, reg);
      }
    } catch (err) {
      console.error('[Texting] Poller error:', err);
    }
  };
  setInterval(run, 60 * 60 * 1000).unref?.();
  setTimeout(run, 60 * 1000).unref?.();
}

export const textingRegistrationRouter = Router();

textingRegistrationRouter.get('/', requireRole('platform_admin', 'admin', 'salesperson'), async (req, res) => {
  const orgId = req.orgContext!.organizationId;
  let reg = await getRegistration(orgId);
  if (reg.status === 'in_review') reg = await advance(orgId, reg);
  // Never send EIN back in full
  const form = reg.form ? { ...reg.form, ein: `•••••${reg.form.ein.slice(-4)}` } : undefined;
  res.json({
    status: reg.status, stage: reg.stage, error: reg.error, submittedAt: reg.submittedAt, updatedAt: reg.updatedAt,
    form, options: { businessTypes: BUSINESS_TYPES, industries: INDUSTRIES, jobPositions: JOB_POSITIONS },
    privacyUrl: `${baseUrl()}/privacy`,
  });
});

textingRegistrationRouter.post('/', requireRole('platform_admin', 'admin'), async (req, res) => {
  const orgId = req.orgContext!.organizationId;
  const parsed = registrationFormSchema.safeParse(req.body);
  if (!parsed.success) {
    const first = parsed.error.errors[0];
    return res.status(400).json({ error: `${first.path.join('.') || 'Form'}: ${first.message}` });
  }
  const current = await getRegistration(orgId);
  if (current.status === 'submitting' || current.status === 'in_review' || current.status === 'approved') {
    return res.status(409).json({ error: current.status === 'approved' ? 'Texting is already approved.' : 'Your registration is already being reviewed.' });
  }
  const reg = await submit(orgId, parsed.data);
  res.status(reg.status === 'failed' ? 400 : 200).json({ status: reg.status, error: reg.error });
});
