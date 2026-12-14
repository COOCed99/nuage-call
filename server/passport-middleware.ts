import type { Request, Response, NextFunction } from 'express';

// Passport authentication middleware
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
  next();
}

// Helper to get user ID from Passport session
export function getUserId(req: Request): string {
  if (!req.isAuthenticated()) {
    throw new Error('User not authenticated');
  }
  const user = req.user as any;
  return user.id;
}

// Helper to get user from Passport session
export function getUser(req: Request): any {
  if (!req.isAuthenticated()) {
    throw new Error('User not authenticated');
  }
  return req.user;
}
