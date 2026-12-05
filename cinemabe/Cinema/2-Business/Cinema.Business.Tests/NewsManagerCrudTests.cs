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

public class NewsManagerCrudTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<INewsStore> _storeMock = new();
    private readonly List<News> _rows = new()
    {
        new News { Id = Guid.NewGuid(), Title = "Premiere", Author = "An", IsPublished = true, PublishedAt = new DateTime(2026, 1, 2) },
        new News { Id = Guid.NewGuid(), Title = "Draft", Author = null, IsPublished = false, PublishedAt = null },
    };
    private readonly NewsManager _manager;

    public NewsManagerCrudTests()
    {
        _uowMock.SetupGet(u => u.NewsStore).Returns(_storeMock.Object);
        _storeMock.Setup(s => s.GetQuery()).Returns(() => _rows.AsQueryable());
        _storeMock.Setup(s => s.FilterQuery(It.IsAny<IQueryable<News>>(), It.IsAny<Expression<Func<News, bool>>>()))
            .Returns((IQueryable<News> q, Expression<Func<News, bool>> e) => q.Where(e));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<News>>(), It.IsAny<Expression<Func<News, string>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<News> q, Expression<Func<News, string>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<News>>(), It.IsAny<Expression<Func<News, bool>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<News> q, Expression<Func<News, bool>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.OrderQuery(It.IsAny<IQueryable<News>>(), It.IsAny<Expression<Func<News, DateTime?>>>(), It.IsAny<bool>()))
            .Returns((IQueryable<News> q, Expression<Func<News, DateTime?>> k, bool asc) => asc ? q.OrderBy(k) : q.OrderByDescending(k));
        _storeMock.Setup(s => s.CountAsync(It.IsAny<IQueryable<News>>())).ReturnsAsync((IQueryable<News> q) => q.Count());
        _storeMock.Setup(s => s.AllPageAsync(It.IsAny<IQueryable<News>>(), It.IsAny<int>(), It.IsAny<int>()))
            .ReturnsAsync((IQueryable<News> q, int _, int _) => q.ToList());
        _manager = new NewsManager(_uowMock.Object);
    }

    private static PagingSearchDTO Filter(string key, string value)
    {
        return new PagingSearchDTO { Filters = new Dictionary<string, string> { [key] = value } };
    }

    [Fact]
    public async Task ExistsAsync_DelegatesToStore()
    {
        _storeMock.Setup(s => s.ExistsAsync(It.IsAny<Expression<Func<News, bool>>>())).ReturnsAsync(true);

        (await _manager.ExistsAsync(Guid.NewGuid())).Should().BeTrue();
    }

    [Theory]
    [InlineData(FilterKeys.Keyword, "Prem", "Premiere")]
    [InlineData("title", "Draf", "Draft")]
    [InlineData("author", "An", "Premiere")]
    [InlineData("isPublished", "false", "Draft")]
    public async Task GetAsync_Filter_NarrowsRows(string key, string value, string expected)
    {
        var result = await _manager.GetAsync(Filter(key, value));

        result.Results.Select(r => r.Title).Should().Equal(expected);
    }

    [Fact]
    public async Task GetAsync_NonBooleanIsPublished_IsIgnored()
    {
        (await _manager.GetAsync(Filter("isPublished", "maybe"))).Results.Should().HaveCount(2);
    }

    [Theory]
    [InlineData("title", true, "Draft")]
    [InlineData("title", false, "Premiere")]
    [InlineData("author", true, "Draft")]
    [InlineData("isPublished", true, "Draft")]
    [InlineData("publishedAt", true, "Draft")]
    [InlineData("unknown", true, "Premiere")]
    public async Task GetAsync_Sort_OrdersRows(string field, bool ascending, string first)
    {
        var search = new PagingSearchDTO { Sort = new SortDTO { Field = field, Ascending = ascending } };

        var result = await _manager.GetAsync(search);

        result.Results.First().Title.Should().Be(first);
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((News?)null);

        var act = () => _manager.GetByIdAsync(id);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task CreateAsync_PersistsEntityBuiltFromRequest()
    {
        var dto = await _manager.CreateAsync(new CreateNewsRequest { Title = "Fresh", Content = "Body", IsPublished = true });

        dto.Title.Should().Be("Fresh");
        _storeMock.Verify(s => s.CreateAsync(It.Is<News>(e => e.Title == "Fresh" && e.IsPublished)), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_Unknown_ThrowsAndDoesNotWrite()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((News?)null);

        var act = () => _manager.UpdateAsync(new UpdateNewsRequest { Id = id, Title = "x" });

        await act.Should().ThrowAsync<KeyNotFoundException>();
        _storeMock.Verify(s => s.UpdateAsync(It.IsAny<News>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_Known_PatchesFieldsAndPersists()
    {
        _storeMock.Setup(s => s.GetByIdAsync(_rows[1].Id)).ReturnsAsync(_rows[1]);

        var dto = await _manager.UpdateAsync(new UpdateNewsRequest { Id = _rows[1].Id, Title = "Now live", Content = "c", IsPublished = true });

        dto.Title.Should().Be("Now live");
        dto.IsPublished.Should().BeTrue();
        _storeMock.Verify(s => s.UpdateAsync(_rows[1]), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_DelegatesToStoreById()
    {
        var id = Guid.NewGuid();

        await _manager.DeleteAsync(id);

        _storeMock.Verify(s => s.DeleteAsync(id), Times.Once);
    }
}
