import {
  ALLOWED_STATUSES,
  getQueryParam,
  getSupabaseConfig,
  isAdminUser,
  readJsonBody,
  requireFirebaseUser,
  sendSupabaseNotConfigured,
  supabaseRequest,
  type SupabaseTripRow,
  type VercelReq,
  type VercelRes,
} from '../../_lib/supabaseFieldApi.js';

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method !== 'PATCH') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  try {
    const user = await requireFirebaseUser(req, res);
    if (!user) return;
    if (!isAdminUser(user)) {
      res.status(403).json({ error: 'Admin access required to review or approve submissions.' });
      return;
    }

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
    const body = await readJsonBody(req);
    const status = String(body.status || '');
    if (!ALLOWED_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }

    const updated = await supabaseRequest<SupabaseTripRow[]>(
      cfg,
      `field_trips?id=eq.${tripId}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status }),
      }
    );

    if (!Array.isArray(updated) || updated.length === 0) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }

    res.status(200).json({
      trip: {
        id: updated[0].id,
        status: updated[0].status,
      },
    });
  } catch (error) {
    console.error('Vercel PATCH /api/field-trips/[id]/status failed:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Could not update status.',
    });
  }
}
