using System.Linq.Expressions;
using Cinema.Business.DTO.Catalog;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Helpers;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

public class RoomTypeManagerTests
{
    private static readonly Guid TheaterA = Guid.NewGuid();
    private static readonly Guid TheaterB = Guid.NewGuid();

    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<IRoomTypeStore> _storeMock = new();
    private readonly Mock<IRoomTypePatronCategoryPriceStore> _priceStoreMock = new();
    private readonly List<RoomType> _rows = new()
    {
        new RoomType { Id = Guid.NewGuid(), TheaterId = TheaterA, Name = "IMAX" },
        new RoomType { Id = Guid.NewGuid(), TheaterId = TheaterB, Name = "Standard" },
    };
    private readonly RoomTypeManager _manager;

    public RoomTypeManagerTests()
    {
        _uowMock.SetupGet(u => u.RoomTypeStore).Returns(_storeMock.Object);
        _uowMock.SetupGet(u => u.RoomTypePatronCategoryPriceStore).Returns(_priceStoreMock.Object);
        _storeMock.Setup(s => s.GetQuery()).Returns(() => _rows.AsQueryable());
        _storeMock.Setup(s => s.FilterQuery(It.IsAny<IQueryable<RoomType>>(), It.IsAny<Expression<Func<RoomType, bool>>>()))
            .Returns((IQueryable<RoomType> q, Expression<Func<RoomType, bool>> e) => q.Where(e));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<RoomType>>(), It.IsAny<Expression<Func<RoomType, string>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<RoomType> q, Expression<Func<RoomType, string>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.CountAsync(It.IsAny<IQueryable<RoomType>>())).ReturnsAsync((IQueryable<RoomType> q) => q.Count());
        _storeMock.Setup(s => s.AllPageAsync(It.IsAny<IQueryable<RoomType>>(), It.IsAny<int>(), It.IsAny<int>()))
            .ReturnsAsync((IQueryable<RoomType> q, int _, int _) => q.ToList());
        _manager = new RoomTypeManager(_uowMock.Object);
    }

    private static PagingSearchDTO Filter(string key, string value)
    {
        return new PagingSearchDTO { Filters = new Dictionary<string, string> { [key] = value } };
    }

    private void Categories(params PatronCategory[] categories)
    {
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
    }

    [Fact]
    public async Task ExistsAsync_DelegatesToStore()
    {
        _storeMock.Setup(s => s.ExistsAsync(It.IsAny<Expression<Func<RoomType, bool>>>())).ReturnsAsync(true);

        (await _manager.ExistsAsync(Guid.NewGuid())).Should().BeTrue();
    }

    [Fact]
    public async Task GetAsync_KeywordFilter_MatchesName()
    {
        var result = await _manager.GetAsync(Filter(FilterKeys.Keyword, "MAX"));

        result.Results.Select(r => r.Name).Should().Equal("IMAX");
    }

    [Fact]
    public async Task GetAsync_TheaterFilter_RestrictsToThatTheater()
    {
        var result = await _manager.GetAsync(Filter(FilterKeys.TheaterId, TheaterB.ToString()));

        result.Results.Select(r => r.Name).Should().Equal("Standard");
    }

    [Fact]
    public async Task GetAsync_MalformedTheaterId_IsIgnored()
    {
        (await _manager.GetAsync(Filter(FilterKeys.TheaterId, "not-a-guid"))).Results.Should().HaveCount(2);
    }

    [Theory]
    [InlineData("name", false, "Standard")]
    [InlineData("name", true, "IMAX")]
    [InlineData("unknown", true, "IMAX")]
    public async Task GetAsync_Sort_OrdersRows(string field, bool ascending, string first)
    {
        var search = new PagingSearchDTO { Sort = new SortDTO { Field = field, Ascending = ascending } };

        (await _manager.GetAsync(search)).Results.First().Name.Should().Be(first);
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((RoomType?)null);

        var act = () => _manager.GetByIdAsync(id);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task GetByIdAsync_Known_MapsToDto()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[0].Id)).ReturnsAsync(_rows[0]);

        (await _manager.GetByIdAsync(_rows[0].Id)).Name.Should().Be("IMAX");
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(241)]
    public async Task CreateAsync_TurnoverBufferOutOfRange_ThrowsBeforeAnyWrite(int minutes)
    {
        var act = () => _manager.CreateAsync(new CreateRoomTypeRequest { TheaterId = TheaterA, Name = "x", TurnoverBufferMinutes = minutes });

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*between 0 and 240*");
        _uowMock.Verify(u => u.BeginTransactionAsync(), Times.Never);
        _storeMock.Verify(s => s.CreateAsync(It.IsAny<RoomType>()), Times.Never);
    }

    [Fact]
    public async Task CreateAsync_SeedsEveryActiveCategoryAtItsDefaultPrice_InOneTransaction()
    {
        var adult = new PatronCategory { Id = Guid.NewGuid(), TheaterId = TheaterA, Price = 90000, IsActive = true };
        var student = new PatronCategory { Id = Guid.NewGuid(), TheaterId = TheaterA, Price = 60000, IsActive = true };
        Categories(adult, student);
        List<RoomTypePatronCategoryPrice>? seeded = null;
        _priceStoreMock.Setup(s => s.CreateRangeAsync(It.IsAny<List<RoomTypePatronCategoryPrice>>()))
            .Callback((List<RoomTypePatronCategoryPrice> rows) => seeded = rows)
            .ReturnsAsync((List<RoomTypePatronCategoryPrice> rows) => rows);

        var dto = await _manager.CreateAsync(new CreateRoomTypeRequest { TheaterId = TheaterA, Name = "Gold class", TurnoverBufferMinutes = 15 });

        dto.Name.Should().Be("Gold class");
        seeded.Should().NotBeNull();
        seeded!.Select(r => (r.PatronCategoryId, r.Price)).Should().BeEquivalentTo(new[] { (adult.Id, 90000d), (student.Id, 60000d) });
        _uowMock.Verify(u => u.BeginTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Never);
    }

    [Fact]
    public async Task CreateAsync_NoActiveCategories_SkipsTheSeedInsert()
    {
        Categories();

        await _manager.CreateAsync(new CreateRoomTypeRequest { TheaterId = TheaterA, Name = "Bare" });

        _priceStoreMock.Verify(s => s.CreateRangeAsync(It.IsAny<List<RoomTypePatronCategoryPrice>>()), Times.Never);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task CreateAsync_WhenInsertFails_RollsBackAndRethrows()
    {
        Categories();
        _storeMock.Setup(s => s.CreateAsync(It.IsAny<RoomType>())).ThrowsAsync(new InvalidOperationException("boom"));

        var act = () => _manager.CreateAsync(new CreateRoomTypeRequest { TheaterId = TheaterA, Name = "x" });

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("boom");
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_BufferOutOfRange_Throws()
    {
        var act = () => _manager.UpdateAsync(new UpdateRoomTypeRequest { Id = _rows[0].Id, Name = "x", TurnoverBufferMinutes = 999 });

        await act.Should().ThrowAsync<InvalidOperationException>();
        _storeMock.Verify(s => s.UpdateAsync(It.IsAny<RoomType>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((RoomType?)null);

        var act = () => _manager.UpdateAsync(new UpdateRoomTypeRequest { Id = id, Name = "x" });

        await act.Should().ThrowAsync<KeyNotFoundException>();
    }

    [Fact]
    public async Task UpdateAsync_Known_PatchesFieldsAndPersists()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[0].Id)).ReturnsAsync(_rows[0]);

        var dto = await _manager.UpdateAsync(new UpdateRoomTypeRequest { Id = _rows[0].Id, TheaterId = TheaterA, Name = "IMAX Laser", SupportsThreeD = true, TurnoverBufferMinutes = 20 });

        dto.Name.Should().Be("IMAX Laser");
        _storeMock.Verify(s => s.UpdateAsync(_rows[0]), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_RemovesPriceOverridesFirst_ThenTheRoomType_InOneTransaction()
    {
        var id = Guid.NewGuid();
        var order = new List<string>();
        _priceStoreMock.Setup(s => s.DeleteByRoomTypeAsync(id)).Callback(() => order.Add("prices")).Returns(Task.CompletedTask);
        _storeMock.Setup(s => s.DeleteAsync(id)).Callback(() => order.Add("roomType")).ReturnsAsync(new RoomType());

        await _manager.DeleteAsync(id);

        order.Should().Equal("prices", "roomType");
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_WhenDeleteFails_RollsBackAndRethrows()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.DeleteAsync(id)).ThrowsAsync(new InvalidOperationException("fk"));

        var act = () => _manager.DeleteAsync(id);

        await act.Should().ThrowAsync<InvalidOperationException>();
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Never);
    }
}
