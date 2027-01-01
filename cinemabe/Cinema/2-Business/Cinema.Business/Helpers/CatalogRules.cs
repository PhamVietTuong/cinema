using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Single-value checks on catalog requests.</summary>
internal static class CatalogRules
{
    private const int MaxTurnoverBufferMinutes = 240;

    /// <summary>
    /// Rejects a nonsensical buffer before it reaches the room-overlap check: a negative value
    /// would shrink the exclusion window and let real overlaps through, and an absurdly large one
    /// would block scheduling for the whole day. The Angular form's min validator alone doesn't
    /// stop a direct API call.
    /// </summary>
    public static void ValidateTurnoverBuffer(int turnoverBufferMinutes)
    {
        if (turnoverBufferMinutes < 0 || turnoverBufferMinutes > MaxTurnoverBufferMinutes)
        {
            throw new InvalidOperationException(
                $"{nameof(RoomType.TurnoverBufferMinutes)} must be between 0 and {MaxTurnoverBufferMinutes} minutes.");
        }
    }

    public static void ValidateMaxSeats(int maxSeatsPerBooking)
    {
        if (maxSeatsPerBooking < 1 || maxSeatsPerBooking > 50)
        {
            throw new InvalidOperationException("Max seats per booking must be between 1 and 50.");
        }
    }

    public static void ValidateMultiplier(double priceMultiplier)
    {
        if (priceMultiplier <= 0)
        {
            throw new InvalidOperationException($"{nameof(TicketPrice.PriceMultiplier)} must be greater than 0.");
        }
    }

    /// <summary>
    /// The catalog endpoints never make an item a combo (or stop it being one): that would skip the component
    /// and nesting rules ComboManager enforces.
    /// </summary>
    public static void EnsureKindIsNotCombo(ProductKind kind)
    {
        if (kind == ProductKind.Combo)
        {
            throw new InvalidOperationException("Combo cannot be set here: save the item first, then its components.");
        }
    }
}
