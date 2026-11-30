using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Cinema.Business.Contracts;
using FluentAssertions;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;

namespace Cinema.Service.WebApiHost.IntegrationTests;

/// <summary>
/// The double-sale guarantees, proved against a real SQL Server instead of the mocked stores of the unit tests:
/// the unique filtered index on an active ticket, all-or-nothing under concurrent bookings, the hold expiry of a
/// Pending invoice, and the payment/booking invariants that must hold whatever order things happened in.
/// Every test takes its own seats from one shared pool, so the tests do not interfere in the shared database.
/// </summary>
[Collection(RealApiCollection.Name)]
public sealed class BookingIntegrityIntegrationTests : IClassFixture<BookingIntegrityIntegrationTests.Fixture>
{
    public sealed class Fixture : IDisposable
    {
        public CinemaApiFactory? Factory { get; } =
            string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(RequiresSqlServerFactAttribute.EnvironmentVariable))
                ? null
                : new CinemaApiFactory();

        // Seats nobody has used yet in the one showtime every test books in; see TakeSeatsAsync.
        public SeatPool? Pool { get; set; }

        public void Dispose()
        {
            Factory?.Dispose();
        }
    }

    public sealed record SeatPool(Guid ShowTimeId, Guid RoomId, Guid PatronCategoryId, Queue<Guid> Seats);

    private static readonly (string Email, string Password)[] Customers =
    {
        ("khach01@cinema.vn", "Khach01@123"),
        ("khach02@cinema.vn", "Khach02@123"),
        ("khach03@cinema.vn", "Khach03@123"),
    };

    private static readonly SemaphoreSlim PoolGate = new(1, 1);

    private readonly Fixture _fixture;
    private readonly HttpClient _client;

    public BookingIntegrityIntegrationTests(Fixture fixture)
    {
        _fixture = fixture;
        _client = fixture.Factory?.CreateClient() ?? new HttpClient();
    }

    // ── Layer 3: the database refuses a second active ticket for a seat, whichever code wrote it ───────────────────

    [RequiresSqlServerFact]
    public async Task The_unique_index_refuses_a_second_active_ticket_for_a_seat_but_allows_an_inactive_one()
    {
        var token = await TokenAsync(0);
        var seat = (await TakeSeatsAsync(1)).Single();
        var booking = await BookOkAsync(token, seat);
        var first = Guid.Parse(booking.GetProperty("invoiceId").GetString()!);

        // A second invoice (a copy of the first with a new id and code) that tries to hold the same seat, written
        // straight into the table: this is what another API instance that missed the in-memory lock would do.
        var second = Guid.NewGuid();
        CloneInvoice(first, second);
        var duplicate = () => CloneActiveTicket(first, second, isActive: true);
        duplicate.Should().Throw<SqlException>("one seat can be active on one ticket only")
            .Where(e => e.Number == 2601 && e.Message.Contains("IX_InvoiceTicket_ActiveSeat"));

        // The index is filtered to active rows: a cancelled invoice's ticket for the same seat is fine (history, rebooking).
        CloneActiveTicket(first, second, isActive: false);
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE SeatId = @seat AND IsActive = 1", ("@seat", seat)).Should().Be(1);

        // The copy was only a probe: remove it (its ticket goes with it), or it would count as an empty Pending invoice.
        Execute("DELETE FROM Invoice WHERE Id = @i", ("@i", second));
        AssertNoBrokenInvariants();
    }

    // ── All-or-nothing under concurrency (layers 2 and 3 together, through the real HTTP pipeline) ──────────────────

    [RequiresSqlServerFact]
    public async Task Twenty_concurrent_bookings_of_one_seat_leave_exactly_one_invoice_and_one_active_ticket()
    {
        var tokens = await Task.WhenAll(Enumerable.Range(0, Customers.Length).Select(TokenAsync));
        var seat = (await TakeSeatsAsync(1)).Single();

        var responses = await Task.WhenAll(Enumerable.Range(0, 20).Select(i => BookAsync(tokens[i % tokens.Length], seat)));

        responses.Count(r => r.StatusCode == HttpStatusCode.OK).Should().Be(1, "only one customer can win the seat");
        responses.Where(r => r.StatusCode != HttpStatusCode.OK).Should().OnlyContain(
            r => r.StatusCode == HttpStatusCode.BadRequest || r.StatusCode == HttpStatusCode.Conflict,
            "a lost race is a client error, never a server fault");
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE SeatId = @seat AND IsActive = 1", ("@seat", seat)).Should().Be(1);
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE SeatId = @seat", ("@seat", seat)).Should().Be(1,
            "the losers rolled back whole: no ticket, and (checked below) no invoice, is left behind");

        AssertNoBrokenInvariants();
    }

    [RequiresSqlServerFact]
    public async Task Concurrent_bookings_of_overlapping_seat_sets_are_all_or_nothing()
    {
        var tokens = await Task.WhenAll(Enumerable.Range(0, Customers.Length).Select(TokenAsync));
        var seats = await TakeSeatsAsync(6);
        // {0,1} {1,2} {2,3} {3,4} {4,5} {5,0}: every seat is wanted by two different orders, each sent twice at once.
        var orders = Enumerable.Range(0, 6).Select(i => new[] { seats[i], seats[(i + 1) % 6] }).ToList();
        var calls = orders.SelectMany(o => new[] { o, o }).Select((o, i) => (Order: o, Task: BookAsync(tokens[i % tokens.Length], o))).ToList();
        await Task.WhenAll(calls.Select(c => c.Task));

        var winners = calls.Where(c => c.Task.Result.StatusCode == HttpStatusCode.OK).ToList();
        winners.Should().NotBeEmpty("at least one order must get through");
        calls.Where(c => c.Task.Result.StatusCode != HttpStatusCode.OK).Should().OnlyContain(
            c => c.Task.Result.StatusCode == HttpStatusCode.BadRequest || c.Task.Result.StatusCode == HttpStatusCode.Conflict);

        // Each winner holds all of its seats; the seats held in total are exactly the winners' seats, none twice.
        var held = 0;
        foreach (var winner in winners)
        {
            var body = await winner.Task.Result.Content.ReadFromJsonAsync<JsonElement>();
            var invoiceId = Guid.Parse(body.GetProperty("invoiceId").GetString()!);
            Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE InvoiceId = @i AND IsActive = 1", ("@i", invoiceId))
                .Should().Be(winner.Order.Length, "a booking keeps all of its seats or none");
            held += winner.Order.Length;
        }
        Scalar<int>(
            "SELECT COUNT(*) FROM InvoiceTicket WHERE IsActive = 1 AND SeatId IN (" + string.Join(",", seats.Select((_, i) => "@s" + i)) + ")",
            seats.Select((s, i) => ("@s" + i, (object)s)).ToArray()).Should().Be(held);
        Scalar<int>(
            "SELECT COUNT(*) FROM (SELECT SeatId FROM InvoiceTicket WHERE IsActive = 1 GROUP BY SeatId HAVING COUNT(*) > 1) d")
            .Should().Be(0, "no seat is sold twice");

        AssertNoBrokenInvariants();
    }

    // ── The hold on a Pending invoice expires, and the seat is sellable again ───────────────────────────────────────

    [RequiresSqlServerFact]
    public async Task A_pending_booking_is_released_after_the_hold_window_and_not_before()
    {
        var token = await TokenAsync(0);
        var other = await TokenAsync(1);
        var seat = (await TakeSeatsAsync(1)).Single();
        var invoiceId = Guid.Parse((await BookOkAsync(token, seat)).GetProperty("invoiceId").GetString()!);

        AgeInvoice(invoiceId, minutes: 14);
        await ExpireAsync();
        StatusOf(invoiceId).Should().Be(0, "14 minutes old is inside the 15 minute hold");
        (await BookAsync(other, seat)).StatusCode.Should().Be(HttpStatusCode.BadRequest, "the seat is still held");

        AgeInvoice(invoiceId, minutes: 16);
        await ExpireAsync(); // the background reaper may get there first; either way the invoice must end up Cancelled
        StatusOf(invoiceId).Should().Be(2, "Cancelled");
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE InvoiceId = @i AND IsActive = 1", ("@i", invoiceId)).Should().Be(0);

        // The seat is free for the next customer, and the unique index does not get in the way of the rebooking.
        (await BookAsync(other, seat)).StatusCode.Should().Be(HttpStatusCode.OK);

        AssertNoBrokenInvariants();
    }

    [RequiresSqlServerFact]
    public async Task A_booking_whose_payment_started_gets_the_extra_fifteen_minutes()
    {
        var token = await TokenAsync(0);
        var seat = (await TakeSeatsAsync(1)).Single();
        var invoiceId = Guid.Parse((await BookOkAsync(token, seat)).GetProperty("invoiceId").GetString()!);
        // PaymentReference is set when the gateway page is created; the IPN can still arrive for as long as that page lives.
        Execute("UPDATE Invoice SET PaymentReference = N'integration-test-ref' WHERE Id = @i", ("@i", invoiceId));

        AgeInvoice(invoiceId, minutes: 20);
        await ExpireAsync();
        StatusOf(invoiceId).Should().Be(0, "a started payment is kept past the plain 15 minute hold");

        AgeInvoice(invoiceId, minutes: 31);
        await ExpireAsync();
        StatusOf(invoiceId).Should().Be(2, "after 30 minutes in all the hold is over");
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE InvoiceId = @i AND IsActive = 1", ("@i", invoiceId)).Should().Be(0);

        AssertNoBrokenInvariants();
    }

    // ── A booking and its payment: one confirmation, atomic, whatever happened concurrently ─────────────────────────

    [RequiresSqlServerFact]
    public async Task Concurrent_confirmations_pay_the_invoice_once_and_leave_a_consistent_booking()
    {
        var token = await TokenAsync(0);
        var seats = await TakeSeatsAsync(2);
        var invoiceId = Guid.Parse((await BookOkAsync(token, seats.ToArray())).GetProperty("invoiceId").GetString()!);

        var initiate = await SendAsync(token, "/api/Payment/InitiatePayment", new { invoiceId, provider = "Sandbox" });
        initiate.StatusCode.Should().Be(HttpStatusCode.OK, await initiate.Content.ReadAsStringAsync());
        var reference = (await initiate.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("paymentReference").GetString();

        var confirmations = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ =>
            SendAsync(token, "/api/Payment/ConfirmPayment", new { invoiceId, paymentReference = reference })));

        confirmations.Count(r => r.StatusCode == HttpStatusCode.OK).Should().Be(1, "a payment confirms its booking exactly once");
        confirmations.Where(r => r.StatusCode != HttpStatusCode.OK).Should().OnlyContain(r => r.StatusCode == HttpStatusCode.BadRequest);
        StatusOf(invoiceId).Should().Be(1, "Paid");
        Scalar<int>("SELECT COUNT(*) FROM Invoice WHERE Id = @i AND PaidAt IS NOT NULL", ("@i", invoiceId)).Should().Be(1);
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket WHERE InvoiceId = @i AND IsActive = 1 AND QrCode IS NOT NULL", ("@i", invoiceId))
            .Should().Be(2, "a Paid booking has a scannable ticket for every seat");

        // A paid booking can no longer be paid or expired.
        AgeInvoice(invoiceId, minutes: 120);
        await ExpireAsync();
        StatusOf(invoiceId).Should().Be(1);

        AssertNoBrokenInvariants();
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────────────────────────────

    private CinemaApiFactory Factory => _fixture.Factory!;

    private async Task<string> TokenAsync(int customer)
    {
        var (email, password) = Customers[customer];
        var login = await _client.PostAsJsonAsync("/api/Identity/Login", new { emailOrPhone = email, password });
        login.StatusCode.Should().Be(HttpStatusCode.OK, await login.Content.ReadAsStringAsync());
        var auth = await login.Content.ReadFromJsonAsync<Dictionary<string, JsonElement>>();
        return auth!.First(kv => kv.Key.Equals("token", StringComparison.OrdinalIgnoreCase)).Value.GetString()!;
    }

    private Task<HttpResponseMessage> SendAsync(string token, string path, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Authorization = new("Bearer", token);
        return _client.SendAsync(request);
    }

    private async Task<HttpResponseMessage> BookAsync(string token, params Guid[] seatIds)
    {
        var pool = _fixture.Pool!;
        return await SendAsync(token, "/api/Payment/CreateBooking", new
        {
            showTimeId = pool.ShowTimeId,
            roomId = pool.RoomId,
            seats = seatIds.Select(id => new { seatId = id, patronCategoryId = pool.PatronCategoryId }).ToArray(),
            foods = Array.Empty<object>(),
            paymentMethod = "VNPay",
            pointsToRedeem = 0,
            ageConfirmed = true,
        });
    }

    private async Task<JsonElement> BookOkAsync(string token, params Guid[] seatIds)
    {
        var response = await BookAsync(token, seatIds);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private async Task<int> ExpireAsync()
    {
        using var scope = Factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<IBookingManager>().ExpireStalePendingBookingsAsync(TimeSpan.FromMinutes(15));
    }

    private void AgeInvoice(Guid invoiceId, int minutes)
    {
        Execute("UPDATE Invoice SET CreationTime = DATEADD(minute, -@m, GETUTCDATE()) WHERE Id = @i", ("@i", invoiceId), ("@m", minutes));
    }

    private int StatusOf(Guid invoiceId)
    {
        return Scalar<int>("SELECT Status FROM Invoice WHERE Id = @i", ("@i", invoiceId));
    }

    /// <summary>Hands out seats nobody has booked in this database yet, so concurrent or repeated tests never share one.</summary>
    private async Task<List<Guid>> TakeSeatsAsync(int count)
    {
        await PoolGate.WaitAsync();
        try
        {
            _fixture.Pool ??= await FindBookableShowTimeAsync();
            var pool = _fixture.Pool;
            pool.Seats.Count.Should().BeGreaterThanOrEqualTo(count, "the showtime ran out of free standard seats for the tests");
            return Enumerable.Range(0, count).Select(_ => pool.Seats.Dequeue()).ToList();
        }
        finally
        {
            PoolGate.Release();
        }
    }

    // A seeded showtime a customer can book: later than the sales cut-off, a movie without an age check, standard seats left.
    private async Task<SeatPool> FindBookableShowTimeAsync()
    {
        var candidates = new List<(Guid ShowTimeId, Guid RoomId)>();
        using (var connection = new SqlConnection(Factory.ConnectionString))
        {
            connection.Open();
            using var command = connection.CreateCommand();
            command.CommandText =
                "SELECT TOP 40 st.Id, str.RoomId FROM ShowTime st " +
                "JOIN ShowTimeRoom str ON str.ShowTimeId = st.Id " +
                "JOIN Movie m ON m.Id = st.MovieId " +
                "JOIN AgeRestriction a ON a.Id = m.AgeRestrictionId " +
                "WHERE st.IsActive = 1 AND m.IsActive = 1 AND a.MinAge <= 12 AND st.StartTime > DATEADD(day, 2, GETUTCDATE()) " +
                "ORDER BY st.StartTime";
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                candidates.Add((reader.GetGuid(0), reader.GetGuid(1)));
            }
        }

        var why = new List<string> { candidates.Count + " candidate showtimes" };
        foreach (var (showTimeId, roomId) in candidates)
        {
            var seatsResponse = await _client.PostAsJsonAsync("/api/Payment/GetSeats",
                new { pageIndex = 1, pageSize = 200, filters = new { showTimeId, roomId } });
            var pricesResponse = await _client.PostAsync($"/api/Payment/GetShowTimePrices?showTimeId={showTimeId}&roomId={roomId}", null);
            if (!seatsResponse.IsSuccessStatusCode || !pricesResponse.IsSuccessStatusCode)
            {
                why.Add($"seats {(int)seatsResponse.StatusCode}, prices {(int)pricesResponse.StatusCode}");
                continue;
            }

            var seats = (await seatsResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("results").EnumerateArray()
                .Where(s => !s.GetProperty("isAisle").GetBoolean() && !s.GetProperty("isDouble").GetBoolean()
                    && s.GetProperty("seatGroupId").ValueKind == JsonValueKind.Null
                    && s.GetProperty("status").GetInt32() == 0 && !s.GetProperty("isLocked").GetBoolean())
                .Select(s => s.GetProperty("id").GetGuid())
                .ToList();
            var patron = (await pricesResponse.Content.ReadFromJsonAsync<JsonElement>()).EnumerateArray()
                .Where(p => !p.GetProperty("requiresIdCheck").GetBoolean() && !p.GetProperty("isDouble").GetBoolean())
                .OrderBy(p => p.GetProperty("price").GetDouble())
                .Select(p => p.GetProperty("patronCategoryId").GetGuid())
                .Cast<Guid?>()
                .FirstOrDefault();
            if (seats.Count >= 12 && patron is not null)
            {
                return new SeatPool(showTimeId, roomId, patron.Value, new Queue<Guid>(seats));
            }
            why.Add($"{seats.Count} free standard seats, patron {(patron is null ? "none" : "ok")}");
        }

        throw new InvalidOperationException("The seed has no upcoming showtime with 12 free standard seats and a price without an ID check: " + string.Join("; ", why.Take(6)));
    }

    // Invariants that must hold after any sequence of bookings, payments and expiries.
    private void AssertNoBrokenInvariants()
    {
        Scalar<int>("SELECT COUNT(*) FROM (SELECT SeatId FROM InvoiceTicket WHERE IsActive = 1 GROUP BY ShowTimeId, RoomId, SeatId HAVING COUNT(*) > 1) d")
            .Should().Be(0, "no seat is active on two tickets");
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket t JOIN Invoice i ON i.Id = t.InvoiceId WHERE t.IsActive = 1 AND i.Status NOT IN (0, 1)")
            .Should().Be(0, "only a Pending or Paid invoice holds a seat");
        Scalar<int>("SELECT COUNT(*) FROM Invoice i WHERE i.Status IN (0, 1) AND NOT EXISTS (SELECT 1 FROM InvoiceTicket t WHERE t.InvoiceId = i.Id AND t.IsActive = 1)")
            .Should().Be(0, "a Pending or Paid invoice always has its tickets: a lost race leaves no empty invoice behind");
        Scalar<int>("SELECT COUNT(*) FROM Invoice WHERE Status = 1 AND PaidAt IS NULL")
            .Should().Be(0, "a Paid invoice records when it was paid");
        Scalar<int>("SELECT COUNT(*) FROM InvoiceTicket t JOIN Invoice i ON i.Id = t.InvoiceId WHERE i.Status = 1 AND t.IsActive = 1 AND t.QrCode IS NULL")
            .Should().Be(0, "a Paid invoice's tickets are scannable");
    }

    private void CloneInvoice(Guid from, Guid to)
    {
        Execute(
            "SELECT * INTO #inv FROM Invoice WHERE Id = @from; " +
            "UPDATE #inv SET Id = @to, Code = LEFT(CONVERT(nvarchar(50), @to), 50); " +
            "INSERT INTO Invoice SELECT * FROM #inv;",
            ("@from", from), ("@to", to));
    }

    private void CloneActiveTicket(Guid from, Guid to, bool isActive)
    {
        Execute(
            "SELECT * INTO #t FROM InvoiceTicket WHERE InvoiceId = @from; " +
            "UPDATE #t SET InvoiceId = @to, QrCode = NULL, IsActive = @active; " +
            "INSERT INTO InvoiceTicket SELECT * FROM #t;",
            ("@from", from), ("@to", to), ("@active", isActive));
    }

    private void Execute(string sql, params (string Name, object Value)[] parameters)
    {
        using var connection = new SqlConnection(Factory.ConnectionString);
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }
        command.ExecuteNonQuery();
    }

    private T Scalar<T>(string sql, params (string Name, object Value)[] parameters)
    {
        using var connection = new SqlConnection(Factory.ConnectionString);
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }
        return (T)Convert.ChangeType(command.ExecuteScalar()!, typeof(T));
    }
}
