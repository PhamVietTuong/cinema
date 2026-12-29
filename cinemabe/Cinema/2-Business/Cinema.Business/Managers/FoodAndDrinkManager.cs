using Cinema.Business.Contracts;
using Cinema.Business.DTO.Catalog;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Extensions;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Managers;

public class FoodAndDrinkManager : IFoodAndDrinkManager
{
    protected readonly IApplicationUnitOfWork _uow;

    public FoodAndDrinkManager(IApplicationUnitOfWork uow)
    {
        _uow = uow;
    }

    public async Task<bool> ExistsAsync(Guid id)
    {
        return await _uow.FoodAndDrinkStore.ExistsAsync(e => e.Id == id);
    }

    private IQueryable<FoodAndDrink> GetFilteredFoodAndDrinkQuery(Dictionary<string, string>? filters)
    {
        var query = _uow.FoodAndDrinkStore.GetQuery();
        if (filters == null)
        {
            return query;
        }

        foreach (var key in filters.Keys)
        {
            if (string.IsNullOrEmpty(filters[key]))
            {
                continue;
            }

            switch (key)
            {
                case FilterKeys.Keyword:
                    var keyword = filters[key];
                    query = _uow.FoodAndDrinkStore.FilterQuery(query, e => e.Name.Contains(keyword));
                    break;

                case FilterKeys.TheaterId:
                    if (Guid.TryParse(filters[key], out var theaterId))
                    {
                        query = _uow.FoodAndDrinkStore.FilterQuery(query, e => e.TheaterId == theaterId);
                    }
                    break;

                case "isAvailable":
                    if (bool.TryParse(filters[key], out var isAvailable))
                    {
                        query = _uow.FoodAndDrinkStore.FilterQuery(query, e => e.IsAvailable == isAvailable);
                    }
                    break;

                case "kind":
                    if (Enum.TryParse<ProductKind>(filters[key], ignoreCase: true, out var kind))
                    {
                        query = _uow.FoodAndDrinkStore.FilterQuery(query, e => e.Kind == kind);
                    }
                    break;
            }
        }
        return query;
    }

    private IQueryable<FoodAndDrink> ApplySort(IQueryable<FoodAndDrink> query, SortDTO? sort)
    {
        if (sort == null || string.IsNullOrEmpty(sort.Field))
        {
            return query;
        }

        return sort.Field switch
        {
            "name" => _uow.FoodAndDrinkStore.OrderQuery(query, e => e.Name, sort.Ascending),
            "isAvailable" => _uow.FoodAndDrinkStore.OrderQuery(query, e => e.IsAvailable, sort.Ascending),
            "kind" => _uow.FoodAndDrinkStore.OrderQuery(query, e => e.Kind, sort.Ascending),
            _ => query,
        };
    }

    public async Task<DefaultSearchResults<FoodAndDrinkDTO>> GetAsync(PagingSearchDTO search)
    {
        search ??= new PagingSearchDTO();
        var (page, pageSize) = PagingHelper.ResolvePaging(search);

        var query = GetFilteredFoodAndDrinkQuery(search.Filters);
        query = ApplySort(query, search.Sort);
        var total = await _uow.FoodAndDrinkStore.CountAsync(query);
        var items = await _uow.FoodAndDrinkStore.AllPageAsync(query, page - 1, pageSize);
        var result = PagingHelper.ToPagedResult<FoodAndDrink, FoodAndDrinkDTO>(items, total, page, pageSize);
        await ComboAvailability.PopulateAsync(_uow, items, result.Results.ToList());
        return result;
    }

    public async Task<FoodAndDrinkDTO> GetByIdAsync(Guid id)
    {
        var entity = await _uow.FoodAndDrinkStore.GetByIdAsync(id);
        if (entity == null)
        {
            throw new KeyNotFoundException($"FoodAndDrink {id} not found.");
        }
        var dto = entity.ToDTO<FoodAndDrink, FoodAndDrinkDTO>();
        await ComboAvailability.PopulateAsync(_uow, new[] { entity }, new[] { dto });
        return dto;
    }

    public async Task<FoodAndDrinkDTO> CreateAsync(CreateFoodAndDrinkRequest request)
    {
        EnsureKindIsNotCombo(request.Kind);
        var entity = request.ToNewEntity<CreateFoodAndDrinkRequest, FoodAndDrink>();
        await _uow.FoodAndDrinkStore.CreateAsync(entity);
        return entity.ToDTO<FoodAndDrink, FoodAndDrinkDTO>();
    }

    public async Task<FoodAndDrinkDTO> UpdateAsync(UpdateFoodAndDrinkRequest request)
    {
        var entity = await _uow.FoodAndDrinkStore.GetByIdAsync(request.Id);
        if (entity == null)
        {
            throw new KeyNotFoundException($"FoodAndDrink {request.Id} not found.");
        }
        if (request.TheaterId != entity.TheaterId)
        {
            await EnsureTheaterCanChangeAsync(entity);
        }
        // Combo-ness is owned by ComboManager.SaveAsync. PatchEntity copies every same-named property, so the
        // combo kind is restored after the patch rather than trusted from the request.
        var wasCombo = entity.Kind == ProductKind.Combo;
        if (!wasCombo)
        {
            EnsureKindIsNotCombo(request.Kind);
        }
        entity.PatchEntity<FoodAndDrink, UpdateFoodAndDrinkRequest>(request);
        if (wasCombo)
        {
            entity.Kind = ProductKind.Combo;
        }
        await _uow.FoodAndDrinkStore.UpdateAsync(entity);
        var dto = entity.ToDTO<FoodAndDrink, FoodAndDrinkDTO>();
        await ComboAvailability.PopulateAsync(_uow, new[] { entity }, new[] { dto });
        return dto;
    }

    public async Task DeleteAsync(Guid id)
    {
        var usedIn = await _uow.ComboItemStore.GetCombosUsingAsync(id);
        if (usedIn.Count > 0)
        {
            throw new InvalidOperationException($"Used in combo(s): {string.Join(", ", usedIn.Select(u => u.ComboName))}");
        }
        // The ledger is insert-only and keeps its FK to the item (NoAction), so an item with stock history cannot go.
        if (await _uow.StockMovementStore.ExistsAsync(m => m.FoodAndDrinkId == id))
        {
            throw new InvalidOperationException("Cannot delete: the item has stock history. Take it off sale instead.");
        }
        await _uow.FoodAndDrinkStore.DeleteAsync(id);
    }

    public async Task<FoodStockDTO> GetStockAsync(Guid id)
    {
        var entity = await _uow.FoodAndDrinkStore.GetByIdAsync(id);
        if (entity == null)
        {
            throw new KeyNotFoundException($"FoodAndDrink {id} not found.");
        }
        return ToStockDTO(entity);
    }

    /// <summary>
    /// Admin stock count: switches tracking on/off and sets the quantity on hand. Every change of the quantity is
    /// recorded as one signed <see cref="StockMovementType.Adjust"/> row in the same transaction, so the ledger
    /// invariant ("QuantityOnHand only changes together with a StockMovement") holds. The first count of an item
    /// is the opening balance; later ones are stock-count corrections.
    /// </summary>
    public async Task<FoodStockDTO> SetStockAsync(SetFoodStockRequest request, Guid userId)
    {
        if (request.Quantity < 0)
        {
            throw new InvalidOperationException("Quantity cannot be negative.");
        }

        await _uow.BeginTransactionAsync();
        try
        {
            var food = await _uow.FoodAndDrinkStore.GetByIdAsync(request.FoodAndDrinkId);
            if (food == null)
            {
                throw new KeyNotFoundException($"FoodAndDrink {request.FoodAndDrinkId} not found.");
            }

            if (!request.TrackInventory)
            {
                // Turning tracking off keeps the counted quantity and writes no movement: untracked items are
                // sold without stock checks, so nothing moves until tracking is switched back on.
                if (food.TrackInventory)
                {
                    food.TrackInventory = false;
                    await _uow.FoodAndDrinkStore.UpdateAsync(food);
                }
                await _uow.CommitTransactionAsync();
                return ToStockDTO(food);
            }

            if (food.Kind == ProductKind.Combo)
            {
                throw new InvalidOperationException("A combo holds no stock: its components are tracked instead.");
            }

            var wasTracked = food.TrackInventory;
            var delta = request.Quantity - food.QuantityOnHand;
            var hadHistory = await _uow.StockMovementStore.ExistsAsync(m => m.FoodAndDrinkId == food.Id);

            if (!wasTracked)
            {
                // Flag first, then the relative quantity update below, so the entity write cannot clobber the quantity.
                food.TrackInventory = true;
                await _uow.FoodAndDrinkStore.UpdateAsync(food);
            }

            if (delta != 0)
            {
                // Relative, conditional UPDATE: a sale that lands between the read and here is not overwritten.
                if (!await _uow.FoodAndDrinkStore.TryApplyStockDeltaAsync(food.Id, delta))
                {
                    throw new InvalidOperationException($"'{food.Name}' stock changed while saving. Reload and count again.");
                }

                await _uow.StockMovementStore.CreateRangeAsync(new List<StockMovement>
                {
                    new StockMovement
                    {
                        FoodAndDrinkId = food.Id,
                        TheaterId      = food.TheaterId,
                        Type           = StockMovementType.Adjust,
                        Quantity       = delta,
                        ReasonCode     = hadHistory ? StockReasonCode.StockCountCorrection : StockReasonCode.OpeningBalance,
                        Reason         = hadHistory ? "Stock count" : "Opening balance",
                        UserId         = userId,
                    }
                });
            }

            await _uow.CommitTransactionAsync();

            var fresh = await _uow.FoodAndDrinkStore.GetByIdsAsync(new[] { food.Id });
            return ToStockDTO(fresh.TryGetValue(food.Id, out var current) ? current : food);
        }
        catch
        {
            await _uow.RollbackTransactionAsync();
            throw;
        }
    }

    /// <summary>
    /// The catalog endpoints never make an item a combo (or stop it being one): that would skip the component
    /// and nesting rules ComboManager enforces.
    /// </summary>
    private static void EnsureKindIsNotCombo(ProductKind kind)
    {
        if (kind == ProductKind.Combo)
        {
            throw new InvalidOperationException("Combo cannot be set here: save the item first, then its components.");
        }
    }

    private static FoodStockDTO ToStockDTO(FoodAndDrink food)
    {
        return new FoodStockDTO
        {
            FoodAndDrinkId = food.Id,
            TrackInventory = food.TrackInventory,
            QuantityOnHand = food.TrackInventory ? food.QuantityOnHand : 0,
        };
    }

    /// <summary>
    /// Combos, components and stock-bearing items are tied to their theater (recipes must stay within one
    /// theater, and the ledger is theater-scoped), so moving them is refused.
    /// </summary>
    private async Task EnsureTheaterCanChangeAsync(FoodAndDrink entity)
    {
        if (entity.Kind == ProductKind.Combo)
        {
            throw new InvalidOperationException("A combo cannot be moved to another theater.");
        }

        var usedIn = await _uow.ComboItemStore.GetCombosUsingAsync(entity.Id);
        if (usedIn.Count > 0)
        {
            throw new InvalidOperationException($"Cannot change theater: used in combo(s): {string.Join(", ", usedIn.Select(u => u.ComboName))}");
        }

        if (entity.TrackInventory || entity.QuantityOnHand > 0 || await _uow.StockMovementStore.ExistsAsync(m => m.FoodAndDrinkId == entity.Id))
        {
            throw new InvalidOperationException("Cannot change theater: the item has inventory or stock history.");
        }
    }
}
