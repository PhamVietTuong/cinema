using Cinema.Business.DTO.Catalog;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Builds, reads and resizes a room's row x column seat grid in memory; RoomManager loads and saves it.</summary>
internal static class SeatGrid
{
    public static List<Seat> BuildSeats(Guid roomId, int rows, int columns)
    {
        var seats = new List<Seat>();
        for (var r = 0; r < rows; r++)
        {
            var rowName = SeatNumbering.ToRowName(r);
            for (var c = 1; c <= columns; c++)
            {
                seats.Add(new Seat
                {
                    RoomId   = roomId,
                    RowName  = rowName,
                    ColIndex = c,
                    IsActive = true,
                });
            }
        }
        return seats;
    }

    public static List<RoomSeatDTO> ToRoomSeatDTOs(IReadOnlyCollection<Seat> seats)
    {
        // A SeatGroupId only makes a valid double seat when exactly 2 seats share it (mirrors the
        // validation SaveSeatMapAsync already applies on write). Stale/malformed data — a seat whose
        // group has 1 or 3+ members, left over from before that validation existed, or from a removal
        // that couldn't find its partner — must read back as a plain Standard seat, not a broken double.
        var groupSizes = seats
            .Where(s => !s.IsAisle() && s.SeatGroupId.HasValue)
            .GroupBy(s => s.SeatGroupId!.Value)
            .ToDictionary(g => g.Key, g => g.Count());

        return seats
            .Select(s =>
            {
                var isValidPair = !s.IsAisle() && s.SeatGroupId.HasValue && groupSizes[s.SeatGroupId.Value] == 2;
                return new RoomSeatDTO
                {
                    Id          = s.Id,
                    RowName     = s.RowName,
                    ColIndex    = s.ColIndex,
                    IsDouble    = isValidPair,
                    IsAisle     = s.IsAisle(),
                    SeatGroupId = isValidPair ? s.SeatGroupId : null,
                    IsActive    = s.IsActive,
                };
            })
            .ToList();
    }

    /// <summary>The seats to delete and to add so that the grid becomes <paramref name="rows"/> x <paramref name="columns"/>.</summary>
    public static (List<Guid> IdsToDelete, List<Seat> ToAdd) PlanResize(Guid roomId, IReadOnlyCollection<Seat> existing, int rows, int columns)
    {
        var keptRowNames = Enumerable.Range(0, rows).Select(SeatNumbering.ToRowName).ToHashSet();

        var existingByRow = existing.GroupBy(s => s.RowName).ToDictionary(g => g.Key, g => g.ToList());

        // Drop whole rows trimmed off the grid — a single bulk delete by id instead of one round trip
        // per seat (avoids an N+1 query pattern).
        var idsToDelete = existing
            .Where(s => !keptRowNames.Contains(s.RowName))
            .Select(s => s.Id)
            .ToList();

        var toAdd = new List<Seat>();
        // Per row, not per rectangle: a row may already have fewer seats than `columns` (a prior
        // single-seat removal shortened it), and the grid must not resurrect that removed seat.
        foreach (var rowName in keptRowNames)
        {
            if (!existingByRow.TryGetValue(rowName, out var rowSeats) || rowSeats.Count == 0)
            {
                // A newly-appended row: fill it in full.
                for (var c = 1; c <= columns; c++)
                {
                    toAdd.Add(new Seat { RoomId = roomId, RowName = rowName, ColIndex = c, IsActive = true });
                }
                continue;
            }

            var len = rowSeats.Count;
            if (columns > len)
            {
                for (var c = len + 1; c <= columns; c++)
                {
                    toAdd.Add(new Seat { RoomId = roomId, RowName = rowName, ColIndex = c, IsActive = true });
                }
            }
            else if (columns < len)
            {
                idsToDelete.AddRange(rowSeats.Where(s => s.ColIndex > columns).Select(s => s.Id));
            }
        }

        return (idsToDelete, toAdd);
    }
}
