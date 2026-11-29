namespace Cinema.Business.DTO.Booking;

/// <summary>
/// What an online booking would cost right now, computed by the same composition <c>CreateBooking</c> commits (price
/// list, patron categories, auto-apply promotion program or the entered code, loyalty points) but without creating
/// anything. The checkout screen shows this, so the number the customer sees is the number VNPay charges.
/// </summary>
public class BookingQuoteDTO
{
    /// <summary>Sum of the ticket and food list prices.</summary>
    public double TotalAmount { get; set; }
    /// <summary>Promotion or code discount, without the loyalty points (see <see cref="PointsValue"/>).</summary>
    public double DiscountAmount { get; set; }
    /// <summary>Loyalty points actually spendable, in VND (capped by balance and by the amount).</summary>
    public double PointsValue { get; set; }
    /// <summary>Loyalty points that would be spent.</summary>
    public int PointsRedeemed { get; set; }
    /// <summary>Amount to pay: what VNPay will be asked for.</summary>
    public double FinalAmount { get; set; }
    /// <summary>Title of the auto-apply promotion program behind the price, if one applies.</summary>
    public string? AppliedPromotionTitle { get; set; }
}
