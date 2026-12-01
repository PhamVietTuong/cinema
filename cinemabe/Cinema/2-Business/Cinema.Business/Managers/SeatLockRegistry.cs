using System.Collections.Concurrent;

namespace Cinema.Business.Managers;

/// <summary>
/// Advisory seat locks held while a customer is choosing seats. State is process-local (static) — see
/// ADR-0004; the DB unique index remains the final guard against double-booking. Extracted from
/// <see cref="BookingManager"/>, which keeps thin public delegates.
/// </summary>
internal static class SeatLockRegistry
{
    // seat key -> (owning connection, owning user, lockedAt)
    private static readonly ConcurrentDictionary<string, (string ConnectionId, Guid? UserId, DateTime LockedAt)> _lockedSeats = new();
    // May hold stale keys (a lock that expired or was taken over); every use re-checks ownership in _lockedSeats.
    private static readonly ConcurrentDictionary<string, ConcurrentDictionary<string, byte>> _locksByConnection = new();
    // A single connection may hold at most this many advisory seat locks, so one client cannot lock a whole room.
    private const int MaxLocksPerConnection = 20;

    // How long an advisory seat lock lives before another viewer may take the seat.
    private static readonly TimeSpan _seatLockTtl = TimeSpan.FromMinutes(5);

    public static bool LockSeat(Guid showTimeId, Guid roomId, Guid seatId, string connectionId, Guid? userId = null)
    {
        var key = SeatKey(showTimeId, roomId, seatId);
        var mine = _locksByConnection.GetOrAdd(connectionId, _ => new ConcurrentDictionary<string, byte>());
        if (!mine.ContainsKey(key) && CountLiveLocks(connectionId, mine) >= MaxLocksPerConnection)
        {
            return false;
        }

        // Check and take are ONE atomic dictionary operation (TryAdd / TryUpdate against the exact value read), so two
        // viewers clicking the same seat at the same instant cannot both succeed. The loop only repeats when another
        // thread changed the entry between our read and our write.
        var claim = (ConnectionId: connectionId, UserId: userId, LockedAt: DateTime.UtcNow);
        while (true)
        {
            if (!_lockedSeats.TryGetValue(key, out var existing))
            {
                if (_lockedSeats.TryAdd(key, claim))
                {
                    break;
                }
                continue;
            }

            if (DateTime.UtcNow - existing.LockedAt <= _seatLockTtl)
            {
                if (existing.ConnectionId == connectionId && existing.UserId == userId)
                {
                    // Re-locking a seat the connection already holds must not renew it: otherwise one client could
                    // keep a seat for as long as it keeps clicking, instead of the fixed hold window.
                    break;
                }
                // Held by someone else and still live: the seat is not ours to take.
                return false;
            }

            // The previous hold expired: take the seat over, but only if nobody replaced it since we read it.
            if (_lockedSeats.TryUpdate(key, claim, existing))
            {
                break;
            }
        }
        mine[key] = 0;
        return true;
    }

    // Live (unexpired, still owned) locks of a connection; prunes stale index entries as it goes.
    private static int CountLiveLocks(string connectionId, ConcurrentDictionary<string, byte> mine)
    {
        var count = 0;
        foreach (var key in mine.Keys)
        {
            if (_lockedSeats.TryGetValue(key, out var info) && info.ConnectionId == connectionId && DateTime.UtcNow - info.LockedAt <= _seatLockTtl)
            {
                count++;
            }
            else
            {
                mine.TryRemove(key, out _);
            }
        }
        return count;
    }

    /// <summary>Releases the lock only when it belongs to <paramref name="connectionId"/>. Returns true when a lock
    /// was actually removed, so callers broadcast SeatUnlocked only for a real release.</summary>
    public static bool UnlockSeat(Guid showTimeId, Guid roomId, Guid seatId, string connectionId, Guid? userId = null)
    {
        var key = SeatKey(showTimeId, roomId, seatId);
        if (_lockedSeats.TryGetValue(key, out var info) && info.ConnectionId == connectionId && info.UserId == userId)
        {
            if (_lockedSeats.TryRemove(new KeyValuePair<string, (string ConnectionId, Guid? UserId, DateTime LockedAt)>(key, info)))
            {
                if (_locksByConnection.TryGetValue(connectionId, out var mine))
                {
                    mine.TryRemove(key, out _);
                }
                return true;
            }
        }
        return false;
    }

    public static bool IsSeatLocked(Guid showTimeId, Guid roomId, Guid seatId, string? excludeConnectionId = null, Guid? excludeUserId = null)
    {
        var key = SeatKey(showTimeId, roomId, seatId);
        if (!_lockedSeats.TryGetValue(key, out var info))
        {
            return false;
        }
        // The booker's own hold is ignored only when connection AND user match: the connection id can be learned
        // by other viewers of the room, so on its own it would let anyone bypass another customer's hold.
        if (excludeConnectionId != null && info.ConnectionId == excludeConnectionId && info.UserId == excludeUserId)
        {
            return false;
        }
        if (DateTime.UtcNow - info.LockedAt > _seatLockTtl)
        {
            _lockedSeats.TryRemove(key, out _);
            return false;
        }
        return true;
    }

    public static IReadOnlyList<(Guid ShowTimeId, Guid RoomId, Guid SeatId)> ReleaseConnectionLocks(string connectionId)
    {
        var released = new List<(Guid ShowTimeId, Guid RoomId, Guid SeatId)>();
        if (!_locksByConnection.TryRemove(connectionId, out var mine))
        {
            return released;
        }
        foreach (var key in mine.Keys)
        {
            // Only remove a lock this connection still owns (the key may have expired and been re-taken).
            if (_lockedSeats.TryGetValue(key, out var info)
                && info.ConnectionId == connectionId
                && _lockedSeats.TryRemove(new KeyValuePair<string, (string ConnectionId, Guid? UserId, DateTime LockedAt)>(key, info))
                && TryParseSeatKey(key, out var ids))
            {
                released.Add(ids);
            }
        }
        return released;
    }

    /// <summary>Removes every expired lock and returns the seats freed so the caller can broadcast SeatUnlocked.</summary>
    public static IReadOnlyList<(Guid ShowTimeId, Guid RoomId, Guid SeatId)> SweepExpiredLocks()
    {
        var freed = new List<(Guid ShowTimeId, Guid RoomId, Guid SeatId)>();
        var now = DateTime.UtcNow;
        foreach (var entry in _lockedSeats)
        {
            if (now - entry.Value.LockedAt <= _seatLockTtl)
            {
                continue;
            }
            if (_lockedSeats.TryRemove(entry))
            {
                if (_locksByConnection.TryGetValue(entry.Value.ConnectionId, out var mine))
                {
                    mine.TryRemove(entry.Key, out _);
                }
                if (TryParseSeatKey(entry.Key, out var ids))
                {
                    freed.Add(ids);
                }
            }
        }
        // Drop index buckets of connections that no longer hold anything.
        foreach (var bucket in _locksByConnection)
        {
            if (bucket.Value.IsEmpty)
            {
                _locksByConnection.TryRemove(bucket);
            }
        }
        return freed;
    }

    private static string SeatKey(Guid showTimeId, Guid roomId, Guid seatId)
    {
        return $"{showTimeId}:{roomId}:{seatId}";
    }

    private static bool TryParseSeatKey(string key, out (Guid ShowTimeId, Guid RoomId, Guid SeatId) ids)
    {
        ids = default;
        var parts = key.Split(':');
        if (parts.Length == 3
            && Guid.TryParse(parts[0], out var showTimeId)
            && Guid.TryParse(parts[1], out var roomId)
            && Guid.TryParse(parts[2], out var seatId))
        {
            ids = (showTimeId, roomId, seatId);
            return true;
        }
        return false;
    }
}
