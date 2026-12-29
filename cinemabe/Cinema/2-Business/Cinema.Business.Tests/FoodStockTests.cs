using System.Linq.Expressions;
using Cinema.Business.DTO.Catalog;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

/// <summary>Admin stock count (SetStockAsync): tracked flag + quantity, always mirrored by an Adjust ledger row.</summary>
public class FoodStockTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly FoodAndDrinkManager _foods;
    private readonly List<StockMovement> _movements = new();
    private static readonly Guid Admin = Guid.NewGuid();

    public FoodStockTests()
    {
        _foods = new FoodAndDrinkManager(_uowMock.Object);
        _uowMock.Setup(u => u.StockMovementStore.CreateRangeAsync(It.IsAny<List<StockMovement>>()))
            .Callback((List<StockMovement> m) => _movements.AddRange(m))
            .ReturnsAsync((List<StockMovement> m) => m);
        _uowMock.Setup(u => u.StockMovementStore.ExistsAsync(It.IsAny<Expression<Func<StockMovement, bool>>>()))
            .ReturnsAsync(false);
    }

    private FoodAndDrink Known(bool tracked = false, int onHand = 0, bool isCombo = false)
    {
        var food = new FoodAndDrink
        {
            Id = Guid.NewGuid(),
            TheaterId = Guid.NewGuid(),
            Name = "Popcorn",
            TrackInventory = tracked,
            QuantityOnHand = onHand,
            Kind = isCombo ? ProductKind.Combo : ProductKind.Food,
        };
        _uowMock.Setup(u => u.FoodAndDrinkStore.GetByIdAsync(food.Id)).ReturnsAsync(food);
        _uowMock.Setup(u => u.FoodAndDrinkStore.GetByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new Dictionary<Guid, FoodAndDrink> { [food.Id] = food });
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(food.Id, It.IsAny<int>()))
            .Callback((Guid _, int delta) => food.QuantityOnHand += delta)
            .ReturnsAsync(true);
        return food;
    }

    private static SetFoodStockRequest Req(FoodAndDrink food, bool track, int qty)
    {
        return new SetFoodStockRequest { FoodAndDrinkId = food.Id, TrackInventory = track, Quantity = qty };
    }

    [Fact]
    public async Task FirstCount_TurnsTrackingOn_AndRecordsOpeningBalance()
    {
        var food = Known();

        var result = await _foods.SetStockAsync(Req(food, true, 25), Admin);

        result.TrackInventory.Should().BeTrue();
        result.QuantityOnHand.Should().Be(25);
        _uowMock.Verify(u => u.FoodAndDrinkStore.UpdateAsync(It.Is<FoodAndDrink>(f => f.TrackInventory)), Times.Once);
        var m = _movements.Should().ContainSingle().Subject;
        m.Type.Should().Be(StockMovementType.Adjust);
        m.Quantity.Should().Be(25);
        m.ReasonCode.Should().Be(StockReasonCode.OpeningBalance);
        m.FoodAndDrinkId.Should().Be(food.Id);
        m.TheaterId.Should().Be(food.TheaterId);
        m.UserId.Should().Be(Admin);
        m.InvoiceId.Should().BeNull();
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task LaterCount_RecordsSignedDifference_AsStockCountCorrection()
    {
        var food = Known(tracked: true, onHand: 25);
        _uowMock.Setup(u => u.StockMovementStore.ExistsAsync(It.IsAny<Expression<Func<StockMovement, bool>>>())).ReturnsAsync(true);

        var result = await _foods.SetStockAsync(Req(food, true, 18), Admin);

        result.QuantityOnHand.Should().Be(18);
        var m = _movements.Should().ContainSingle().Subject;
        m.Quantity.Should().Be(-7);
        m.ReasonCode.Should().Be(StockReasonCode.StockCountCorrection);
        // Already tracked: the entity is not rewritten, only the relative quantity update runs.
        _uowMock.Verify(u => u.FoodAndDrinkStore.UpdateAsync(It.IsAny<FoodAndDrink>()), Times.Never);
    }

    [Fact]
    public async Task SameQuantity_WhileTracked_IsANoOp()
    {
        var food = Known(tracked: true, onHand: 10);

        await _foods.SetStockAsync(Req(food, true, 10), Admin);

        _movements.Should().BeEmpty();
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>()), Times.Never);
    }

    [Fact]
    public async Task TurnOff_KeepsQuantity_AndWritesNoMovement()
    {
        var food = Known(tracked: true, onHand: 10);

        var result = await _foods.SetStockAsync(Req(food, false, 999), Admin);

        result.TrackInventory.Should().BeFalse();
        result.QuantityOnHand.Should().Be(0);
        food.QuantityOnHand.Should().Be(10);
        _movements.Should().BeEmpty();
        _uowMock.Verify(u => u.FoodAndDrinkStore.UpdateAsync(It.Is<FoodAndDrink>(f => !f.TrackInventory)), Times.Once);
    }

    [Fact]
    public async Task Combo_CannotBeTracked()
    {
        var food = Known(isCombo: true);

        var act = () => _foods.SetStockAsync(Req(food, true, 5), Admin);

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*combo*");
        _movements.Should().BeEmpty();
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task NegativeQuantity_IsRejected_BeforeAnyWrite()
    {
        var food = Known();

        var act = () => _foods.SetStockAsync(Req(food, true, -1), Admin);

        await act.Should().ThrowAsync<InvalidOperationException>();
        _uowMock.Verify(u => u.BeginTransactionAsync(), Times.Never);
        _movements.Should().BeEmpty();
    }

    [Fact]
    public async Task UnknownItem_ThrowsNotFound_AndRollsBack()
    {
        var unknownId = Guid.NewGuid();
        _uowMock.Setup(u => u.FoodAndDrinkStore.GetByIdAsync(unknownId)).ReturnsAsync((FoodAndDrink?)null);

        var act = () => _foods.SetStockAsync(new SetFoodStockRequest { FoodAndDrinkId = unknownId, TrackInventory = true, Quantity = 1 }, Admin);

        await act.Should().ThrowAsync<KeyNotFoundException>();
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task ConcurrentSale_MakingDeltaInvalid_RollsBackWithoutLedgerRow()
    {
        var food = Known(tracked: true, onHand: 5);
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(food.Id, It.IsAny<int>())).ReturnsAsync(false);

        var act = () => _foods.SetStockAsync(Req(food, true, 0), Admin);

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*changed while saving*");
        _movements.Should().BeEmpty();
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task Delete_IsRefused_WhenTheItemHasStockHistory()
    {
        var food = Known(tracked: true, onHand: 3);
        _uowMock.Setup(u => u.ComboItemStore.GetCombosUsingAsync(food.Id)).ReturnsAsync(new List<(Guid ComboId, string ComboName)>());
        _uowMock.Setup(u => u.StockMovementStore.ExistsAsync(It.IsAny<Expression<Func<StockMovement, bool>>>())).ReturnsAsync(true);

        var act = () => _foods.DeleteAsync(food.Id);

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*stock history*");
        _uowMock.Verify(u => u.FoodAndDrinkStore.DeleteAsync(It.IsAny<Guid>()), Times.Never);
    }

    [Fact]
    public async Task Delete_Succeeds_WhenTheItemNeverHadStock()
    {
        var food = Known();
        _uowMock.Setup(u => u.ComboItemStore.GetCombosUsingAsync(food.Id)).ReturnsAsync(new List<(Guid ComboId, string ComboName)>());

        await _foods.DeleteAsync(food.Id);

        _uowMock.Verify(u => u.FoodAndDrinkStore.DeleteAsync(food.Id), Times.Once);
    }

    [Fact]
    public async Task GetStock_ReturnsExactQuantity_OnlyWhileTracked()
    {
        var tracked = Known(tracked: true, onHand: 42);
        (await _foods.GetStockAsync(tracked.Id)).QuantityOnHand.Should().Be(42);

        var untracked = Known(tracked: false, onHand: 42);
        var dto = await _foods.GetStockAsync(untracked.Id);
        dto.TrackInventory.Should().BeFalse();
        dto.QuantityOnHand.Should().Be(0);
    }
}
