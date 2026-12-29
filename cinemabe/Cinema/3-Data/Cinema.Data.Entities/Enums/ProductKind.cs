namespace Cinema.Data.Enums;

/// <summary>
/// What a <c>FoodAndDrink</c> row is sold as. Stored as int in <c>FoodAndDrink.Kind</c>; never renumber.
/// Replaces the old <c>IsDrink</c>/<c>IsCombo</c> flag pair, which could not express a fourth group.
/// <see cref="Combo"/> is owned by <c>ComboManager</c>: the catalog create/update endpoints refuse it, so an
/// item only becomes (or stops being) a combo through <c>SaveCombo</c>.
/// </summary>
public enum ProductKind
{
    /// <summary>Something eaten: popcorn, nachos, hot dogs.</summary>
    Food = 0,
    /// <summary>Something drunk: soft drinks, water, coffee.</summary>
    Drink = 1,
    /// <summary>A bundle that holds no stock itself; selling it deducts its components.</summary>
    Combo = 2,
    /// <summary>Souvenir merchandise: figurines, keyrings, posters, cups. Not prepared, just handed over.</summary>
    Merchandise = 3
}
