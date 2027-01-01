using Cinema.Business.Managers;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Pure promotion program rules: what a program saves on a set of tickets and whether its scope covers a showtime. Lookups and audience checks stay in BookingManager.</summary>
internal static class PromotionRules
{
    // Sums the per-unit savings for the N units (N = MaxTicketsPerTransaction, or all of them when
    // unset) with the largest individual savings; the rest pay list price. The summed result is then
    // capped by the program's MaxDiscountAmount (post-sum).
    public static double ComputeProgramSaving(PromotionProgram program, IReadOnlyList<TicketUnit> units)
    {
        var perUnitSavings = units.Select(u => UnitSaving(program, u)).Where(s => s > 0).OrderByDescending(s => s).ToList();
        var cap = program.MaxTicketsPerTransaction ?? perUnitSavings.Count;
        var saving = Math.Round(perUnitSavings.Take(cap).Sum(), 2);
        if (program.MaxDiscountAmount is double amountCap && saving > amountCap)
        {
            saving = amountCap;
        }
        return saving;
    }

    private static double UnitSaving(PromotionProgram program, TicketUnit unit)
    {
        switch (program.Mechanic)
        {
            case PromotionMechanic.PercentOff:
                return Math.Max(0, unit.ListUnitPrice * ((program.PercentOff ?? 0) / 100.0));

            case PromotionMechanic.FixedPrice:
                // Most specific matching row wins: both dimensions set > one set > neither.
                var row = program.Prices
                    .Where(p => (p.ProjectionForm == null || p.ProjectionForm == unit.Form) && (p.SeatKind == null || p.SeatKind == unit.Kind))
                    .OrderByDescending(p => (p.ProjectionForm != null ? 1 : 0) + (p.SeatKind != null ? 1 : 0))
                    .FirstOrDefault();
                if (row is null)
                {
                    return 0;
                }
                // A Double row prices the whole pair; this unit already carries the per-row half-price.
                var fixedUnitPrice = unit.Kind == SeatKind.Double ? row.Price / 2 : row.Price;
                return Math.Max(0, unit.ListUnitPrice - fixedUnitPrice);

            default:
                return 0;
        }
    }

    public static bool IsBetterTiebreak(PromotionProgram candidate, PromotionProgram current)
    {
        if (candidate.DisplayOrder != current.DisplayOrder)
        {
            return candidate.DisplayOrder < current.DisplayOrder;
        }
        return candidate.Id.CompareTo(current.Id) < 0;
    }

    // Checks a program's theater / movie / day-of-week / time-of-day scope against the booking. Theater
    // and day/time scope come from the program's Schedule rows (zero rows = every theater/day/time);
    // movie scope is the program's own MovieId.
    public static bool MatchesProgramScope(PromotionProgram p, Guid? bookingTheaterId, ShowTime? showTime)
    {
        if (p.Schedules.Count > 0)
        {
            if (showTime == null)
            {
                // cannot verify a schedule-scoped program without a showtime
                return false;
            }
            var matchesAnySchedule = p.Schedules.Any(s =>
                (s.TheaterId == null || s.TheaterId == bookingTheaterId)
                && ScheduleWindowMatches(s.DaysOfWeekMask, s.StartTimeOfDay, s.EndTimeOfDay, showTime.StartTime));
            if (!matchesAnySchedule)
            {
                return false;
            }
        }

        if (p.MovieId != null)
        {
            if (showTime == null || showTime.MovieId != p.MovieId)
            {
                return false;
            }
        }
        return true;
    }

    private static bool ScheduleWindowMatches(int? daysOfWeekMask, TimeOnly? from, TimeOnly? to, DateTime showStart)
    {
        if (daysOfWeekMask.HasValue && (daysOfWeekMask.Value & (1 << (int)showStart.DayOfWeek)) == 0)
        {
            return false;
        }
        if (from.HasValue && to.HasValue)
        {
            var t = TimeOnly.FromDateTime(showStart);
            if (t < from.Value || t > to.Value)
            {
                return false;
            }
        }
        return true;
    }
}
