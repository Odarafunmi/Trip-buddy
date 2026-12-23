import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in with Google to continue.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Please sign in with Google to continue.' });
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
    return;
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
};

const DEFAULT_ADMIN_EMAILS = ['odarafunmipeculiar@gmail.com'];

export function isAdminUser(user?: DecodedIdToken): boolean {
  if (!user || !user.email || !user.email_verified) return false;
  const rawList = process.env['ADMIN_EMAILS'];
  const allowlist = (rawList && rawList.trim() ? rawList.split(',') : DEFAULT_ADMIN_EMAILS)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(user.email.trim().toLowerCase());
}

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!isAdminUser(req.user)) {
    res.status(403).json({ error: 'Admin access required to perform this action.' });
    return;
  }
  next();
};
