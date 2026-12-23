import {
  extractAuthorUid,
  getQueryParam,
  getSupabaseConfig,
  isAdminUser,
  requireFirebaseUser,
  sendSupabaseNotConfigured,
  supabaseRequest,
  type SupabaseTripRow,
  type VercelReq,
  type VercelRes,
} from '../_lib/supabaseFieldApi.js';

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method !== 'DELETE') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  try {
    const user = await requireFirebaseUser(req, res);
    if (!user) return;

    const cfg = getSupabaseConfig();
    if (!cfg) {
      sendSupabaseNotConfigured(res);
      return;
    }

    const tripId = Number(getQueryParam(req, 'id'));
    if (!Number.isInteger(tripId) || tripId <= 0) {
      res.status(400).json({ error: 'Invalid trip ID.' });
      return;
    }
    const existing = await supabaseRequest<SupabaseTripRow[]>(
      cfg,
      `field_trips?id=eq.${tripId}&select=id,users!inner(uid)&limit=1`
    );

    if (!Array.isArray(existing) || existing.length === 0) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }

    if (extractAuthorUid(existing[0]) !== user.uid && !isAdminUser(user)) {
      res.status(403).json({ error: 'You can only delete your own submissions.' });
      return;
    }

    await supabaseRequest(cfg, `field_trips?id=eq.${tripId}`, {
      method: 'DELETE',
    });
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Vercel DELETE /api/field-trips/[id] failed:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Could not delete submission.',
    });
  }
}
