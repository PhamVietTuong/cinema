using Cinema.Business.Helpers;
using Microsoft.Extensions.Configuration;
using System.Linq.Expressions;
using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Exceptions;
using Cinema.Business.Contracts.Payments;
using Cinema.Business.DTO.Auth;
using Cinema.Business.DTO.Booking;
using Cinema.Business.DTO.BoxOffice;
using Cinema.Business.DTO.Staff;
using Cinema.Business.Managers;
using Cinema.Business.Payments;
using Cinema.Business.Security;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

public class BoxOfficeTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new() { DefaultValue = DefaultValue.Mock };
    private readonly Mock<INotificationService> _notifications = new();
    private readonly Mock<ISmsNotificationService> _sms = new();
    private readonly Mock<ISeatNotificationService> _seatNotifications = new();
    private readonly BookingManager _booking;
    private readonly BoxOfficeManager _sut;

    private readonly Guid _theaterId = Guid.NewGuid();
    private readonly Guid _roomTypeId = Guid.NewGuid();
    private readonly Guid _showTimeId = Guid.NewGuid();
    private readonly Guid _roomId = Guid.NewGuid();
    private readonly Guid _standardSeatType = Guid.NewGuid();
    private readonly Guid _adultId = Guid.NewGuid();
    private readonly Guid _seatA = Guid.NewGuid();
    private readonly Guid _seatB = Guid.NewGuid();

    private readonly User _staff;
    private readonly User _manager;
    private readonly FoodAndDrink _cola;

    private readonly List<Invoice> _created = new();
    private readonly List<AuditLog> _audits = new();
    private readonly List<StockMovement> _stockMovements = new();

    public BoxOfficeTests()
    {
        var gateways = new PaymentGatewayResolver(new IPaymentGateway[] { new SandboxPaymentGateway() }, "Sandbox");
        _booking = new BookingManager(_uowMock.Object, gateways, _notifications.Object, _sms.Object, _seatNotifications.Object);
        _sut = new BoxOfficeManager(_uowMock.Object, _booking);
        // Points are spent through atomic conditional UPDATEs; succeed by default.
        _uowMock.Setup(u => u.UserStore.TryDeductPointsAsync(It.IsAny<Guid>(), It.IsAny<int>())).ReturnsAsync(true);

        _staff = NewUser(RoleNames.TheaterStaff, _theaterId);
        _manager = NewUser(RoleNames.Admin, _theaterId);

        _uowMock.Setup(u => u.AuditLogStore.Stage(It.IsAny<AuditLog>())).Callback<AuditLog>(a => _audits.Add(a));
        _uowMock.Setup(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()))
            .Callback<Invoice>(i => _created.Add(i))
            .ReturnsAsync((Invoice i) => i);
        _uowMock.Setup(u => u.StockMovementStore.CreateRangeAsync(It.IsAny<List<StockMovement>>()))
            .Callback<List<StockMovement>>(m => _stockMovements.AddRange(m))
            .ReturnsAsync((List<StockMovement> m) => m);
        _uowMock.Setup(u => u.UserStore.ExistsAsync(It.IsAny<Expression<Func<User, bool>>>())).ReturnsAsync(true);

        // Pricing context: one Standard "Adult" category at 100,000 VND in an Active room of the theater.
        var showTime = new ShowTime { Id = _showTimeId, StartTime = BusinessCalendar.LocalNow().AddHours(1), EndTime = BusinessCalendar.LocalNow().AddHours(3), IsActive = true, Movie = new Movie { IsActive = true, AgeRestriction = new AgeRestriction { Code = "P", MinAge = 0 } } };
        var room = new Room { Id = _roomId, TheaterId = _theaterId, RoomTypeId = _roomTypeId, Status = RoomStatus.Active, Theater = new Theater { Id = _theaterId, IsActive = true } };
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(_showTimeId, _roomId))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = _showTimeId, RoomId = _roomId, BasePrice = 0, ShowTime = showTime, Room = room });
        _uowMock.Setup(u => u.RoomStore.GetByIdAsync(_roomId)).ReturnsAsync(room);
        _uowMock.Setup(u => u.ShowTimeStore.GetByIdAsync(_showTimeId)).ReturnsAsync(showTime);
        _uowMock.Setup(u => u.HolidayStore.FindAsync(It.IsAny<Expression<Func<Holiday, bool>>>())).ReturnsAsync(new List<Holiday>());
        _uowMock.Setup(u => u.TimeSlotStore.FindAsync(It.IsAny<Expression<Func<TimeSlot, bool>>>())).ReturnsAsync(new List<TimeSlot>());
        _uowMock.Setup(u => u.TicketPriceStore.FindAsync(It.IsAny<Expression<Func<TicketPrice, bool>>>())).ReturnsAsync(new List<TicketPrice>());
        _uowMock.Setup(u => u.SeatTypeStore.GetKindMapAsync(_theaterId))
            .ReturnsAsync(new Dictionary<SeatKind, Guid> { [SeatKind.Standard] = _standardSeatType });
        var adult = new PatronCategory { Id = _adultId, TheaterId = _theaterId, SeatTypeId = _standardSeatType, Name = "Adult", Price = 100000, IsActive = true };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>())).ReturnsAsync(new List<PatronCategory> { adult });
        _uowMock.Setup(u => u.RoomTypePatronCategoryPriceStore.FindByPatronCategoriesAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(new List<RoomTypePatronCategoryPrice> { new() { RoomTypeId = _roomTypeId, PatronCategoryId = _adultId, Price = 100000 } });
        _uowMock.Setup(u => u.SeatStore.FindAsync(It.IsAny<Expression<Func<Seat, bool>>>())).ReturnsAsync(new List<Seat>());
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(_showTimeId, _roomId)).ReturnsAsync(new List<Guid>());
        SetSeats(new Seat { Id = _seatA, RoomId = _roomId, RowName = "A", ColIndex = 1 }, new Seat { Id = _seatB, RoomId = _roomId, RowName = "A", ColIndex = 2 });
        _uowMock.Setup(u => u.PromotionProgramStore.GetAutoApplyCandidatesAsync(It.IsAny<DateOnly>())).ReturnsAsync(new List<PromotionProgram>());
        _uowMock.Setup(u => u.MemberShipStore.FindAsync(It.IsAny<Expression<Func<MemberShip, bool>>>())).ReturnsAsync(new List<MemberShip>());

        _cola = new FoodAndDrink { Id = Guid.NewGuid(), TheaterId = _theaterId, Name = "Cola", Price = 30000, TrackInventory = true, QuantityOnHand = 10, IsAvailable = true };
        _uowMock.Setup(u => u.FoodAndDrinkStore.GetByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync((IReadOnlyCollection<Guid> ids) => new[] { _cola }.Where(f => ids.Contains(f.Id)).ToDictionary(f => f.Id));
        _uowMock.Setup(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>())).ReturnsAsync(true);
        _uowMock.Setup(u => u.ComboItemStore.GetByCombosAsync(It.IsAny<IReadOnlyCollection<Guid>>())).ReturnsAsync(new List<ComboItem>());
    }

    private User NewUser(string role, Guid? theaterId)
    {
        var user = new User
        {
            Id = Guid.NewGuid(),
            Name = role,
            Status = UserStatus.Active,
            TheaterId = theaterId,
            UserType = new UserType { Id = Guid.NewGuid(), Name = role }
        };
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(user.Id)).ReturnsAsync(user);
        return user;
    }

    private void SetSeats(params Seat[] seats)
    {
        _uowMock.Setup(u => u.SeatStore.GetByIdsAsync(It.IsAny<IReadOnlyCollection<Guid>>()))
            .ReturnsAsync(seats.ToDictionary(s => s.Id));
        // ComposeInvoiceAsync freezes each ticket's SeatLabel from the whole room's seats.
        _uowMock.Setup(u => u.SeatStore.GetSeatMapByRoomNoTrackingAsync(It.IsAny<Guid>()))
            .ReturnsAsync(seats.ToList());
    }

    private CounterSaleRequest SeatSale(params Guid[] seatIds)
    {
        return new CounterSaleRequest
        {
            ShowTimeId = _showTimeId,
            RoomId = _roomId,
            Seats = seatIds.Select(id => new CounterSeatItem { SeatId = id, PatronCategoryId = _adultId }).ToList(),
        };
    }

    private static TenderLine Cash(double amount) => new() { Method = PaymentTender.Cash, Amount = amount };

    private static TenderLine Card(double amount, string reference = "TERM-1") => new() { Method = PaymentTender.Card, Amount = amount, Reference = reference };

    // ── Sell ─────────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Sell_SplitCashAndCard_CreatesPaidCounterInvoiceWithTenders()
    {
        var request = SeatSale(_seatA, _seatB);
        request.Tenders = new List<TenderLine> { Card(100000), Cash(100000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        var invoice = _created.Should().ContainSingle().Subject;
        invoice.Status.Should().Be(InvoiceStatus.Paid);
        invoice.Channel.Should().Be(SalesChannel.Counter);
        invoice.TheaterId.Should().Be(_theaterId);
        invoice.SoldByUserId.Should().Be(_staff.Id);
        invoice.PaidAt.Should().NotBeNull();
        invoice.FinalAmount.Should().Be(200000);
        invoice.InvoiceTickets.Should().HaveCount(2);
        invoice.Payments.Should().HaveCount(2);
        invoice.Payments.Should().ContainSingle(p => p.Method == PaymentTender.Card && p.Amount == 100000 && p.Reference == "TERM-1");
        invoice.Payments.Should().ContainSingle(p => p.Method == PaymentTender.Cash && p.Amount == 100000 && p.TenderedAmount == 100000 && p.ChangeAmount == 0);
        result.ChangeDue.Should().Be(0);
        result.Tickets.Should().HaveCount(2);

        // A counter sale is Paid straight away and goes through one transaction; seats are announced afterwards.
        _uowMock.Verify(u => u.BeginTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Never);
        _seatNotifications.Verify(n => n.NotifySeatsBookedAsync(_showTimeId, _roomId, It.Is<IReadOnlyList<Guid>>(l => l.Count == 2)), Times.Once);
    }

    [Fact]
    public async Task Sell_CashShortfall_IsRejectedAndNothingIsSaved()
    {
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Cash(50000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*short by 50000*");

        _created.Should().BeEmpty();
        _uowMock.Verify(u => u.RollbackTransactionAsync(), Times.Once);
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Never);
    }

    [Fact]
    public async Task Sell_CashOverpayment_ReturnsChange()
    {
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Cash(150000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        result.ChangeDue.Should().Be(50000);
        var cash = _created.Single().Payments.Single();
        cash.Amount.Should().Be(100000);
        cash.TenderedAmount.Should().Be(150000);
        cash.ChangeAmount.Should().Be(50000);
    }

    [Fact]
    public async Task Sell_CashWithoutAnyDrawer_Succeeds()
    {
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Cash(100000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        _created.Should().ContainSingle();
        result.ChangeDue.Should().Be(0);
    }

    [Fact]
    public async Task Sell_FoodOnly_DeductsStockAndNeedsNoSeats()
    {
        var request = new CounterSaleRequest
        {
            Foods = new List<CounterFoodItem> { new() { FoodAndDrinkId = _cola.Id, Quantity = 2 } },
            Tenders = new List<TenderLine> { Cash(60000) },
        };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(_cola.Id, -2), Times.Once);
        _stockMovements.Should().ContainSingle(m => m.FoodAndDrinkId == _cola.Id && m.Quantity == -2 && m.UserId == _staff.Id);
        var invoice = _created.Single();
        invoice.Status.Should().Be(InvoiceStatus.Paid);
        invoice.InvoiceTickets.Should().BeEmpty();
        invoice.TheaterId.Should().Be(_theaterId);
        result.FinalAmount.Should().Be(60000);
        _seatNotifications.Verify(n => n.NotifySeatsBookedAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<IReadOnlyList<Guid>>()), Times.Never);
    }

    [Fact]
    public async Task Sell_SeatAlreadySold_IsRejected()
    {
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(_showTimeId, _roomId)).ReturnsAsync(new List<Guid> { _seatA });
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Card(100000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*already booked*");
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task Sell_SeatHeldByAnotherTerminal_IsRejected_ButTheOwnHoldPasses()
    {
        var held = Guid.NewGuid();   // unique id: the lock store is static
        SetSeats(new Seat { Id = held, RoomId = _roomId, RowName = "H", ColIndex = 1 });
        _booking.LockSeat(_showTimeId, _roomId, held, "other-conn", _staff.Id);
        var request = SeatSale(held);
        request.ConnectionId = "my-conn";
        request.Tenders = new List<TenderLine> { Card(100000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*held by another user*");

        request.ConnectionId = "other-conn";
        await _sut.SellAsync(_theaterId, _staff.Id, false, request);
        _booking.IsSeatLocked(_showTimeId, _roomId, held).Should().BeFalse("the sale releases the terminal's own hold");
    }

    [Fact]
    public async Task Sell_BlockedSeat_IsRejected_OnBothCounterAndOnlinePaths()
    {
        var blocked = Guid.NewGuid();
        SetSeats(new Seat { Id = blocked, RoomId = _roomId, RowName = "Z", ColIndex = 1, IsActive = false });
        var counter = SeatSale(blocked);
        counter.Tenders = new List<TenderLine> { Card(100000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, counter))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*blocked*");

        var online = new CreateBookingRequest
        {
            ShowTimeId = _showTimeId,
            RoomId = _roomId,
            Seats = new List<BookingSeatItem> { new() { SeatId = blocked, PatronCategoryId = _adultId } },
            PaymentMethod = "Sandbox",
        };
        await FluentActions.Awaiting(() => _booking.CreateBookingAsync(Guid.NewGuid(), online))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*blocked*");
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task Sell_ShowtimeOfAnotherTheater_IsForbidden()
    {
        var otherTheater = Guid.NewGuid();
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Card(100000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(otherTheater, _staff.Id, false, request))
            .Should().ThrowAsync<AccessDeniedException>();
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task Sell_ShowtimeThatHasEnded_IsRejected()
    {
        var ended = new ShowTime { Id = _showTimeId, StartTime = BusinessCalendar.LocalNow().AddHours(-3), EndTime = BusinessCalendar.LocalNow().AddHours(-1), IsActive = true };
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(_showTimeId, _roomId))
            .ReturnsAsync(new ShowTimeRoom { ShowTimeId = _showTimeId, RoomId = _roomId, ShowTime = ended, Room = new Room { Id = _roomId, TheaterId = _theaterId, Status = RoomStatus.Active } });
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Card(100000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*not open for sale*");
    }

    // ── Walk-in vs member ────────────────────────────────────────────────────────

    [Fact]
    public async Task Sell_WalkIn_HasNoUser_NoPointsAndNoEmail()
    {
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Card(100000) };

        await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        _created.Single().UserId.Should().BeNull();
        _uowMock.Verify(u => u.UserStore.UpdateAsync(It.IsAny<User>()), Times.Never);
        _notifications.Verify(n => n.SendAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<IReadOnlyList<EmailInlineImage>>()), Times.Never);
        _sms.Verify(s => s.SendSmsAsync(It.IsAny<string>(), It.IsAny<string>()), Times.Never);
    }

    [Fact]
    public async Task Sell_WithAttachedMember_AccruesPointsAndSendsConfirmation()
    {
        var member = NewUser(RoleNames.Customer, null);
        member.Email = "member@cinema.vn";
        member.Points = 3;
        var request = SeatSale(_seatA);
        request.CustomerUserId = member.Id;
        request.Tenders = new List<TenderLine> { Card(100000) };

        await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        _created.Single().UserId.Should().Be(member.Id);
        member.Points.Should().Be(3 + 100);   // default rate: 1 point per 1,000 VND
        _notifications.Verify(n => n.SendAsync("member@cinema.vn", It.IsAny<string>(), It.IsAny<string>(), It.IsAny<IReadOnlyList<EmailInlineImage>>()), Times.Once);
    }

    [Fact]
    public async Task Sell_RedeemingPointsWithoutAMember_IsRejected()
    {
        var request = SeatSale(_seatA);
        request.PointsToRedeem = 5;
        request.Tenders = new List<TenderLine> { Card(100000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*member*");
    }

    [Fact]
    public async Task Sell_Points_AreRecordedAsPaymentRowAndReduceTheAmountToTender()
    {
        var member = NewUser(RoleNames.Customer, null);
        member.Points = 600;
        var request = SeatSale(_seatA);
        request.CustomerUserId = member.Id;
        request.PointsToRedeem = 500;   // default rate: 1 point = 10 VND
        request.Tenders = new List<TenderLine> { Card(95000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        result.FinalAmount.Should().Be(95000);
        var invoice = _created.Single();
        invoice.PointsRedeemed.Should().Be(500);
        invoice.Payments.Should().ContainSingle(p => p.Method == PaymentTender.Points && p.Amount == 5000);
        invoice.Payments.Should().ContainSingle(p => p.Method == PaymentTender.Card && p.Amount == 95000);
    }

    // ── Price override ───────────────────────────────────────────────────────────

    [Fact]
    public async Task Sell_PriceOverrideByNonApprover_IsForbidden_AndNothingIsSaved()
    {
        var request = SeatSale(_seatA);
        request.Seats[0].OverrideUnitPrice = 80000;
        request.Tenders = new List<TenderLine> { Card(80000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<AccessDeniedException>();

        _created.Should().BeEmpty();
        _uowMock.Verify(u => u.BeginTransactionAsync(), Times.Never);
    }

    [Fact]
    public async Task Sell_PriceOverrideByApprover_AppliesTheLowerPriceAndIsAudited()
    {
        var request = SeatSale(_seatA);
        request.Seats[0].OverrideUnitPrice = 80000;
        request.Tenders = new List<TenderLine> { Card(80000) };

        var result = await _sut.SellAsync(_theaterId, _manager.Id, true, request);

        result.FinalAmount.Should().Be(80000);
        _created.Single().InvoiceTickets.Single().Price.Should().Be(80000);
        var audit = _audits.Should().ContainSingle(a => a.Action == AuditAction.PriceOverride).Subject;
        audit.ActorUserId.Should().Be(_manager.Id);
        audit.ApproverUserId.Should().Be(_manager.Id);
        audit.TheaterId.Should().Be(_theaterId);
        audit.EntityId.Should().Be(_created.Single().Id);
        audit.Amount.Should().Be(20000);
    }

    [Fact]
    public async Task Sell_PriceOverrideAboveTheListPrice_IsRejected()
    {
        var request = SeatSale(_seatA);
        request.Seats[0].OverrideUnitPrice = 120000;
        request.Tenders = new List<TenderLine> { Card(120000) };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _manager.Id, true, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*list price*");
    }

    // ── Quote ────────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Quote_PricesLikeASale_ButHasNoSideEffects()
    {
        var member = NewUser(RoleNames.Customer, null);
        member.Points = 600;
        var request = SeatSale(_seatA);
        request.Foods = new List<CounterFoodItem> { new() { FoodAndDrinkId = _cola.Id, Quantity = 2 } };
        request.CustomerUserId = member.Id;
        request.PointsToRedeem = 500;   // default rate: 1 point = 10 VND

        var quote = await _sut.QuoteAsync(_theaterId, _staff.Id, request);

        quote.TotalAmount.Should().Be(160000);
        quote.PointsValue.Should().Be(5000);
        quote.DiscountAmount.Should().Be(0);
        quote.FinalAmount.Should().Be(155000);
        quote.Lines.Should().HaveCount(2);

        member.Points.Should().Be(600);
        _uowMock.Verify(u => u.FoodAndDrinkStore.TryApplyStockDeltaAsync(It.IsAny<Guid>(), It.IsAny<int>()), Times.Never);
        _uowMock.Verify(u => u.UserStore.UpdateAsync(It.IsAny<User>()), Times.Never);
        _uowMock.Verify(u => u.InvoiceStore.CreateAsync(It.IsAny<Invoice>()), Times.Never);
        _uowMock.Verify(u => u.StockMovementStore.CreateRangeAsync(It.IsAny<List<StockMovement>>()), Times.Never);
        _uowMock.Verify(u => u.BeginTransactionAsync(), Times.Never);
    }

    [Fact]
    public async Task Quote_StillRejectsUnavailableSeats()
    {
        _uowMock.Setup(u => u.SeatStore.GetBookedSeatIdsAsync(_showTimeId, _roomId)).ReturnsAsync(new List<Guid> { _seatA });

        await FluentActions.Awaiting(() => _sut.QuoteAsync(_theaterId, _staff.Id, SeatSale(_seatA)))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*already booked*");
    }

    [Fact]
    public async Task Quote_SeatHeldByTheSameTerminal_IsNotReportedAsHeldByAnotherUser()
    {
        var held = Guid.NewGuid();   // unique id: the lock store is static
        SetSeats(new Seat { Id = held, RoomId = _roomId, RowName = "H", ColIndex = 1 });
        _booking.LockSeat(_showTimeId, _roomId, held, "my-conn", _staff.Id);
        var request = SeatSale(held);
        request.ConnectionId = "my-conn";

        var quote = await _sut.QuoteAsync(_theaterId, _staff.Id, request);

        quote.Lines.Should().NotBeEmpty();

        request.ConnectionId = "other-conn";
        await FluentActions.Awaiting(() => _sut.QuoteAsync(_theaterId, _staff.Id, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*held by another user*");
    }

    // ── Online booking is unchanged ──────────────────────────────────────────────

    [Fact]
    public async Task OnlineBooking_StillCreatesAPendingInvoiceWithTheaterAndChannel()
    {
        var customer = Guid.NewGuid();
        var request = new CreateBookingRequest
        {
            ShowTimeId = _showTimeId,
            RoomId = _roomId,
            Seats = new List<BookingSeatItem> { new() { SeatId = _seatA, PatronCategoryId = _adultId } },
            PaymentMethod = "Sandbox",
        };

        var result = await _booking.CreateBookingAsync(customer, request);

        result.Status.Should().Be(InvoiceStatus.Pending);
        var invoice = _created.Single();
        invoice.Status.Should().Be(InvoiceStatus.Pending);
        invoice.Channel.Should().Be(SalesChannel.Online);
        invoice.TheaterId.Should().Be(_theaterId);
        invoice.UserId.Should().Be(customer);
        invoice.PaymentMethod.Should().Be("Sandbox");
        invoice.Payments.Should().BeEmpty();
        invoice.PaidAt.Should().BeNull();
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
    }

    // ── Online checks: age confirmation, open showtime, seat cap, ID-check categories ──

    private ShowTimeRoom SetupOnlineShowTime(
        int minAge = 0, string ratingCode = "T", bool showTimeActive = true, bool movieActive = true, bool theaterActive = true,
        int maxSeats = 10, double startOffsetMinutes = 60)
    {
        var start = BusinessCalendar.LocalNow().AddMinutes(startOffsetMinutes);
        var showTimeRoom = new ShowTimeRoom
        {
            ShowTimeId = _showTimeId,
            RoomId = _roomId,
            ShowTime = new ShowTime
            {
                Id = _showTimeId,
                StartTime = start,
                EndTime = start.AddHours(2),
                IsActive = showTimeActive,
                Movie = new Movie { IsActive = movieActive, AgeRestriction = new AgeRestriction { Code = ratingCode, MinAge = minAge } }
            },
            Room = new Room
            {
                Id = _roomId, TheaterId = _theaterId, RoomTypeId = _roomTypeId, Status = RoomStatus.Active,
                Theater = new Theater { Id = _theaterId, IsActive = theaterActive, MaxSeatsPerBooking = maxSeats }
            }
        };
        _uowMock.Setup(u => u.ShowTimeStore.GetShowTimeRoomAsync(_showTimeId, _roomId)).ReturnsAsync(showTimeRoom);
        _uowMock.Setup(u => u.ShowTimeStore.GetByIdAsync(_showTimeId)).ReturnsAsync(showTimeRoom.ShowTime);
        return showTimeRoom;
    }

    private CreateBookingRequest OnlineRequest(bool ageConfirmed, params Guid[] seatIds)
    {
        return new CreateBookingRequest
        {
            ShowTimeId = _showTimeId,
            RoomId = _roomId,
            Seats = seatIds.Select(id => new BookingSeatItem { SeatId = id, PatronCategoryId = _adultId }).ToList(),
            PaymentMethod = "Sandbox",
            AgeConfirmed = ageConfirmed,
        };
    }

    [Theory]
    [InlineData(13)]
    [InlineData(16)]
    [InlineData(18)]
    public async Task OnlineBooking_RatedFilm_WithoutAgeConfirmation_IsRejected(int minAge)
    {
        SetupOnlineShowTime(minAge: minAge);

        await FluentActions.Awaiting(() => _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(false, _seatA)))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*age rating*");
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task OnlineBooking_RatedFilm_WithAgeConfirmation_IsAccepted()
    {
        SetupOnlineShowTime(minAge: 16);

        var result = await _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA));

        result.Status.Should().Be(InvoiceStatus.Pending);
    }

    [Theory]
    [InlineData(13, "T13")]
    [InlineData(18, "T18")]
    public async Task OnlineBooking_RatedFilm_WithAgeConfirmation_WritesOneAgeConfirmedRow(int minAge, string ratingCode)
    {
        SetupOnlineShowTime(minAge: minAge, ratingCode: ratingCode);
        var order = new List<string>();
        _uowMock.Setup(u => u.AuditLogStore.Stage(It.IsAny<AuditLog>())).Callback<AuditLog>(a => { _audits.Add(a); order.Add($"stage:{a.Action}"); });
        _uowMock.Setup(u => u.SaveChangesAsync()).Callback(() => order.Add("save")).ReturnsAsync(1);
        _uowMock.Setup(u => u.CommitTransactionAsync()).Callback(() => order.Add("commit")).Returns(Task.CompletedTask);
        var userId = Guid.NewGuid();

        await _booking.CreateBookingAsync(userId, OnlineRequest(true, _seatA));

        var invoice = _created.Should().ContainSingle().Subject;
        var row = _audits.Should().ContainSingle(a => a.Action == AuditAction.AgeConfirmed).Subject;
        row.ActorUserId.Should().Be(userId);
        row.EntityType.Should().Be(nameof(Invoice));
        row.EntityId.Should().Be(invoice.Id);
        row.TheaterId.Should().Be(_theaterId);
        var data = System.Text.Json.JsonDocument.Parse(row.DataJson!).RootElement;
        data.GetProperty("RatingCode").GetString().Should().Be(ratingCode);
        data.GetProperty("MinAge").GetInt32().Should().Be(minAge);
        data.GetProperty("InvoiceId").GetGuid().Should().Be(invoice.Id);
        order.Should().ContainInOrder("stage:AgeConfirmed", "save", "commit");
        _uowMock.Verify(u => u.CommitTransactionAsync(), Times.Once);
    }

    [Fact]
    public async Task OnlineBooking_RatedFilm_WithoutConfirmation_WritesNoAgeConfirmedRow()
    {
        SetupOnlineShowTime(minAge: 16);

        await FluentActions.Awaiting(() => _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(false, _seatA)))
            .Should().ThrowAsync<InvalidOperationException>();

        _audits.Should().BeEmpty();
    }

    [Fact]
    public async Task OnlineBooking_UnratedFilm_WritesNoAgeConfirmedRow()
    {
        SetupOnlineShowTime(minAge: 0);

        await _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA));

        _audits.Should().NotContain(a => a.Action == AuditAction.AgeConfirmed);
    }

    [Fact]
    public async Task CounterSale_RatedFilm_WritesNoAgeConfirmedRow()
    {
        SetupOnlineShowTime(minAge: 18);
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Cash(100000) };

        await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        _audits.Should().NotContain(a => a.Action == AuditAction.AgeConfirmed);
    }

    [Fact]
    public async Task OnlineBooking_UnratedFilm_DoesNotNeedAgeConfirmation()
    {
        SetupOnlineShowTime(minAge: 0);

        var result = await _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(false, _seatA));

        result.Status.Should().Be(InvoiceStatus.Pending);
    }

    [Fact]
    public async Task CounterSale_RatedFilm_DoesNotNeedTheAgeCheckbox()
    {
        SetupOnlineShowTime(minAge: 18);
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Cash(100000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        result.Should().NotBeNull();
    }

    [Theory]
    [InlineData("showtime")]
    [InlineData("movie")]
    [InlineData("theater")]
    [InlineData("started")]
    public async Task OnlineBooking_ClosedShowTime_IsRejected(string reason)
    {
        SetupOnlineShowTime(
            showTimeActive: reason != "showtime",
            movieActive: reason != "movie",
            theaterActive: reason != "theater",
            startOffsetMinutes: reason == "started" ? -1 : 60);

        await FluentActions.Awaiting(() => _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA)))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*not open for sale*");
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task OnlineBooking_ConfiguredGracePeriodKeepsAStartedShowTimeOpen()
    {
        SetupOnlineShowTime(startOffsetMinutes: -5);
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Booking:OnlineSalesCloseMinutesAfterStart"] = "15" }).Build();
        var gateways = new PaymentGatewayResolver(new IPaymentGateway[] { new SandboxPaymentGateway() }, "Sandbox");
        var booking = new BookingManager(_uowMock.Object, gateways, _notifications.Object, _sms.Object, _seatNotifications.Object, config: config);

        var result = await booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA));

        result.Status.Should().Be(InvoiceStatus.Pending);
    }

    [Fact]
    public async Task OnlineBooking_MoreSeatsThanTheTheaterCap_IsRejectedBeforeDedupe()
    {
        SetupOnlineShowTime(maxSeats: 2);

        // The same seat three times would dedupe to one; the cap counts what was requested.
        await FluentActions.Awaiting(() => _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA, _seatA, _seatA)))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*at most 2 seats*");
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task OnlineBooking_AtTheTheaterCap_IsAccepted()
    {
        SetupOnlineShowTime(maxSeats: 2);

        var result = await _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA, _seatB));

        result.Status.Should().Be(InvoiceStatus.Pending);
    }

    [Fact]
    public async Task CounterSale_IsNotBlockedByTheOnlineSeatCap()
    {
        SetupOnlineShowTime(maxSeats: 1);
        var request = SeatSale(_seatA, _seatB);
        request.Tenders = new List<TenderLine> { Cash(200000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        result.Should().NotBeNull();
    }

    private void MakeAdultRequireIdCheck()
    {
        var adult = new PatronCategory
        {
            Id = _adultId, TheaterId = _theaterId, SeatTypeId = _standardSeatType, Name = "Adult", Price = 100000,
            IsActive = true, RequiresIdCheck = true, IdCheckMessage = "Show a student card"
        };
        _uowMock.Setup(u => u.PatronCategoryStore.FindAsync(It.IsAny<Expression<Func<PatronCategory, bool>>>()))
            .ReturnsAsync(new List<PatronCategory> { adult });
    }

    [Fact]
    public async Task OnlineBooking_IdCheckCategory_IsRejectedServerSide()
    {
        SetupOnlineShowTime();
        MakeAdultRequireIdCheck();

        await FluentActions.Awaiting(() => _booking.CreateBookingAsync(Guid.NewGuid(), OnlineRequest(true, _seatA)))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*ID check*counter*");
        _created.Should().BeEmpty();
    }

    [Fact]
    public async Task CounterSale_IdCheckCategory_IsAllowed()
    {
        SetupOnlineShowTime();
        MakeAdultRequireIdCheck();
        var request = SeatSale(_seatA);
        request.Tenders = new List<TenderLine> { Cash(100000) };

        var result = await _sut.SellAsync(_theaterId, _staff.Id, false, request);

        result.Should().NotBeNull();
    }

    // ── Tender rules ─────────────────────────────────────────────────────────────

    [Fact]
    public void Settle_CardNeedsAReference()
    {
        FluentActions.Invoking(() => TenderSettlement.Settle(100000, new List<TenderLine> { new() { Method = PaymentTender.Card, Amount = 100000 } }))
            .Should().Throw<InvalidOperationException>().WithMessage("*reference*");
    }

    [Fact]
    public void Settle_CardAndQrCannotExceedTheAmountDue()
    {
        FluentActions.Invoking(() => TenderSettlement.Settle(100000, new List<TenderLine> { Card(60000), new() { Method = PaymentTender.QrWallet, Amount = 60000, Reference = "Q1" } }))
            .Should().Throw<InvalidOperationException>().WithMessage("*exceed*");
    }

    [Theory]
    [InlineData(PaymentTender.Points)]
    [InlineData((PaymentTender)3)]   // retired GiftCard value must stay rejected
    [InlineData(PaymentTender.Online)]
    public void Settle_OnlyCashCardAndQrCanBeTendered(PaymentTender method)
    {
        FluentActions.Invoking(() => TenderSettlement.Settle(100000, new List<TenderLine> { new() { Method = method, Amount = 100000, Reference = "X" } }))
            .Should().Throw<InvalidOperationException>().WithMessage("*Only Cash, Card and QrWallet*");
    }

    [Fact]
    public void Settle_SplitCardAndCash_ComputesCashDueAndChange()
    {
        var result = TenderSettlement.Settle(100000, new List<TenderLine> { Card(40000), Cash(100000) });

        result.CashApplied.Should().Be(60000);
        result.ChangeDue.Should().Be(40000);
    }

    [Fact]
    public void Settle_NothingDue_NeedsNoTender()
    {
        var result = TenderSettlement.Settle(0, new List<TenderLine>());

        result.Payments.Should().BeEmpty();
        result.CashApplied.Should().Be(0);
    }

    // ── Request shape ────────────────────────────────────────────────────────────

    [Fact]
    public async Task Sell_EmptyCart_IsRejected()
    {
        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, new CounterSaleRequest()))
            .Should().ThrowAsync<InvalidOperationException>();
    }

    [Fact]
    public async Task Sell_SeatsWithoutAShowtime_AreRejected()
    {
        var request = new CounterSaleRequest { Seats = new List<CounterSeatItem> { new() { SeatId = _seatA, PatronCategoryId = _adultId } } };

        await FluentActions.Awaiting(() => _sut.SellAsync(_theaterId, _staff.Id, false, request))
            .Should().ThrowAsync<InvalidOperationException>().WithMessage("*showtime*");
    }

    [Fact]
    public async Task GetShowtimesToday_MarksEndedShowtimes()
    {
        var rows = new List<TheaterShowTimeRow>
        {
            new(Guid.NewGuid(), _roomId, "Room 1", Guid.NewGuid(), "Past", BusinessCalendar.LocalNow().AddHours(-3), BusinessCalendar.LocalNow().AddHours(-1), ProjectionForm.TwoD),
            new(Guid.NewGuid(), _roomId, "Room 1", Guid.NewGuid(), "Next", BusinessCalendar.LocalNow().AddHours(1), BusinessCalendar.LocalNow().AddHours(3), ProjectionForm.TwoD),
        };
        _uowMock.Setup(u => u.ShowTimeStore.GetByTheaterAndRangeAsync(_theaterId, It.IsAny<DateTime>(), It.IsAny<DateTime>())).ReturnsAsync(rows);

        var result = await _sut.GetShowtimesTodayAsync(_theaterId, null);

        result.Select(r => r.HasEnded).Should().Equal(true, false);
    }

}
