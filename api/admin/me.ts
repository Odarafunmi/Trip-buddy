import {
  isAdminUser,
  requireFirebaseUser,
  type VercelReq,
  type VercelRes,
} from '../_lib/supabaseFieldApi.js';

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  try {
    const user = await requireFirebaseUser(req, res);
    if (!user) return;
    res.status(200).json({
      isAdmin: isAdminUser(user),
      email: user.email || '',
    });
  } catch (error) {
    console.error('Vercel GET /api/admin/me failed:', error);
    res.status(500).json({ error: 'Could not verify admin access.' });
  }
}
