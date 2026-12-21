using System.Security.Claims;
using Cinema.Business.Contracts;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Cinema.Service.WebApiHost.Hubs;

/// <summary>
/// Real-time seat map of one showtime + room (<c>/hubs/booking</c>). Anyone — guests included — may connect, join the
/// room and WATCH the lock events; only a signed-in customer may take or release a hold (<c>[Authorize]</c> on
/// <see cref="LockSeat"/> / <see cref="UnlockSeat"/>), so every lock has an owner and an anonymous client cannot hoard seats.
/// </summary>
public class BookingHub : Hub
{
    private const int MaxSeatsPerExtend = 20;
    private readonly IBookingManager _bookingManager;

    public BookingHub(IBookingManager bookingManager)
    {
        _bookingManager = bookingManager;
    }

    public Task JoinRoom(Guid showTimeId, Guid roomId)
        => Groups.AddToGroupAsync(Context.ConnectionId, RoomGroup(showTimeId, roomId));

    // The authenticated user behind this connection. A hold belongs to the (connection, user) pair — see
    // IBookingManager.LockSeat — so a connection id learned from elsewhere cannot be replayed by another account.
    private Guid? CurrentUserId()
    {
        var value = Context.User?.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? Context.User?.FindFirst("sub")?.Value;
        return Guid.TryParse(value, out var id) ? id : null;
    }

    [Authorize]
    public async Task LockSeat(Guid showTimeId, Guid roomId, Guid seatId)
    {
        var userId = CurrentUserId();
        if (_bookingManager.IsSeatLocked(showTimeId, roomId, seatId, Context.ConnectionId, userId))
        {
            await Clients.Caller.SendAsync("SeatLockFailed", seatId, "Seat is already locked.");
            return;
        }

        if (!_bookingManager.LockSeat(showTimeId, roomId, seatId, Context.ConnectionId, userId))
        {
            // The pre-check above is only a fast path: another viewer may have taken the seat between it and the lock
            // (the lock itself is atomic), so tell the two refusals apart by asking again.
            var heldByOther = _bookingManager.IsSeatLocked(showTimeId, roomId, seatId, Context.ConnectionId, userId);
            await Clients.Caller.SendAsync("SeatLockFailed", seatId, heldByOther ? "Seat is already locked." : "Too many seat holds or requests. Release some seats or slow down.");
            return;
        }
        await Groups.AddToGroupAsync(Context.ConnectionId, RoomGroup(showTimeId, roomId));
        // Tell everyone ELSE the seat is taken. The locker's connection id is deliberately not sent: it must stay
        // private to its owner, and the locker already knows (it ignored its own broadcast anyway).
        await Clients.GroupExcept(RoomGroup(showTimeId, roomId), Context.ConnectionId).SendAsync("SeatLocked", seatId);
    }

    [Authorize]
    public async Task UnlockSeat(Guid showTimeId, Guid roomId, Guid seatId)
    {
        // Broadcast only a real release: a non-owner's unlock changes nothing, and announcing it would make
        // other viewers show a still-held seat as free.
        if (_bookingManager.UnlockSeat(showTimeId, roomId, seatId, Context.ConnectionId, CurrentUserId()))
        {
            await Clients.Group(RoomGroup(showTimeId, roomId)).SendAsync("SeatUnlocked", seatId);
        }
    }

    /// <summary>Called when the customer reaches checkout: the seats they hold stay locked for the full 15-minute checkout
    /// hold instead of the 5-minute selection lock. Only the caller's own live locks are extended.</summary>
    [Authorize]
    public Task ExtendHold(Guid showTimeId, Guid roomId, Guid[] seatIds)
    {
        // A user can hold at most 20 seats, so a longer list is not a real checkout: ignore the excess.
        _bookingManager.ExtendLocksForCheckout(showTimeId, roomId, (seatIds ?? Array.Empty<Guid>()).Take(MaxSeatsPerExtend), Context.ConnectionId, CurrentUserId());
        return Task.CompletedTask;
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        // Release every seat this connection still holds and notify the rooms.
        // (SignalR removes the connection from its groups automatically.)
        foreach (var (showTimeId, roomId, seatId) in _bookingManager.ReleaseConnectionLocks(Context.ConnectionId))
        {
            await Clients.Group(RoomGroup(showTimeId, roomId)).SendAsync("SeatUnlocked", seatId);
        }

        await base.OnDisconnectedAsync(exception);
    }

    public static string RoomGroup(Guid showTimeId, Guid roomId)
    {
        return $"room-{showTimeId}-{roomId}";
    }
}
