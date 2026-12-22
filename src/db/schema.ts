import { relations } from 'drizzle-orm';
import {
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const fieldTrips = pgTable('field_trips', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  testerName: text('tester_name').notNull(),
  originName: text('origin_name').notNull(),
  destinationName: text('destination_name').notNull(),
  tripDate: text('trip_date').notNull(), // YYYY-MM-DD
  totalFareNgn: integer('total_fare_ngn').notNull().default(0),
  notes: text('notes').notNull().default(''),
  status: text('status').notNull().default('submitted'), // submitted | reviewed | approved
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const fieldCheckpoints = pgTable('field_checkpoints', {
  id: serial('id').primaryKey(),
  tripId: integer('trip_id')
    .references(() => fieldTrips.id, { onDelete: 'cascade' })
    .notNull(),
  stopOrder: integer('stop_order').notNull(),
  boardedAt: text('boarded_at').notNull(),
  droppedAt: text('dropped_at').notNull(),
  boardingDescription: text('boarding_description').notNull(),
  vehicleType: text('vehicle_type').notNull(), // danfo | korope | brt | keke | walk | train | ferry | other
  conductorCall: text('conductor_call').notNull().default(''),
  boardedTime: text('boarded_time').notNull(), // HH:MM
  farePaidNgn: integer('fare_paid_ngn').notNull().default(0),
  notes: text('notes').notNull().default(''),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  fieldTrips: many(fieldTrips),
}));

export const fieldTripsRelations = relations(fieldTrips, ({ one, many }) => ({
  author: one(users, {
    fields: [fieldTrips.userId],
    references: [users.id],
  }),
  checkpoints: many(fieldCheckpoints),
}));

export const fieldCheckpointsRelations = relations(fieldCheckpoints, ({ one }) => ({
  trip: one(fieldTrips, {
    fields: [fieldCheckpoints.tripId],
    references: [fieldTrips.id],
  }),
}));
