using System.ComponentModel.DataAnnotations;
using Cinema.Business.DTO.Validation;

namespace Cinema.Business.DTO.Catalog;

/// <summary>
/// Sets the tracked flag and the counted quantity of one item. The server records the difference as an
/// Adjust movement in the stock ledger. Kept apart from Create/UpdateFoodAndDrinkRequest on purpose:
/// those are patched onto the entity by property name and must never be able to write stock directly.
/// </summary>
public class SetFoodStockRequest
{
    [NotEmptyGuid]
    public Guid FoodAndDrinkId { get; set; }

    public bool TrackInventory { get; set; }

    /// <summary>The counted quantity on hand. Ignored while <see cref="TrackInventory"/> is false.</summary>
    [Range(0, 1_000_000)]
    public int Quantity { get; set; }
}
