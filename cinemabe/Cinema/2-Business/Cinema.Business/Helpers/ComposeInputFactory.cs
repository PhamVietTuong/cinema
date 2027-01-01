using Cinema.Business.DTO.Booking;
using Cinema.Business.DTO.BoxOffice;
using Cinema.Business.Managers;

namespace Cinema.Business.Helpers;

/// <summary>Turns an online or a counter request into the one <see cref="ComposeInput"/> BookingManager composes an invoice from.</summary>
internal static class ComposeInputFactory
{
    /// <summary>The composition input of an online booking; <paramref name="dryRun"/> prices it without reserving anything.</summary>
    public static ComposeInput BuildOnlineInput(Guid userId, CreateBookingRequest request, bool dryRun)
    {
        return new ComposeInput
        {
            CustomerUserId = userId,
            ShowTimeId     = request.ShowTimeId,
            RoomId         = request.RoomId,
            Seats          = request.Seats,
            Foods          = request.Foods,
            DiscountCode   = request.DiscountCode,
            PointsToRedeem = request.PointsToRedeem,
            ConnectionId   = request.ConnectionId,
            BookerUserId   = userId,
            AgeConfirmed   = request.AgeConfirmed,
            DryRun         = dryRun,
        };
    }

    public static ComposeInput BuildCounterInput(CounterSaleContext context, bool dryRun)
    {
        var request = context.Request;
        return new ComposeInput
        {
            CustomerUserId     = request.CustomerUserId,
            TheaterId          = context.TheaterId,
            ShowTimeId         = request.ShowTimeId,
            RoomId             = request.RoomId,
            Seats              = request.Seats.Select(s => new BookingSeatItem { SeatId = s.SeatId, PatronCategoryId = s.PatronCategoryId }).ToList(),
            Foods              = request.Foods.Select(f => new BookingFoodItem { FoodAndDrinkId = f.FoodAndDrinkId, Quantity = f.Quantity }).ToList(),
            DiscountCode       = request.DiscountCode,
            PointsToRedeem     = request.PointsToRedeem,
            ConnectionId       = request.ConnectionId,
            BookerUserId       = context.StaffUserId,
            IsCounter          = true,
            DryRun             = dryRun,
            SeatPriceOverrides = request.Seats.Where(s => s.OverrideUnitPrice.HasValue).ToDictionary(s => s.SeatId, s => s.OverrideUnitPrice!.Value),
            FoodPriceOverrides = request.Foods.Where(f => f.OverrideUnitPrice.HasValue).ToDictionary(f => f.FoodAndDrinkId, f => f.OverrideUnitPrice!.Value),
        };
    }
}
