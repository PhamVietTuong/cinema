using System.Linq.Expressions;
using Cinema.Business.DTO.Catalog;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

public class SeatTypeManagerTests
{
    private static readonly Guid Theater = Guid.NewGuid();

    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<ISeatTypeStore> _storeMock = new();
    private readonly SeatTypeManager _manager;

    public SeatTypeManagerTests()
    {
        _uowMock.SetupGet(u => u.SeatTypeStore).Returns(_storeMock.Object);
        _manager = new SeatTypeManager(_uowMock.Object);
    }

    private void ExistingKinds(params SeatKind[] kinds)
    {
        var existing = kinds.Select(k => new SeatType { TheaterId = Theater, Kind = k, Name = k.ToString() }).ToList();
        _storeMock.Setup(s => s.FindAsync(It.IsAny<Expression<Func<SeatType, bool>>>()))
            .ReturnsAsync(existing);
    }

    [Fact]
    public async Task ExistsAsync_DelegatesToStore()
    {
        _storeMock.Setup(s => s.ExistsAsync(It.IsAny<Expression<Func<SeatType, bool>>>())).ReturnsAsync(true);

        var result = await _manager.ExistsAsync(Guid.NewGuid());

        result.Should().BeTrue();
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((SeatType?)null);

        var act = () => _manager.GetByIdAsync(id);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task GetByIdAsync_Known_MapsToDto()
    {
        var entity = new SeatType { Id = Guid.NewGuid(), TheaterId = Theater, Kind = SeatKind.Double, Name = "Sweetbox", Color = "#EC4899" };
        _storeMock.Setup(s => s.GetByIdAsync(entity.Id)).ReturnsAsync(entity);

        var dto = await _manager.GetByIdAsync(entity.Id);

        dto.Id.Should().Be(entity.Id);
        dto.Name.Should().Be("Sweetbox");
    }

    [Fact]
    public async Task UpdateAsync_Unknown_ThrowsKeyNotFoundAndDoesNotWrite()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetByIdAsync(id)).ReturnsAsync((SeatType?)null);

        var act = () => _manager.UpdateAsync(new UpdateSeatTypeRequest { Id = id, TheaterId = Theater, Name = "x" });

        await act.Should().ThrowAsync<KeyNotFoundException>();
        _storeMock.Verify(s => s.UpdateAsync(It.IsAny<SeatType>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_Known_PatchesNameAndPersists()
    {
        var entity = new SeatType { Id = Guid.NewGuid(), TheaterId = Theater, Kind = SeatKind.Standard, Name = "Single" };
        _storeMock.Setup(s => s.GetByIdAsync(entity.Id)).ReturnsAsync(entity);
        _storeMock.Setup(s => s.UpdateAsync(entity)).ReturnsAsync(entity);

        var dto = await _manager.UpdateAsync(new UpdateSeatTypeRequest { Id = entity.Id, TheaterId = Theater, Name = "Standard plus" });

        dto.Name.Should().Be("Standard plus");
        _storeMock.Verify(s => s.UpdateAsync(entity), Times.Once);
    }

    [Fact]
    public async Task EnsureDefaultsAsync_NoneExist_CreatesStandardAndDouble()
    {
        ExistingKinds();

        await _manager.EnsureDefaultsAsync(Theater);

        _storeMock.Verify(s => s.CreateAsync(It.Is<SeatType>(t => t.Kind == SeatKind.Standard && t.TheaterId == Theater)), Times.Once);
        _storeMock.Verify(s => s.CreateAsync(It.Is<SeatType>(t => t.Kind == SeatKind.Double && t.TheaterId == Theater)), Times.Once);
    }

    [Fact]
    public async Task EnsureDefaultsAsync_StandardExists_CreatesOnlyDouble()
    {
        ExistingKinds(SeatKind.Standard);

        await _manager.EnsureDefaultsAsync(Theater);

        _storeMock.Verify(s => s.CreateAsync(It.Is<SeatType>(t => t.Kind == SeatKind.Standard)), Times.Never);
        _storeMock.Verify(s => s.CreateAsync(It.Is<SeatType>(t => t.Kind == SeatKind.Double)), Times.Once);
    }

    [Fact]
    public async Task EnsureDefaultsAsync_BothExist_IsIdempotent()
    {
        ExistingKinds(SeatKind.Standard, SeatKind.Double);

        await _manager.EnsureDefaultsAsync(Theater);

        _storeMock.Verify(s => s.CreateAsync(It.IsAny<SeatType>()), Times.Never);
    }
}
