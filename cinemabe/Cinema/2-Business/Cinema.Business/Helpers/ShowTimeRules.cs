using Cinema.Business.Managers;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Stateless scheduling rules: a showtime's window, movie, room and format. Loading and the overlap query stay in ShowTimeManager.</summary>
internal static class ShowTimeRules
{
    /// <summary>
    /// Rejects nonsensical showtime windows. Without this a showtime could be saved ending before
    /// it starts — which also slipped past the room-overlap check, since an inverted window
    /// overlaps nothing — or scheduled into the past where nobody can book it.
    /// </summary>
    public static void ValidateWindow(DateTime startTime, DateTime endTime, bool mustBeFuture)
    {
        if (endTime <= startTime)
        {
            throw new InvalidOperationException("A showtime must end after it starts.");
        }
        if (mustBeFuture && startTime <= BusinessCalendar.LocalNow())
        {
            throw new InvalidOperationException("A showtime cannot be scheduled in the past.");
        }
    }

    /// <summary>
    /// Rejects a showtime that ends before the film itself would be over. A movie with an unset
    /// (zero or negative) duration is a data-quality gap elsewhere, not this check's job to enforce,
    /// so it's skipped rather than blocking every showtime for that movie.
    /// </summary>
    public static void ValidateAgainstRuntime(DateTime startTime, DateTime endTime, MovieRuntimeInfo movie)
    {
        if (movie.Duration <= 0)
        {
            return;
        }

        var earliestEnd = startTime.AddMinutes(movie.Duration);
        if (endTime < earliestEnd)
        {
            throw new InvalidOperationException(
                $"'{movie.Title}' runs {movie.Duration} minutes; the showtime must end no earlier than {earliestEnd:HH:mm}.");
        }
    }

    /// <summary>
    /// Rejects a showtime for a movie that isn't currently available to screen: retired
    /// (<see cref="MovieRuntimeInfo.IsActive"/> false), not yet released, or past the end of its
    /// run. Only the showtime's start DATE is checked — a showtime may start on the release date or
    /// the end date itself (both boundaries inclusive), and the end time is deliberately not gated
    /// here, since <see cref="ValidateAgainstRuntime"/> already lets a final-day screening spill
    /// past midnight. A null <see cref="MovieRuntimeInfo.EndDate"/> means an open-ended run.
    /// </summary>
    public static void ValidateMovieAvailability(DateTime startTime, MovieRuntimeInfo movie)
    {
        if (!movie.IsActive)
        {
            throw new InvalidOperationException($"'{movie.Title}' is no longer showing; reactivate the movie before scheduling it.");
        }

        var showDate = DateOnly.FromDateTime(startTime);
        if (showDate < movie.ReleaseDate)
        {
            throw new InvalidOperationException(
                $"'{movie.Title}' is not released until {movie.ReleaseDate:dd/MM/yyyy}; the showtime cannot start before then.");
        }
        if (movie.EndDate.HasValue && showDate > movie.EndDate.Value)
        {
            throw new InvalidOperationException(
                $"'{movie.Title}' finished its run on {movie.EndDate.Value:dd/MM/yyyy}; the showtime cannot start after then.");
        }
    }

    /// <summary>
    /// Rejects a showtime booked into a room that isn't available: the room itself isn't
    /// <see cref="RoomStatus.Active"/> (covers <see cref="RoomStatus.Maintenance"/>,
    /// <see cref="RoomStatus.Inactive"/>, and defaults to rejecting any future status too), or its
    /// theater is inactive. Checked theater-first, since an inactive theater is the broader cause
    /// and the more useful message when both are true.
    /// </summary>
    public static void ValidateRoomAvailability(RoomClassInfo roomClass)
    {
        if (!roomClass.TheaterIsActive)
        {
            throw new InvalidOperationException($"Theater '{roomClass.TheaterName}' is closed; pick a room in an active theater.");
        }
        if (roomClass.RoomStatus == RoomStatus.Maintenance)
        {
            throw new InvalidOperationException("That room is under maintenance and cannot host a showtime; pick another room.");
        }
        if (roomClass.RoomStatus != RoomStatus.Active)
        {
            throw new InvalidOperationException("That room is not in service; pick another room.");
        }
    }

    /// <summary>
    /// Rejects a 3D screening booked into a room whose class has no 3D projector. The room class and
    /// the screening dimension are independent axes, so nothing else stops the pairing — and it would
    /// surface only at the door, after tickets were sold.
    /// </summary>
    public static void ValidateRoomSupportsFormat(RoomClassInfo roomClass, ProjectionForm form)
    {
        if (form != ProjectionForm.ThreeD)
        {
            return;
        }

        if (!roomClass.SupportsThreeD)
        {
            throw new InvalidOperationException(
                $"Room class '{roomClass.Name}' cannot screen 3D. "
                + "Pick a 3D-capable room or set the showtime to 2D.");
        }
    }

    /// <summary>Distinguishes a true double-booking from a too-tight turnover gap, since the fix an
    /// admin needs differs: pick a different room/time either way, but the second case also names
    /// the class's configured buffer so they know why a seemingly free slot was rejected.</summary>
    public static string RoomOverlapMessage(int bufferMinutes)
    {
        return bufferMinutes > 0
            ? $"This room needs {bufferMinutes} minutes of turnover time between screenings; that slot is too close to an existing showtime."
            : "This room already has a showtime overlapping that time window.";
    }

    /// <summary>
    /// Reconciles a showtime's single room assignment. No-ops when nothing changed so that
    /// editing an already-booked showtime (whose room is referenced by invoices) doesn't
    /// attempt a restricted delete.
    /// </summary>
    public static void ApplyRoom(ShowTime entity, Guid roomId, int basePrice)
    {
        if (roomId == Guid.Empty) { return; }

        var current = entity.ShowTimeRooms.FirstOrDefault();
        if (current != null && current.RoomId == roomId && current.BasePrice == basePrice) { return; }

        entity.ShowTimeRooms.Clear();
        entity.ShowTimeRooms.Add(new ShowTimeRoom { ShowTimeId = entity.Id, RoomId = roomId, BasePrice = basePrice });
    }
}
