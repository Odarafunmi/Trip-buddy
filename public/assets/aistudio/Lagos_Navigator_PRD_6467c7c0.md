# Lagos Navigator PRD (working name)

Dec 22, 2026 · @Uneek

## Overview

A mobile-first web app that tells people how to get from one place in Lagos to another, by car or public transport, without asking strangers.

**Users:** public transport commuters, people new to an area, and drivers who only need road directions.

**Success test:** someone who does not know a verified route completes it using only the app.

## Scope of version 1

**Included**

- A Lagos map, with location and destination search
- Driving directions
- Public transport directions with boarding points and transfers
- Admin area for adding and verifying transport data

**Excluded:** state-to-state trips, live vehicle tracking, ticketing, payments, public accounts and native mobile apps.

**Coverage:** road directions work wherever Google Maps has roads. Transit guidance is only as complete as the verified data. The first corridor is Ketu to Ikorodu.

## User flow

1. Allow location access, or type a starting point. Stop with a clear message if either end is outside Lagos.
2. Enter the destination.
3. Choose **Drive** or **Public transport**.
4. Review the route on the map and as step cards.
5. Tap **Start** to follow it step by step.

## Driving

- Suggested route, one alternative if available, distance and estimated time with traffic
- Button to open the trip in the Google Maps app for turn-by-turn navigation

## Public transport

- Walk to the first boarding point, then one card per leg
- Each card shows the vehicle (danfo, korope, BRT, keke, train or ferry), where to board, what the conductor calls, where to get down, fare range and landmarks
- Trip summary: number of vehicles, transfers, total fare range and estimated time
- Options: fewest transfers or lowest fare
- Example shape: walk → bus → keke → bus → walk

## Route confidence

| Label | When it applies | What the app shows |
| --- | --- | --- |
| Verified | Every leg was confirmed on the ground | Full steps and last-confirmed date |
| Not fully verified | Data exists but is old or confirmed only once | Full steps with a warning on the affected legs |
| No transit data | No recorded legs connect the two places | Road path marked “not accurate for public transport”, with no boarding or fare instructions |

The app must never generate stops, vehicles or fares that are not in the database.

## Suggested extras

- Report a wrong fare, moved stop or closed route
- Request a missing route
- Save a route on the device
- Share a route by WhatsApp link

## Admin

A password-protected area, usable on a phone, for one administrator.

- Add, edit and archive boarding points by tapping the map or using current GPS
- Upload landmark photos
- Add legs between points: vehicle, direction, fare range, duration, conductor’s call and notes
- Record a GPS trace while riding and attach it to a leg
- Mark legs as verified, with date and source
- Preview a trip before publishing
- Review problem reports and route requests
- Import and export data as CSV
- Dashboard: verified legs, legs not confirmed in 90 days, open reports, most requested routes

## Tech stack

- Next.js (TypeScript) and Tailwind CSS
- Supabase: Postgres with PostGIS, authentication and photo storage
- Google Maps JavaScript API, Places API and Routes API
- Installable web app (PWA)

## Data model

| Table | Main fields |
| --- | --- |
| boarding\_points | name, local names, coordinates, type, landmark, photo |
| legs | from point, to point, vehicle, call, fare min and max, minutes, path, notes |
| verifications | leg, date, verifier, method |
| reports | leg or point, type, message, status |
| route\_requests | origin, destination, count, date |

Each leg is one direction. The return trip is a separate leg.

## GTFS export

The admin can export verified data as a GTFS feed, the common format for public transport data. This is part of build stage 5.

- Boarding points become stops; corridors become routes and trips.
- Informal vehicles have no timetable, so use estimated frequencies and mark times as approximate.
- Add the route and trip grouping that GTFS needs to the data model from the start.
- Export only verified data, and run it through a GTFS validator.

## Routing logic

1. Find boarding points within walking distance of the start and destination.
2. Search the graph of legs using Dijkstra’s algorithm, penalising transfers and unverified legs.
3. Use Google only for walking and driving segments.
4. If no chain of legs exists, show **No transit data** and log a route request.

## Rules

- Restrict API keys and set daily quotas and billing alerts.
- Show Google route results on a Google map, and follow Google’s storage terms.
- Do not copy Google data into the transit database.
- Ask consent before using location. Do not store user movement history in version 1.
- Pages must stay usable on slow mobile data.

## Revenue plan

Version 1 is free and takes no payments. The aim is to prove people use it before charging. Options to test afterwards, all unvalidated:

| Source | Who pays | When to try it |
| --- | --- | --- |
| Sponsored landmarks and local adverts | Businesses near busy stops | Once a corridor has steady daily users |
| Listings and booking referrals | Transport companies | When state-to-state trips launch |
| Data licensing or partnership | Government agencies, planners, logistics firms | Once verified coverage is substantial |
| Premium features such as offline routes | Frequent users | After users ask for them |

- Sponsored content must be labelled and must never change which route is recommended.
- Track from launch: weekly users, completed trips, repeat use and route requests.

## Build order

Build one stage at a time and test it before starting the next.

1. Project setup, database and admin login
2. Admin map for boarding points and legs
3. Lagos map, search and driving directions
4. Public transport routing and step cards
5. Confidence labels, reports and route requests
6. PWA, performance and testing

## Acceptance tests

- A trip with bus, keke and bus legs displays in the correct order.
- A destination without data shows no invented transit steps.
- A fare edited in admin appears on the public route.
- A location outside Lagos is rejected clearly.
- Five people unfamiliar with Ketu to Ikorodu complete it without asking for directions.

Sample data used during building must be labelled as test data and removed before launch.

## Style guide

Pending: visual inspiration to be supplied. Until then, use a neutral, high-contrast, mobile-first interface with colours and type defined as reusable tokens.
