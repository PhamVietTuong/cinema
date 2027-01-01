using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Small stateless checks and calculations used while BookingManager composes an invoice.</summary>
internal static class BookingRules
{
    /// <summary>Counter sales are whole VND; online amounts are left as computed.</summary>
    public static double RoundMoney(double value, bool wholeVnd)
    {
        return wholeVnd ? Math.Round(value, 0, MidpointRounding.AwayFromZero) : value;
    }

    // An override may only lower a price: never below zero, never above the list price.
    public static double ValidateOverride(double overridePrice, double listPrice, string what)
    {
        var rounded = Math.Round(overridePrice, 0, MidpointRounding.AwayFromZero);
        if (rounded < 0 || rounded > listPrice)
        {
            throw new InvalidOperationException($"The price override for {what} must be between 0 and its list price.");
        }
        return rounded;
    }

    public static void EnsureOrderable(FoodAndDrink food, Guid theaterId)
    {
        if (food.TheaterId != theaterId)
        {
            throw new InvalidOperationException($"'{food.Name}' is not available at this theater.");
        }
        if (!food.IsAvailable)
        {
            throw new InvalidOperationException($"'{food.Name}' is no longer available.");
        }
    }

    public static bool TimeInSlot(TimeOnly t, TimeSlot slot)
    {
        if (!TimeOnly.TryParse(slot.StartTime, out var start) || !TimeOnly.TryParse(slot.EndTime, out var end))
        {
            return false;
        }
        // Only match a normal, non-wrapping [start, end) window.
        return end > start && t >= start && t < end;
    }

    // CIN + UTC second + 6 random digits. With only 4 digits (9,000 values) two bookings in the same second collided about
    // once per 20 seconds at 30 bookings/s, and the unique-index violation on Invoice.Code was reported to the customer as
    // "seats were just booked by someone else". 6 digits (a million values) makes that negligible at cinema scale.
    public static string GenerateCode()
    {
        return $"CIN{DateTime.UtcNow:yyyyMMddHHmmss}{Random.Shared.Next(0, 1_000_000):D6}";
    }
}
