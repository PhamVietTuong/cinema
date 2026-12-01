using Cinema.Business.Contracts.Exceptions;
using Cinema.Business.DTO.Auth;
using Cinema.Business.DTO.Requests;
using Cinema.Business.DTO.Staff;
using Cinema.Business.Managers;
using Cinema.Business.Security;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Moq;

namespace Cinema.Business.Tests;

public class StaffReportTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Guid _theaterA = Guid.NewGuid();
    private readonly Guid _theaterB = Guid.NewGuid();
    private SalesQuery? _lastQuery;

    private StaffReportManager Sut()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Business:TimeZoneId"] = "UTC",
            ["Business:DayCutoffHour"] = "6"
        }).Build();
        return new StaffReportManager(_uowMock.Object, config, TimeProvider.System);
    }

    private static StaffReportRequest Request(SalesGroupBy groupBy, params Guid[] theaters)
    {
        return new StaffReportRequest
        {
            From = new DateTime(2026, 10, 1),
            To = new DateTime(2026, 10, 3),
            GroupBy = groupBy,
            TheaterIds = theaters.ToList()
        };
    }

    private void SetupSales(SalesAggregates aggregates)
    {
        _uowMock.Setup(u => u.StaffReportStore.GetSalesAsync(It.IsAny<SalesQuery>()))
            .Callback<SalesQuery>(q => _lastQuery = q)
            .ReturnsAsync(aggregates);
    }

    private AuditLogSearchCriteria? _lastAuditCriteria;

    private void SetupAuditLog()
    {
        _uowMock.Setup(u => u.AuditLogStore.SearchAsync(It.IsAny<AuditLogSearchCriteria>()))
            .Callback<AuditLogSearchCriteria>(c => _lastAuditCriteria = c)
            .ReturnsAsync((new List<AuditLog>(), 0));
        _uowMock.Setup(u => u.UserStore.GetNamesByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new Dictionary<Guid, string>());
    }

    [Fact]
    public async Task AuditLog_BareDates_AreDaysOnTheTheaterClock_NotUtcDays()
    {
        // Regression (found by e2e staff-audit-log at 03:00 local): CreationTime is UTC, but "2026-12-02" means the 2nd on the
        // theater's clock (UTC+7), i.e. 2026-12-01 17:00 UTC through 2026-12-02 16:59:59.997 UTC. Compared as UTC days, an
        // action taken at 03:00 local (20:00 UTC on the 1st) was filed under the 1st and "today" showed nothing.
        SetupAuditLog();

        await Sut().GetAuditLogAsync(new PagingSearchDTO
        {
            Filters = new Dictionary<string, string> { ["from"] = "2026-12-02", ["to"] = "2026-12-02" },
        }, theaterIds: null);

        _lastAuditCriteria!.From.Should().Be(new DateTime(2026, 12, 1, 17, 0, 0));
        _lastAuditCriteria.To.Should().Be(new DateTime(2026, 12, 2, 16, 59, 59, 997));
    }

    [Fact]
    public async Task AuditLog_FilterWithATimeOfDay_IsPassedThroughUnchanged()
    {
        SetupAuditLog();

        await Sut().GetAuditLogAsync(new PagingSearchDTO
        {
            Filters = new Dictionary<string, string> { ["from"] = "2026-12-02 08:30:00" },
        }, theaterIds: null);

        _lastAuditCriteria!.From.Should().Be(new DateTime(2026, 12, 2, 8, 30, 0));
    }

    [Fact]
    public async Task Sales_ByDay_SplitsTicketAndFood_AndFillsEmptyDays()
    {
        SetupSales(new SalesAggregates
        {
            Sold = new List<SalesAggregateRow>
            {
                new() { DayKey = new DateTime(2026, 10, 1), InvoiceCount = 2, TicketAmount = 300, FoodAmount = 100, FinalAmount = 380, DiscountAmount = 20 },
                new() { DayKey = new DateTime(2026, 10, 3), InvoiceCount = 1, TicketAmount = 100, FoodAmount = 0, FinalAmount = 100 }
            }
        });

        var report = await Sut().GetSalesAsync(Request(SalesGroupBy.Day), null);

        report.Rows.Select(r => r.Key).Should().Equal("2026-10-01", "2026-10-02", "2026-10-03");
        var first = report.Rows[0];
        first.TicketRevenue.Should().Be(300);
        first.FoodRevenue.Should().Be(100);
        first.DiscountAmount.Should().Be(20);
        first.NetRevenue.Should().Be(380);
        report.Rows[1].NetRevenue.Should().Be(0);
        report.Totals.NetRevenue.Should().Be(480);
        report.Totals.TicketRevenue.Should().Be(400);
        report.Totals.InvoiceCount.Should().Be(3);
        // Business day window: 06:00 on the 1st through 06:00 on the 4th (UTC zone in this test).
        _lastQuery!.FromUtc.Should().Be(new DateTime(2026, 10, 1, 6, 0, 0));
        _lastQuery.ToUtc.Should().Be(new DateTime(2026, 10, 4, 6, 0, 0));
        _lastQuery.DayShiftMinutes.Should().Be(-360);
    }

    [Fact]
    public async Task Sales_ByMovie_LeavesFoodUnattributed_AndResolvesTitles()
    {
        var movieId = Guid.NewGuid();
        SetupSales(new SalesAggregates
        {
            Sold = new List<SalesAggregateRow> { new() { GuidKey = movieId, InvoiceCount = 4, TicketAmount = 400, FinalAmount = 400 } }
        });
        _uowMock.Setup(u => u.StaffReportStore.GetMovieTitlesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new Dictionary<Guid, string> { [movieId] = "Dune" });

        var report = await Sut().GetSalesAsync(Request(SalesGroupBy.Movie), null);

        report.Rows.Should().ContainSingle();
        report.Rows[0].Label.Should().Be("Dune");
        report.Rows[0].TicketRevenue.Should().Be(400);
        report.Rows[0].FoodRevenue.Should().BeNull();
        report.Rows[0].NetRevenue.Should().Be(400);
    }

    [Fact]
    public async Task Sales_ByPaymentMethod_UsesTenderNames()
    {
        SetupSales(new SalesAggregates
        {
            Sold = new List<SalesAggregateRow>
            {
                new() { IntKey = (int)PaymentTender.Cash, InvoiceCount = 2, FinalAmount = 150 },
                new() { IntKey = (int)PaymentTender.Card, InvoiceCount = 1, FinalAmount = 250 }
            }
        });

        var report = await Sut().GetSalesAsync(Request(SalesGroupBy.PaymentMethod), null);

        report.Rows.Select(r => r.Key).Should().Equal("Card", "Cash");
        report.Totals.NetRevenue.Should().Be(400);
        report.Totals.TicketRevenue.Should().BeNull();
    }

    [Fact]
    public async Task Sales_ByMovie_MovieLessRow_ReconcilesWithInvoiceTotals_AndCountsInvoicesOnce()
    {
        var movieId = Guid.NewGuid();
        SetupSales(new SalesAggregates
        {
            Sold = new List<SalesAggregateRow>
            {
                new() { GuidKey = movieId, InvoiceCount = 4, TicketAmount = 400, FinalAmount = 400 },
                new() { InvoiceCount = 1, FoodAmount = 150, DiscountAmount = 20, FinalAmount = 130 }
            },
            SoldInvoices = 5
        });
        _uowMock.Setup(u => u.StaffReportStore.GetMovieTitlesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new Dictionary<Guid, string> { [movieId] = "Dune" });

        var report = await Sut().GetSalesAsync(Request(SalesGroupBy.Movie), null);

        var noMovie = report.Rows.Single(r => r.Key.Length == 0);
        noMovie.FoodRevenue.Should().Be(150);
        noMovie.DiscountAmount.Should().Be(20);
        noMovie.NetRevenue.Should().Be(130);
        report.Rows.Single(r => r.Key.Length > 0).FoodRevenue.Should().BeNull();
        report.Totals.NetRevenue.Should().Be(530);
        report.Totals.InvoiceCount.Should().Be(5);
    }

    [Fact]
    public async Task Sales_ByPaymentMethod_TenderLessRow_ReconcilesWithInvoiceTotals()
    {
        SetupSales(new SalesAggregates
        {
            Sold = new List<SalesAggregateRow>
            {
                new() { IntKey = (int)PaymentTender.Cash, InvoiceCount = 2, FinalAmount = 150 },
                new() { InvoiceCount = 1, FinalAmount = 250 }
            },
            SoldInvoices = 3
        });

        var report = await Sut().GetSalesAsync(Request(SalesGroupBy.PaymentMethod), null);

        report.Rows.Select(r => r.Key).Should().Equal("", "Cash");
        report.Rows[0].Label.Should().Be("Unattributed");
        report.Totals.NetRevenue.Should().Be(400);
        report.Totals.InvoiceCount.Should().Be(3);
    }

    [Fact]
    public async Task Sales_ScopedCallerRequestingAnotherTheater_Throws403Exception()
    {
        var act = () => Sut().GetSalesAsync(Request(SalesGroupBy.Day, _theaterB), new[] { _theaterA });

        await act.Should().ThrowAsync<AccessDeniedException>();
        _uowMock.Verify(u => u.StaffReportStore.GetSalesAsync(It.IsAny<SalesQuery>()), Times.Never);
    }

    [Fact]
    public async Task Sales_MultiTheaterScope_WithoutRequestedTheaters_IsLimitedToScopedTheaters()
    {
        SetupSales(new SalesAggregates());

        await Sut().GetSalesAsync(Request(SalesGroupBy.Theater), new[] { _theaterA, _theaterB });

        _lastQuery!.TheaterIds.Should().BeEquivalentTo(new[] { _theaterA, _theaterB });
    }

    [Fact]
    public async Task Sales_EmptyScope_GetsEmptyReport_WithoutQuerying()
    {
        var report = await Sut().GetSalesAsync(Request(SalesGroupBy.Day), Array.Empty<Guid>());

        report.Rows.Should().BeEmpty();
        _uowMock.Verify(u => u.StaffReportStore.GetSalesAsync(It.IsAny<SalesQuery>()), Times.Never);
    }

    [Fact]
    public async Task Sales_RangeOver92Days_IsRejected()
    {
        var request = Request(SalesGroupBy.Day);
        request.To = request.From.AddDays(92);

        var act = () => Sut().GetSalesAsync(request, null);

        await act.Should().ThrowAsync<InvalidOperationException>();
    }

    [Fact]
    public async Task Sales_IssuesAFixedNumberOfStoreCalls_RegardlessOfRowCount()
    {
        var rows = Enumerable.Range(0, 500).Select(i => new SalesAggregateRow { GuidKey = Guid.NewGuid(), InvoiceCount = 1, FinalAmount = i }).ToList();
        SetupSales(new SalesAggregates { Sold = rows });
        _uowMock.Setup(u => u.UserStore.GetNamesByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>())).ReturnsAsync(new Dictionary<Guid, string>());

        await Sut().GetSalesAsync(Request(SalesGroupBy.Staff), null);

        _uowMock.Verify(u => u.StaffReportStore.GetSalesAsync(It.IsAny<SalesQuery>()), Times.Once);
        _uowMock.Verify(u => u.UserStore.GetNamesByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()), Times.Once);
    }

    [Fact]
    public async Task Occupancy_ComputesPerScreeningAndTotalRates()
    {
        _uowMock.Setup(u => u.StaffReportStore.GetOccupancyAsync(It.IsAny<OccupancyQuery>())).ReturnsAsync(new List<OccupancyRow>
        {
            new() { ShowTimeId = Guid.NewGuid(), SoldSeats = 30, ActiveSeats = 60 },
            new() { ShowTimeId = Guid.NewGuid(), SoldSeats = 0, ActiveSeats = 0 }
        });

        var report = await Sut().GetOccupancyAsync(Request(SalesGroupBy.Day), null);

        report.Rows[0].OccupancyRate.Should().Be(0.5);
        report.Rows[1].OccupancyRate.Should().Be(0);
        report.TotalSoldSeats.Should().Be(30);
        report.OccupancyRate.Should().Be(0.5);
    }

    [Fact]
    public async Task Kpis_ComputeAttachRateAndSpendPerHead()
    {
        _uowMock.Setup(u => u.StaffReportStore.GetKpiRawAsync(It.IsAny<SalesQuery>())).ReturnsAsync(new KpiRaw
        {
            SoldInvoices = 10,
            TicketInvoices = 8,
            TicketInvoicesAmount = 900,
            TicketInvoicesWithFood = 4,
            Tickets = 18
        });

        var kpis = await Sut().GetKpisAsync(Request(SalesGroupBy.Day), null);

        kpis.PaidInvoices.Should().Be(10);
        kpis.AttachRate.Should().Be(0.5);
        kpis.AverageSpendPerHead.Should().Be(50);
    }

    [Fact]
    public async Task Kpis_NoData_ReturnsZeros()
    {
        _uowMock.Setup(u => u.StaffReportStore.GetKpiRawAsync(It.IsAny<SalesQuery>())).ReturnsAsync(new KpiRaw());

        var kpis = await Sut().GetKpisAsync(Request(SalesGroupBy.Day), null);

        kpis.AttachRate.Should().Be(0);
        kpis.AverageSpendPerHead.Should().Be(0);
    }

}
