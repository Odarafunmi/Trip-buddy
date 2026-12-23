import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import { fieldCheckpoints, fieldTrips, users } from './schema.ts';

export interface CheckpointInput {
  boardedAt: string;
  droppedAt: string;
  boardingDescription: string;
  vehicleType: string;
  conductorCall?: string;
  boardedTime: string;
  farePaidNgn: number;
  notes?: string;
  lat?: number | null;
  lng?: number | null;
}

export interface CreateFieldTripInput {
  testerName: string;
  originName: string;
  destinationName: string;
  tripDate: string;
  notes?: string;
  checkpoints: CheckpointInput[];
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, displayName: displayName || null })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName: displayName || null },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Could not save user account. Please try again.', { cause: error });
  }
}

export async function createFieldTrip(uid: string, email: string, displayName: string | null, input: CreateFieldTripInput) {
  try {
    const user = await getOrCreateUser(uid, email, displayName);
    const totalFareNgn = input.checkpoints.reduce(
      (sum, c) => sum + (Number.isFinite(c.farePaidNgn) ? Math.max(0, Math.round(c.farePaidNgn)) : 0),
      0
    );

    const created = await db.transaction(async (tx) => {
      const [trip] = await tx
        .insert(fieldTrips)
        .values({
          userId: user.id,
          testerName: input.testerName,
          originName: input.originName,
          destinationName: input.destinationName,
          tripDate: input.tripDate,
          totalFareNgn,
          notes: input.notes || '',
          status: 'submitted',
        })
        .returning();

      const checkpointRows = await tx
        .insert(fieldCheckpoints)
        .values(
          input.checkpoints.map((c, idx) => ({
            tripId: trip.id,
            stopOrder: idx + 1,
            boardedAt: c.boardedAt,
            droppedAt: c.droppedAt,
            boardingDescription: c.boardingDescription,
            vehicleType: c.vehicleType,
            conductorCall: c.conductorCall || '',
            boardedTime: c.boardedTime,
            farePaidNgn: Math.max(0, Math.round(c.farePaidNgn)),
            notes: c.notes || '',
            lat: typeof c.lat === 'number' && Number.isFinite(c.lat) ? c.lat : null,
            lng: typeof c.lng === 'number' && Number.isFinite(c.lng) ? c.lng : null,
          }))
        )
        .returning();

      return {
        ...trip,
        authorUid: uid,
        checkpoints: checkpointRows,
      };
    });

    return created;
  } catch (error) {
    console.error('Database createFieldTrip failed:', error);
    throw new Error('Could not save your journey submission. Please try again.', { cause: error });
  }
}

export async function listFieldTrips(scope: { uid?: string; all?: boolean; limit?: number }) {
  try {
    const rowLimit = Math.min(Math.max(scope.limit ?? 100, 1), 200);
    const trips = scope.all
      ? await db
          .select({
            id: fieldTrips.id,
            userId: fieldTrips.userId,
            testerName: fieldTrips.testerName,
            originName: fieldTrips.originName,
            destinationName: fieldTrips.destinationName,
            tripDate: fieldTrips.tripDate,
            totalFareNgn: fieldTrips.totalFareNgn,
            notes: fieldTrips.notes,
            status: fieldTrips.status,
            createdAt: fieldTrips.createdAt,
            authorUid: users.uid,
          })
          .from(fieldTrips)
          .innerJoin(users, eq(fieldTrips.userId, users.id))
          .orderBy(desc(fieldTrips.createdAt), desc(fieldTrips.id))
          .limit(rowLimit)
      : await db
          .select({
            id: fieldTrips.id,
            userId: fieldTrips.userId,
            testerName: fieldTrips.testerName,
            originName: fieldTrips.originName,
            destinationName: fieldTrips.destinationName,
            tripDate: fieldTrips.tripDate,
            totalFareNgn: fieldTrips.totalFareNgn,
            notes: fieldTrips.notes,
            status: fieldTrips.status,
            createdAt: fieldTrips.createdAt,
            authorUid: users.uid,
          })
          .from(fieldTrips)
          .innerJoin(users, eq(fieldTrips.userId, users.id))
          .where(eq(users.uid, scope.uid || ''))
          .orderBy(desc(fieldTrips.createdAt), desc(fieldTrips.id))
          .limit(rowLimit);

    if (trips.length === 0) return [];

    const ids = trips.map((t) => t.id);
    const checkpoints = await db
      .select()
      .from(fieldCheckpoints)
      .where(inArray(fieldCheckpoints.tripId, ids))
      .orderBy(asc(fieldCheckpoints.tripId), asc(fieldCheckpoints.stopOrder));

    const byTrip = new Map<number, typeof checkpoints>();
    for (const cp of checkpoints) {
      const list = byTrip.get(cp.tripId) ?? [];
      list.push(cp);
      byTrip.set(cp.tripId, list);
    }

    return trips.map((t) => ({
      ...t,
      checkpoints: byTrip.get(t.id) ?? [],
    }));
  } catch (error) {
    console.error('Database listFieldTrips failed:', error);
    throw new Error('Could not load journey submissions. Please try again.', { cause: error });
  }
}

export async function deleteFieldTrip(
  tripId: number,
  requesterUid: string,
  allowAdmin = false
) {
  try {
    const existing = await db
      .select({
        id: fieldTrips.id,
        authorUid: users.uid,
      })
      .from(fieldTrips)
      .innerJoin(users, eq(fieldTrips.userId, users.id))
      .where(eq(fieldTrips.id, tripId))
      .limit(1);

    if (existing.length === 0) return { ok: false, status: 404 as const };
    if (!allowAdmin && existing[0].authorUid !== requesterUid) {
      return { ok: false, status: 403 as const };
    }

    await db.delete(fieldTrips).where(eq(fieldTrips.id, tripId));
    return { ok: true, status: 200 as const };
  } catch (error) {
    console.error('Database deleteFieldTrip failed:', error);
    throw new Error('Could not delete journey submission.', { cause: error });
  }
}

export async function updateFieldTripStatus(
  tripId: number,
  nextStatus: 'submitted' | 'reviewed' | 'approved'
) {
  try {
    const updated = await db
      .update(fieldTrips)
      .set({ status: nextStatus })
      .where(eq(fieldTrips.id, tripId))
      .returning();
    if (updated.length === 0) return null;
    return updated[0];
  } catch (error) {
    console.error('Database updateFieldTripStatus failed:', error);
    throw new Error('Could not update submission status.', { cause: error });
  }
}
