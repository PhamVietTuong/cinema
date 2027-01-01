using Cinema.Business.DTO.Booking;
using Cinema.Business.Managers;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Maps seats and resolved prices to the DTOs of the booking seat map.</summary>
internal static class SeatMappings
{
    public static SeatDTO ToAisleDTO(Seat s)
    {
        return new SeatDTO
        {
            Id            = s.Id,
            RowName       = s.RowName,
            ColIndex      = s.ColIndex,
            DisplayNumber = 0,
            IsDouble      = false,
            IsAisle       = true,
            Status        = SeatStatus.Available,
            Price         = 0,
            IsLocked      = false,
            SeatGroupId   = null,
        };
    }

    public static SeatDTO ToSeatDTO(Seat s, int displayNumber, bool isBooked, bool isLocked, SeatPricingContext pricing)
    {
        var kind = s.EffectiveKind();
        return new SeatDTO
        {
            Id            = s.Id,
            RowName       = s.RowName,
            ColIndex      = s.ColIndex,
            DisplayNumber = displayNumber,
            IsDouble      = kind == SeatKind.Double,
            Status        = isBooked ? SeatStatus.Occupied : isLocked ? SeatStatus.Reserved : SeatStatus.Available,
            Price         = pricing.MinPriceByKind.TryGetValue(kind, out var fromPrice) ? fromPrice : 0,
            IsLocked      = isLocked && !isBooked,
            SeatGroupId   = s.SeatGroupId,
        };
    }

    public static ShowTimePriceDTO ToShowTimePriceDTO(ResolvedCategory c)
    {
        return new ShowTimePriceDTO
        {
            PatronCategoryId   = c.Id,
            PatronCategoryName = c.Name,
            SeatTypeId         = c.SeatTypeId,
            Kind               = c.Kind,
            IsDouble           = c.Kind == SeatKind.Double,
            Price              = c.Price,
            RequiresIdCheck    = c.RequiresIdCheck,
            IdCheckMessage     = c.IdCheckMessage,
        };
    }
}
