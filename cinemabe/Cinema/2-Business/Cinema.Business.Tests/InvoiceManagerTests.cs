using Cinema.Business.DTO.Requests;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

public class InvoiceManagerTests
{
    private static readonly Guid Owner = Guid.NewGuid();

    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<IInvoiceStore> _storeMock = new();
    private readonly InvoiceManager _manager;

    public InvoiceManagerTests()
    {
        _uowMock.SetupGet(u => u.InvoiceStore).Returns(_storeMock.Object);
        _manager = new InvoiceManager(_uowMock.Object);
    }

    private static Invoice FullInvoice(Guid? userId = null)
    {
        var start = new DateTime(2026, 12, 6, 19, 30, 0);
        return new Invoice
        {
            Id = Guid.NewGuid(),
            UserId = userId ?? Owner,
            User = new User { Name = "Minh", Email = "minh@example.com" },
            InvoiceTickets = new List<InvoiceTicket>
            {
                new()
                {
                    SeatLabel = "A5",
                    Seat = new Seat { SeatGroupId = Guid.NewGuid() },
                    ShowTimeRoom = new ShowTimeRoom
                    {
                        ShowTime = new ShowTime { StartTime = start, Movie = new Movie { Title = "Dune" } },
                        Room = new Room { Name = "Room 1", Theater = new Theater { Name = "Cinema Q1" } },
                    },
                },
                new() { SeatLabel = "B1", Seat = new Seat() },
            },
            InvoiceFoodAndDrinks = new List<InvoiceFoodAndDrink>
            {
                new() { Quantity = 2, FoodAndDrink = new FoodAndDrink { Name = "Popcorn" } },
            },
        };
    }

    [Fact]
    public async Task GetMyInvoicesAsync_DefaultsPagingAndMapsTotals()
    {
        _storeMock.Setup(s => s.GetByUserAsync(Owner, 1, 10))
            .ReturnsAsync((new List<Invoice> { FullInvoice() }, 7));

        var result = await _manager.GetMyInvoicesAsync(Owner, new PagingSearchDTO { PageIndex = 0, PageSize = 0 });

        result.Page.Should().Be(1);
        result.CountPerPage.Should().Be(10);
        result.TotalCount.Should().Be(7);
        result.Results.Should().ContainSingle();
    }

    [Fact]
    public async Task GetInvoicesAsync_ParsesStatusAndDateFilters()
    {
        var from = new DateTime(2026, 12, 1);
        var to = new DateTime(2026, 12, 31);
        _storeMock.Setup(s => s.GetPagedAsync(InvoiceStatus.Paid, from, to, 2, 5, null))
            .ReturnsAsync((new List<Invoice>(), 0));
        var search = new PagingSearchDTO
        {
            PageIndex = 2,
            PageSize = 5,
            Filters = new Dictionary<string, string> { ["status"] = "Paid", ["from"] = "2026-12-01", ["to"] = "2026-12-31" },
        };

        var result = await _manager.GetInvoicesAsync(search);

        result.Page.Should().Be(2);
        result.CountPerPage.Should().Be(5);
        _storeMock.Verify(s => s.GetPagedAsync(InvoiceStatus.Paid, from, to, 2, 5, null), Times.Once);
    }

    [Fact]
    public async Task GetInvoicesAsync_NoFilters_UsesAdminDefaultPageSizeOf20()
    {
        _storeMock.Setup(s => s.GetPagedAsync(null, null, null, 1, 20, null)).ReturnsAsync((new List<Invoice>(), 0));

        var result = await _manager.GetInvoicesAsync(new PagingSearchDTO { PageIndex = 0, PageSize = 0 });

        result.CountPerPage.Should().Be(20);
        _storeMock.Verify(s => s.GetPagedAsync(null, null, null, 1, 20, null), Times.Once);
    }

    [Fact]
    public async Task GetByIdAsync_Unknown_ThrowsKeyNotFound()
    {
        var id = Guid.NewGuid();
        _storeMock.Setup(s => s.GetWithDetailsAsync(id)).ReturnsAsync((Invoice?)null);

        var act = () => _manager.GetByIdAsync(id, Owner, isAdmin: false);

        await act.Should().ThrowAsync<KeyNotFoundException>().WithMessage($"*{id}*");
    }

    [Fact]
    public async Task GetByIdAsync_AnotherUsersInvoice_IsForbiddenForANonAdmin()
    {
        var invoice = FullInvoice(userId: Guid.NewGuid());
        _storeMock.Setup(s => s.GetWithDetailsAsync(invoice.Id)).ReturnsAsync(invoice);

        var act = () => _manager.GetByIdAsync(invoice.Id, Owner, isAdmin: false);

        await act.Should().ThrowAsync<UnauthorizedAccessException>();
    }

    [Fact]
    public async Task GetByIdAsync_AnotherUsersInvoice_IsReadableByAnAdmin()
    {
        var invoice = FullInvoice(userId: Guid.NewGuid());
        _storeMock.Setup(s => s.GetWithDetailsAsync(invoice.Id)).ReturnsAsync(invoice);

        var dto = await _manager.GetByIdAsync(invoice.Id, Owner, isAdmin: true);

        dto.Id.Should().Be(invoice.Id);
    }

    [Fact]
    public async Task GetByIdAsync_Owner_GetsFlattenedTicketsAndFoods()
    {
        var invoice = FullInvoice();
        _storeMock.Setup(s => s.GetWithDetailsAsync(invoice.Id)).ReturnsAsync(invoice);

        var dto = await _manager.GetByIdAsync(invoice.Id, Owner, isAdmin: false);

        dto.UserName.Should().Be("Minh");
        dto.UserEmail.Should().Be("minh@example.com");
        dto.Foods.Should().ContainSingle().Which.FoodName.Should().Be("Popcorn");
        dto.Tickets.Should().HaveCount(2);
        var full = dto.Tickets[0];
        full.MovieTitle.Should().Be("Dune");
        full.TheaterName.Should().Be("Cinema Q1");
        full.RoomName.Should().Be("Room 1");
        full.SeatLabel.Should().Be("A5");
        full.SeatType.Should().Be("Double");
        var bare = dto.Tickets[1];
        bare.MovieTitle.Should().BeEmpty();
        bare.SeatType.Should().Be("Single");
    }

    [Fact]
    public async Task GetByIdAsync_InvoiceWithoutUserOrLines_MapsToEmptyDefaults()
    {
        var invoice = new Invoice { Id = Guid.NewGuid(), UserId = Owner, User = null! };
        _storeMock.Setup(s => s.GetWithDetailsAsync(invoice.Id)).ReturnsAsync(invoice);

        var dto = await _manager.GetByIdAsync(invoice.Id, Owner, isAdmin: false);

        dto.UserName.Should().BeEmpty();
        dto.UserEmail.Should().BeEmpty();
    }

    [Fact]
    public async Task GetTotalRevenueAsync_DelegatesToStore()
    {
        var from = new DateTime(2026, 12, 1);
        var to = new DateTime(2026, 12, 2);
        _storeMock.Setup(s => s.GetTotalRevenueAsync(from, to)).ReturnsAsync(123000d);

        (await _manager.GetTotalRevenueAsync(from, to)).Should().Be(123000d);
    }

    [Fact]
    public async Task GetRevenueByDayAsync_FillsMissingDaysWithZero()
    {
        var from = new DateTime(2026, 12, 1, 8, 0, 0);
        var to = new DateTime(2026, 12, 3, 8, 0, 0);
        _storeMock.Setup(s => s.GetRevenueByDayAsync(from, to))
            .ReturnsAsync(new Dictionary<DateTime, double> { [new DateTime(2026, 12, 2)] = 500d });

        var days = await _manager.GetRevenueByDayAsync(from, to);

        days.Select(d => d.Date).Should().Equal(new DateTime(2026, 12, 1), new DateTime(2026, 12, 2), new DateTime(2026, 12, 3));
        days.Select(d => d.Total).Should().Equal(0d, 500d, 0d);
    }

    [Fact]
    public async Task GetRevenueByMovieAsync_SortsDescendingByTotal()
    {
        var from = new DateTime(2026, 12, 1);
        var to = new DateTime(2026, 12, 2);
        _storeMock.Setup(s => s.GetRevenueByMovieAsync(from, to))
            .ReturnsAsync(new Dictionary<string, double> { ["Small"] = 10, ["Big"] = 90, ["Mid"] = 50 });

        var rows = await _manager.GetRevenueByMovieAsync(from, to);

        rows.Select(r => r.Name).Should().Equal("Big", "Mid", "Small");
    }

    [Fact]
    public async Task GetRevenueByTheaterAsync_SortsDescendingByTotal()
    {
        var from = new DateTime(2026, 12, 1);
        var to = new DateTime(2026, 12, 2);
        _storeMock.Setup(s => s.GetRevenueByTheaterAsync(from, to))
            .ReturnsAsync(new Dictionary<string, double> { ["Q1"] = 5, ["Q7"] = 70 });

        var rows = await _manager.GetRevenueByTheaterAsync(from, to);

        rows.Select(r => r.Name).Should().Equal("Q7", "Q1");
        rows[0].Total.Should().Be(70);
    }
}
