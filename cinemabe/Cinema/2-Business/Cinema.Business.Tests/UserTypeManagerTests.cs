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

public class UserTypeManagerTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<IUserTypeStore> _storeMock = new();
    private readonly List<UserType> _rows = new()
    {
        new UserType { Id = Guid.NewGuid(), Name = "Alpha" },
        new UserType { Id = Guid.NewGuid(), Name = "Beta" },
    };
    private readonly UserTypeManager _manager;

    public UserTypeManagerTests()
    {
        _uowMock.SetupGet(u => u.UserTypeStore).Returns(_storeMock.Object);
        _storeMock.Setup(s => s.GetQuery()).Returns(() => _rows.AsQueryable());
        _storeMock.Setup(s => s.FilterQuery(It.IsAny<IQueryable<UserType>>(), It.IsAny<Expression<Func<UserType, bool>>>()))
            .Returns((IQueryable<UserType> q, Expression<Func<UserType, bool>> e) => q.Where(e));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<UserType>>(), It.IsAny<Expression<Func<UserType, string>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<UserType> q, Expression<Func<UserType, string>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.CountAsync(It.IsAny<IQueryable<UserType>>()))
            .ReturnsAsync((IQueryable<UserType> q) => q.Count());
        _storeMock.Setup(s => s.AllPageAsync(It.IsAny<IQueryable<UserType>>(), It.IsAny<int>(), It.IsAny<int>()))
            .ReturnsAsync((IQueryable<UserType> q, int _, int _) => q.ToList());
        _manager = new UserTypeManager(_uowMock.Object);
    }

    [Fact]
    public async Task ExistsAsync_DelegatesToStore()
    {
        _storeMock.Setup(s => s.ExistsAsync(It.IsAny<Expression<Func<UserType, bool>>>())).ReturnsAsync(true);

        (await _manager.ExistsAsync(Guid.NewGuid())).Should().BeTrue();
    }

    [Fact]
    public async Task GetAsync_NoFilters_ReturnsEveryRow()
    {
        var result = await _manager.GetAsync(new PagingSearchDTO());

        result.Results.Select(r => r.Name).Should().BeEquivalentTo("Alpha", "Beta");
    }

    [Theory]
    [InlineData(FilterKeys.Keyword)]
    [InlineData("name")]
    public async Task GetAsync_NameFilter_NarrowsRows(string key)
    {
        var search = new PagingSearchDTO { Filters = new Dictionary<string, string> { [key] = "Alp" } };

        var result = await _manager.GetAsync(search);

        result.Results.Select(r => r.Name).Should().Equal("Alpha");
    }

    [Fact]
    public async Task GetAsync_EmptyFilterValue_IsIgnored()
    {
        var search = new PagingSearchDTO { Filters = new Dictionary<string, string> { ["name"] = "" } };

        var result = await _manager.GetAsync(search);

        result.Results.Should().HaveCount(2);
    }

    [Theory]
    [InlineData(true, "Alpha")]
    [InlineData(false, "Beta")]
    public async Task GetAsync_SortByName_OrdersRows(bool ascending, string first)
    {
        var search = new PagingSearchDTO { Sort = new SortDTO { Field = "name", Ascending = ascending } };

        var result = await _manager.GetAsync(search);

        result.Results.First().Name.Should().Be(first);
    }

    [Fact]
    public async Task GetAsync_UnknownSortField_KeepsStoreOrder()
    {
        var search = new PagingSearchDTO { Sort = new SortDTO { Field = "nope", Ascending = true } };

        var result = await _manager.GetAsync(search);

        result.Results.Select(r => r.Name).Should().Equal("Alpha", "Beta");
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((UserType?)null);

        var act = () => _manager.GetByIdAsync(id);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task GetByIdAsync_Known_MapsToDto()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[0].Id)).ReturnsAsync(_rows[0]);

        (await _manager.GetByIdAsync(_rows[0].Id)).Name.Should().Be("Alpha");
    }

    [Fact]
    public async Task CreateAsync_PersistsEntityBuiltFromRequest()
    {
        var dto = await _manager.CreateAsync(new CreateUserTypeRequest { Name = "Gamma" });

        dto.Name.Should().Be("Gamma");
        _storeMock.Verify(s => s.CreateAsync(It.Is<UserType>(e => e.Name == "Gamma")), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_Unknown_ThrowsAndDoesNotWrite()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((UserType?)null);

        var act = () => _manager.UpdateAsync(new UpdateUserTypeRequest { Id = id, Name = "x" });

        await act.Should().ThrowAsync<KeyNotFoundException>();
        _storeMock.Verify(s => s.UpdateAsync(It.IsAny<UserType>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_Known_PatchesNameAndPersists()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[0].Id)).ReturnsAsync(_rows[0]);

        var dto = await _manager.UpdateAsync(new UpdateUserTypeRequest { Id = _rows[0].Id, Name = "Renamed" });

        dto.Name.Should().Be("Renamed");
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
