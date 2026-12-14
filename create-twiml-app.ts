import twilio from 'twilio';

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;

if (!accountSid || !authToken) {
  console.error('Twilio credentials not configured');
  process.exit(1);
}

const client = twilio(accountSid, authToken);
// Set BASE_URL to create a TwiML app for another deployment (e.g. the HubSpot sandbox).
const productionBaseUrl = process.env.BASE_URL || 'http://localhost:5000';

async function createTwimlApp() {
  console.log('=== CREATING NEW TWIML APP ===\n');
  
  try {
    const app = await client.applications.create({
      friendlyName: 'Nuage Call Voice SDK',
      voiceUrl: `${productionBaseUrl}/voice/outbound-twiml`,
      voiceMethod: 'POST',
    });
    
    console.log('✓ TwiML App created successfully!');
    console.log('');
    console.log('NEW TWIML_APP_SID:', app.sid);
    console.log('');
    console.log('⚠️  IMPORTANT: Update the TWIML_APP_SID secret in Replit to this new value!');
    console.log('');
    console.log('TwiML App Details:');
    console.log('  Name:', app.friendlyName);
    console.log('  SID:', app.sid);
    console.log('  Voice URL:', app.voiceUrl);
  } catch (err) {
    console.error('Failed to create TwiML App:', err);
  }
}

createTwimlApp().catch(console.error);
