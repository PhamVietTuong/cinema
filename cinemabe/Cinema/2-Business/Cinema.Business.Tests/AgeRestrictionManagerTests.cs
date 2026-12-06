using System.Linq.Expressions;
using Cinema.Business.DTO.Catalog;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

public class AgeRestrictionManagerTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<IAgeRestrictionStore> _storeMock = new();
    private readonly AgeRestrictionManager _manager;

    public AgeRestrictionManagerTests()
    {
        _uowMock.SetupGet(u => u.AgeRestrictionStore).Returns(_storeMock.Object);
        _manager = new AgeRestrictionManager(_uowMock.Object);
    }

    [Fact]
    public async Task ExistsAsync_DelegatesToStore()
    {
        _storeMock.Setup(s => s.ExistsAsync(It.IsAny<Expression<Func<AgeRestriction, bool>>>())).ReturnsAsync(false);

        var result = await _manager.ExistsAsync(Guid.NewGuid());

        result.Should().BeFalse();
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((AgeRestriction?)null);

        var act = () => _manager.GetByIdAsync(id);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task GetByIdAsync_Known_MapsToDto()
    {
        var entity = new AgeRestriction { Id = Guid.NewGuid(), Code = "T16", Description = "16+", MinAge = 16 };
        _storeMock.Setup(s => s.GetByIdAsync(entity.Id)).ReturnsAsync(entity);

        var dto = await _manager.GetByIdAsync(entity.Id);

        dto.Code.Should().Be("T16");
        dto.MinAge.Should().Be(16);
    }

    [Fact]
    public async Task CreateAsync_PersistsEntityBuiltFromRequest()
    {
        var dto = await _manager.CreateAsync(new CreateAgeRestrictionRequest { Code = "T18", Description = "18+", MinAge = 18 });

        dto.Code.Should().Be("T18");
        dto.MinAge.Should().Be(18);
        _storeMock.Verify(s => s.CreateAsync(It.Is<AgeRestriction>(a => a.Code == "T18" && a.MinAge == 18)), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_Unknown_ThrowsKeyNotFoundAndDoesNotWrite()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((AgeRestriction?)null);

        var act = () => _manager.UpdateAsync(new UpdateAgeRestrictionRequest { Id = id, Code = "X", MinAge = 1 });

        await act.Should().ThrowAsync<KeyNotFoundException>();
        _storeMock.Verify(s => s.UpdateAsync(It.IsAny<AgeRestriction>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_Known_PatchesFieldsAndPersists()
    {
        var entity = new AgeRestriction { Id = Guid.NewGuid(), Code = "T13", Description = "13+", MinAge = 13 };
        _storeMock.Setup(s => s.GetByIdAsync(entity.Id)).ReturnsAsync(entity);

        var dto = await _manager.UpdateAsync(new UpdateAgeRestrictionRequest { Id = entity.Id, Code = "T13", Description = "13 and over", MinAge = 13 });

        dto.Description.Should().Be("13 and over");
        _storeMock.Verify(s => s.UpdateAsync(entity), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_DelegatesToStoreById()
    {
        var id = Guid.NewGuid();

        await _manager.DeleteAsync(id);

        _storeMock.Verify(s => s.DeleteAsync(id), Times.Once);
    }
}
