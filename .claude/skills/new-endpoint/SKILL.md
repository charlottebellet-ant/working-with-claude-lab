---
name: new-endpoint
description: Add a read-only GET endpoint under /api the way this repo does it (controller → DashboardRepository → plain SQL, injected Clock, tests first). Use for any new /api route, e.g. TODO-233.
---

# New endpoint

Pass the route and what it returns, or a ticket ID (`/new-endpoint TODO-233`).

## Preconditions

- If a ticket is given, read `docs/tickets/<ID>.md` first. The ticket wins over
  chat. If they disagree, say so before writing code.
- The route is a read-only `GET` under `/api`. Anything that writes, or anything that
  needs a schema change, is out of scope: stop and say so. (Schema changes go in a new
  Flyway `V3__…` migration. They are never made by editing `V1` or `V2`.)

## Steps

1. **Pin the contract.** Write down the path, query parameters, defaults and the JSON
   shape (field names in camelCase, dates as `YYYY-MM-DD`). Show this to the user and
   wait for agreement before writing code.

2. **Get the expected numbers independently.** Use the `postgres` MCP server or
   `docs/data/deliveries-last-30-days.csv`. Never copy them from the new endpoint's
   own output. Default range: 2026-08-22 to 2026-09-21. Known figures for that range:
   onTimeRate 0.937, openTickets 114, revenue 360095.50, orders 624, 651 deliveries.

3. **Tests first, and watch them fail:**
   - `DashboardRepositoryTest`: the query against the H2 seed, plus a backwards range
     (`from` after `to`), which must return empty or null and not throw.
   - `DashboardControllerTest`: MockMvc `get("/api/...")` asserting status and
     `jsonPath` values, for both the default range and an explicit `from`/`to`.
   - Run `./mvnw test -Dtest='DashboardRepositoryTest,DashboardControllerTest'`.

4. **Response type:** a Java `record` in `com.marlowefinch.ops`, with a one-line
   Javadoc that says what a null field means (see `Kpis`, `CarrierOnTime`). Rates use
   `CarrierOnTime.rateOf` (4 decimals, null when the denominator is 0). Money is a
   `BigDecimal` with scale 2.

5. **Query:** a public method on `DashboardRepository` that takes a `DateRange`.
   - Plain SQL in a text block through `NamedParameterJdbcTemplate`, with named
     parameters (`:from`, `:to`, use the `range(range)` helper). Never build SQL by
     concatenating strings.
   - Follow the counting rules in the class Javadoc: deliveries by `delivered_date`,
     on time means `delivered_date <= promised_date`, orders by `ordered_at`, revenue
     excludes `cancelled`, tickets by `opened_at`.
   - The SQL must run on H2 (PostgreSQL mode) and Postgres: `COALESCE`, `CASE`,
     `LIMIT :n`. No Postgres-only functions (`FILTER`, `DATE_TRUNC`, `::` casts,
     `ILIKE`).
   - To reuse an existing query (e.g. `kpis`), call that method instead of copying
     its SQL.

6. **Controller:** reuse the controller for that area if one fits (`KpiController`,
   `DeliveryController`, `TicketController`). Otherwise add a new
   `@RestController`. Inject `DashboardRepository` and `Clock` through the
   constructor. Take `@RequestParam(required = false) String from, to` and call
   `DateRange.resolve(from, to, clock)`. Never use `LocalDate.now()` without the
   clock. No service layer. Add no validation (that is TODO-232); a malformed date
   giving a 500 is the current, expected behaviour.

7. **Green, then check:** run `./mvnw test` and `npm test`, then `/release-check`.
   New tests raise the Java count, so raise the baseline in
   `.claude/skills/release-check/SKILL.md` in the same change.

## Constraints

- `pom.xml` is frozen and npm gets no new dependencies. If the endpoint seems to need
  one, stop and say so.
- Do not touch `static/` unless the ticket asks for UI. If it does, every new `id` in
  `index.html` goes into `REGISTERED_IDS` in `src/test/javascript/setup/loadApp.js`.
- Never edit or delete an existing test to make the new one pass. The exception is a
  ticket that says an existing test must change, which must be named in the report.

## Report

```
New endpoint: GET /api/<path>
  Files:  <list>
  Tests:  <added test names>
  Sample: <curl or MockMvc result for the default range>
  Java:   <n> run (baseline was <b>, now <n>)   Jest: <n> passed
```
