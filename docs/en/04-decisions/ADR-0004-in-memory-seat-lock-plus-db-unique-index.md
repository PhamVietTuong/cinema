# ADR-0004: Advisory in-memory seat lock, with a database unique index as the real guarantee

> 🌐 Language: English | [Tiếng Việt](../../vi/04-decisions/ADR-0004-in-memory-seat-lock-plus-db-unique-index.md)

- **Date:** Author to confirm. First evidence in git: the in-memory lock exists from `bdc6ab4` (2026-05-24); the database index was added by `333e8d8` (2026-07-25).
- **Status:** Accepted. The rationale and the alternatives were reviewed and confirmed by the author on 2026-12-15. The decision date above is taken from git and is not separately confirmed.

## Context

- While a customer chooses seats, the other viewers of the same showtime must see which seats are held. `BookingHub` (`/hubs/booking`) broadcasts `SeatLocked` and `SeatUnlocked`, backed by static `ConcurrentDictionary` fields in `SeatLockRegistry`, called via `BookingManager` (`business-rules.md` section 1). No Redis, distributed cache or distributed lock exists anywhere in the backend.
- That state is lost on restart and not shared between server instances.
- `333e8d8` states the reason for the second mechanism: "so two server instances can't double-sell a seat (the in-memory semaphore only guards one process)". It added `InvoiceTicket.IsActive` and a filtered unique index over active `(ShowTimeId, RoomId, SeatId)` rows (`IX_InvoiceTicket_ActiveSeat`, `cinemabe/sql/create_db.sql:723`).
- A violation of the index is translated to `SeatUnavailableException` and shown as "One or more selected seats were just booked by someone else." after the transaction rolls back.

## Decision

Two layers with different jobs:

1. An advisory lock in process memory, lifetime 8 minutes (raised from 5 on 2026-12-21), not renewed by re-locking (`SeatLockRegistry._seatLockTtl`), at most 20 locks per user and 30 lock requests per minute per user, taken only by a signed-in user, plus a per-showtime-room `SemaphoreSlim` that serializes the check-then-insert inside one process. It improves the experience but guarantees nothing across instances.
2. A database unique index on active tickets. It is the only guarantee against double booking across instances.

**Rationale (confirmed by the author):** the advisory lock only gives viewers live feedback on held seats, so it needs to be fast and pushed over SignalR, not durable. Correctness comes from the database unique index, so losing the lock on a restart cannot cause a double sale. A single server instance is the intended deployment; with several instances only the live hold display would differ.

## Consequences

- Correctness does not depend on the lock; a lost lock only makes a booking fail late, with the "just booked" message.
- An expired lock is dropped on read or by `PendingBookingReaper`'s one-minute sweep (which broadcasts `SeatUnlocked`), so a stale hold shows for at most about a minute (`business-rules.md` section 1).
- In a multi-instance deployment the lock would not be shared, so viewers on different instances would not see each other's holds. The index would still prevent double sale.
- An unpaid booking holds its seat for 15 minutes (30 once payment starts) until the reaper cancels it, a separate DB-backed timer (`PendingBookingReaper.cs:14-15`).
- Defect `5901ccf` (see `docs/en/05-process/ai-usage-log.md`) fixed three holes in the lock itself: no enforcement without a `ConnectionId`, renewal by re-locking, and a wrong unlock broadcast.

## Alternatives considered

- **An in-process lock only.** This was the state until `333e8d8`, which says the in-memory semaphore "only guards one process"; the database index was added to cover that.
- **A distributed lock or shared cache (Redis, `IDistributedCache`).** None exists anywhere in the backend (`business-rules.md` section 1). Rationale (confirmed): it adds infrastructure to run and operate for a feature whose correctness already rests on the database index.
- **Database locking only, no advisory lock.** Not shown in the repository. Rationale (confirmed): a database-only approach prevents double booking but gives no live feedback on the seat map, which is why the advisory lock exists.
