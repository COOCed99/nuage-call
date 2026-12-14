/**
 * Public pages for Nuage Call: setup guide, support, privacy policy, terms.
 * No sign-in. Styled to match nuageconcepts.com (navy / cream / lime,
 * Instrument Serif headings, DM Sans body) and linked back to the main site.
 */
import { useEffect, type ReactNode } from 'react';

export const PUBLIC_SITE_PATHS = ['/pricing', '/docs', '/support', '/privacy', '/terms'] as const;

export function isPublicSitePath(pathname: string) {
  const p = pathname.replace(/\/+$/, '') || '/';
  return (PUBLIC_SITE_PATHS as readonly string[]).includes(p);
}

const MAIN_SITE = 'https://nuageconcepts.com';
const SUPPORT_EMAIL = 'support@nuageconcepts.com';
const PRIVACY_EMAIL = 'info@nuageconcepts.com';
const PHONE = '909 714 0581';
const LAST_UPDATED = 'November 13, 2026';

const CSS = `
.ncp { --navy:#102638; --ink:#1F3547; --ink-2:#192F40; --cream:#F6F4EF; --sand:#E8E8DE;
  --lime:#D7E87B; --blue:#2F6098; --line:#C6D0D7; --muted:#5B6B78;
  min-height:100vh; background:var(--cream); color:var(--ink);
  font-family:"DM Sans", system-ui, sans-serif; font-size:16px; line-height:1.65; }
.ncp a { color:var(--blue); text-decoration:underline; text-underline-offset:2px; }
.ncp a:hover { color:var(--navy); }
.ncp-top { background:var(--navy); color:#E2E8E1; font-size:12px; }
.ncp-top .ncp-wrap { display:flex; justify-content:space-between; gap:12px; padding:8px 16px; }
.ncp-top a { color:var(--lime); text-decoration:none; font-weight:700; }
.ncp-head { background:#fff; border-bottom:1px solid var(--line); }
.ncp-head .ncp-wrap { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:14px 16px; flex-wrap:wrap; }
.ncp-brand { display:flex; align-items:center; gap:12px; text-decoration:none !important; color:var(--ink-2) !important; }
.ncp-brand img { height:34px; width:auto; }
.ncp-brand span { font-weight:700; font-size:15px; border-left:1px solid var(--line); padding-left:12px; }
.ncp-nav { display:flex; gap:18px; flex-wrap:wrap; font-size:14px; }
.ncp-nav a { color:var(--ink-2); text-decoration:none; }
.ncp-nav a[aria-current="page"] { color:var(--blue); font-weight:700; }
.ncp-cta { background:var(--blue); color:#fff !important; text-decoration:none !important; padding:8px 14px; border-radius:2px; font-weight:500; font-size:14px; }
.ncp-wrap { max-width:1080px; margin:0 auto; }
.ncp-hero { background:var(--navy); color:#F8F7F0; }
.ncp-hero .ncp-wrap { padding:56px 16px 48px; }
.ncp-eyebrow { color:var(--lime); font-size:12px; letter-spacing:.14em; text-transform:uppercase; font-weight:700; margin:0 0 12px; }
.ncp-hero h1 { font-family:"Instrument Serif", Georgia, serif; font-weight:400; font-size:clamp(40px,7vw,72px); line-height:1.05; margin:0; }
.ncp-hero h1 em { color:var(--lime); font-style:italic; }
.ncp-hero p { color:#E2E8E1; max-width:640px; margin:16px 0 0; }
.ncp-main .ncp-wrap { padding:40px 16px 64px; display:grid; gap:40px; grid-template-columns:minmax(0,1fr); }
@media (min-width: 900px) { .ncp-main .ncp-wrap { grid-template-columns:220px minmax(0,1fr); } }
.ncp-toc { font-size:14px; }
.ncp-toc ol { list-style:none; padding:0; margin:0; position:sticky; top:16px; display:grid; gap:6px; }
.ncp-toc a { color:var(--muted); text-decoration:none; }
.ncp-toc a:hover { color:var(--blue); }
.ncp-body { max-width:720px; }
.ncp-body h2 { font-family:"Instrument Serif", Georgia, serif; font-weight:400; font-size:34px; line-height:1.15; color:var(--ink-2); margin:40px 0 12px; scroll-margin-top:16px; }
.ncp-body h2:first-child { margin-top:0; }
.ncp-body h3 { font-size:17px; margin:24px 0 6px; color:var(--ink-2); }
.ncp-body ul, .ncp-body ol { padding-left:22px; }
.ncp-body li { margin:4px 0; }
.ncp-shot { margin:20px 0; }
.ncp-shot img { display:block; width:100%; height:auto; border:1px solid rgba(0,0,0,.12); border-radius:8px; }
.ncp-shot figcaption { font-size:13px; opacity:.75; margin-top:8px; }
.ncp-note { background:var(--sand); border-left:3px solid var(--lime); padding:14px 16px; margin:20px 0; font-size:15px; }
.ncp-card { background:#fff; border:1px solid var(--line); padding:20px; margin:16px 0; }
.ncp-table { width:100%; border-collapse:collapse; font-size:14px; margin:12px 0; }
.ncp-table th, .ncp-table td { text-align:left; vertical-align:top; padding:10px; border-bottom:1px solid var(--line); }
.ncp-table th { background:var(--sand); font-weight:700; }
.ncp-tablewrap { overflow-x:auto; }
.ncp-foot { background:var(--navy); color:#E2E8E1; font-size:14px; }
.ncp-foot .ncp-wrap { padding:40px 16px; display:grid; gap:24px; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); }
.ncp-foot h4 { color:var(--lime); font-size:12px; letter-spacing:.14em; text-transform:uppercase; margin:0 0 10px; }
.ncp-foot a { color:#F8F7F0; text-decoration:none; }
.ncp-foot a:hover { color:var(--lime); }
.ncp-foot ul { list-style:none; padding:0; margin:0; display:grid; gap:6px; }
.ncp-plans { display:grid; gap:20px; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); margin:8px 0 24px; }
.ncp-plan { background:#fff; border:1px solid var(--line); padding:24px; display:flex; flex-direction:column; }
.ncp-plan.ncp-featured { border:2px solid var(--navy); }
.ncp-plan h3 { font-family:"Instrument Serif", Georgia, serif; font-weight:400; font-size:30px; margin:0; color:var(--ink-2); }
.ncp-tag { display:inline-block; background:var(--lime); color:var(--navy); font-size:11px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; padding:3px 8px; margin-bottom:10px; align-self:flex-start; }
.ncp-price { font-family:"Instrument Serif", Georgia, serif; font-size:56px; line-height:1; color:var(--navy); margin:14px 0 4px; }
.ncp-price small { font-family:"DM Sans", system-ui, sans-serif; font-size:15px; color:var(--muted); }
.ncp-annual { font-size:14px; color:var(--muted); margin:0 0 14px; }
.ncp-incl { background:var(--sand); padding:10px 12px; font-size:15px; margin:0 0 14px; }
.ncp-plan ul { padding-left:20px; margin:0 0 18px; font-size:15px; flex:1; }
.ncp-btn { display:block; text-align:center; background:var(--blue); color:#fff !important; text-decoration:none !important; padding:12px 16px; font-weight:700; border-radius:2px; }
.ncp-btn.ncp-btn-dark { background:var(--navy); }
.ncp-pill { display:flex; flex-wrap:wrap; gap:8px; margin:16px 0 0; padding:0; list-style:none; }
.ncp-pill li { border:1px solid rgba(255,255,255,.35); color:#F8F7F0; padding:4px 10px; font-size:13px; }
.ncp-consult { background:var(--navy); color:#E2E8E1; padding:28px; margin:8px 0 24px; }
.ncp-consult h3 { font-family:"Instrument Serif", Georgia, serif; font-weight:400; font-size:30px; color:#F8F7F0; margin:0 0 8px; }
.ncp-consult h3 em { color:var(--lime); }
.ncp-consult p { margin:0 0 16px; }
.ncp-consult a.ncp-btn { display:inline-block; background:var(--lime); color:var(--navy) !important; }
.ncp-help { border-top:1px solid var(--line); margin-top:40px; padding-top:20px; font-size:15px; }
.ncp-copy { border-top:1px solid rgba(255,255,255,.12); }
.ncp-copy .ncp-wrap { display:block; padding:16px; font-size:12px; color:#AFC0C9; }
`;

function useFonts(title: string) {
  useEffect(() => {
    document.title = `${title.replace(/\.$/, '')} | Nuage Call by Nuage Concepts`;
    const id = 'ncp-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Instrument+Serif:ital@0;1&display=swap';
    document.head.appendChild(link);
  }, [title]);
}

interface Section { id: string; title: string; body: ReactNode }

function Layout({ path, eyebrow, title, accent, intro, sections, consultFooter }: {
  path: string; eyebrow: string; title: string; accent?: string; intro: ReactNode; sections: Section[]; consultFooter?: boolean;
}) {
  useFonts(title + (accent ? ` ${accent}` : ''));
  const nav = [
    { href: '/pricing', label: 'Pricing' },
    { href: '/docs', label: 'Setup guide' },
    { href: '/support', label: 'Support' },
    { href: '/privacy', label: 'Privacy' },
    { href: '/terms', label: 'Terms' },
  ];
  return (
    <div className="ncp">
      <style>{CSS}</style>
      <div className="ncp-top">
        <div className="ncp-wrap">
          <span>Nuage Call is built and supported by Nuage Concepts.</span>
          <a href={MAIN_SITE}>nuageconcepts.com ↗</a>
        </div>
      </div>
      <header className="ncp-head">
        <div className="ncp-wrap">
          <a className="ncp-brand" href={MAIN_SITE} aria-label="Nuage Concepts home">
            <img src="/brand/nuage-concepts-logo.png" alt="Nuage Concepts" />
            <span>Nuage Call</span>
          </a>
          <nav className="ncp-nav" aria-label="Nuage Call">
            {nav.map((n) => (
              <a key={n.href} href={n.href} aria-current={n.href === path ? 'page' : undefined}>{n.label}</a>
            ))}
          </nav>
          <a className="ncp-cta" href={`${MAIN_SITE}/contact`}>Contact Nuage Concepts</a>
        </div>
      </header>
      <section className="ncp-hero">
        <div className="ncp-wrap">
          <p className="ncp-eyebrow">{eyebrow}</p>
          <h1>{title}{accent && <> <em>{accent}</em></>}</h1>
          <div>{typeof intro === 'string' ? <p>{intro}</p> : intro}</div>
        </div>
      </section>
      <main className="ncp-main">
        <div className="ncp-wrap">
          <aside className="ncp-toc" aria-label="On this page">
            <ol>{sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ol>
          </aside>
          <article className="ncp-body">
            {sections.map((s) => (
              <section key={s.id}>
                <h2 id={s.id}>{s.title}</h2>
                {s.body}
              </section>
            ))}
            {consultFooter && (
              <p className="ncp-help">
                <strong>Need more than a phone system?</strong> Nuage Call is built by Nuage Concepts. We also set up HubSpot workflows, routing, reporting and integrations.{' '}
                <a href={`${MAIN_SITE}/contact`}>Talk to us about implementation help</a>.
              </p>
            )}
          </article>
        </div>
      </main>
      <footer className="ncp-foot">
        <div className="ncp-wrap">
          <div>
            <h4>Nuage Call</h4>
            <ul>{nav.map((n) => <li key={n.href}><a href={n.href}>{n.label}</a></li>)}</ul>
          </div>
          <div>
            <h4>Nuage Concepts</h4>
            <ul>
              <li><a href={MAIN_SITE}>nuageconcepts.com</a></li>
              <li><a href={`${MAIN_SITE}/contact`}>Contact</a></li>
              <li><a href={`${MAIN_SITE}/privacy-policy`}>Website privacy policy</a></li>
            </ul>
          </div>
          <div>
            <h4>Direct contact</h4>
            <ul>
              <li><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></li>
              <li>{PHONE}</li>
              <li>Fontana, CA · Serving nationwide</li>
            </ul>
          </div>
        </div>
        <div className="ncp-copy">
          <div className="ncp-wrap">© 2026 Nuage Concepts (NuageConcepts.com). All rights reserved. HubSpot is a trademark of HubSpot, Inc. Nuage Call is not affiliated with or endorsed by HubSpot.</div>
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- Privacy ----
function PrivacyPage() {
  const sections: Section[] = [
    { id: 'scope', title: 'Who we are and what this covers', body: (<>
      <p>Nuage Call is a calling and texting app for HubSpot, provided by Nuage Concepts (NuageConcepts.com), based in Fontana, California (“Nuage Concepts”, “we”, “us”).</p>
      <p>This policy explains how Nuage Call collects, uses, shares and protects information when your organization installs the app in HubSpot or uses it at call.nuageconcepts.com. It applies to the Nuage Call service only. Our consulting business and website are covered by the <a href={`${MAIN_SITE}/privacy-policy`}>Nuage Concepts website privacy policy</a>.</p>
      <p>Your organization (the HubSpot account that installs Nuage Call) is our customer. For contact and call data stored in your HubSpot account and processed through Nuage Call, your organization decides what is collected and why, and we process it on your organization’s behalf.</p>
    </>) },
    { id: 'collect', title: 'Information we collect', body: (<>
      <h3>Account and sign-in information</h3>
      <ul>
        <li>Your name, email address and HubSpot user ID when you sign in with HubSpot, Google or Microsoft.</li>
        <li>Your organization, role (for example admin or salesperson), team memberships and the phone numbers assigned to you.</li>
        <li>OAuth access and refresh tokens that let Nuage Call act in your HubSpot account. We never see or store your HubSpot password.</li>
      </ul>
      <h3>HubSpot data</h3>
      <p>Nuage Call only accesses the HubSpot data allowed by the permissions you approve at install:</p>
      <div className="ncp-tablewrap"><table className="ncp-table">
        <thead><tr><th>HubSpot data</th><th>What Nuage Call does with it</th></tr></thead>
        <tbody>
          <tr><td>Contacts (read)</td><td>Shows the caller’s name and company, searches contacts in the calling window, and matches calls and texts to the right contact.</td></tr>
          <tr><td>Contacts (write)</td><td>Logs calls, call outcomes, notes and text messages on the contact’s timeline.</td></tr>
          <tr><td>Owners</td><td>Matches HubSpot users to Nuage Call users so calls are logged to the right owner and access follows contact ownership.</td></tr>
          <tr><td>Lists and contact properties</td><td>Lets you choose contacts for texting and reads which phone properties a contact has.</td></tr>
        </tbody>
      </table></div>
      <h3>Communications data</h3>
      <ul>
        <li>Call details: phone numbers, date and time, duration, direction, status, the outcome and notes you enter.</li>
        <li>Call recordings and voicemails, where your organization turns recording or voicemail on, and voicemail transcriptions where enabled.</li>
        <li>Text messages (SMS/MMS) you send and receive through Nuage Call, including attached media.</li>
      </ul>
      <h3>Technical information</h3>
      <ul>
        <li>Basic logs (IP address, browser type, timestamps and error details) used to run, secure and troubleshoot the service.</li>
        <li>Browser push notification subscriptions, if you allow notifications for incoming calls and texts.</li>
        <li>Essential cookies and session storage that keep you signed in. We do not use advertising cookies in Nuage Call.</li>
      </ul>
    </>) },
    { id: 'use', title: 'How we use information', body: (<>
      <ul>
        <li>To place, receive, route and record calls and texts for your organization.</li>
        <li>To log calls, outcomes, notes and texts in your HubSpot account and show call history on the contact record.</li>
        <li>To authenticate users, apply roles and permissions, and keep accounts secure.</li>
        <li>To provide support, troubleshoot problems and improve reliability.</li>
        <li>To send service messages such as invitations, security notices and changes to the service.</li>
        <li>To meet legal obligations, enforce our terms and prevent abuse such as spam or fraud.</li>
      </ul>
      <p>We do not sell personal information. We do not use your HubSpot data, call recordings or messages for advertising, and we do not use them to train AI models.</p>
    </>) },
    { id: 'share', title: 'How information is shared', body: (<>
      <p>We share information only as needed to run Nuage Call, with these service providers:</p>
      <div className="ncp-tablewrap"><table className="ncp-table">
        <thead><tr><th>Provider</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td>HubSpot, Inc.</td><td>Your CRM. Nuage Call reads and writes the data described above at your direction.</td></tr>
          <tr><td>Twilio Inc.</td><td>Telephone and messaging network: carries calls and texts, and stores recordings and voicemails.</td></tr>
          <tr><td>Cloud hosting and database providers (Replit and its infrastructure partners)</td><td>Run the application and store Nuage Call data.</td></tr>
          <tr><td>Google and Microsoft</td><td>Only if you choose to sign in with those accounts.</td></tr>
          <tr><td>OpenAI</td><td>Only when an admin uses the optional AI helper to draft a phone menu (IVR) from a text description. Call audio, recordings, messages and HubSpot contact data are not sent.</td></tr>
          <tr><td>Email delivery provider</td><td>Sends invitations and service emails.</td></tr>
        </tbody>
      </table></div>
      <p>We may also disclose information when required by law, to protect the rights and safety of our users or the public, or as part of a merger, acquisition or sale of assets, in which case this policy continues to apply.</p>
    </>) },
    { id: 'retention', title: 'Retention and deletion', body: (<>
      <ul>
        <li>We keep Nuage Call data for as long as your organization uses the service, or as needed to provide it.</li>
        <li>When your organization uninstalls Nuage Call from HubSpot, we stop accessing HubSpot and revoke stored tokens. We delete your organization’s Nuage Call data within 30 days of a written request from an account admin, or within 90 days after the subscription ends, unless the law requires us to keep it longer.</li>
        <li>Calls, notes and texts already logged in HubSpot stay in your HubSpot account and are managed there.</li>
        <li>Recordings and voicemails stored with Twilio are deleted with your organization’s data, or sooner if your admin deletes them.</li>
      </ul>
    </>) },
    { id: 'security', title: 'Security', body: (<>
      <p>We use encryption in transit (HTTPS/TLS) for all connections, restrict access by role, store credentials and tokens as secrets, and limit staff access to what is needed for support. No method of transmission or storage is completely secure, but we work to protect your information and will notify affected customers of a security incident as required by law.</p>
    </>) },
    { id: 'rights', title: 'Your choices and rights', body: (<>
      <p>Depending on where you live, you may have the right to access, correct, delete or export your personal information, or to object to or restrict certain processing. California residents have these rights under the CCPA/CPRA, and we do not sell or share personal information for cross-context behavioral advertising.</p>
      <p>If your information is in Nuage Call because of your employer or one of our customers (for example, you are a contact who called or texted a business), please contact that organization first. We will help them respond.</p>
      <p>To make a request, email <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>. We will respond within 30 days.</p>
    </>) },
    { id: 'recording', title: 'Call recording and texting rules', body: (<>
      <p>Laws in some states and countries require consent from everyone on a call before it is recorded, and require consent before sending marketing texts. Your organization is responsible for using Nuage Call’s recording and texting features lawfully, including giving notice, getting consent and honoring opt-out requests such as STOP replies.</p>
    </>) },
    { id: 'children', title: 'Children', body: (<p>Nuage Call is a business tool and is not intended for children under 16. We do not knowingly collect information from children.</p>) },
    { id: 'changes', title: 'Changes to this policy', body: (<p>We may update this policy as Nuage Call changes. We will post the new version here with a new date, and notify account admins of material changes by email or in the app.</p>) },
    { id: 'contact', title: 'Contact us', body: (<div className="ncp-card">
      <p style={{ margin: 0 }}><strong>Nuage Concepts (NuageConcepts.com)</strong><br />Fontana, CA<br />
        Privacy: <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a><br />
        Support: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a><br />
        Phone: {PHONE}</p>
    </div>) },
  ];
  return <Layout path="/privacy" eyebrow={`Nuage Call · Last updated ${LAST_UPDATED}`} title="Privacy" accent="Policy"
    intro="How Nuage Call handles your HubSpot data, calls, recordings and text messages." sections={sections} />;
}

// ------------------------------------------------------------------ Terms ----
function TermsPage() {
  const sections: Section[] = [
    { id: 'agreement', title: 'Agreement', body: (<>
      <p>These Terms of Service (“Terms”) govern your organization’s use of Nuage Call, provided by Nuage Concepts (NuageConcepts.com) (“we”, “us”). By installing Nuage Call in HubSpot or using it, you agree to these Terms on behalf of your organization, and you confirm you are authorized to do so. If a separate signed agreement exists between us, that agreement takes priority.</p>
    </>) },
    { id: 'service', title: 'The service', body: (<>
      <p>Nuage Call lets your team place and receive phone calls and texts inside HubSpot and logs that activity to HubSpot. We may improve or change features over time. We will give reasonable notice before removing a major feature you rely on.</p>
    </>) },
    { id: 'accounts', title: 'Accounts and access', body: (<ul>
      <li>Your admins control who in your organization can use Nuage Call and which phone numbers they use.</li>
      <li>You are responsible for activity under your users’ accounts and for keeping sign-in methods secure.</li>
      <li>Tell us promptly at <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> if you suspect unauthorized access.</li>
    </ul>) },
    { id: 'use', title: 'Acceptable use and compliance', body: (<>
      <p>You agree not to use Nuage Call to:</p>
      <ul>
        <li>Send spam, unsolicited marketing or messages to people who have opted out, or make illegal robocalls.</li>
        <li>Record calls without the notice or consent required where the parties are located.</li>
        <li>Break any law, including the TCPA, CAN-SPAM, state telemarketing laws and carrier messaging rules (including A2P 10DLC registration).</li>
        <li>Harass anyone, impersonate others, or send unlawful, harmful or fraudulent content.</li>
        <li>Interfere with or attempt to gain unauthorized access to the service or other customers’ data.</li>
      </ul>
      <p>We may suspend numbers or accounts that put the service, carriers or other customers at risk, and will tell you why when we can.</p>
    </>) },
    { id: 'numbers', title: 'Phone numbers and carriers', body: (<p>Phone numbers and calling and messaging services are provided through our telecommunications partners, including Twilio. Delivery of calls and messages depends on carriers and networks outside our control. Emergency calls (such as 911) may not be supported or may not provide your location, so keep another way to reach emergency services.</p>) },
    { id: 'data', title: 'Your data', body: (<>
      <p>Your organization owns its data, including HubSpot data, call records, recordings and messages. You give us permission to process it only to provide and support Nuage Call, as described in the <a href="/privacy">Nuage Call Privacy Policy</a>. You are responsible for having the rights and consents needed for the data you bring into Nuage Call.</p>
    </>) },
    { id: 'fees', title: 'Fees', body: (<p>Paid plans are billed as described in your order or plan. Usage-based charges, such as calling minutes, phone numbers and messages, are billed according to your plan. Unless your plan says otherwise, fees are non-refundable, and we may change prices with at least 30 days’ notice before your next billing period.</p>) },
    { id: 'hubspot', title: 'HubSpot', body: (<p>Nuage Call works with HubSpot but is not made, endorsed or supported by HubSpot, Inc. Your use of HubSpot is governed by your agreement with HubSpot. If HubSpot changes or limits its platform, some Nuage Call features may change or stop working.</p>) },
    { id: 'warranty', title: 'Warranties and liability', body: (<>
      <p>We provide Nuage Call with reasonable care and skill. Otherwise, to the extent the law allows, the service is provided “as is”, without other warranties, express or implied.</p>
      <p>To the extent the law allows, neither party is liable for indirect, incidental, special or consequential damages, or for lost profits or data. Our total liability for any claim relating to Nuage Call is limited to the fees you paid us in the 12 months before the claim.</p>
    </>) },
    { id: 'termination', title: 'Ending the service', body: (<p>You can stop using Nuage Call at any time by uninstalling it from HubSpot and cancelling your plan. We may end or suspend the service for a material breach of these Terms that is not fixed within 15 days of notice, or immediately for unlawful use. After termination we handle your data as described in the Privacy Policy.</p>) },
    { id: 'general', title: 'General', body: (<p>These Terms are governed by the laws of the State of California, and disputes will be resolved in the state or federal courts located in San Bernardino County, California. We may update these Terms and will notify account admins of material changes at least 30 days in advance. Continuing to use Nuage Call after that means you accept the updated Terms.</p>) },
    { id: 'contact', title: 'Contact', body: (<p>Nuage Concepts (NuageConcepts.com), Fontana, CA · <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> · {PHONE}</p>) },
  ];
  return <Layout path="/terms" eyebrow={`Nuage Call · Last updated ${LAST_UPDATED}`} title="Terms of" accent="Service"
    intro="The terms for using Nuage Call with HubSpot." sections={sections} />;
}

// ---------------------------------------------------------------- Pricing ----
/** Starts "Sign in with HubSpot", which installs the app for new accounts. */
const INSTALL_URL = '/api/auth/hubspot';

function PricingPage() {
  const sections: Section[] = [
    { id: 'plans', title: 'Plans', body: (<>
      <div className="ncp-plans">
        <div className="ncp-plan">
          <h3>Starter</h3>
          <div className="ncp-price">$29<small> /user/month</small></div>
          <p className="ncp-annual">$24/user/month billed annually</p>
          <p className="ncp-incl"><strong>Each user adds 1,000 US &amp; Canada minutes and 250 texts to your team’s monthly total.</strong> Anyone on the team can use them.<br /><em>Example: 5 users = 5,000 minutes and 1,250 texts a month, shared by the whole team.</em></p>
          <ul>
            <li>Call and text from HubSpot</li>
            <li>Calls, outcomes, notes and texts logged to HubSpot</li>
            <li>Caller name on incoming calls</li>
            <li>Call recording and voicemail</li>
            <li>Nuage Call card on every contact</li>
            <li>1 local phone number per user</li>
          </ul>
          <a className="ncp-btn" href={INSTALL_URL}>Install for HubSpot</a>
        </div>
        <div className="ncp-plan ncp-featured">
          <span className="ncp-tag">Most popular</span>
          <h3>Pro</h3>
          <div className="ncp-price">$49<small> /user/month</small></div>
          <p className="ncp-annual">$39/user/month billed annually</p>
          <p className="ncp-incl"><strong>Each user adds 2,500 US &amp; Canada minutes and 1,000 texts to your team’s monthly total.</strong> Anyone on the team can use them.<br /><em>Example: 5 users = 12,500 minutes and 5,000 texts a month, shared by the whole team.</em></p>
          <ul>
            <li>Everything in Starter</li>
            <li>Phone menu (IVR) and call routing</li>
            <li>Shared team numbers and ring groups</li>
            <li>Bulk texting to HubSpot lists</li>
            <li>Voicemail transcription</li>
            <li>Priority support</li>
          </ul>
          <a className="ncp-btn ncp-btn-dark" href={INSTALL_URL}>Install for HubSpot</a>
        </div>
      </div>
      <p><strong>Every plan:</strong> no seat minimum, no contract, cancel any time, and the HubSpot integration included.</p>
    </>) },
    { id: 'setup', title: 'Free guided setup', body: (<>
      <p>Every new customer gets a free 45-minute guided setup with Nuage Concepts. We connect your numbers, set up routing and voicemail, and review how your team uses HubSpot for calls, so you start with the right setup.</p>
      <a className="ncp-btn ncp-btn-dark" href="https://calendar.app.google/y1tVWoLEmFHAAnSz6" target="_blank" rel="noopener noreferrer">Book your guided setup</a>
    </>) },
    { id: 'usage', title: 'Usage beyond your plan', body: (<>
      <div className="ncp-tablewrap"><table className="ncp-table">
        <thead><tr><th>Item</th><th>Price</th></tr></thead>
        <tbody>
          <tr><td>US &amp; Canada minutes beyond your plan (incoming or outgoing)</td><td>2¢ per minute</td></tr>
          <tr><td>Text messages beyond your plan (per 160-character segment)</td><td>2¢ each</td></tr>
          <tr><td>Picture messages (MMS)</td><td>5¢ each</td></tr>
          <tr><td>Extra phone numbers</td><td>$3 per month</td></tr>
          <tr><td>International calling</td><td>Available on request, at published rates</td></tr>
        </tbody>
      </table></div>
      <h3>Usage balance</h3>
      <p>At signup you add a <strong>$50 usage balance</strong>. It’s only used for usage beyond your plan, it never expires, and it tops up automatically by $50 when it drops below $10. You can change both amounts at any time. Your plan itself is billed at the start of each month.</p>
      <h3>Business texting registration</h3>
      <p>US carriers require every business that texts to register its brand and use case. We file it for you and pass the carrier fees through at cost: about <strong>$65 one-time</strong> and up to <strong>$10 per month</strong>, depending on how you text.</p>
    </>) },
    { id: 'faq', title: 'Questions', body: (<>
      <h3>Do incoming calls count toward my minutes?</h3>
      <p>Yes. Incoming and outgoing calls to US and Canada numbers both count. Calls are billed per minute, rounded up per call.</p>
      <h3>Are minutes per user or shared?</h3>
      <p>Shared. Each user adds their minutes and texts to one team total for the month, and anyone on the team can use it. For example, 5 Starter users get 5,000 minutes together: if one rep uses 2,500 and the other four use 500 each, that’s 4,500 minutes, so nothing extra is charged. Only usage beyond the team total is billed, at 2¢ per minute or text.</p>
      <h3>What happens if my usage balance runs out?</h3>
      <p>We try your saved card first. If that fails, outgoing calls and texts beyond your plan pause until you add funds. Incoming calls keep ringing so you don’t miss customers.</p>
      <h3>How long are recordings kept?</h3>
      <p>90 days, and you can download them before then. Ask us if you need longer retention.</p>
      <h3>Can I keep my existing phone numbers?</h3>
      <p>Yes. We move them to Nuage Call for you during guided setup.</p>
      <h3>Can I change plans or cancel?</h3>
      <p>Yes, any time. Monthly plans stop at the end of the billing month. Annual plans can move to monthly at renewal.</p>
    </>) },
    { id: 'consulting', title: 'Need more than a phone system?', body: (<div className="ncp-consult">
      <h3>Built by a HubSpot <em>operations</em> team.</h3>
      <p>Nuage Call is built and supported by Nuage Concepts. Beyond calling, we design and build HubSpot workflows, lead routing, reporting, integrations and contact-center processes, with one accountable owner from first decision to working build.</p>
      <a className="ncp-btn" href={`${MAIN_SITE}/contact`}>Talk to Nuage Concepts ↗</a>
    </div>) },
  ];
  return <Layout path="/pricing" eyebrow="Nuage Call · Pricing" title="Simple pricing," accent="minutes included."
    intro={<>
      <p>Calling and texting for HubSpot teams of any size. Start with one user, pay month to month, and get US &amp; Canada minutes in every plan.</p>
      <ul className="ncp-pill"><li>No seat minimum</li><li>No contract</li><li>HubSpot on every plan</li><li>Free guided setup</li></ul>
    </>}
    sections={sections} />;
}

// ------------------------------------------------------------------- Docs ----
function DocsPage() {
  const sections: Section[] = [
    { id: 'before', title: 'Before you start', body: (<ul>
      <li>A HubSpot account and HubSpot user permission to install apps (a Super Admin, or a user with App Marketplace access).</li>
      <li>Chrome, Edge or another current browser, with a headset or microphone and speakers.</li>
      <li>A Nuage Call phone number for each person who will call or text. Nuage Concepts sets these up with you.</li>
    </ul>) },
    { id: 'install', title: '1. Install Nuage Call', body: (<ol>
      <li>Click <strong>Install</strong> on the Nuage Call listing in the HubSpot App Marketplace.</li>
      <li>Choose your HubSpot account and approve the permissions Nuage Call asks for.</li>
      <li>You’ll land in Nuage Call. The first person from your HubSpot account to install becomes the Nuage Call admin for your organization.</li>
    </ol>) },
    { id: 'team', title: '2. Add your team and numbers', body: (<><ol>
      <li>Admins open <a href="/">Nuage Call</a> and go to <strong>Users</strong> to approve teammates. Teammates join by signing in with HubSpot.</li>
      <li>Go to <strong>Numbers</strong> to assign a phone number to each user, or share a team number.</li>
      <li>Optional: set up call routing, voicemail and a phone menu under <strong>Routing</strong>, <strong>Voicemail settings</strong> and <strong>IVR builder</strong>.</li>
    </ol>
      <figure className="ncp-shot">
        <img src="/docs/app-users.jpg" alt="The Nuage Call Users page listing a team member with their role, phone number and HubSpot account" loading="lazy" />
        <figcaption>Users: each person’s role, phone number and connected HubSpot account.</figcaption>
      </figure>
      <figure className="ncp-shot">
        <img src="/docs/app-numbers.jpg" alt="The Nuage Call Numbers page showing a phone number assigned to a user" loading="lazy" />
        <figcaption>Numbers: who each phone number belongs to.</figcaption>
      </figure>
    </>) },
    { id: 'calling', title: '3. Turn on Nuage Call as your HubSpot calling provider', body: (<>
      <ol>
        <li>In HubSpot, click the <strong>phone icon</strong> in the top bar, or <strong>Call</strong> on any contact record.</li>
        <li>In the calling window, choose <strong>Nuage Call</strong> from the provider menu at the top.</li>
        <li>Click <strong>Sign in with HubSpot</strong> and finish in the pop-up. Allow pop-ups for HubSpot if your browser asks.</li>
        <li>Allow microphone access when prompted. The status shows <strong>Ready</strong> in green when you can call.</li>
      </ol>
      <figure className="ncp-shot" style={{ maxWidth: 360 }}>
        <img src="/docs/calling-window.jpg" alt="The Nuage Call phone in HubSpot showing Ready, the caller ID, and Phone, Contacts, Recent and Texts tabs" loading="lazy" />
        <figcaption>Nuage Call is ready to call when the status shows Ready.</figcaption>
      </figure>
      <div className="ncp-note"><strong>Keep the Calling Integration window open.</strong> HubSpot runs Nuage Call in a separate “Calling Integration” browser window. That window holds your calls, so you can move around HubSpot during a call. If it is closed, you can’t make or receive calls until you open it again from the phone icon.</div>
    </>) },
    { id: 'make', title: 'Making calls', body: (<><ul>
      <li><strong>From a contact:</strong> click <strong>Call</strong> on the record, or the phone number. Nuage Call dials straight away.</li>
      <li><strong>The contact you’re viewing:</strong> the Phone tab shows the open contact at the top with a <strong>Call</strong> button.</li>
      <li><strong>Search:</strong> open the <strong>Contacts</strong> tab, search by name, email, company or number, and click <strong>Call</strong>. HubSpot opens that contact’s record while the call connects.</li>
      <li><strong>Keypad:</strong> type any number on the <strong>Phone</strong> tab and click <strong>Call</strong>.</li>
    </ul>
      <figure className="ncp-shot">
        <img src="/docs/hubspot-call-menu.jpg" alt="A HubSpot contact record with the Call menu open, listing the contact's phone numbers" loading="lazy" />
        <figcaption>Click Call on a contact and choose a number. Nuage Call places the call.</figcaption>
      </figure>
    </>) },
    { id: 'receive', title: 'Receiving calls', body: (<p>Incoming calls ring in the Calling Integration window and show the caller’s name when they match a HubSpot contact. Answer or decline from the window. Missed calls go to voicemail if your admin has set it up, and appear under <strong>Recent</strong>.</p>) },
    { id: 'outcome', title: 'Logging call outcomes', body: (<p>When a call ends, choose an outcome (Connected, Left voicemail, Left live message, No answer, Busy or Wrong number), add notes if you like, and click <strong>Save</strong>. The outcome and notes are saved on the call in HubSpot. Click <strong>Skip</strong> to log the call without them.</p>) },
    { id: 'text', title: 'Texting', body: (<p>Use the <strong>Texts</strong> tab, or <strong>Send text</strong> on the Nuage Call card on a contact record. Replies show up in the same conversation, and texts are logged on the contact’s timeline.</p>) },
    { id: 'card', title: 'The Nuage Call card', body: (<><p>On each contact record, the Nuage Call card in the right sidebar shows recent calls, texts and voicemails with that contact, with buttons to send a text and to open Nuage Call. If you don’t see the card, open a contact record, click <strong>Customize</strong> in the right sidebar and add the Nuage Call card.</p>
      <figure className="ncp-shot" style={{ maxWidth: 320 }}>
        <img src="/docs/hubspot-contact-card.jpg" alt="The Nuage Call card on a HubSpot contact, listing recent texts, calls and voicemails" loading="lazy" />
        <figcaption>The Nuage Call card on a contact record.</figcaption>
      </figure>
    </>) },
    { id: 'trouble', title: 'Troubleshooting', body: (<ul>
      <li><strong>Sign-in window closes or nothing happens:</strong> allow pop-ups for app.hubspot.com, then click Sign in again.</li>
      <li><strong>“Calling window is closed”:</strong> open it again from the phone icon in HubSpot’s top bar.</li>
      <li><strong>No audio or the other person can’t hear you:</strong> check the browser’s microphone permission and your selected headset.</li>
      <li><strong>Status stays on Connecting:</strong> make sure a number is assigned to you in Nuage Call, then close and reopen the calling window.</li>
      <li>Still stuck? See <a href="/support">Support</a>.</li>
    </ul>) },
    { id: 'uninstall', title: 'Uninstalling', body: (<p>In HubSpot, go to <strong>Settings → Integrations → Connected apps</strong>, find Nuage Call and choose <strong>Uninstall</strong>. Calls and texts already logged stay in HubSpot. To have your Nuage Call data deleted, email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. See the <a href="/privacy">Privacy Policy</a> for details.</p>) },
  ];
  return <Layout path="/docs" eyebrow="Nuage Call · Setup guide" title="Set up Nuage Call" accent="in HubSpot."
    intro="Install the app, connect your team and numbers, and start calling and texting from HubSpot." sections={sections} consultFooter />;
}

// ---------------------------------------------------------------- Support ----
function SupportPage() {
  const sections: Section[] = [
    { id: 'contact', title: 'Contact support', body: (<>
      <div className="ncp-card">
        <p style={{ marginTop: 0 }}><strong>Email:</strong> <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a><br />
          <strong>Phone:</strong> {PHONE}<br />
          <strong>Hours:</strong> Monday to Friday, 9am to 5pm Pacific Time<br />
          <strong>Language:</strong> English</p>
        <p style={{ marginBottom: 0 }}>We reply within one business day. If calls or texts are down for your whole organization, put <strong>URGENT</strong> in the subject line and we prioritize it.</p>
      </div>
    </>) },
    { id: 'include', title: 'What to include', body: (<ul>
      <li>Your name, company and the email you sign in with.</li>
      <li>What happened and when, including the time zone.</li>
      <li>The phone numbers involved, if it’s about a specific call or text.</li>
      <li>A screenshot of the calling window or any error message.</li>
    </ul>) },
    { id: 'quick', title: 'Quick fixes', body: (<ul>
      <li><strong>Sign-in window closes:</strong> allow pop-ups for app.hubspot.com and try again.</li>
      <li><strong>“Calling window is closed”:</strong> reopen it from the phone icon in HubSpot’s top bar, and keep it open.</li>
      <li><strong>Calling window shows an old version:</strong> close all HubSpot tabs and the calling window, then reopen HubSpot.</li>
      <li><strong>No audio:</strong> check microphone permission in the browser and your headset selection.</li>
    </ul>) },
    { id: 'more', title: 'More help', body: (<p>Step-by-step setup is in the <a href="/docs">Setup guide</a>. For billing, numbers or a new project, <a href={`${MAIN_SITE}/contact`}>contact Nuage Concepts</a>.</p>) },
  ];
  return <Layout path="/support" eyebrow="Nuage Call · Support" title="We’re here" accent="to help."
    intro="Reach the Nuage Concepts team for help with Nuage Call." sections={sections} consultFooter />;
}

export default function PublicSite({ pathname }: { pathname: string }) {
  const p = pathname.replace(/\/+$/, '');
  if (p === '/pricing') return <PricingPage />;
  if (p === '/privacy') return <PrivacyPage />;
  if (p === '/terms') return <TermsPage />;
  if (p === '/support') return <SupportPage />;
  return <DocsPage />;
}
