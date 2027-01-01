using Cinema.Business.Contracts.Exceptions;
using Cinema.Business.DTO.Staff;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Row building, scope and ratio helpers of the staff sales, occupancy and KPI reports.</summary>
internal static class SalesReportHelper
{
    public const string DayKeyFormat = "yyyy-MM-dd";

    public static SalesQuery ToQuery(ReportWindow window, IReadOnlyCollection<Guid>? theaterIds, SalesGroupBy groupBy)
    {
        return new SalesQuery(window.FromUtc, window.ToUtc, theaterIds, window.DayShiftMinutes, groupBy);
    }

    /// <summary>
    /// The theaters to report on: the requested ones when given (each must be inside <paramref name="scope"/>, else
    /// 403), otherwise the whole scope. Null = every theater.
    /// </summary>
    public static IReadOnlyCollection<Guid>? ResolveTheaterIds(StaffReportRequest request, IReadOnlyCollection<Guid>? scope)
    {
        var requested = (request.TheaterIds ?? new List<Guid>())
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();
        if (requested.Count == 0)
        {
            return scope;
        }
        if (scope != null && requested.Any(id => !scope.Contains(id)))
        {
            throw new AccessDeniedException("The requested theater is outside your scope.");
        }
        return requested;
    }

    public static string KeyOf(SalesAggregateRow row, SalesGroupBy groupBy)
    {
        switch (groupBy)
        {
            case SalesGroupBy.Day:
                return row.DayKey?.ToString(DayKeyFormat) ?? string.Empty;
            case SalesGroupBy.Channel:
                return row.IntKey.HasValue ? ((SalesChannel)row.IntKey.Value).ToString() : string.Empty;
            case SalesGroupBy.PaymentMethod:
                return row.IntKey.HasValue ? ((PaymentTender)row.IntKey.Value).ToString() : string.Empty;
            default:
                return row.GuidKey?.ToString() ?? string.Empty;
        }
    }

    public static SalesReportRowDTO GetOrAdd(Dictionary<string, SalesReportRowDTO> rows, string key)
    {
        if (!rows.TryGetValue(key, out var row))
        {
            row = new SalesReportRowDTO { Key = key, Label = key };
            rows[key] = row;
        }
        return row;
    }

    /// <summary>
    /// Movie rows know ticket revenue only (the movie-less row keeps the F&amp;B and discount); tender rows know neither
    /// split (see <see cref="SalesReportRowDTO"/>).
    /// </summary>
    public static void ClearUnattributedMeasures(IEnumerable<SalesReportRowDTO> rows, SalesGroupBy groupBy)
    {
        foreach (var row in rows)
        {
            switch (groupBy)
            {
                case SalesGroupBy.Movie when row.Key.Length > 0:
                    row.FoodRevenue = null;
                    row.DiscountAmount = null;
                    break;
                case SalesGroupBy.PaymentMethod:
                    row.TicketRevenue = null;
                    row.FoodRevenue = null;
                    row.DiscountAmount = null;
                    break;
            }
        }
    }

    public static SalesReportRowDTO SumRows(IReadOnlyCollection<SalesReportRowDTO> rows)
    {
        return new SalesReportRowDTO
        {
            InvoiceCount = rows.Sum(r => r.InvoiceCount),
            TicketRevenue = rows.Any(r => r.TicketRevenue.HasValue) ? rows.Sum(r => r.TicketRevenue ?? 0) : null,
            FoodRevenue = rows.Any(r => r.FoodRevenue.HasValue) ? rows.Sum(r => r.FoodRevenue ?? 0) : null,
            DiscountAmount = rows.Any(r => r.DiscountAmount.HasValue) ? rows.Sum(r => r.DiscountAmount ?? 0) : null,
            NetRevenue = rows.Sum(r => r.NetRevenue)
        };
    }

    public static double Ratio(int numerator, int denominator)
    {
        return denominator == 0 ? 0 : (double)numerator / denominator;
    }
}
