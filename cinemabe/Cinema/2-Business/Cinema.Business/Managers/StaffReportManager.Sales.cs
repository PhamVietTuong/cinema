using Cinema.Business.DTO.Staff;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Enums;

namespace Cinema.Business.Managers;

/// <summary>P9 management reports: sales, occupancy and KPIs.</summary>
public partial class StaffReportManager
{
    private const int _maxRangeDays = 92;
    private const string _dayCutoffHourKey = "Business:DayCutoffHour";
    private const string _timeZoneIdKey = "Business:TimeZoneId";
    private const int _defaultDayCutoffHour = 6;
    private const string _defaultTimeZoneId = "Asia/Ho_Chi_Minh";
    private const string _windowsVietnamTimeZoneId = "SE Asia Standard Time";
    private const string _unattributedLabel = "Unattributed";

    public async Task<SalesReportDTO> GetSalesAsync(StaffReportRequest request, IReadOnlyCollection<Guid>? scope)
    {
        var window = BuildWindow(request);
        var theaterIds = SalesReportHelper.ResolveTheaterIds(request, scope);
        var report = new SalesReportDTO { From = window.From, To = window.To, GroupBy = request.GroupBy };
        if (theaterIds != null && theaterIds.Count == 0)
        {
            return report;
        }

        var aggregates = await _uow.StaffReportStore.GetSalesAsync(SalesReportHelper.ToQuery(window, theaterIds, request.GroupBy));

        var rows = new Dictionary<string, SalesReportRowDTO>();
        foreach (var sold in aggregates.Sold)
        {
            var row = SalesReportHelper.GetOrAdd(rows, SalesReportHelper.KeyOf(sold, request.GroupBy));
            row.InvoiceCount += sold.InvoiceCount;
            row.TicketRevenue = (row.TicketRevenue ?? 0) + sold.TicketAmount;
            row.FoodRevenue = (row.FoodRevenue ?? 0) + sold.FoodAmount;
            row.DiscountAmount = (row.DiscountAmount ?? 0) + sold.DiscountAmount;
            row.NetRevenue += sold.FinalAmount;
        }
        if (request.GroupBy == SalesGroupBy.Day)
        {
            for (var day = window.From.Date; day <= window.To.Date; day = day.AddDays(1))
            {
                var key = day.ToString(SalesReportHelper.DayKeyFormat);
                if (!rows.ContainsKey(key))
                {
                    rows[key] = new SalesReportRowDTO { Key = key, Label = key, TicketRevenue = 0, FoodRevenue = 0, DiscountAmount = 0 };
                }
            }
        }

        await FillLabelsAsync(rows.Values, request.GroupBy);
        SalesReportHelper.ClearUnattributedMeasures(rows.Values, request.GroupBy);

        report.Rows = request.GroupBy == SalesGroupBy.Day
            ? rows.Values.OrderBy(r => r.Key, StringComparer.Ordinal).ToList()
            : rows.Values.OrderByDescending(r => r.NetRevenue).ThenBy(r => r.Label, StringComparer.Ordinal).ToList();
        report.Totals = SalesReportHelper.SumRows(report.Rows);
        if (aggregates.SoldInvoices.HasValue)
        {
            // One invoice can sit in several groups (two movies, two tenders): the header counts it once.
            report.Totals.InvoiceCount = aggregates.SoldInvoices.Value;
        }
        return report;
    }

    public async Task<OccupancyReportDTO> GetOccupancyAsync(StaffReportRequest request, IReadOnlyCollection<Guid>? scope)
    {
        var window = BuildWindow(request);
        var theaterIds = SalesReportHelper.ResolveTheaterIds(request, scope);
        var report = new OccupancyReportDTO { From = window.From, To = window.To };
        if (theaterIds != null && theaterIds.Count == 0)
        {
            return report;
        }

        var rows = await _uow.StaffReportStore.GetOccupancyAsync(new OccupancyQuery(window.FromLocal, window.ToLocal, theaterIds));
        report.Rows = rows.Select(r => new OccupancyRowDTO
        {
            ShowTimeId = r.ShowTimeId,
            RoomId = r.RoomId,
            TheaterId = r.TheaterId,
            TheaterName = r.TheaterName,
            RoomName = r.RoomName,
            MovieTitle = r.MovieTitle,
            StartTime = r.StartTime,
            SoldSeats = r.SoldSeats,
            ActiveSeats = r.ActiveSeats,
            OccupancyRate = SalesReportHelper.Ratio(r.SoldSeats, r.ActiveSeats)
        }).ToList();
        report.TotalSoldSeats = report.Rows.Sum(r => r.SoldSeats);
        report.TotalActiveSeats = report.Rows.Sum(r => r.ActiveSeats);
        report.OccupancyRate = SalesReportHelper.Ratio(report.TotalSoldSeats, report.TotalActiveSeats);
        return report;
    }

    public async Task<StaffKpisDTO> GetKpisAsync(StaffReportRequest request, IReadOnlyCollection<Guid>? scope)
    {
        var window = BuildWindow(request);
        var theaterIds = SalesReportHelper.ResolveTheaterIds(request, scope);
        var kpis = new StaffKpisDTO { From = window.From, To = window.To };
        if (theaterIds != null && theaterIds.Count == 0)
        {
            return kpis;
        }

        var raw = await _uow.StaffReportStore.GetKpiRawAsync(SalesReportHelper.ToQuery(window, theaterIds, SalesGroupBy.Day));
        kpis.PaidInvoices = raw.SoldInvoices;
        kpis.TicketInvoices = raw.TicketInvoices;
        kpis.TicketInvoicesWithFood = raw.TicketInvoicesWithFood;
        kpis.AttachRate = SalesReportHelper.Ratio(raw.TicketInvoicesWithFood, raw.TicketInvoices);
        kpis.TicketsSold = raw.Tickets;
        kpis.AverageSpendPerHead = raw.Tickets == 0 ? 0 : raw.TicketInvoicesAmount / raw.Tickets;
        return kpis;
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private ReportWindow BuildWindow(StaffReportRequest request)
    {
        if (request == null)
        {
            throw new InvalidOperationException("A date range is required.");
        }
        var from = request.From.Date;
        var to = request.To.Date;
        if (to < from)
        {
            throw new InvalidOperationException("The end date must not be before the start date.");
        }
        if ((to - from).Days + 1 > _maxRangeDays)
        {
            throw new InvalidOperationException($"The report range is limited to {_maxRangeDays} days.");
        }

        var cutoffHour = int.TryParse(_config[_dayCutoffHourKey], out var configured) && configured is >= 0 and <= 23
            ? configured
            : _defaultDayCutoffHour;
        var zone = ResolveTimeZone();

        var fromLocal = DateTime.SpecifyKind(from.AddHours(cutoffHour), DateTimeKind.Unspecified);
        var toLocal = DateTime.SpecifyKind(to.AddDays(1).AddHours(cutoffHour), DateTimeKind.Unspecified);
        var fromUtc = TimeZoneInfo.ConvertTimeToUtc(fromLocal, zone);
        var toUtc = TimeZoneInfo.ConvertTimeToUtc(toLocal, zone);
        var shift = (int)zone.GetUtcOffset(fromUtc).TotalMinutes - cutoffHour * 60;
        return new ReportWindow(from, to, fromLocal, toLocal, fromUtc, toUtc, shift);
    }

    /// <summary>Decision D4: the business day runs in Asia/Ho_Chi_Minh (Windows id as fallback, then the server zone).</summary>
    private TimeZoneInfo ResolveTimeZone()
    {
        var configuredId = _config[_timeZoneIdKey];
        foreach (var id in new[] { configuredId, _defaultTimeZoneId, _windowsVietnamTimeZoneId })
        {
            if (string.IsNullOrWhiteSpace(id))
            {
                continue;
            }
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById(id);
            }
            catch (TimeZoneNotFoundException)
            {
                // Try the next candidate.
            }
            catch (InvalidTimeZoneException)
            {
                // Try the next candidate.
            }
        }
        return _clock.LocalTimeZone;
    }

    /// <summary>Resolves display names for Movie/Theater/Staff keys: one batched lookup each.</summary>
    private async Task FillLabelsAsync(IEnumerable<SalesReportRowDTO> rows, SalesGroupBy groupBy)
    {
        var list = rows.ToList();
        if (groupBy == SalesGroupBy.PaymentMethod)
        {
            foreach (var row in list.Where(r => r.Key.Length == 0))
            {
                row.Label = _unattributedLabel;
            }
            return;
        }
        if (groupBy is not (SalesGroupBy.Movie or SalesGroupBy.Theater or SalesGroupBy.Staff))
        {
            return;
        }

        var ids = list.Where(r => r.Key.Length > 0).Select(r => Guid.Parse(r.Key)).ToList();
        Dictionary<Guid, string> names;
        switch (groupBy)
        {
            case SalesGroupBy.Movie:
                names = await _uow.StaffReportStore.GetMovieTitlesAsync(ids);
                break;
            case SalesGroupBy.Theater:
                names = await _uow.StaffReportStore.GetTheaterNamesAsync(ids);
                break;
            default:
                names = await _uow.UserStore.GetNamesByIdsAsync(ids);
                break;
        }

        foreach (var row in list)
        {
            if (row.Key.Length == 0)
            {
                row.Label = _unattributedLabel;
            }
            else if (names.TryGetValue(Guid.Parse(row.Key), out var name))
            {
                row.Label = name;
            }
        }
    }
}
