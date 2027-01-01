using Microsoft.Extensions.Configuration;
using System.Linq.Expressions;
using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Payments;
using Cinema.Business.DTO.Booking;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Managers;
using Cinema.Business.Notifications;
using Cinema.Business.Payments;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

[Trait("Req", "BR-SEAT-01")]
[Trait("Req", "BR-SEAT-02")]
[Trait("Req", "BR-PAY-05")]
public class BookingServiceTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly Mock<ISeatNotificationService> _seatNotificationsMock = new();
    private readonly BookingManager _sut;

    private static readonly Guid ShowTimeId1 = Guid.NewGuid();
    private static readonly Guid ShowTimeId2 = Guid.NewGuid();
    private static readonly Guid RoomId1     = Guid.NewGuid();
    private static readonly Guid RoomId2     = Guid.NewGuid();
    private static readonly Guid SeatId1     = Guid.NewGuid();
    private static readonly Guid SeatId5     = Guid.NewGuid();
    private static readonly Guid SeatId10    = Guid.NewGuid();
    private static readonly Guid SeatId11    = Guid.NewGuid();
    private static readonly Guid SeatId20    = Guid.NewGuid();
    private static readonly Guid SeatId21    = Guid.NewGuid();

    private static ShowTime OpenShowTime(Guid id, DateTime start, ProjectionForm form)
    {
        return new ShowTime
        {
            Id = id,
            StartTime = start,
            EndTime = start.AddHours(2),
            ProjectionForm = form,
            IsActive = true,
            Movie = new Movie { IsActive = true, AgeRestriction = new AgeRestriction { Code = "P", MinAge = 0 } }
        };
    }

    public BookingServiceTests()
    {
        var gateways = new PaymentGatewayResolver(new IPaymentGateway[] { new SandboxPaymentGateway() }, "Sandbox");
        _sut = new BookingManager(_uowMock.Object, gateways, new DevLogNotificationService(), new DevLogSmsNotificationService(), _seatNotificationsMock.Object,
            config: new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Booking:OnlineSalesCloseMinutesAfterStart"] = "5256000" }).Build());
        _uowMock.Setup(u => u.InvoiceStore.TryTransitionStatusAsync(It.IsAny<Guid>(), InvoiceStatus.Pending, It.IsAny<InvoiceStatus>())).ReturnsAsync(true);

        // Default: no RoomType price overrides for any category. Tests that care about an override
        // set this up explicitly.
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice>());
        // Default: no seats share a SeatGroupId (no pair-integrity concerns) unless a test overrides it.
        _uowMock.Setup(u => u.SeatStore.FindAsync(It.IsAny<Expression<Func<Seat, bool>>>()))
            .ReturnsAsync(new List<Seat>());
        // Default: theater has no configured SeatType kinds unless a test sets them up.
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(It.IsAny<Guid>()))
            .ReturnsAsync(new Dictionary<SeatKind, Guid>());
        // Default: no active patron categories in the theater unless a test sets them up.
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory>());
        // Default: no stock ledger rows (nothing sold) unless a test sets them up.
        _uowMock.Setup(u => u.StockMovementStore.GetNetSaleQuantitiesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<StockNetQuantity>());
        // Default: no auto-apply PromotionProgram candidates unless a test sets them up — keeps every
        // existing booking test's pricing on today's Discount-only path.
        _uowMock.Setup(u => u.PromotionProgramStore.GetAutoApplyCandidatesAsync(It.IsAny<DateOnly>()))
            .ReturnsAsync(new List<PromotionProgram>());
        _uowMock.Setup(u => u.HolidayStore.FindAsync(It.IsAny<Expression<Func<Holiday, bool>>>()))
            .ReturnsAsync(new List<Holiday>());
        // Default: a theater with the entity defaults.
        _uowMock.Setup(u => u.TheaterStore.GetByIdAsync(It.IsAny<Guid>()))
            .ReturnsAsync(new Theater());
        // Default: the program still has a free use, so the atomic reservation succeeds unless a test makes it fail.
        _uowMock.Setup(u => u.PromotionProgramStore.TryReserveUseAsync(It.IsAny<Guid>())).ReturnsAsync(true);
    }

    private static PagingSearchDTO SeatSearch(Guid showTimeId, Guid roomId)
    {
        return new()
        {
            Filters = new Dictionary<string, string>
            {
                ["showTimeId"] = showTimeId.ToString(),
                ["roomId"]     = roomId.ToString()
            }
        };
    }

    /// <summary>Sets up both the by-id lookup ComposeInvoiceAsync uses to validate requested seats and the
    /// whole-room lookup it uses to freeze each ticket's SeatLabel — the same seats, so both agree.</summary>
    private void SetupSeatsById(Dictionary<Guid, Seat> seats)
    {
        _uowMock.Setup(u => u.SeatStore.GetByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>())).ReturnsAsync(seats);
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(It.IsAny<Guid>())).ReturnsAsync(seats.Values.ToList());
    }

    [Fact]
    public async Task GetSeatsAsync_ReturnsAvailableStatus_WhenNotBookedOrLocked()
    {
        var seats = new List<Seat> { new() { Id = SeatId1, RowName = "A", ColIndex = 1 } };
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(RoomId1)).ReturnsAsync(seats);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1)).ReturnsAsync((ShowTimeRoom?)null);

        var result = await _sut.GetSeatsAsync(SeatSearch(ShowTimeId1, RoomId1));

        result.Results.Should().HaveCount(1);
        result.Results.First().Status.Should().Be(SeatStatus.Available);
        result.Results.First().IsDouble.Should().BeFalse();
    }

    [Fact]
    public async Task GetSeatsAsync_ReturnsOccupied_WhenSeatIsBooked()
    {
        var seats = new List<Seat> { new() { Id = SeatId5, RowName = "B", ColIndex = 2 } };
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(RoomId2)).ReturnsAsync(seats);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId2)).ReturnsAsync(new List<Guid> { SeatId5 });
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId2)).ReturnsAsync((ShowTimeRoom?)null);

        var result = await _sut.GetSeatsAsync(SeatSearch(ShowTimeId1, RoomId2));

        result.Results.First().Status.Should().Be(SeatStatus.Occupied);
    }

    [Fact]
    public async Task GetSeatsAsync_IsDouble_DerivedFromSeatGroupId()
    {
        var groupId = Guid.NewGuid();
        var seats = new List<Seat> { new() { Id = SeatId1, RowName = "A", ColIndex = 1, SeatGroupId = groupId } };
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(RoomId1)).ReturnsAsync(seats);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1)).ReturnsAsync((ShowTimeRoom?)null);

        var result = await _sut.GetSeatsAsync(SeatSearch(ShowTimeId1, RoomId1));

        result.Results.First().IsDouble.Should().BeTrue();
    }

    [Fact]
    public async Task GetSeatsAsync_BlockedSeatIsLeftOut_ButStillCountsTowardDisplayNumbers()
    {
        var blockedId = Guid.NewGuid();
        var groupId = Guid.NewGuid();
        var seats = new List<Seat>
        {
            new() { Id = blockedId, RowName = "C", ColIndex = 1, IsActive = false },
            new() { Id = SeatId1, RowName = "C", ColIndex = 2, SeatGroupId = groupId, IsActive = true },
            new() { Id = SeatId5, RowName = "C", ColIndex = 3, SeatGroupId = groupId, IsActive = true },
            new() { Id = SeatId10, RowName = "C", ColIndex = 4, IsActive = true },
        };
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(RoomId1)).ReturnsAsync(seats);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1)).ReturnsAsync((ShowTimeRoom?)null);

        var result = await _sut.GetSeatsAsync(SeatSearch(ShowTimeId1, RoomId1));

        result.Results.Should().HaveCount(3);
        result.Results.Should().NotContain(s => s.Id == blockedId);
        result.Results.Single(s => s.Id == SeatId1).DisplayNumber.Should().Be(2);
        result.Results.Single(s => s.Id == SeatId5).DisplayNumber.Should().Be(2);
        result.Results.Single(s => s.Id == SeatId10).DisplayNumber.Should().Be(3);
    }

    [Fact]
    public async Task GetSeatsAsync_AisleCell_IsAisleTrueWithNoNumberOrPrice_AndFollowingSeatNumberedCorrectly()
    {
        var aisleId = Guid.NewGuid();
        var seats = new List<Seat>
        {
            new() { Id = SeatId1, RowName = "C", ColIndex = 1 },
            new() { Id = aisleId, RowName = "C", ColIndex = 2, Kind = SeatKind.Aisle },
            new() { Id = SeatId5, RowName = "C", ColIndex = 3 },
        };
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(RoomId1)).ReturnsAsync(seats);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1)).ReturnsAsync((ShowTimeRoom?)null);

        var result = await _sut.GetSeatsAsync(SeatSearch(ShowTimeId1, RoomId1));

        var aisle = result.Results.Single(s => s.Id == aisleId);
        aisle.IsAisle.Should().BeTrue();
        aisle.DisplayNumber.Should().Be(0);
        aisle.Price.Should().Be(0);
        aisle.IsDouble.Should().BeFalse();
        result.Results.Single(s => s.Id == SeatId5).DisplayNumber.Should().Be(2);
    }

    // ── Full pricing formula (via GetShowTimePricesAsync) ───────────────────────

    /// <summary>RoomTypePatronCategoryPrice is now the RoomType's allow-list: a category with no row
    /// is not offered there at all. This sets up "every given category is included, at its own
    /// theater-wide Price" so tests that aren't specifically exercising the allow-list can still book
    /// any category, matching the old "unrestricted" default behavior.</summary>
    private void AllowAllCategories(Guid roomTypeId, IEnumerable<PatronCategory> categories)
    {
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(categories.Select(c => new RoomTypePatronCategoryPrice
            {
                RoomTypeId       = roomTypeId,
                PatronCategoryId = c.Id,
                Price            = c.Price,
            }).ToList());
    }

    private void SetupPricingContext(
        Guid theaterId, Guid roomTypeId, Guid showTimeId, Guid roomId, int basePrice,
        DateTime startTime, ProjectionForm projectionForm,
        IReadOnlyList<Holiday>? holidays = null,
        IReadOnlyList<TimeSlot>? timeSlots = null,
        IReadOnlyList<TicketPrice>? ticketPrices = null,
        RoomType? roomType = null,
        IReadOnlyList<PatronCategory>? categories = null,
        IReadOnlyDictionary<SeatKind, Guid>? kindMap = null,
        IReadOnlyList<HolidayTimeSlotPrice>? holidaySlotPrices = null)
    {
        var slotPriceRows = holidaySlotPrices ?? new List<HolidayTimeSlotPrice>();
        _uowMock.Setup(u => u.HolidayTimeSlotPriceStore.FindAsync(It.IsAny<Expression<Func<HolidayTimeSlotPrice, bool>>>()))
            .ReturnsAsync((Expression<Func<HolidayTimeSlotPrice, bool>> predicate) => slotPriceRows.Where(predicate.Compile()).ToList());
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(showTimeId, roomId))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = showTimeId, RoomId = roomId, BasePrice = basePrice, ShowTime = OpenShowTime(showTimeId, startTime, projectionForm), Room = new Room { Id = roomId, TheaterId = theaterId, Status = RoomStatus.Active, Theater = new Theater { Id = theaterId, IsActive = true } } });
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(roomId))
            .ReturnsAsync(new Room { Id = roomId, TheaterId = theaterId, RoomTypeId = roomTypeId });
        _uowMock.Setup(u => u.ShowTimeStore.GetByIdAsync(showTimeId))
            .ReturnsAsync(new ShowTime { Id = showTimeId, StartTime = startTime, ProjectionForm = projectionForm });
        if (roomType != null)
        {
            _uowMock.Setup(u => u.RoomTypeStore.GetByIdAsync(roomTypeId)).ReturnsAsync(roomType);
        }
        _uowMock.Setup(u => u.HolidayStore.FindAsync(It.IsAny<Expression<Func<Holiday, bool>>>()))
            .ReturnsAsync(holidays ?? new List<Holiday>());
        SetupHolidayExists(holidays ?? new List<Holiday>());
        _uowMock.Setup(u => u.TimeSlotStore.FindAsync(It.IsAny<Expression<Func<TimeSlot, bool>>>()))
            .ReturnsAsync(timeSlots ?? new List<TimeSlot>());
        _uowMock.Setup(u => u.TicketPriceStore.FindAsync(It.IsAny<Expression<Func<TicketPrice, bool>>>()))
            .ReturnsAsync(ticketPrices ?? new List<TicketPrice>());
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(kindMap ?? new Dictionary<SeatKind, Guid>());
        var categoryList = categories ?? new List<PatronCategory>();
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categoryList);
        AllowAllCategories(roomTypeId, categoryList);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_FullFormula_MatchesWorkedExample()
    {
        // Deluxe/IMAX room, holiday, 19:00 slot, 3D. Adult Standard: theater-wide 90 000, RoomType
        // override 120 000. TicketPrice slot factor 1.2. ThreeDSurcharge 40 000. BasePrice surcharge
        // 30 000 (a manual per-showtime new-release premium).
        var theaterId   = Guid.NewGuid();
        var roomTypeId  = Guid.NewGuid();
        var timeSlotId  = Guid.NewGuid();
        var seatTypeId  = Guid.NewGuid();
        var adultId     = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 30000,
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.ThreeD,
            roomType: new RoomType { Id = roomTypeId, ThreeDSurcharge = 40000 },
            timeSlots: new List<TimeSlot> { new() { Id = timeSlotId, TheaterId = theaterId, StartTime = "17:00", EndTime = "23:00" } },
            ticketPrices: new List<TicketPrice> { new() { TheaterId = theaterId, RoomTypeId = roomTypeId, TimeSlotId = timeSlotId, DayOfWeek = DayOfWeek.Monday, PriceMultiplier = 1.2 } },
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 90000, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice> { new() { RoomTypeId = roomTypeId, PatronCategoryId = adultId, Price = 120000 } });

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        // 120000 x 1.2 + 40000 + 30000 = 214000
        result.Single().Price.Should().Be(214000);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_Holiday_OverridesWeekdayMatrixRow()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var timeSlotId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            // 2026-01-01 is a Thursday.
            startTime: new DateTime(2026, 1, 1, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            holidays: new List<Holiday> { new() { Date = new DateOnly(2026, 1, 1), PriceMultiplier = 1.5 } },
            timeSlots: new List<TimeSlot> { new() { Id = timeSlotId, TheaterId = theaterId, StartTime = "18:00", EndTime = "22:00" } },
            ticketPrices: new List<TicketPrice> { new() { TheaterId = theaterId, RoomTypeId = roomTypeId, TimeSlotId = timeSlotId, DayOfWeek = DayOfWeek.Thursday, PriceMultiplier = 2 } },
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 100, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        // Holiday wins outright over the weekday matrix row: 100 x 1.5 = 150, NOT 100 x 2.
        result.Single().Price.Should().Be(150);
        _uowMock.Verify(u => u.TicketPriceStore.FindAsync(It.IsAny<Expression<Func<TicketPrice, bool>>>()), Times.Never);
    }

    // 2026-01-01 (Thursday) with an evening slot 18:00-22:00 and a late-night slot 22:00-24:00 (wrapping
    // is not supported, so the late slot ends at 23:59). Holiday default 1.5.
    private async Task<List<ShowTimePriceDTO>> PriceOnHolidayAsync(
        int hour, IReadOnlyList<HolidayTimeSlotPrice> slotPrices, Guid holidayId, Guid eveningSlotId, Guid lateSlotId)
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: new DateTime(2026, 1, 1, hour, 0, 0), projectionForm: ProjectionForm.TwoD,
            holidays: new List<Holiday> { new() { Id = holidayId, Name = "Tet", Date = new DateOnly(2026, 1, 1), PriceMultiplier = 1.5 } },
            timeSlots: new List<TimeSlot>
            {
                new() { Id = eveningSlotId, TheaterId = theaterId, StartTime = "18:00", EndTime = "22:00" },
                new() { Id = lateSlotId, TheaterId = theaterId, StartTime = "22:00", EndTime = "23:59" },
            },
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 100, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId },
            holidaySlotPrices: slotPrices);

        return await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_HolidaySlotRow_OverridesHolidayDefault()
    {
        var holidayId = Guid.NewGuid();
        var evening   = Guid.NewGuid();
        var late      = Guid.NewGuid();
        var rows = new List<HolidayTimeSlotPrice>
        {
            new() { HolidayId = holidayId, TimeSlotId = evening, PriceMultiplier = 2 },
            new() { HolidayId = holidayId, TimeSlotId = late, PriceMultiplier = 1.1 },
        };

        var evening19 = await PriceOnHolidayAsync(19, rows, holidayId, evening, late);
        var late23    = await PriceOnHolidayAsync(23, rows, holidayId, evening, late);

        // Each slot of the same holiday carries its own factor: 100 x 2 and 100 x 1.1, not 100 x 1.5.
        evening19.Single().Price.Should().Be(200);
        late23.Single().Price.Should().BeApproximately(110, 0.001);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_HolidaySlotWithoutRow_FallsBackToHolidayDefault()
    {
        var holidayId = Guid.NewGuid();
        var evening   = Guid.NewGuid();
        var late      = Guid.NewGuid();
        // Only the evening slot is overridden; the late slot has no row.
        var rows = new List<HolidayTimeSlotPrice> { new() { HolidayId = holidayId, TimeSlotId = evening, PriceMultiplier = 2 } };

        var late23 = await PriceOnHolidayAsync(23, rows, holidayId, evening, late);

        late23.Single().Price.Should().Be(150);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_HolidaySlotRowOfAnotherHoliday_IsIgnored()
    {
        var holidayId = Guid.NewGuid();
        var evening   = Guid.NewGuid();
        var late      = Guid.NewGuid();
        var rows = new List<HolidayTimeSlotPrice> { new() { HolidayId = Guid.NewGuid(), TimeSlotId = evening, PriceMultiplier = 3 } };

        var evening19 = await PriceOnHolidayAsync(19, rows, holidayId, evening, late);

        evening19.Single().Price.Should().Be(150);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_HolidayFactor_AppliedWhenNoMatrixRow()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: new DateTime(2026, 1, 1, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            holidays: new List<Holiday> { new() { Date = new DateOnly(2026, 1, 1), PriceMultiplier = 1.5 } },
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 100, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Single().Price.Should().Be(150);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_WeekdayRow_OnlyMatchingDayApplies()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var timeSlotId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        var rows = new List<TicketPrice>
        {
            new() { TheaterId = theaterId, RoomTypeId = roomTypeId, TimeSlotId = timeSlotId, DayOfWeek = DayOfWeek.Monday, PriceMultiplier = 1.2 },
            new() { TheaterId = theaterId, RoomTypeId = roomTypeId, TimeSlotId = timeSlotId, DayOfWeek = DayOfWeek.Friday, PriceMultiplier = 1.5 },
        };

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            // 2026-03-02 is a Monday.
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            timeSlots: new List<TimeSlot> { new() { Id = timeSlotId, TheaterId = theaterId, StartTime = "18:00", EndTime = "22:00" } },
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 100, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        _uowMock.Setup(u => u.TicketPriceStore.FindAsync(It.IsAny<Expression<Func<TicketPrice, bool>>>()))
            .ReturnsAsync((Expression<Func<TicketPrice, bool>> predicate) => rows.Where(predicate.Compile()).ToList());

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Single().Price.Should().Be(120);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_NoRowForDay_FactorIsOne()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var timeSlotId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        var rows = new List<TicketPrice>
        {
            new() { TheaterId = theaterId, RoomTypeId = roomTypeId, TimeSlotId = timeSlotId, DayOfWeek = DayOfWeek.Friday, PriceMultiplier = 1.5 },
        };

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            // 2026-03-02 is a Monday; only a Friday row exists.
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            timeSlots: new List<TimeSlot> { new() { Id = timeSlotId, TheaterId = theaterId, StartTime = "18:00", EndTime = "22:00" } },
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 100, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        _uowMock.Setup(u => u.TicketPriceStore.FindAsync(It.IsAny<Expression<Func<TicketPrice, bool>>>()))
            .ReturnsAsync((Expression<Func<TicketPrice, bool>> predicate) => rows.Where(predicate.Compile()).ToList());

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Single().Price.Should().Be(100);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_RoomTypeOverride_BeatsTheaterWideDefault()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 90000, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice> { new() { RoomTypeId = roomTypeId, PatronCategoryId = adultId, Price = 120000 } });

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Single().Price.Should().Be(120000);
    }

    [Fact]
    public async Task GetShowTimePricesAsync_RoomTypeOffersOnlyCategoriesWithARow()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();
        var studentId  = Guid.NewGuid();
        var seniorId   = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            categories: new List<PatronCategory>
            {
                new() { Id = adultId,   TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult",   Price = 90000, IsActive = true },
                new() { Id = studentId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Student", Price = 65000, IsActive = true },
                new() { Id = seniorId,  TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Senior",  Price = 50000, IsActive = true },
            },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        // This room type's allow-list has rows for Adult and Student only — Senior has none, so even
        // though Senior exists theater-wide, this room type must not offer it at all.
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice>
            {
                new() { RoomTypeId = roomTypeId, PatronCategoryId = adultId,   Price = 90000 },
                new() { RoomTypeId = roomTypeId, PatronCategoryId = studentId, Price = 65000 },
            });

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Select(r => r.PatronCategoryName).Should().BeEquivalentTo(new[] { "Adult", "Student" });
    }

    [Fact]
    public async Task GetShowTimePricesAsync_RoomTypeWithNoRows_OffersNothing()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            categories: new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 90000, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        // Zero rows for this room type: it offers NOTHING — no fallback to the theater-wide default.
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice>());

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Should().BeEmpty();
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsCategoryNotIncludedInRoomType()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();
        var seniorId   = Guid.NewGuid();
        var seat       = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory>
            {
                new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 90000, IsActive = true },
                new() { Id = seniorId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Senior", Price = 50000, IsActive = true },
            });
        // Only Adult is in this room type's allow-list, so Senior is not offered here at all.
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice> { new() { RoomTypeId = roomTypeId, PatronCategoryId = adultId, Price = 90000 } });
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "H", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = seniorId } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*patron category*");
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsAnyCategory_WhenRoomTypeHasNoRows()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var adultId    = Guid.NewGuid();
        var seat       = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = 90000, IsActive = true } });
        // No rows at all for this room type — it offers nothing, so even Adult is rejected.
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice>());
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "I", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = adultId } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*patron category*");
    }

    [Fact]
    public async Task GetShowTimePricesAsync_DoublePrice_IndependentlyConfigured_NotDerivedFromStandard()
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var doubleType   = Guid.NewGuid();
        var adultStd     = Guid.NewGuid();
        var adultDbl     = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: new DateTime(2026, 3, 2, 19, 0, 0), projectionForm: ProjectionForm.TwoD,
            categories: new List<PatronCategory>
            {
                new() { Id = adultStd, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = 90000, IsActive = true },
                new() { Id = adultDbl, TheaterId = theaterId, SeatTypeId = doubleType,   Name = "Adult", Price = 170000, IsActive = true },
            },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType, [SeatKind.Double] = doubleType });

        var result = await _sut.GetShowTimePricesAsync(ShowTimeId1, RoomId1);

        result.Single(p => p.Kind == SeatKind.Standard).Price.Should().Be(90000);
        result.Single(p => p.Kind == SeatKind.Double).Price.Should().Be(170000);
    }

    // ── CreateBookingAsync ───────────────────────────────────────────────────────

    [Fact]
    public async Task CreateBookingAsync_RejectsSeatHeldByAnotherConnection()
    {
        var userId   = Guid.NewGuid();
        var heldSeat = Guid.NewGuid();   // unique id so the static lock store isn't shared with other tests
        _sut.LockSeat(ShowTimeId1, RoomId1, heldSeat, "other-conn");

        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = ShowTimeId1, RoomId = RoomId1, BasePrice = 100, ShowTime = OpenShowTime(ShowTimeId1, new DateTime(2026, 3, 2, 19, 0, 0), default), Room = new Room { Id = RoomId1, Status = RoomStatus.Active, Theater = new Theater { IsActive = true } } });
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(It.IsAny<Guid>())).ReturnsAsync((Room?)null);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        SetupSeatsById(new Dictionary<Guid, Seat> { [heldSeat] = new() { Id = heldSeat, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = heldSeat } },
            ConnectionId  = "my-conn",           // booker's own connection differs from the holder's
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(userId, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*held by another user*");

        _seatNotificationsMock.Verify(
            n => n.NotifySeatsBookedAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<IReadOnlyList<Guid>>()),
            Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsBlockedSeat()
    {
        var seat = Guid.NewGuid();
        SetupBaselineBookingMocks(Guid.NewGuid(), Guid.NewGuid(), ShowTimeId1, RoomId1, 100);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "Z", ColIndex = 1, IsActive = false } });

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId = RoomId1,
            Seats = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = Guid.NewGuid() } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*blocked*");
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsAisleSeat()
    {
        var seat = Guid.NewGuid();
        SetupBaselineBookingMocks(Guid.NewGuid(), Guid.NewGuid(), ShowTimeId1, RoomId1, 100);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "Z", ColIndex = 1, Kind = SeatKind.Aisle } });

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId = RoomId1,
            Seats = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = Guid.NewGuid() } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*aisle*");
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsSeatFromAnotherRoom()
    {
        var seat = Guid.NewGuid();
        SetupBaselineBookingMocks(Guid.NewGuid(), Guid.NewGuid(), ShowTimeId1, RoomId1, 100);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId2, RowName = "Y", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId = RoomId1,
            Seats = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = Guid.NewGuid() } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*does not belong to this room*");
    }

    [Theory]
    [InlineData(RoomStatus.Maintenance)]
    [InlineData(RoomStatus.Inactive)]
    public async Task CreateBookingAsync_RejectsRoomThatIsNotActive(RoomStatus status)
    {
        SetupBaselineBookingMocks(Guid.NewGuid(), Guid.NewGuid(), ShowTimeId1, RoomId1, 100);
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = ShowTimeId1, RoomId = RoomId1, BasePrice = 100, ShowTime = OpenShowTime(ShowTimeId1, new DateTime(2026, 3, 2, 19, 0, 0), default), Room = new Room { Id = RoomId1, Status = status, Theater = new Theater { IsActive = true } } });

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId = RoomId1,
            Seats = new List<BookingSeatItem> { new() { SeatId = Guid.NewGuid(), PatronCategoryId = Guid.NewGuid() } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*not open for booking*");
    }

    // ── Patron category pricing ─────────────────────────────────────────────────

    private void SetupBaselineBookingMocks(Guid theaterId, Guid roomTypeId, Guid showTimeId, Guid roomId, int basePrice)
    {
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(showTimeId, roomId))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = showTimeId, RoomId = roomId, BasePrice = basePrice, ShowTime = OpenShowTime(showTimeId, new DateTime(2026, 3, 2, 19, 0, 0), default), Room = new Room { Id = roomId, TheaterId = theaterId, Status = RoomStatus.Active, Theater = new Theater { Id = theaterId, IsActive = true } } });
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(roomId))
            .ReturnsAsync(new Room { Id = roomId, TheaterId = theaterId, RoomTypeId = roomTypeId });
        _uowMock.Setup(u => u.ShowTimeStore.GetByIdAsync(showTimeId))
            .ReturnsAsync(new ShowTime { Id = showTimeId, StartTime = new DateTime(2026, 3, 2, 19, 0, 0) });
        _uowMock.Setup(u => u.HolidayStore.FindAsync(It.IsAny<Expression<Func<Holiday, bool>>>()))
            .ReturnsAsync(new List<Holiday>());
        _uowMock.Setup(u => u.TimeSlotStore.FindAsync(It.IsAny<Expression<Func<TimeSlot, bool>>>()))
            .ReturnsAsync(new List<TimeSlot>());
        _uowMock.Setup(u => u.TicketPriceStore.FindAsync(It.IsAny<Expression<Func<TicketPrice, bool>>>()))
            .ReturnsAsync(new List<TicketPrice>());
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(showTimeId, roomId)).ReturnsAsync(new List<Guid>());
        _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>())).ReturnsAsync((Invoice i) => i);
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(It.IsAny<Guid>())).ReturnsAsync((User?)null);
    }

    [Fact]
    public async Task CreateBookingAsync_UsesResolvedPatronCategoryPricePerSeat()
    {
        var theaterId   = Guid.NewGuid();
        var roomTypeId  = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var seatA       = Guid.NewGuid();
        var seatB       = Guid.NewGuid();
        var adultId     = Guid.NewGuid();
        var studentId   = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId,   TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult",   Price = 100, IsActive = true },
            new() { Id = studentId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Student", Price = 75,  IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat>
        {
            [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "A", ColIndex = 1 },
            [seatB] = new() { Id = seatB, RoomId = RoomId1, RowName = "A", ColIndex = 2 },
        });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats = new List<BookingSeatItem>
            {
                new() { SeatId = seatA, PatronCategoryId = adultId },
                new() { SeatId = seatB, PatronCategoryId = studentId },
            },
            PaymentMethod = "Sandbox",
        };

        var result = await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        result.Tickets.Should().HaveCount(2);
        result.Tickets.First(t => t.SeatLabel == "A1").Price.Should().Be(100);
        result.Tickets.First(t => t.SeatLabel == "A1").PatronCategory.Should().Be("Adult");
        result.Tickets.First(t => t.SeatLabel == "A2").Price.Should().Be(75);
        result.Tickets.First(t => t.SeatLabel == "A2").PatronCategory.Should().Be("Student");
        result.TotalAmount.Should().Be(175);
        result.FinalAmount.Should().Be(175);
    }

    [Fact]
    public async Task CreateBookingAsync_TwoConcurrentBookingsForSameSeat_OnlyOneSucceeds()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var seatA      = Guid.NewGuid();
        var adultId    = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = 100, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        // Stateful "DB": the booked-seat read reflects earlier inserts. The delay after the read widens the
        // check-then-insert window, so without the per-showtime+room gate both requests would pass the check.
        var bookedSeats = new List<Guid>();
        var bookedLock = new object();
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1))
            .Returns(async () =>
            {
                List<Guid> snapshot;
                lock (bookedLock)
                {
                    snapshot = bookedSeats.ToList();
                }
                await Task.Delay(100);
                return snapshot;
            });
        _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()))
            .ReturnsAsync((Invoice i) =>
            {
                lock (bookedLock)
                {
                    foreach (var t in i.InvoiceTickets)
                    {
                        bookedSeats.Add(t.SeatId);
                    }
                }
                return i;
            });

        CreateBookingRequest NewRequest()
        {
            return new CreateBookingRequest
            {
                ShowTimeId    = ShowTimeId1,
                RoomId        = RoomId1,
                Seats         = new List<BookingSeatItem> { new() { SeatId = seatA, PatronCategoryId = adultId } },
                PaymentMethod = "Sandbox",
            };
        }

        var attempts = await Task.WhenAll(
            Task.Run(async () => await Attempt(Guid.NewGuid(), NewRequest())),
            Task.Run(async () => await Attempt(Guid.NewGuid(), NewRequest())));

        attempts.Count(a => a == null).Should().Be(1, "exactly one booking may win the seat");
        var loser = attempts.Single(a => a != null);
        loser.Should().BeOfType<InvalidOperationException>().Which.Message.Should().Contain("already booked");
        bookedSeats.Should().ContainSingle().Which.Should().Be(seatA);

        async Task<Exception?> Attempt(Guid userId, CreateBookingRequest request)
        {
            try
            {
                await _sut.CreateBookingAsync(userId, request);
                return null;
            }
            catch (Exception e)
            {
                return e;
            }
        }
    }

    [Fact]
    public async Task CreateBookingAsync_ConcurrentBookingsWithOverlappingSeatSets_AreAllOrNothing()
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var adultId      = Guid.NewGuid();
        var seat1 = Guid.NewGuid();
        var seat2 = Guid.NewGuid();
        var seat3 = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = 100, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat>
        {
            [seat1] = new() { Id = seat1, RoomId = RoomId1, RowName = "A", ColIndex = 1 },
            [seat2] = new() { Id = seat2, RoomId = RoomId1, RowName = "A", ColIndex = 2 },
            [seat3] = new() { Id = seat3, RoomId = RoomId1, RowName = "A", ColIndex = 3 },
        });

        var bookedSeats = new List<Guid>();
        var bookedLock = new object();
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1))
            .Returns(async () =>
            {
                List<Guid> snapshot;
                lock (bookedLock)
                {
                    snapshot = bookedSeats.ToList();
                }
                await Task.Delay(100);
                return snapshot;
            });
        _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()))
            .ReturnsAsync((Invoice i) =>
            {
                lock (bookedLock)
                {
                    foreach (var t in i.InvoiceTickets)
                    {
                        bookedSeats.Add(t.SeatId);
                    }
                }
                return i;
            });

        CreateBookingRequest RequestFor(params Guid[] seatIds)
        {
            return new CreateBookingRequest
            {
                ShowTimeId    = ShowTimeId1,
                RoomId        = RoomId1,
                Seats         = seatIds.Select(id => new BookingSeatItem { SeatId = id, PatronCategoryId = adultId }).ToList(),
                PaymentMethod = "Sandbox",
            };
        }

        async Task<Exception?> Attempt(CreateBookingRequest request)
        {
            try
            {
                await _sut.CreateBookingAsync(Guid.NewGuid(), request);
                return null;
            }
            catch (Exception e)
            {
                return e;
            }
        }

        // A takes {1,2}, B takes {2,3}: they collide on seat 2.
        var results = await Task.WhenAll(
            Task.Run(() => Attempt(RequestFor(seat1, seat2))),
            Task.Run(() => Attempt(RequestFor(seat2, seat3))));

        results.Count(r => r == null).Should().Be(1, "exactly one of the overlapping bookings may win");
        // All-or-nothing: the winner holds both of its seats; the loser holds none (seat 3 or seat 1 stays free).
        bookedSeats.Should().HaveCount(2);
        bookedSeats.Should().OnlyHaveUniqueItems();
        bookedSeats.Should().Contain(seat2);
    }

    [Fact]
    public async Task CreateBookingAsync_RedeemsPoints_UsesTheaterLoyaltyOverrideRate()
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var seatA        = Guid.NewGuid();
        var adultId      = Guid.NewGuid();
        var customerId   = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = 100000, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        var customer = new User { Id = customerId, Points = 50 };
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.UserStore.TryDeductPointsAsync(customerId, It.IsAny<int>())).ReturnsAsync(true);
        _uowMock.Setup(u => u.UserStore.UpdateAsync(customer)).ReturnsAsync(customer);
        // Theater A overrides the global default: 1 point = 2,000 VND here.
        _uowMock.Setup(u => u.LoyaltySettingStore.GetOverrideAsync(theaterId))
            .ReturnsAsync(new LoyaltySetting { TheaterId = theaterId, PointsPerUnit = 1000, PointValueVnd = 2000 });

        var request = new CreateBookingRequest
        {
            ShowTimeId      = ShowTimeId1,
            RoomId          = RoomId1,
            Seats           = new List<BookingSeatItem> { new() { SeatId = seatA, PatronCategoryId = adultId } },
            PointsToRedeem  = 5,
            PaymentMethod   = "Sandbox",
        };

        var result = await _sut.CreateBookingAsync(customerId, request);

        result.PointsRedeemed.Should().Be(5);
        result.DiscountAmount.Should().Be(10000);
        result.FinalAmount.Should().Be(90000);
        // Points are spent through one atomic conditional UPDATE, never by a read-modify-write on the entity.
        _uowMock.Verify(u => u.UserStore.TryDeductPointsAsync(customerId, 5), Times.Once);
        customer.Points.Should().Be(50);
    }

    [Fact]
    public async Task ConfirmPaymentAsync_CreditsPoints_UsesTheaterLoyaltyOverrideRate()
    {
        var theaterId  = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        var invoice = new Invoice
        {
            Id          = Guid.NewGuid(),
            UserId      = customerId,
            TheaterId   = theaterId,
            Status      = InvoiceStatus.Pending,
            FinalAmount = 100000,
            PaymentMethod = "Sandbox",
        };
        var customer = new User { Id = customerId, Points = 0 };
        _uowMock.Setup(u => u.InvoiceStore.GetByIdAsync(invoice.Id)).ReturnsAsync(invoice);
        _uowMock.Setup(u => u.InvoiceStore.UpdateAsync(invoice)).ReturnsAsync(invoice);
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.UserStore.UpdateAsync(customer)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.MemberShipStore.FindAsync(It.IsAny<Expression<Func<MemberShip, bool>>>()))
            .ReturnsAsync(new List<MemberShip>());
        _uowMock.Setup(u => u.SaveChangesAsync()).ReturnsAsync(1);
        // Theater A overrides the global default: 1 point per 500 VND earned here.
        _uowMock.Setup(u => u.LoyaltySettingStore.GetOverrideAsync(theaterId))
            .ReturnsAsync(new LoyaltySetting { TheaterId = theaterId, PointsPerUnit = 500, PointValueVnd = 500 });

        var confirmed = await _sut.ConfirmPaymentAsync(customerId, invoice.Id, "SANDBOX-REF");

        confirmed.Should().BeTrue();
        customer.Points.Should().Be(200); // 100000 / 500
    }

    [Fact]
    public async Task ConfirmPaymentAsync_CreditsPoints_FallsBackToGlobalDefaultWhenNoOverride()
    {
        var theaterId  = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        var invoice = new Invoice
        {
            Id          = Guid.NewGuid(),
            UserId      = customerId,
            TheaterId   = theaterId,
            Status      = InvoiceStatus.Pending,
            FinalAmount = 100000,
            PaymentMethod = "Sandbox",
        };
        var customer = new User { Id = customerId, Points = 0 };
        _uowMock.Setup(u => u.InvoiceStore.GetByIdAsync(invoice.Id)).ReturnsAsync(invoice);
        _uowMock.Setup(u => u.InvoiceStore.UpdateAsync(invoice)).ReturnsAsync(invoice);
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.UserStore.UpdateAsync(customer)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.MemberShipStore.FindAsync(It.IsAny<Expression<Func<MemberShip, bool>>>()))
            .ReturnsAsync(new List<MemberShip>());
        _uowMock.Setup(u => u.SaveChangesAsync()).ReturnsAsync(1);
        // No setting row for the theater -> LoyaltyRates' built-in default (1000 VND = 1 point).
        _uowMock.Setup(u => u.LoyaltySettingStore.GetOverrideAsync(theaterId)).ReturnsAsync((LoyaltySetting?)null);

        var confirmed = await _sut.ConfirmPaymentAsync(customerId, invoice.Id, "SANDBOX-REF");

        confirmed.Should().BeTrue();
        customer.Points.Should().Be(100); // 100000 / 1000 (hardcoded default)
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsSeatWithNoPatronCategory()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seat       = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 100);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "B", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = null } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*patron category is required*");
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsUnknownPatronCategory()
    {
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seat       = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 100);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "C", ColIndex = 1 } });
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory>());

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = Guid.NewGuid() } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*patron category*");
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsInactivePatronCategory()
    {
        var theaterId   = Guid.NewGuid();
        var roomTypeId  = Guid.NewGuid();
        var seat        = Guid.NewGuid();
        var categoryId  = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 100);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "D", ColIndex = 1 } });
        // Inactive categories are filtered out of the pricing context entirely (IsActive == true in
        // the query), so an inactive category id simply never resolves.
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory>());

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = categoryId } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*patron category*");
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsPatronCategoryNotEligibleForSeatKind()
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var doubleType   = Guid.NewGuid();
        var seat         = Guid.NewGuid();
        var studentId    = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 100);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType, [SeatKind.Double] = doubleType });
        // Student only has a Standard row — no Double row exists, so this category cannot book a
        // double seat at all (this IS the entire eligibility rule).
        var categories = new List<PatronCategory> { new() { Id = studentId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Student", Price = 65, IsActive = true } };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        var groupId = Guid.NewGuid();
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "E", ColIndex = 1, SeatGroupId = groupId } });
        _uowMock.Setup(u => u.SeatStore.FindAsync(It.IsAny<Expression<Func<Seat, bool>>>()))
            .ReturnsAsync(new List<Seat> { new() { Id = seat, RoomId = RoomId1, RowName = "E", ColIndex = 1, SeatGroupId = groupId } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = studentId } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*not available for the selected patron category*");
    }

    [Fact]
    public async Task CreateBookingAsync_AllowsDoubleSeat_WhenCategoryHasDoubleRow()
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var doubleType   = Guid.NewGuid();
        var seatA        = Guid.NewGuid();
        var seatB        = Guid.NewGuid();
        var adultId      = Guid.NewGuid();
        var groupId      = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Double] = doubleType });
        var categories = new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = doubleType, Name = "Adult", Price = 170, IsActive = true } };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat>
        {
            [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "F", ColIndex = 1, SeatGroupId = groupId },
            [seatB] = new() { Id = seatB, RoomId = RoomId1, RowName = "F", ColIndex = 2, SeatGroupId = groupId },
        });
        _uowMock.Setup(u => u.SeatStore.FindAsync(It.IsAny<Expression<Func<Seat, bool>>>()))
            .ReturnsAsync(new List<Seat>
            {
                new() { Id = seatA, RoomId = RoomId1, RowName = "F", ColIndex = 1, SeatGroupId = groupId },
                new() { Id = seatB, RoomId = RoomId1, RowName = "F", ColIndex = 2, SeatGroupId = groupId },
            });

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId     = RoomId1,
            Seats = new List<BookingSeatItem>
            {
                new() { SeatId = seatA, PatronCategoryId = adultId },
                new() { SeatId = seatB, PatronCategoryId = adultId },
            },
            PaymentMethod = "Sandbox",
        };

        var result = await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        // 170 is the price for the whole couple seat, split across its two physical tickets.
        result.Tickets.Should().HaveCount(2);
        result.Tickets.Should().AllSatisfy(t => t.SeatType.Should().Be("Double"));
        result.Tickets.Sum(t => t.Price).Should().Be(170);
        result.TotalAmount.Should().Be(170);
        // Both halves of the double seat share one row-position number — not "F1"/"F2".
        result.Tickets.Should().AllSatisfy(t => t.SeatLabel.Should().Be("F1"));
    }

    [Fact]
    public async Task CreateBookingAsync_FreezesSeatLabel_DoubleSeatSharesOneNumberWithFollowingSingle()
    {
        // Row C: single (col 1), double (cols 2-3), single (col 4) — buying the double plus the
        // trailing single must freeze "C2" (both double halves) and "C3" (not "C4").
        var theaterId  = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var doubleType = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var otherSeat  = Guid.NewGuid();
        var seatA      = Guid.NewGuid();
        var seatB      = Guid.NewGuid();
        var seatD      = Guid.NewGuid();
        var adultDoubleId = Guid.NewGuid();
        var adultStandardId = Guid.NewGuid();
        var groupId    = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Double] = doubleType, [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultDoubleId, TheaterId = theaterId, SeatTypeId = doubleType, Name = "Adult", Price = 170, IsActive = true },
            new() { Id = adultStandardId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = 90, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        // The whole room's layout (including the untouched col-1 single) is needed to number the row.
        var roomSeats = new Dictionary<Guid, Seat>
        {
            [otherSeat] = new() { Id = otherSeat, RoomId = RoomId1, RowName = "C", ColIndex = 1 },
            [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "C", ColIndex = 2, SeatGroupId = groupId },
            [seatB] = new() { Id = seatB, RoomId = RoomId1, RowName = "C", ColIndex = 3, SeatGroupId = groupId },
            [seatD] = new() { Id = seatD, RoomId = RoomId1, RowName = "C", ColIndex = 4 },
        };
        SetupSeatsById(roomSeats);
        _uowMock.Setup(u => u.SeatStore.FindAsync(It.IsAny<Expression<Func<Seat, bool>>>()))
            .ReturnsAsync(new List<Seat> { roomSeats[seatA], roomSeats[seatB] });

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId     = RoomId1,
            Seats = new List<BookingSeatItem>
            {
                new() { SeatId = seatA, PatronCategoryId = adultDoubleId },
                new() { SeatId = seatB, PatronCategoryId = adultDoubleId },
                new() { SeatId = seatD, PatronCategoryId = adultStandardId },
            },
            PaymentMethod = "Sandbox",
        };

        var result = await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        result.Tickets.Should().HaveCount(3);
        result.Tickets.Where(t => t.SeatType == "Double").Should().HaveCount(2).And.AllSatisfy(t => t.SeatLabel.Should().Be("C2"));
        result.Tickets.Should().ContainSingle(t => t.SeatType == "Single" && t.SeatLabel == "C3");
    }

    [Fact]
    public async Task CreateBookingAsync_RejectsBookingOnlyOneSeatOfAPair()
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var doubleType   = Guid.NewGuid();
        var seatA        = Guid.NewGuid();
        var seatB        = Guid.NewGuid();
        var adultId      = Guid.NewGuid();
        var groupId      = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Double] = doubleType });
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory> { new() { Id = adultId, TheaterId = theaterId, SeatTypeId = doubleType, Name = "Adult", Price = 170, IsActive = true } });
        // Only seatA is requested, but the DB shows seatA+seatB share a group — seatB is missing.
        SetupSeatsById(new Dictionary<Guid, Seat> { [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "G", ColIndex = 1, SeatGroupId = groupId } });
        _uowMock.Setup(u => u.SeatStore.FindAsync(It.IsAny<Expression<Func<Seat, bool>>>()))
            .ReturnsAsync(new List<Seat>
            {
                new() { Id = seatA, RoomId = RoomId1, RowName = "G", ColIndex = 1, SeatGroupId = groupId },
                new() { Id = seatB, RoomId = RoomId1, RowName = "G", ColIndex = 2, SeatGroupId = groupId },
            });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seatA, PatronCategoryId = adultId } },
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*booked together with its partner*");
    }

    [Fact]
    public void LockSeat_SeatBecomesLocked()
    {
        _sut.LockSeat(ShowTimeId1, RoomId1, SeatId10, "conn-abc");

        _sut.IsSeatLocked(ShowTimeId1, RoomId1, SeatId10).Should().BeTrue();
    }

    [Fact]
    public void LockSeat_WhenAnotherConnectionHoldsIt_IsRefusedAndTheHolderKeepsIt()
    {
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "first", Guid.NewGuid()).Should().BeTrue();

        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "second", Guid.NewGuid()).Should().BeFalse("a live hold is not stolen");

        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat, excludeConnectionId: "second").Should().BeTrue();
    }

    [Fact]
    public async Task LockSeat_ManyConnectionsAtOnce_ExactlyOneWins()
    {
        // Regression (found by performance/k6/seat-hub.js): check-then-take let several viewers all "win" one seat.
        var seat = Guid.NewGuid();
        using var start = new ManualResetEventSlim(false);
        var winners = 0;

        var tasks = Enumerable.Range(0, 64).Select(i => Task.Run(() =>
        {
            start.Wait();
            if (_sut.LockSeat(ShowTimeId1, RoomId1, seat, $"conn-{i}", Guid.NewGuid()))
            {
                Interlocked.Increment(ref winners);
            }
        })).ToArray();
        start.Set();
        await Task.WhenAll(tasks);

        winners.Should().Be(1);
    }

    [Fact]
    public void UnlockSeat_SeatBecomesUnlocked()
    {
        _sut.LockSeat(ShowTimeId1, RoomId1, SeatId11, "conn-xyz");
        _sut.UnlockSeat(ShowTimeId1, RoomId1, SeatId11, "conn-xyz");

        _sut.IsSeatLocked(ShowTimeId1, RoomId1, SeatId11).Should().BeFalse();
    }

    [Fact]
    public void IsSeatLocked_ExcludeOwnConnection_ReturnsFalse()
    {
        _sut.LockSeat(ShowTimeId2, RoomId1, SeatId20, "my-conn");

        _sut.IsSeatLocked(ShowTimeId2, RoomId1, SeatId20, excludeConnectionId: "my-conn").Should().BeFalse();
    }

    [Fact]
    public void IsSeatLocked_OtherConnection_ReturnsTrue()
    {
        _sut.LockSeat(ShowTimeId2, RoomId1, SeatId21, "other-conn");

        _sut.IsSeatLocked(ShowTimeId2, RoomId1, SeatId21, excludeConnectionId: "my-conn").Should().BeTrue();
    }

    [Fact]
    public async Task CreateBookingAsync_NoConnectionId_RejectsSeatHeldByAnyone()
    {
        // A11: a direct API call without a connection id must not steal a seat someone is actively holding.
        var heldSeat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, heldSeat, "other-conn");

        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = ShowTimeId1, RoomId = RoomId1, BasePrice = 100, ShowTime = OpenShowTime(ShowTimeId1, new DateTime(2026, 3, 2, 19, 0, 0), default), Room = new Room { Id = RoomId1, Status = RoomStatus.Active, Theater = new Theater { IsActive = true } } });
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(It.IsAny<Guid>())).ReturnsAsync((Room?)null);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        SetupSeatsById(new Dictionary<Guid, Seat> { [heldSeat] = new() { Id = heldSeat, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = heldSeat } },
            ConnectionId  = null,
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*held by another user*");
    }

    [Fact]
    public async Task CreateBookingAsync_ReplayingTheHoldersConnectionIdUnderAnotherAccount_IsRejected()
    {
        // The connection id is visible to every viewer of the room. Presenting the holder's id from a different
        // account must neither pass the hold check nor release the victim's lock.
        var victim   = Guid.NewGuid();
        var attacker = Guid.NewGuid();
        var heldSeat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, heldSeat, "victim-conn", victim);

        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(ShowTimeId1, RoomId1))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = ShowTimeId1, RoomId = RoomId1, BasePrice = 100, ShowTime = OpenShowTime(ShowTimeId1, new DateTime(2026, 3, 2, 19, 0, 0), default), Room = new Room { Id = RoomId1, Status = RoomStatus.Active, Theater = new Theater { IsActive = true } } });
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(It.IsAny<Guid>())).ReturnsAsync((Room?)null);
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(ShowTimeId1, RoomId1)).ReturnsAsync(new List<Guid>());
        SetupSeatsById(new Dictionary<Guid, Seat> { [heldSeat] = new() { Id = heldSeat, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        var request = new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = heldSeat } },
            ConnectionId  = "victim-conn",
            PaymentMethod = "Sandbox",
        };

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(attacker, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*held by another user*");
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, heldSeat).Should().BeTrue("the victim's hold must survive");
    }

    [Fact]
    public void IsSeatLocked_ExcludesTheHoldOnlyWhenConnectionAndUserBothMatch()
    {
        var owner = Guid.NewGuid();
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "conn", owner);

        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat, "conn", owner).Should().BeFalse();
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat, "conn", Guid.NewGuid()).Should().BeTrue();
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat, "conn", null).Should().BeTrue();
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat, "other", owner).Should().BeTrue();
    }

    [Fact]
    public void UnlockSeat_BySameConnectionIdButAnotherUser_KeepsTheLock()
    {
        var owner = Guid.NewGuid();
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "conn", owner);

        _sut.UnlockSeat(ShowTimeId1, RoomId1, seat, "conn", Guid.NewGuid()).Should().BeFalse();
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeTrue();
        _sut.UnlockSeat(ShowTimeId1, RoomId1, seat, "conn", owner).Should().BeTrue();
    }

    [Fact]
    public void UnlockSeat_ByOtherConnection_KeepsTheLockAndReportsNoRelease()
    {
        // A18: a non-owner's unlock must not release the seat, and must not be reported as a release.
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "owner");

        _sut.UnlockSeat(ShowTimeId1, RoomId1, seat, "intruder").Should().BeFalse();
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeTrue();

        _sut.UnlockSeat(ShowTimeId1, RoomId1, seat, "owner").Should().BeTrue();
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeFalse();
    }

    [Fact]
    public void UnlockSeat_WhenNothingIsLocked_ReportsNoRelease()
    {
        _sut.UnlockSeat(ShowTimeId1, RoomId1, Guid.NewGuid(), "anyone").Should().BeFalse();
    }

    [Fact]
    public void LockSeat_ReLockBySameConnection_DoesNotRenewTheHoldWindow()
    {
        // A17: re-locking must keep the original LockedAt, so the hold still expires 5 minutes after the first lock.
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "conn");
        var first = LockedAtOf(ShowTimeId1, RoomId1, seat);

        Thread.Sleep(20);
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "conn");

        LockedAtOf(ShowTimeId1, RoomId1, seat).Should().Be(first);
    }

    [Fact]
    public void LockSeat_AfterExpiry_TakesANewLockForTheNextConnection()
    {
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "old-conn");
        BackdateLock(ShowTimeId1, RoomId1, seat, TimeSpan.FromMinutes(4));
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeTrue("the hold lasts 5 minutes, so 4 minutes in it is still live");

        BackdateLock(ShowTimeId1, RoomId1, seat, TimeSpan.FromMinutes(6));
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeFalse("the 5-minute lock has expired");

        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "new-conn");
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat, excludeConnectionId: "old-conn").Should().BeTrue();
    }

    [Fact]
    public void LockSeat_CapIsPerUserAcrossConnections_NotPerConnection()
    {
        // Opening more tabs (more connections) must not raise how many seats one customer can hold.
        var user = Guid.NewGuid();
        var room = Guid.NewGuid();
        for (var i = 0; i < 10; i++)
        {
            _sut.LockSeat(ShowTimeId1, room, Guid.NewGuid(), "tab-1", user).Should().BeTrue();
        }
        for (var i = 0; i < 10; i++)
        {
            _sut.LockSeat(ShowTimeId1, room, Guid.NewGuid(), "tab-2", user).Should().BeTrue();
        }

        _sut.LockSeat(ShowTimeId1, room, Guid.NewGuid(), "tab-3", user).Should().BeFalse("20 seats are already held by this user");
        _sut.LockSeat(ShowTimeId1, room, Guid.NewGuid(), "someone-else", Guid.NewGuid()).Should().BeTrue("another customer has their own allowance");
    }

    [Fact]
    public void LockSeat_BeyondThirtyRequestsAMinute_IsRefused()
    {
        var user = Guid.NewGuid();
        var seat = Guid.NewGuid();
        for (var i = 0; i < 30; i++)
        {
            _sut.LockSeat(ShowTimeId1, RoomId1, seat, "spammer", user).Should().BeTrue($"request {i + 1} is inside the budget");
        }

        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "spammer", user).Should().BeFalse("the 31st request in a minute is over the budget");
    }

    [Fact]
    public void ExtendLocksForCheckout_KeepsTheSeatPastTheFiveMinuteLock_OnlyOnce_AndOnlyForItsOwner()
    {
        var user = Guid.NewGuid();
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "owner", user);
        BackdateLock(ShowTimeId1, RoomId1, seat, TimeSpan.FromMinutes(4));

        // Someone else (other connection or user) cannot extend it.
        _sut.ExtendLocksForCheckout(ShowTimeId1, RoomId1, new[] { seat }, "intruder", Guid.NewGuid()).Should().Be(0);
        _sut.ExtendLocksForCheckout(ShowTimeId1, RoomId1, new[] { seat }, "owner", user).Should().Be(1);

        // The lock now ends about 15 minutes from now: LockedAt moved ~10 minutes into the future (5-minute TTL on top).
        var lockedAt = LockStore()[KeyFor(ShowTimeId1, RoomId1, seat)].LockedAt;
        (lockedAt - DateTime.UtcNow).Should().BeCloseTo(TimeSpan.FromMinutes(10), TimeSpan.FromSeconds(5));
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeTrue();

        // Once only: a second call (script, page reload) does not renew it again.
        _sut.ExtendLocksForCheckout(ShowTimeId1, RoomId1, new[] { seat }, "owner", user).Should().Be(0);
        (LockStore()[KeyFor(ShowTimeId1, RoomId1, seat)].LockedAt).Should().Be(lockedAt);
    }

    [Fact]
    public void ExtendLocksForCheckout_DoesNotReviveAnExpiredLock()
    {
        var user = Guid.NewGuid();
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "owner", user);
        BackdateLock(ShowTimeId1, RoomId1, seat, TimeSpan.FromMinutes(6));

        _sut.ExtendLocksForCheckout(ShowTimeId1, RoomId1, new[] { seat }, "owner", user).Should().Be(0);
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeFalse();
    }

    [Fact]
    public void ReadingAnExpiredLock_DoesNotHideItFromTheSweep()
    {
        // Error 01 root cause: GetSeats reads every seat; if that read deleted the expired entry, the reaper's sweep
        // would never see it and the room would never get SeatUnlocked.
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "holder", Guid.NewGuid());
        BackdateLock(ShowTimeId1, RoomId1, seat, TimeSpan.FromMinutes(6));

        _sut.IsSeatLocked(ShowTimeId1, RoomId1, seat).Should().BeFalse();
        var freed = _sut.SweepExpiredLocks();

        freed.Should().Contain((ShowTimeId1, RoomId1, seat));
    }

    [Fact]
    public void SweepExpiredLocks_ReturnsAnExpiredSeatSoTheRoomCanBeTold()
    {
        // Error 01 repro: an expired hold must come back from the sweep (the reaper broadcasts SeatUnlocked for it).
        var seat = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, seat, "holder", Guid.NewGuid());
        BackdateLock(ShowTimeId1, RoomId1, seat, TimeSpan.FromMinutes(6));

        var freed = _sut.SweepExpiredLocks();

        freed.Should().Contain((ShowTimeId1, RoomId1, seat));
    }

    [Fact]
    public void ReleaseConnectionLocks_RemovesOnlyThatConnectionsSeats()
    {
        var mine1 = Guid.NewGuid();
        var mine2 = Guid.NewGuid();
        var theirs = Guid.NewGuid();
        _sut.LockSeat(ShowTimeId1, RoomId1, mine1, "leaving");
        _sut.LockSeat(ShowTimeId1, RoomId1, mine2, "leaving");
        _sut.LockSeat(ShowTimeId1, RoomId1, theirs, "staying");

        var released = _sut.ReleaseConnectionLocks("leaving");

        released.Select(r => r.SeatId).Should().BeEquivalentTo(new[] { mine1, mine2 });
        _sut.IsSeatLocked(ShowTimeId1, RoomId1, theirs).Should().BeTrue();
    }

    // The lock store is a private static dictionary; reach into it to read/age a lock without sleeping 5 minutes.
    private static System.Collections.Concurrent.ConcurrentDictionary<string, (string ConnectionId, Guid? UserId, DateTime LockedAt)> LockStore()
        => (System.Collections.Concurrent.ConcurrentDictionary<string, (string ConnectionId, Guid? UserId, DateTime LockedAt)>)
            typeof(SeatLockRegistry).GetField("_lockedSeats", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)!
                .GetValue(null)!;

    private static string KeyFor(Guid showTimeId, Guid roomId, Guid seatId)
        => (string)typeof(SeatLockRegistry).GetMethod("SeatKey", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)!
            .Invoke(null, new object[] { showTimeId, roomId, seatId })!;

    private static DateTime LockedAtOf(Guid showTimeId, Guid roomId, Guid seatId)
        => LockStore()[KeyFor(showTimeId, roomId, seatId)].LockedAt;

    private static void BackdateLock(Guid showTimeId, Guid roomId, Guid seatId, TimeSpan age)
    {
        var key = KeyFor(showTimeId, roomId, seatId);
        var existing = LockStore()[key];
        LockStore()[key] = (existing.ConnectionId, existing.UserId, DateTime.UtcNow - age);
    }

    // ── Promo code validation (code-triggered PromotionProgram) ─────────────────

    private PromotionProgram SetupCodeProgram(Action<PromotionProgram>? tweak = null)
    {
        var program = new PromotionProgram
        {
            Id = Guid.NewGuid(), Title = "Summer", Code = "SUMMER25", IsPublished = true,
            Mechanic = PromotionMechanic.PercentOff, PercentOff = 10,
            StartDate = DateTime.UtcNow.AddDays(-1), EndDate = DateTime.UtcNow.AddDays(1),
        };
        tweak?.Invoke(program);
        _uowMock.Setup(u => u.PromotionProgramStore.GetByCodeAsync("SUMMER25")).ReturnsAsync(program);
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(RoomId1)).ReturnsAsync(new Room { Id = RoomId1, TheaterId = Guid.NewGuid() });
        _uowMock.Setup(u => u.ShowTimeStore.GetByIdAsync(ShowTimeId1)).ReturnsAsync(new ShowTime { Id = ShowTimeId1, StartTime = DateTime.UtcNow });
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(It.IsAny<Guid>())).ReturnsAsync((User?)null);
        return program;
    }

    /// <summary>One seat priced at 200000, scoped so BuildSeatPricingContextAsync (which the code-path
    /// preview reuses) resolves it; mirrors SetupPricingContext's pattern.</summary>
    private List<BookingSeatItem> SetupOneSeat(double price)
    {
        var theaterId = Guid.NewGuid();
        var roomTypeId = Guid.NewGuid();
        var seatTypeId = Guid.NewGuid();
        var categoryId = Guid.NewGuid();
        var seatId = Guid.NewGuid();

        SetupPricingContext(
            theaterId, roomTypeId, ShowTimeId1, RoomId1, basePrice: 0,
            startTime: DateTime.UtcNow, projectionForm: ProjectionForm.TwoD,
            categories: new List<PatronCategory> { new() { Id = categoryId, TheaterId = theaterId, SeatTypeId = seatTypeId, Name = "Adult", Price = price, IsActive = true } },
            kindMap: new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = seatTypeId });
        SetupSeatsById(new Dictionary<Guid, Seat> { [seatId] = new() { Id = seatId, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        return new List<BookingSeatItem> { new() { SeatId = seatId, PatronCategoryId = categoryId } };
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_UsableCode_ReportsWhatItTakesOff()
    {
        SetupCodeProgram();
        var seats = SetupOneSeat(200000);

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), " SUMMER25 ", RoomId1, ShowTimeId1, 200000, seats);

        result.Valid.Should().BeTrue();
        result.DiscountAmount.Should().Be(20000);
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_CapsTheAmountAtMaxDiscount()
    {
        SetupCodeProgram(p => p.MaxDiscountAmount = 5000);
        var seats = SetupOneSeat(200000);

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, seats);

        result.DiscountAmount.Should().Be(5000);
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_FoodOnlyQuote_ValidatesCodeButSavingIsZero()
    {
        SetupCodeProgram();

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 50000, new List<BookingSeatItem>());

        result.Valid.Should().BeTrue();
        result.DiscountAmount.Should().Be(0);
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_UnknownCode_IsInvalidWithoutThrowing()
    {
        _uowMock.Setup(u => u.PromotionProgramStore.GetByCodeAsync("NOPE")).ReturnsAsync((PromotionProgram?)null);
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(RoomId1)).ReturnsAsync(new Room { Id = RoomId1, TheaterId = Guid.NewGuid() });
        _uowMock.Setup(u => u.ShowTimeStore.GetByIdAsync(ShowTimeId1)).ReturnsAsync(new ShowTime { Id = ShowTimeId1, StartTime = DateTime.UtcNow });

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "NOPE", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeFalse();
        result.Message.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_ExpiredOrExhaustedCode_IsInvalid()
    {
        SetupCodeProgram(p => p.EndDate = DateTime.UtcNow.AddDays(-1));
        (await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>())).Valid.Should().BeFalse();

        SetupCodeProgram(p => { p.MaxUsage = 3; p.UsedCount = 3; });
        (await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>())).Valid.Should().BeFalse();
    }

    // A code is not a way around the audience rules an admin set on the program.

    [Fact]
    public async Task ValidateDiscountCodeAsync_CounterOnlyProgram_IsInvalidOnline()
    {
        SetupCodeProgram(p => p.AllowedChannelsMask = 1 << (int)SalesChannel.Counter);

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeFalse();
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_OnlineAllowedProgram_StaysValid()
    {
        SetupCodeProgram(p => p.AllowedChannelsMask = 1 << (int)SalesChannel.Online);

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeTrue();
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_ExcludeHolidaysProgram_IsInvalidOnAHoliday()
    {
        SetupCodeProgram(p => p.ExcludeHolidays = true);
        SetupHolidays(new List<Holiday> { new() { Date = DateOnly.FromDateTime(DateTime.UtcNow) } });

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeFalse();
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_MembersProgram_RejectsAnonymousTierlessCustomer()
    {
        var goldTier = Guid.NewGuid();
        SetupCodeProgram(p => { p.Eligibility = PromotionEligibility.Members; p.MinMemberShipId = goldTier; });

        // SetupCodeProgram resolves every user to null, i.e. someone with no membership at all.
        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeFalse();
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_MembersProgram_AcceptsACustomerAtOrAboveTheRequiredTier()
    {
        var goldTier = Guid.NewGuid();
        var platinumTier = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        SetupCodeProgram(p => { p.Eligibility = PromotionEligibility.Members; p.MinMemberShipId = goldTier; });
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId)).ReturnsAsync(new User { Id = customerId, MemberShipId = platinumTier });
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(goldTier)).ReturnsAsync(new MemberShip { Id = goldTier, MinPoints = 1000 });
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(platinumTier)).ReturnsAsync(new MemberShip { Id = platinumTier, MinPoints = 5000 });

        var result = await _sut.ValidateDiscountCodeAsync(customerId, "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeTrue();
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_MembersProgram_RejectsALowerTier()
    {
        var goldTier = Guid.NewGuid();
        var silverTier = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        SetupCodeProgram(p => { p.Eligibility = PromotionEligibility.Members; p.MinMemberShipId = goldTier; });
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId)).ReturnsAsync(new User { Id = customerId, MemberShipId = silverTier });
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(goldTier)).ReturnsAsync(new MemberShip { Id = goldTier, MinPoints = 1000 });
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(silverTier)).ReturnsAsync(new MemberShip { Id = silverTier, MinPoints = 100 });

        var result = await _sut.ValidateDiscountCodeAsync(customerId, "SUMMER25", RoomId1, ShowTimeId1, 200000, new List<BookingSeatItem>());

        result.Valid.Should().BeFalse();
    }

    // ── Food stock: deduct at booking, restore on cancel / expire ──────

    private static readonly Guid FoodTheaterId = Guid.NewGuid();

    private static FoodAndDrink Food(string name, double price, bool tracked, bool isCombo = false, Guid? theaterId = null, bool available = true)
    {
        return new FoodAndDrink
        {
            Id             = Guid.NewGuid(),
            TheaterId      = theaterId ?? FoodTheaterId,
            Name           = name,
            Price          = price,
            TrackInventory = tracked,
            Kind           = isCombo ? ProductKind.Combo : ProductKind.Food,
            IsAvailable    = available,
        };
    }

    /// <summary>Wires a one-seat booking in <see cref="FoodTheaterId"/> and the food store with the given
    /// items (stock calls succeed unless a test overrides them). Returns a request skeleton to add Foods to.</summary>
    private CreateBookingRequest SetupFoodBooking(params FoodAndDrink[] foods)
    {
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var seat         = Guid.NewGuid();
        var adultId      = Guid.NewGuid();

        SetupBaselineBookingMocks(FoodTheaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(FoodTheaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId, TheaterId = FoodTheaterId, SeatTypeId = standardType, Name = "Adult", Price = 100, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>())).ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seat] = new() { Id = seat, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });

        _uowMock.Setup(u => u.FoodAndDrinkStore.GetByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync((IReadOnlyCollection<Guid> ids) => foods.Where(f => ids.Contains(f.Id)).ToDictionary(f => f.Id));
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>())).ReturnsAsync(true);
        _uowMock.Setup(u => u.ComboItemStore.GetByCombosAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<ComboItem>());

        return new CreateBookingRequest
        {
            ShowTimeId    = ShowTimeId1,
            RoomId        = RoomId1,
            Seats         = new List<BookingSeatItem> { new() { SeatId = seat, PatronCategoryId = adultId } },
            PaymentMethod = "Sandbox",
        };
    }

    private List<StockMovement> CaptureMovements()
    {
        var captured = new List<StockMovement>();
        _uowMock.Setup(u => u.StockMovementStore.CreateRangeAsync(It.IsAny<List<StockMovement>>()))
            .Callback((List<StockMovement> m) => captured.AddRange(m))
            .ReturnsAsync((List<StockMovement> m) => m);
        return captured;
    }

    [Fact]
    public async Task CreateBookingAsync_UntrackedFood_MakesNoStockOrMovementCalls()
    {
        var popcorn = Food("Popcorn", 50, tracked: false);
        var request = SetupFoodBooking(popcorn);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = popcorn.Id, Quantity = 2 });

        var result = await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        result.TotalAmount.Should().Be(200);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>()), Times.Never);
        _uowMock.Verify(u => u.StockMovementStore.CreateRangeAsync(It.IsAny<List<StockMovement>>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_TrackedFoodInsufficientStock_ThrowsRollsBackAndCreatesNoInvoice()
    {
        var cola = Food("Cola", 30, tracked: true);
        var request = SetupFoodBooking(cola);
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(cola.Id, -2)).ReturnsAsync(false);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = cola.Id, Quantity = 2 });

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*Cola*out of stock*");

        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Never);
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_SameFoodOnTwoLines_MergesIntoOneRowAndOneStockCall()
    {
        var cola = Food("Cola", 30, tracked: true);
        var request = SetupFoodBooking(cola);
        Invoice? created = null;
        _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()))
            .Callback((Invoice i) => created = i).ReturnsAsync((Invoice i) => i);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = cola.Id, Quantity = 1 });
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = cola.Id, Quantity = 2 });

        var result = await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        created!.InvoiceFoodAndDrinks.Should().ContainSingle()
            .Which.Quantity.Should().Be(3);
        result.TotalAmount.Should().Be(100 + 90);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(cola.Id, -3), Times.Once);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>()), Times.Once);
    }

    [Fact]
    public async Task CreateBookingAsync_Combo_DeductsOnlyTrackedComponentsAndRecordsSaleMovement()
    {
        var a     = Food("Cola", 10, tracked: true);
        var b     = Food("Straw", 1, tracked: false);
        var combo = Food("Combo 1", 80, tracked: false, isCombo: true);
        var request = SetupFoodBooking(a, b, combo);
        _uowMock.Setup(u => u.ComboItemStore.GetByCombosAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<ComboItem>
            {
                new() { ComboId = combo.Id, ComponentId = a.Id, Quantity = 1 },
                new() { ComboId = combo.Id, ComponentId = b.Id, Quantity = 2 },
            });
        var movements = CaptureMovements();
        Invoice? created = null;
        _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()))
            .Callback((Invoice i) => created = i).ReturnsAsync((Invoice i) => i);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = combo.Id, Quantity = 2 });

        await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(a.Id, -2), Times.Once);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(b.Id, It.IsAny<int>()), Times.Never);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(combo.Id, It.IsAny<int>()), Times.Never);
        var sale = movements.Should().ContainSingle().Subject;
        sale.Type.Should().Be(StockMovementType.Sale);
        sale.FoodAndDrinkId.Should().Be(a.Id);
        sale.Quantity.Should().Be(-2);
        sale.InvoiceId.Should().Be(created!.Id);
        sale.TheaterId.Should().Be(FoodTheaterId);
        var line = created.InvoiceFoodAndDrinks.Should().ContainSingle().Subject;
        line.FoodAndDrinkId.Should().Be(combo.Id);
        line.Quantity.Should().Be(2);
    }

    [Fact]
    public async Task CreateBookingAsync_PlainFoodPlusComboContainingIt_CombinesIntoOneStockCall()
    {
        var a     = Food("Cola", 10, tracked: true);
        var combo = Food("Combo 1", 80, tracked: false, isCombo: true);
        var request = SetupFoodBooking(a, combo);
        _uowMock.Setup(u => u.ComboItemStore.GetByCombosAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<ComboItem> { new() { ComboId = combo.Id, ComponentId = a.Id, Quantity = 1 } });
        var movements = CaptureMovements();
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = a.Id, Quantity = 1 });
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = combo.Id, Quantity = 2 });

        await _sut.CreateBookingAsync(Guid.NewGuid(), request);

        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(a.Id, -3), Times.Once);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>()), Times.Once);
        movements.Should().ContainSingle().Which.Quantity.Should().Be(-3);
    }

    [Fact]
    public async Task CreateBookingAsync_ComboWithShortSecondComponent_ThrowsNamingComboAndCommitsNothing()
    {
        var a     = Food("Cola", 10, tracked: true);
        var b     = Food("Chips", 10, tracked: true);
        var combo = Food("Combo 1", 80, tracked: false, isCombo: true);
        var request = SetupFoodBooking(a, b, combo);
        _uowMock.Setup(u => u.ComboItemStore.GetByCombosAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<ComboItem>
            {
                new() { ComboId = combo.Id, ComponentId = a.Id, Quantity = 1 },
                new() { ComboId = combo.Id, ComponentId = b.Id, Quantity = 1 },
            });
        // Whichever component sorts second is the short one; stock applies in ascending id order.
        var second = new[] { a.Id, b.Id }.OrderBy(id => id).Last();
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(second, -1)).ReturnsAsync(false);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = combo.Id, Quantity = 1 });

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*Combo 1*out of stock*");

        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Never);
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
        _uowMock.Verify(u => u.StockMovementStore.CreateRangeAsync(It.IsAny<List<StockMovement>>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_FoodFromAnotherTheater_Throws()
    {
        var foreign = Food("Foreign", 10, tracked: true, theaterId: Guid.NewGuid());
        var request = SetupFoodBooking(foreign);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = foreign.Id, Quantity = 1 });

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*not available at this theater*");

        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_UnavailableFood_Throws()
    {
        var off = Food("Off the menu", 10, tracked: true, available: false);
        var request = SetupFoodBooking(off);
        request.Foods.Add(new BookingFoodItem { FoodAndDrinkId = off.Id, Quantity = 1 });

        await FluentActions.Awaiting(() => _sut.CreateBookingAsync(Guid.NewGuid(), request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*no longer available*");
    }

    [Fact]
    public async Task ExpireStalePendingBookingsAsync_RestocksWithOneBatchedLedgerCall()
    {
        var invoices = new List<Invoice>
        {
            new() { Id = Guid.NewGuid(), UserId = Guid.NewGuid(), Status = InvoiceStatus.Pending },
            new() { Id = Guid.NewGuid(), UserId = Guid.NewGuid(), Status = InvoiceStatus.Pending },
        };
        var cola = Food("Cola", 10, tracked: true);
        _uowMock.Setup(u => u.InvoiceStore.GetStalePendingAsync(It.IsAny<DateTime>())).ReturnsAsync(invoices);
        _uowMock.Setup(u => u.InvoiceStore.UpdateAsync(It.IsAny<Invoice>())).ReturnsAsync((Invoice i) => i);
        _uowMock.Setup(u => u.SaveChangesAsync()).ReturnsAsync(1);
        _uowMock.Setup(u => u.StockMovementStore.GetNetSaleQuantitiesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<StockNetQuantity>
            {
                new(invoices[0].Id, cola.Id, -2),
                new(invoices[1].Id, cola.Id, -1),
            });
        _uowMock.Setup(u => u.FoodAndDrinkStore.GetByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new Dictionary<Guid, FoodAndDrink> { [cola.Id] = cola });
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>())).ReturnsAsync(true);
        var movements = CaptureMovements();

        var count = await _sut.ExpireStalePendingBookingsAsync(TimeSpan.FromMinutes(15));

        count.Should().Be(2);
        _uowMock.Verify(u => u.StockMovementStore.GetNetSaleQuantitiesAsync(It.IsAny<IReadOnlyCollection<Guid>>()), Times.Once);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(cola.Id, 2), Times.Once);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(cola.Id, 1), Times.Once);
        movements.Should().HaveCount(2).And.OnlyContain(m => m.Type == StockMovementType.SaleReversal && m.UserId == null);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
    }

    // ── PromotionProgram auto-apply pricing ─────────────────────────────────────

    /// <summary>Books one Adult-category standard seat at the given list price, with the given
    /// auto-apply PromotionProgram candidates in scope. Monday 2026-03-02 19:00 (see SetupBaselineBookingMocks).</summary>
    private Task<BookingResultDTO> BookOneSeatWithProgramsAsync(
        double listPrice, List<PromotionProgram> candidates, Guid? customerId = null, User? customer = null,
        List<Holiday>? holidays = null, string? code = null, int pointsToRedeem = 0)
    {
        var request = ArrangeOneSeatWithPrograms(listPrice, candidates, customerId, customer, holidays, code, pointsToRedeem);
        return _sut.CreateBookingAsync(customerId ?? Guid.NewGuid(), request);
    }

    private CreateBookingRequest ArrangeOneSeatWithPrograms(
        double listPrice, List<PromotionProgram> candidates, Guid? customerId = null, User? customer = null,
        List<Holiday>? holidays = null, string? code = null, int pointsToRedeem = 0)
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var seatA        = Guid.NewGuid();
        var adultId      = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = listPrice, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });
        // These must be (re)configured after SetupBaselineBookingMocks above, which sets its own
        // (empty) defaults for the same members — a setup made before calling this helper would
        // otherwise be silently overridden by that call's defaults.
        _uowMock.Setup(u => u.PromotionProgramStore.GetAutoApplyCandidatesAsync(It.IsAny<DateOnly>())).ReturnsAsync(candidates);
        if (holidays != null)
        {
            SetupHolidays(holidays);
        }
        if (customer != null)
        {
            _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId!.Value)).ReturnsAsync(customer);
        }

        var request = new CreateBookingRequest
        {
            ShowTimeId = ShowTimeId1,
            RoomId     = RoomId1,
            Seats = new List<BookingSeatItem> { new() { SeatId = seatA, PatronCategoryId = adultId } },
            PaymentMethod = "Sandbox",
            DiscountCode = code,
            PointsToRedeem = pointsToRedeem,
        };

        return request;
    }

    private static PromotionProgram FixedPriceProgram(double price, int displayOrder = 0, PromotionEligibility eligibility = PromotionEligibility.Everyone, Guid? minMemberShipId = null) => new()
    {
        Id = Guid.NewGuid(),
        Title = "Happy Hour",
        Mechanic = PromotionMechanic.FixedPrice,
        Eligibility = eligibility,
        MinMemberShipId = minMemberShipId,
        IsPublished = true,
        AutoApply = true,
        DisplayOrder = displayOrder,
        StartDate = new DateTime(2026, 1, 1),
        EndDate = new DateTime(2026, 12, 31),
        Prices = new List<PromotionProgramPrice> { new() { Price = price } },
        Schedules = new List<PromotionProgramSchedule>(),
    };

    // A HolidayStore that really evaluates the lookup predicate, so a holiday on the wrong date does not match.
    private void SetupHolidays(IReadOnlyList<Holiday> holidays)
    {
        _uowMock.Setup(u => u.HolidayStore.FindAsync(It.IsAny<Expression<Func<Holiday, bool>>>()))
            .ReturnsAsync((Expression<Func<Holiday, bool>> predicate) => holidays.Where(predicate.Compile()).ToList());
        SetupHolidayExists(holidays);
    }

    // Existence lookup used by the program-eligibility checks; evaluates the same predicate against the same rows.
    private void SetupHolidayExists(IReadOnlyList<Holiday> holidays)
    {
        _uowMock.Setup(u => u.HolidayStore.ExistsAsync(It.IsAny<Expression<Func<Holiday, bool>>>()))
            .ReturnsAsync((Expression<Func<Holiday, bool>> predicate) => holidays.Any(predicate.Compile()));
    }

    // ── Promotion saving is not limited by the theater ──────────────────────────

    [Fact]
    public async Task CreateBookingAsync_AutoApplyProgram_SavesItsFullAmount()
    {
        var program = FixedPriceProgram(price: 24000); // saves 56,000 of 80,000

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.DiscountAmount.Should().Be(56000);
        result.FinalAmount.Should().Be(24000);
    }

    [Fact]
    public async Task CreateBookingAsync_CodeProgram_SavesItsFullAmountAndMatchesThePreview()
    {
        SetupCodeProgram(p => p.PercentOff = 70);

        var booked = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram>(), code: "SUMMER25");

        booked.DiscountAmount.Should().Be(56000);

        // Same code and the same list price, previewed: the amount equals the real discount.
        var seats = SetupOneSeat(80000);
        var preview = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 80000, seats);

        preview.DiscountAmount.Should().Be(booked.DiscountAmount);
    }

    [Fact]
    public async Task CreateBookingAsync_AutoApply_ProgramMaxDiscountAmountDecidesTheWinner()
    {
        // The program with the larger raw saving (70,000) has its own MaxDiscountAmount of 15,000, below its
        // rival's 30,000, so the rival wins on the saving each program can actually take off.
        var rawBigger = FixedPriceProgram(price: 10000);
        rawBigger.Title = "RawBigger";
        rawBigger.MaxDiscountAmount = 15000;
        var rival = FixedPriceProgram(price: 50000); // saves 30,000
        rival.Title = "Rival";

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { rawBigger, rival });

        result.AppliedPromotionTitle.Should().Be("Rival");
        result.DiscountAmount.Should().Be(30000);
    }

    [Fact]
    public async Task CreateBookingAsync_AutoApply_TwoProgramsSavingTheSame_TieBrokenByDisplayOrder()
    {
        var first = FixedPriceProgram(price: 20000, displayOrder: 1);
        first.Title = "First";
        var second = FixedPriceProgram(price: 20000, displayOrder: 0);
        second.Title = "Second";

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { first, second });

        result.DiscountAmount.Should().Be(60000);
        result.AppliedPromotionTitle.Should().Be("Second");
    }

    [Fact]
    public async Task CreateBookingAsync_PointsAfterPromotion_CoverTheWholeRemainder()
    {
        var customerId = Guid.NewGuid();
        var customer = new User { Id = customerId, Points = 100000 };
        _uowMock.Setup(u => u.UserStore.TryDeductPointsAsync(customerId, It.IsAny<int>())).ReturnsAsync(true);
        _uowMock.Setup(u => u.UserStore.UpdateAsync(customer)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.LoyaltySettingStore.GetOverrideAsync(It.IsAny<Guid>())).ReturnsAsync((LoyaltySetting?)null);
        var program = FixedPriceProgram(price: 40000); // saves 40,000 of 80,000, leaving 40,000

        // Default rate: 1 point = 10 VND, so 4,000 points cover the 40,000 remainder in full.
        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program },
            customerId: customerId, customer: customer, pointsToRedeem: 4000);

        result.PointsRedeemed.Should().Be(4000);
        result.FinalAmount.Should().Be(0);
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_SavingAboveTheTotal_IsLimitedToTheTotal()
    {
        SetupCodeProgram(p => p.PercentOff = 70);
        var seats = SetupOneSeat(200000);

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 80000, seats);

        result.DiscountAmount.Should().Be(80000);
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_FoodOnly_ReportsNoSaving()
    {
        SetupCodeProgram();

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 50000, new List<BookingSeatItem>());

        result.Valid.Should().BeTrue();
        result.DiscountAmount.Should().Be(0);
    }

    // ── A program's MaxUsage is reserved when the booking is created ────────────

    [Fact]
    public async Task CreateBookingAsync_CodeProgram_ReservesItsUse()
    {
        var program = SetupCodeProgram(p => p.PercentOff = 10);

        await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram>(), code: "SUMMER25");

        _uowMock.Verify(u => u.PromotionProgramStore.TryReserveUseAsync(program.Id), Times.Once);
    }

    [Fact]
    public async Task CreateBookingAsync_AutoApplyProgram_ReservesItsUse()
    {
        var program = FixedPriceProgram(price: 45000);

        await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        _uowMock.Verify(u => u.PromotionProgramStore.TryReserveUseAsync(program.Id), Times.Once);
    }

    [Fact]
    public async Task CreateBookingAsync_NoProgramApplies_ReservesNothing()
    {
        await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram>());

        _uowMock.Verify(u => u.PromotionProgramStore.TryReserveUseAsync(It.IsAny<Guid>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_LastUseTakenByAnotherBooking_IsRejectedAndNothingIsSaved()
    {
        // The code looked usable when it was checked, but a concurrent booking took the last use before this one
        // could reserve it: the atomic reservation reports false and the whole booking is rolled back.
        var program = SetupCodeProgram(p => { p.PercentOff = 10; p.MaxUsage = 1; p.UsedCount = 0; });
        _uowMock.Setup(u => u.PromotionProgramStore.TryReserveUseAsync(program.Id)).ReturnsAsync(false);
        var act = async () =>
        {
            await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram>(), code: "SUMMER25");
        };

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("*invalid or no longer available*");
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task ValidateDiscountCodeAsync_UseReservedByAPendingBooking_CountsAgainstMaxUsage()
    {
        // The reserved use is already in UsedCount, so the preview of a code whose last use is held is invalid.
        SetupCodeProgram(p => { p.MaxUsage = 1; p.UsedCount = 1; });
        var seats = SetupOneSeat(200000);

        var result = await _sut.ValidateDiscountCodeAsync(Guid.NewGuid(), "SUMMER25", RoomId1, ShowTimeId1, 200000, seats);

        result.Valid.Should().BeFalse();
    }

    [Fact]
    public async Task CreateBookingAsync_AutoApplyProgramAtItsUsageCap_IsNotApplied()
    {
        // A13: an auto-apply program must honour MaxUsage like the promo-code path does.
        var program = FixedPriceProgram(price: 45000);
        program.MaxUsage = 10;
        program.UsedCount = 10;

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(80000);
        result.AppliedPromotionTitle.Should().BeNull();
    }

    [Fact]
    public async Task CreateBookingAsync_AutoApplyProgramScopedToAnotherMovie_IsNotApplied()
    {
        // A13: an auto-apply program scoped to one movie must not discount a different movie.
        var program = FixedPriceProgram(price: 45000);
        program.MovieId = Guid.NewGuid();

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(80000);
        result.AppliedPromotionTitle.Should().BeNull();
    }

    private async Task<BookingResultDTO> BookWithRedemptionAsync(Guid customerId, User customer, CreateBookingRequest overrides, Action? configure = null)
    {
        var theaterId    = Guid.NewGuid();
        var roomTypeId   = Guid.NewGuid();
        var standardType = Guid.NewGuid();
        var seatA        = Guid.NewGuid();
        var adultId      = Guid.NewGuid();

        SetupBaselineBookingMocks(theaterId, roomTypeId, ShowTimeId1, RoomId1, 0);
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = standardType });
        var categories = new List<PatronCategory>
        {
            new() { Id = adultId, TheaterId = theaterId, SeatTypeId = standardType, Name = "Adult", Price = 100000, IsActive = true },
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(categories);
        AllowAllCategories(roomTypeId, categories);
        SetupSeatsById(new Dictionary<Guid, Seat> { [seatA] = new() { Id = seatA, RoomId = RoomId1, RowName = "A", ColIndex = 1 } });
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(customerId)).ReturnsAsync(customer);
        _uowMock.Setup(u => u.LoyaltySettingStore.GetOverrideAsync(theaterId)).ReturnsAsync((LoyaltySetting?)null);

        var request = new CreateBookingRequest
        {
            ShowTimeId      = ShowTimeId1,
            RoomId          = RoomId1,
            Seats           = new List<BookingSeatItem> { new() { SeatId = seatA, PatronCategoryId = adultId } },
            PointsToRedeem  = overrides.PointsToRedeem,
            PaymentMethod   = "Sandbox",
        };
        configure?.Invoke();
        return await _sut.CreateBookingAsync(customerId, request);
    }

    [Fact]
    public async Task CreateBookingAsync_SeatTakenByAnotherServerAtInsert_IsRolledBackAsJustBooked()
    {
        // B7: the DB unique index rejects the ticket insert (a booking on another instance won the seat).
        var customerId = Guid.NewGuid();
        var customer = new User { Id = customerId, Points = 0 };

        await FluentActions.Awaiting(() => BookWithRedemptionAsync(customerId, customer, new CreateBookingRequest(), () =>
                _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()))
                    .ThrowsAsync(new SeatUnavailableException("taken"))))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*just booked*");
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_PointsAlreadySpentByAConcurrentBooking_IsRejectedAndRolledBack()
    {
        // A14: the atomic spend loses (another booking took the points after we read the balance).
        var customerId = Guid.NewGuid();
        var customer = new User { Id = customerId, Points = 50 };
        _uowMock.Setup(u => u.UserStore.TryDeductPointsAsync(customerId, It.IsAny<int>())).ReturnsAsync(false);

        await FluentActions.Awaiting(() => BookWithRedemptionAsync(customerId, customer, new CreateBookingRequest { PointsToRedeem = 5 }))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*loyalty points*");
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
    }

    [Fact]
    public async Task CreateBookingAsync_FixedPriceEveryoneProgram_AppliesAutomaticallyWithNoCode()
    {
        var program = FixedPriceProgram(price: 45000);

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(45000);
        result.AppliedPromotionTitle.Should().Be("Happy Hour");
    }

    [Fact]
    public async Task CreateBookingAsync_FixedPriceAboveListPrice_GivesNoSaving()
    {
        var program = FixedPriceProgram(price: 999999);

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(80000);
        result.AppliedPromotionTitle.Should().BeNull();
    }

    [Fact]
    public async Task CreateBookingAsync_MembersProgram_AppliesOnlyToQualifyingTier()
    {
        var goldTierId = Guid.NewGuid();
        _uowMock.Setup(u => u.MemberShipStore.FindAsync(It.IsAny<Expression<Func<MemberShip, bool>>>()))
            .ReturnsAsync(new List<MemberShip> { new() { Id = goldTierId, Name = "Gold", MinPoints = 1000 } });
        var program = FixedPriceProgram(price: 45000, eligibility: PromotionEligibility.Members, minMemberShipId: goldTierId);

        var customerId = Guid.NewGuid();
        var goldUser = new User { Id = customerId, MemberShipId = goldTierId };
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(goldTierId)).ReturnsAsync(new MemberShip { Id = goldTierId, Name = "Gold", MinPoints = 1000 });

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program }, customerId: customerId, customer: goldUser);

        result.FinalAmount.Should().Be(45000);
    }

    [Fact]
    public async Task CreateBookingAsync_TierMemberWithoutProgram_PaysListPrice_NoTierPercentage()
    {
        // The tier percentage discount no longer exists: a member with no program pays the list price.
        var goldTierId = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        var goldUser = new User { Id = customerId, MemberShipId = goldTierId };
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(goldTierId)).ReturnsAsync(new MemberShip { Id = goldTierId, Name = "Gold", MinPoints = 1000 });

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram>(), customerId: customerId, customer: goldUser);

        result.FinalAmount.Should().Be(80000);
        result.AppliedPromotionTitle.Should().BeNull();
    }

    [Fact]
    public async Task QuoteBookingAsync_PricesLikeCreateBooking_WithTheAutoApplyProgram_AndWritesNothing()
    {
        // Found by the e2e checkout spec: the checkout summary showed the list price while VNPay charged the invoice amount
        // after an auto-apply program. The quote is the very composition CreateBooking commits, minus every write.
        var customerId = Guid.NewGuid();
        var program = FixedPriceProgram(price: 45000);
        var request = ArrangeOneSeatWithPrograms(listPrice: 80000, candidates: new List<PromotionProgram> { program }, customerId: customerId);

        var quote = await _sut.QuoteBookingAsync(customerId, request);

        quote.TotalAmount.Should().Be(80000);
        quote.FinalAmount.Should().Be(45000);
        quote.DiscountAmount.Should().Be(35000);
        quote.AppliedPromotionTitle.Should().Be("Happy Hour");
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
        _uowMock.Verify(u => u.PromotionProgramStore.TryReserveUseAsync(It.IsAny<Guid>()), Times.Never);
        _uowMock.Verify(u => u.SaveChangesAsync(), Times.Never);

        // And it is exactly what booking then charges.
        var booked = await _sut.CreateBookingAsync(customerId, request);
        booked.FinalAmount.Should().Be(quote.FinalAmount);
        booked.DiscountAmount.Should().Be(quote.DiscountAmount);
    }

    [Fact]
    public async Task QuoteBookingAsync_WithoutAnyProgram_IsTheListPrice()
    {
        var request = ArrangeOneSeatWithPrograms(listPrice: 80000, candidates: new List<PromotionProgram>());

        var quote = await _sut.QuoteBookingAsync(Guid.NewGuid(), request);

        quote.FinalAmount.Should().Be(80000);
        quote.DiscountAmount.Should().Be(0);
        quote.AppliedPromotionTitle.Should().BeNull();
    }

    [Fact]
    public async Task CreateBookingAsync_TierMemberWithProgram_PaysProgramPriceAlone()
    {
        // Program alone: total minus the program saving, nothing stacked on top for the tier.
        var goldTierId = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        var goldUser = new User { Id = customerId, MemberShipId = goldTierId };
        _uowMock.Setup(u => u.MemberShipStore.GetByIdAsync(goldTierId)).ReturnsAsync(new MemberShip { Id = goldTierId, Name = "Gold", MinPoints = 1000 });
        var program = FixedPriceProgram(price: 45000);

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program }, customerId: customerId, customer: goldUser);

        result.FinalAmount.Should().Be(45000);
    }

    [Fact]
    public async Task CreateBookingAsync_MembersProgram_DoesNotApplyToAnonymousWalkIn()
    {
        var goldTierId = Guid.NewGuid();
        _uowMock.Setup(u => u.MemberShipStore.FindAsync(It.IsAny<Expression<Func<MemberShip, bool>>>()))
            .ReturnsAsync(new List<MemberShip> { new() { Id = goldTierId, Name = "Gold", MinPoints = 1000 } });
        var program = FixedPriceProgram(price: 45000, eligibility: PromotionEligibility.Members, minMemberShipId: goldTierId);

        // No customer set up at all (UserStore.GetByIdAsync defaults to null — see SetupBaselineBookingMocks).
        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(80000);
    }

    [Fact]
    public async Task CreateBookingAsync_InfoOrStudentProgram_NeverChangesPrice()
    {
        var infoProgram = FixedPriceProgram(price: 1);
        infoProgram.Mechanic = PromotionMechanic.Info;

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { infoProgram });

        result.FinalAmount.Should().Be(80000);
    }

    [Fact]
    public async Task CreateBookingAsync_TwoAutoApplyPrograms_BiggerSavingWins()
    {
        var cheaper = FixedPriceProgram(price: 70000); // saves 10,000 off 80,000
        var pricier = FixedPriceProgram(price: 50000); // saves 30,000 off 80,000 (under the 50% cap)

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { cheaper, pricier });

        result.FinalAmount.Should().Be(50000);
        result.AppliedPromotionTitle.Should().Be("Happy Hour");
    }

    [Fact]
    public async Task CreateBookingAsync_CodeSupplied_UsesCodeProgramInsteadOfAutoApplyCandidates()
    {
        // A customer-entered code always wins over auto-apply candidates — a program is triggered by
        // exactly one of Code or AutoApply, so the two paths are mutually exclusive, not compared.
        var autoApplyProgram = FixedPriceProgram(price: 20000); // would save 60,000 off 80,000 if it ran
        var codeProgram = new PromotionProgram
        {
            Id = Guid.NewGuid(), Title = "Summer", Code = "SUMMER25", IsPublished = true,
            Mechanic = PromotionMechanic.PercentOff, PercentOff = 10,
            StartDate = DateTime.UtcNow.AddDays(-30), EndDate = DateTime.UtcNow.AddDays(30),
        };
        _uowMock.Setup(u => u.PromotionProgramStore.GetByCodeAsync("SUMMER25")).ReturnsAsync(codeProgram);

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { autoApplyProgram }, code: "SUMMER25");

        result.FinalAmount.Should().Be(72000); // 10% off 80,000, not the auto-apply program's 20,000
        result.AppliedPromotionTitle.Should().Be("Summer");
    }

    [Fact]
    public async Task CreateBookingAsync_ProgramExcludesHolidays_NotAppliedOnHolidayShowtime()
    {
        var program = FixedPriceProgram(price: 45000);
        program.ExcludeHolidays = true;
        var holidays = new List<Holiday> { new() { Date = DateOnly.FromDateTime(new DateTime(2026, 3, 2)), PriceMultiplier = 1.5 } };

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program }, holidays: holidays);

        // The holiday's own 1.5x price multiplier still applies to the base ticket price (an existing,
        // unrelated pricing factor) — only the program's own discount is excluded by ExcludeHolidays.
        result.FinalAmount.Should().Be(120000);
    }

    [Fact]
    public async Task CreateBookingAsync_ProgramScheduleRestrictedToOtherDay_NotApplied()
    {
        var program = FixedPriceProgram(price: 45000);
        // SetupBaselineBookingMocks' showtime is Monday 2026-03-02; restrict the program to Tuesday only (bit 2).
        program.Schedules = new List<PromotionProgramSchedule> { new() { DaysOfWeekMask = 1 << (int)DayOfWeek.Tuesday } };

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(80000);
    }

    [Fact]
    public async Task CreateBookingAsync_ProgramChannelRestrictedToCounterOnly_NotAppliedOnline()
    {
        var program = FixedPriceProgram(price: 45000);
        program.AllowedChannelsMask = 1 << (int)SalesChannel.Counter;

        var result = await BookOneSeatWithProgramsAsync(listPrice: 80000, candidates: new List<PromotionProgram> { program });

        result.FinalAmount.Should().Be(80000);
    }

}
