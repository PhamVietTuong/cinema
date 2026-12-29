
using Cinema.Data.Enums;

namespace Cinema.Business.DTO.Catalog;

public class CreateFoodAndDrinkRequest
{
    public Guid TheaterId { get; set; }
    public string Name { get; set; } = string.Empty;
    public double Price { get; set; }
    public string? ImageUrl { get; set; }
    public string? Description { get; set; }
    public bool IsAvailable { get; set; } = true;

    /// <summary>Food, Drink or Merchandise. Combo is refused here: combo-ness is owned by SaveCombo.</summary>
    public ProductKind Kind { get; set; } = ProductKind.Food;
}
