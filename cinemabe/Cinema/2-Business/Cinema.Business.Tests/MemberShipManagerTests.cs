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

public class MemberShipManagerTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<IMemberShipStore> _storeMock = new();
    private readonly List<MemberShip> _rows = new()
    {
        new MemberShip { Id = Guid.NewGuid(), Name = "Silver", MinPoints = 0, MaxPoints = 99 },
        new MemberShip { Id = Guid.NewGuid(), Name = "Gold", MinPoints = 100, MaxPoints = 499 },
    };
    private readonly MemberShipManager _manager;

    public MemberShipManagerTests()
    {
        _uowMock.SetupGet(u => u.MemberShipStore).Returns(_storeMock.Object);
        _storeMock.Setup(s => s.GetQuery()).Returns(() => _rows.AsQueryable());
        _storeMock.Setup(s => s.FilterQuery(It.IsAny<IQueryable<MemberShip>>(), It.IsAny<Expression<Func<MemberShip, bool>>>()))
            .Returns((IQueryable<MemberShip> q, Expression<Func<MemberShip, bool>> e) => q.Where(e));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<MemberShip>>(), It.IsAny<Expression<Func<MemberShip, string>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<MemberShip> q, Expression<Func<MemberShip, string>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<MemberShip>>(), It.IsAny<Expression<Func<MemberShip, int>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<MemberShip> q, Expression<Func<MemberShip, int>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.CountAsync(It.IsAny<IQueryable<MemberShip>>())).ReturnsAsync((IQueryable<MemberShip> q) => q.Count());
        _storeMock.Setup(s => s.AllPageAsync(It.IsAny<IQueryable<MemberShip>>(), It.IsAny<int>(), It.IsAny<int>()))
            .ReturnsAsync((IQueryable<MemberShip> q, int _, int _) => q.ToList());
        _manager = new MemberShipManager(_uowMock.Object);
    }

    private static PagingSearchDTO Filter(string key, string value)
    {
        return new PagingSearchDTO { Filters = new Dictionary<string, string> { [key] = value } };
    }

    [Fact]
    public async Task ExistsAsync_DelegatesToStore()
    {
        _storeMock.Setup(s => s.ExistsAsync(It.IsAny<Expression<Func<MemberShip, bool>>>())).ReturnsAsync(true);

        (await _manager.ExistsAsync(Guid.NewGuid())).Should().BeTrue();
    }

    [Theory]
    [InlineData(FilterKeys.Keyword, "old")]
    [InlineData("name", "old")]
    [InlineData("minPoints", "100")]
    public async Task GetAsync_Filter_NarrowsToGold(string key, string value)
    {
        var result = await _manager.GetAsync(Filter(key, value));

        result.Results.Select(r => r.Name).Should().Equal("Gold");
    }

    [Fact]
    public async Task GetAsync_NonNumericMinPoints_IsIgnored()
    {
        var result = await _manager.GetAsync(Filter("minPoints", "abc"));

        result.Results.Should().HaveCount(2);
    }

    [Fact]
    public async Task GetAsync_NullFiltersAndEmptyValue_ReturnEverything()
    {
        (await _manager.GetAsync(new PagingSearchDTO())).Results.Should().HaveCount(2);
        (await _manager.GetAsync(Filter("name", ""))).Results.Should().HaveCount(2);
    }

    [Theory]
    [InlineData("name", true, "Gold")]
    [InlineData("name", false, "Silver")]
    [InlineData("minPoints", true, "Silver")]
    [InlineData("maxPoints", false, "Gold")]
    [InlineData("unknown", true, "Silver")]
    public async Task GetAsync_Sort_OrdersRows(string field, bool ascending, string first)
    {
        var search = new PagingSearchDTO { Sort = new SortDTO { Field = field, Ascending = ascending } };

        var result = await _manager.GetAsync(search);

        result.Results.First().Name.Should().Be(first);
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((MemberShip?)null);

        var act = () => _manager.GetByIdAsync(id);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task GetByIdAsync_Known_MapsToDto()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[1].Id)).ReturnsAsync(_rows[1]);

        var dto = await _manager.GetByIdAsync(_rows[1].Id);

        dto.Name.Should().Be("Gold");
        dto.MinPoints.Should().Be(100);
    }

    [Fact]
    public async Task CreateAsync_PersistsEntityBuiltFromRequest()
    {
        var dto = await _manager.CreateAsync(new CreateMemberShipRequest { Name = "Platinum", MinPoints = 500, MaxPoints = 999 });

        dto.Name.Should().Be("Platinum");
        _storeMock.Verify(s => s.CreateAsync(It.Is<MemberShip>(e => e.MinPoints == 500 && e.MaxPoints == 999)), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_Unknown_ThrowsAndDoesNotWrite()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((MemberShip?)null);

        var act = () => _manager.UpdateAsync(new UpdateMemberShipRequest { Id = id, Name = "x" });

        await act.Should().ThrowAsync<KeyNotFoundException>();
        _storeMock.Verify(s => s.UpdateAsync(It.IsAny<MemberShip>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_Known_PatchesFieldsAndPersists()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[0].Id)).ReturnsAsync(_rows[0]);

        var dto = await _manager.UpdateAsync(new UpdateMemberShipRequest { Id = _rows[0].Id, Name = "Bronze", MinPoints = 0, MaxPoints = 49 });

        dto.Name.Should().Be("Bronze");
        dto.MaxPoints.Should().Be(49);
        _storeMock.Verify(s => s.UpdateAsync(_rows[0]), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_DelegatesToStoreById()
    {
        var id = Guid.NewGuid();

        await _manager.DeleteAsync(id);

        _storeMock.Verify(s => s.DeleteAsync(id), Times.Once);
    }
}
