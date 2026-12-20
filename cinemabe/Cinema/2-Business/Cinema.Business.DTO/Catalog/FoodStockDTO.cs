namespace Cinema.Business.DTO.Catalog;

/// <summary>
/// Exact stock of one food/drink item. Admin-only: the public <see cref="FoodAndDrinkDTO"/> deliberately
/// caps what it reveals at <c>AvailableQuantity</c> (max 10).
/// </summary>
public class FoodStockDTO
{
    public Guid FoodAndDrinkId { get; set; }
    public bool TrackInventory { get; set; }

    /// <summary>Units on hand. 0 while the item is not tracked.</summary>
    public int QuantityOnHand { get; set; }
}
