import {
  getQueryParam,
  getSupabaseConfig,
  mapTrip,
  readJsonBody,
  requireFirebaseUser,
  sendSupabaseNotConfigured,
  supabaseRequest,
  validateTripPayload,
  type SupabaseCheckpointRow,
  type SupabaseTripRow,
  type VercelReq,
  type VercelRes,
} from './_lib/supabaseFieldApi.js';

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  try {
    const user = await requireFirebaseUser(req, res);
    if (!user) return;

    const cfg = getSupabaseConfig();
    if (!cfg) {
      sendSupabaseNotConfigured(res);
      return;
    }
    if (req.method === 'GET') {
      const scope = getQueryParam(req, 'scope') === 'mine' ? 'mine' : 'all';
      const mineFilter =
        scope === 'mine' ? `&users.uid=eq.${encodeURIComponent(user.uid)}` : '';
      const trips = await supabaseRequest<SupabaseTripRow[]>(
        cfg,
        `field_trips?select=id,user_id,tester_name,origin_name,destination_name,trip_date,total_fare_ngn,notes,status,created_at,users!inner(uid)${mineFilter}&order=created_at.desc,id.desc&limit=120`
      );

      if (!Array.isArray(trips) || trips.length === 0) {
        res.status(200).json({ trips: [] });
        return;
      }

      const ids = trips.map((t) => t.id).join(',');
      const checkpoints = await supabaseRequest<SupabaseCheckpointRow[]>(
        cfg,
        `field_checkpoints?trip_id=in.(${ids})&order=trip_id.asc,stop_order.asc`
      );

      const byTrip = new Map<number, SupabaseCheckpointRow[]>();
      for (const cp of checkpoints || []) {
        const list = byTrip.get(cp.trip_id) ?? [];
        list.push(cp);
        byTrip.set(cp.trip_id, list);
      }

      res.status(200).json({
        trips: trips.map((t) => mapTrip(t, byTrip.get(t.id) ?? [])),
      });
      return;
    }

    if (req.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const msg = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
          ? 'Your submission is too large. Please shorten your notes or split the trip.'
          : 'Invalid request payload.';
        res.status(err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400).json({
          error: msg,
        });
        return;
      }

      const validated = validateTripPayload(
        body,
        typeof user.name === 'string' ? user.name : undefined
      );
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const input = validated.data;
      const upsertedUsers = await supabaseRequest<{ id: number }[]>(
        cfg,
        'users?on_conflict=uid',
        {
          method: 'POST',
          headers: {
            Prefer: 'resolution=merge-duplicates,return=representation',
          },
          body: JSON.stringify({
            uid: user.uid,
            email: user.email || '',
            display_name: typeof user.name === 'string' ? user.name : null,
          }),
        }
      );

      const dbUser = upsertedUsers?.[0];
      if (!dbUser?.id) {
        res.status(500).json({ error: 'Could not save user account. Please try again.' });
        return;
      }

      const totalFareNgn = input.checkpoints.reduce((sum, cp) => sum + cp.farePaidNgn, 0);
      const insertedTrips = await supabaseRequest<SupabaseTripRow[]>(
        cfg,
        'field_trips',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            user_id: dbUser.id,
            tester_name: input.testerName,
            origin_name: input.originName,
            destination_name: input.destinationName,
            trip_date: input.tripDate,
            total_fare_ngn: totalFareNgn,
            notes: input.notes,
            status: 'submitted',
          }),
        }
      );

      const tripRow = insertedTrips?.[0];
      if (!tripRow?.id) {
        res.status(500).json({ error: 'Could not save your journey submission. Please try again.' });
        return;
      }

      let insertedCheckpoints: SupabaseCheckpointRow[] = [];
      try {
        insertedCheckpoints = await supabaseRequest<SupabaseCheckpointRow[]>(
          cfg,
          'field_checkpoints',
          {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(
              input.checkpoints.map((cp, idx) => ({
                trip_id: tripRow.id,
                stop_order: idx + 1,
                boarded_at: cp.boardedAt,
                dropped_at: cp.droppedAt,
                boarding_description: cp.boardingDescription,
                vehicle_type: cp.vehicleType,
                conductor_call: cp.conductorCall,
                boarded_time: cp.boardedTime,
                fare_paid_ngn: cp.farePaidNgn,
                notes: cp.notes,
                lat: cp.lat,
                lng: cp.lng,
              }))
            ),
          }
        );
      } catch (cpError) {
        // Roll back orphan trip row if inserting checkpoints fails
        await supabaseRequest(cfg, `field_trips?id=eq.${tripRow.id}`, {
          method: 'DELETE',
        }).catch(() => undefined);
        throw cpError;
      }

      res.status(201).json({
        trip: mapTrip(tripRow, insertedCheckpoints || [], user.uid),
      });
      return;
    }

    res.status(405).json({ error: 'Method not allowed.' });
  } catch (error) {
    console.error('Vercel /api/field-trips failed:', error);
    res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : 'Could not save your journey submission. Please try again.',
    });
  }
}
