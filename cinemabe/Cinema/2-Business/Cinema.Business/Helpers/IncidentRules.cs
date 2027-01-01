using Cinema.Business.Contracts.Exceptions;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Small stateless rules for incidents.</summary>
internal static class IncidentRules
{
    public static void ApplySeatBlock(Incident incident, Guid roomId, Guid seatId)
    {
        incident.RoomId = roomId;
        incident.SeatId = seatId;
        incident.BlocksSeat = true;
    }

    public static string TitleOrDefault(string? title, string fallback)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return fallback;
        }
        return title.Trim();
    }

    public static void EnsureInScope(IReadOnlyCollection<Guid>? scopeTheaterIds, Guid theaterId)
    {
        if (scopeTheaterIds != null && !scopeTheaterIds.Contains(theaterId))
        {
            throw new AccessDeniedException("The incident is outside your scope.");
        }
    }
}
