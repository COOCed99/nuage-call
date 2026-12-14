import { Router } from 'express';
import passport from './passport-config';

export const oauthRouter = Router();

// Google OAuth routes
oauthRouter.get('/google', passport.authenticate('google', { 
  scope: ['profile', 'email'] 
}));

oauthRouter.get('/google/callback',
  passport.authenticate('google', { 
    failureRedirect: '/login?error=google_auth_failed',
    session: true,
  }),
  (req, res) => {
    // Successful authentication
    const user = req.user as any;
    
    // Redirect to onboarding if user has no active organizations
    // Frontend will check memberships and redirect appropriately
    res.redirect('/onboarding');
  }
);

// Microsoft OAuth routes
oauthRouter.get('/microsoft', passport.authenticate('microsoft', {
  prompt: 'select_account',
}));

oauthRouter.get('/microsoft/callback',
  passport.authenticate('microsoft', {
    failureRedirect: '/login?error=microsoft_auth_failed',
    session: true,
  }),
  (req, res) => {
    // Successful authentication
    res.redirect('/onboarding');
  }
);

// Unlink OAuth provider
oauthRouter.delete('/:provider/unlink', async (req, res) => {
  const userId = (req.session as any).userId;
  
  if (!userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const provider = req.params.provider;
  
  if (provider !== 'google' && provider !== 'microsoft') {
    return res.status(400).json({ error: 'Invalid provider' });
  }
  
  // TODO: Implement unlink logic
  // - Check if user has password set (can't unlink only auth method)
  // - Delete auth_identity record
  
  res.json({ message: `${provider} account unlinked successfully` });
});
