namespace Cinema.Business.Managers;

/// <summary>
/// Process-local booking gate keyed by {showTimeId}:{roomId}. Serializes the read-booked-then-insert
/// sequence so two concurrent requests can't both pass the "seat free" check and double-sell a seat.
/// Consistent with the process-local lock design of <see cref="SeatLockRegistry"/>; across instances the unique index on
/// active (ShowTimeId, RoomId, SeatId) enforces the same rule at the DB.
/// Ref-counted so an idle gate is dropped from the dictionary instead of leaking one semaphore per showtime+room.
/// </summary>
internal sealed class BookingGate
{
    private static readonly Dictionary<string, BookingGate> _bookingGates = new();
    private static readonly object _bookingGatesLock = new();

    private readonly SemaphoreSlim _semaphore = new(1, 1);
    private readonly string _key;
    private int _users;

    private BookingGate(string key)
    {
        _key = key;
    }

    /// <summary>Registers the caller as a user of the showtime+room's gate. Await <see cref="WaitAsync"/>, then always <see cref="Release"/>.</summary>
    public static BookingGate Enter(Guid showTimeId, Guid roomId)
    {
        var key = $"{showTimeId}:{roomId}";
        lock (_bookingGatesLock)
        {
            if (!_bookingGates.TryGetValue(key, out var gate))
            {
                gate = new BookingGate(key);
                _bookingGates[key] = gate;
            }
            gate._users++;
            return gate;
        }
    }

    public Task WaitAsync()
    {
        return _semaphore.WaitAsync();
    }

    public void Release()
    {
        _semaphore.Release();
        lock (_bookingGatesLock)
        {
            _users--;
            if (_users == 0)
            {
                _bookingGates.Remove(_key);
            }
        }
    }
}
