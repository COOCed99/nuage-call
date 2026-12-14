import { Router, Request, Response } from 'express';
import { authService } from './auth-service';
import { emailService } from './email-service';
import { z } from 'zod';
import type { NextFunction } from 'express';
import { passwordLoginEnabled } from './hubspot-oauth-routes';

// Password accounts are being retired in favour of OAuth (HubSpot / Google /
// Microsoft). Existing password users sign in with an OAuth provider using the
// same email and are linked automatically. Set AUTH_PASSWORD_LOGIN_ENABLED=true
// to keep password login during the transition.
function requirePasswordLogin(_req: Request, res: Response, next: NextFunction) {
  if (!passwordLoginEnabled()) {
    return res.status(410).json({ error: 'Password sign-in is disabled. Please sign in with HubSpot, Google or Microsoft.' });
  }
  next();
}

export const authRouter = Router();

// Validation schemas
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

const verifyEmailSchema = z.object({
  token: z.string(),
});

const requestResetSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  token: z.string(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

// POST /api/auth/register - Register new user
authRouter.post('/register', requirePasswordLogin, async (req: Request, res: Response) => {
  try {
    const data = registerSchema.parse(req.body);
    
    const user = await authService.registerUser(data);
    
    // Generate verification token and send email
    const verificationToken = await authService.generateVerificationToken(user.id);
    
    // Send verification email
    const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
    try {
      await emailService.sendVerificationEmail(user.email, verificationToken, baseUrl);
    } catch (error) {
      console.error('Failed to send verification email:', error);
      // Don't fail registration if email fails
    }
    
    // Login user via Passport session (must complete before sending response)
    req.login(user, (err) => {
      if (err) {
        console.error('Session login error:', err);
        return res.status(500).json({ error: 'Session error during registration' });
      }
      
      res.json({
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          emailVerified: user.emailVerified,
        },
        message: 'Registration successful. Please check your email to verify your account.',
      });
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Registration failed' });
  }
});

// POST /api/auth/login - Login with email/password
authRouter.post('/login', requirePasswordLogin, async (req: Request, res: Response) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    
    const result = await authService.loginUser(email, password);
    
    // Login user via Passport session (standardized with OAuth)
    req.login(result.user, (err) => {
      if (err) {
        console.error('Session login error:', err);
        return res.status(500).json({ error: 'Session error' });
      }
    
      res.json({
      user: {
        id: result.user.id,
        email: result.user.email,
        firstName: result.user.firstName,
        lastName: result.user.lastName,
        emailVerified: result.user.emailVerified,
      },
      memberships: result.memberships.map(m => ({
        id: m.id,
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        role: m.role,
        status: m.status,
      })),
        hasActiveOrg: result.hasActiveOrg,
      });
    });
  } catch (error: any) {
    res.status(401).json({ error: error.message || 'Invalid credentials' });
  }
});

// POST /api/auth/logout - Logout current user
authRouter.post('/logout', async (req: Request, res: Response) => {
  req.logout((err) => {
    if (err) {
      console.error('Logout error:', err);
      return res.status(500).json({ error: 'Logout failed' });
    }
    req.session.destroy((destroyErr) => {
      if (destroyErr) {
        console.error('Session destroy error:', destroyErr);
      }
      res.json({ message: 'Logged out successfully' });
    });
  });
});

// GET /api/auth/user - Get current user
authRouter.get('/user', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const userId = (req.user as any).id;
  
  try {
    const user = await authService.getUserById(userId);
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Get user's memberships
    const memberships = await authService.getUserMemberships(userId);
    
    res.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        profileImageUrl: user.profileImageUrl,
        emailVerified: user.emailVerified,
      },
      memberships: memberships.map((m: any) => ({
        id: m.id,
        organizationId: m.organizationId,
        organizationName: m.organization?.name,
        role: m.role,
        status: m.status,
      })),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch user' });
  }
});

// POST /api/auth/verify-email - Verify email with token
authRouter.post('/verify-email', async (req: Request, res: Response) => {
  try {
    const { token } = verifyEmailSchema.parse(req.body);
    
    const success = await authService.verifyEmail(token);
    
    if (!success) {
      return res.status(400).json({ error: 'Invalid or expired verification token' });
    }
    
    res.json({ message: 'Email verified successfully' });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Email verification failed' });
  }
});

// POST /api/auth/request-reset - Request password reset
authRouter.post('/request-reset', requirePasswordLogin, async (req: Request, res: Response) => {
  try {
    const { email } = requestResetSchema.parse(req.body);
    
    const token = await authService.generateResetToken(email);
    
    // Send password reset email if token was generated
    if (token) {
      const baseUrl = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
      try {
        await emailService.sendPasswordResetEmail(email, token, baseUrl);
      } catch (error) {
        console.error('Failed to send password reset email:', error);
        // Don't fail the request if email fails
      }
    }
    
    // Always return success (don't reveal if email exists)
    res.json({
      message: 'If an account exists with that email, you will receive a password reset link.',
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to process request' });
  }
});

// POST /api/auth/reset-password - Reset password with token
authRouter.post('/reset-password', requirePasswordLogin, async (req: Request, res: Response) => {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body);
    
    const success = await authService.resetPassword(token, password);
    
    if (!success) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }
    
    res.json({ message: 'Password reset successfully' });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Password reset failed' });
  }
});
