using Cinema.Business.DTO.Catalog;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Checks on a promotion program request that need no database. PromotionProgramManager runs them, in order,
/// between its own existence checks.</summary>
internal static class PromotionProgramRules
{
    public static void ValidateDates(DateTime startDate, DateTime endDate)
    {
        if (endDate < startDate)
        {
            throw new InvalidOperationException("End date must not be before start date.");
        }
    }

    public static void ValidateMechanic(PromotionMechanic mechanic, double? percentOff, List<PromotionProgramPriceDTO> prices)
    {
        switch (mechanic)
        {
            case PromotionMechanic.FixedPrice:
                if (prices == null || prices.Count == 0)
                {
                    throw new InvalidOperationException("FixedPrice requires at least one price row.");
                }
                if (prices.Any(p => p.Price < 0))
                {
                    throw new InvalidOperationException("Price rows must not be negative.");
                }
                if (prices.Any(p => p.SeatKind == SeatKind.Aisle))
                {
                    throw new InvalidOperationException("Aisle is not a priced seat kind.");
                }
                if (prices.GroupBy(p => (p.ProjectionForm, p.SeatKind)).Any(g => g.Count() > 1))
                {
                    throw new InvalidOperationException("Duplicate price rows for the same format/seat kind.");
                }
                break;
            case PromotionMechanic.PercentOff:
                if (!(percentOff > 0) || percentOff > 100)
                {
                    throw new InvalidOperationException("PercentOff must be between 0 (exclusive) and 100.");
                }
                break;
        }
    }

    public static void ValidateSchedules(List<PromotionProgramScheduleDTO> schedules)
    {
        foreach (var s in schedules ?? new())
        {
            var hasStart = !string.IsNullOrWhiteSpace(s.StartTimeOfDay);
            var hasEnd = !string.IsNullOrWhiteSpace(s.EndTimeOfDay);
            if (hasStart != hasEnd)
            {
                throw new InvalidOperationException("A schedule row needs both a start and end time, or neither.");
            }
            if (hasStart && hasEnd)
            {
                var start = TimeOfDayParser.ParseOrNull(s.StartTimeOfDay);
                var end = TimeOfDayParser.ParseOrNull(s.EndTimeOfDay);
                if (start is null || end is null || start >= end)
                {
                    throw new InvalidOperationException("A schedule row's start time must be before its end time.");
                }
            }
        }
    }

    public static void ValidateAutoApply(PromotionMechanic mechanic, PromotionEligibility eligibility)
    {
        if (mechanic == PromotionMechanic.Info)
        {
            throw new InvalidOperationException("Info programs cannot be set to auto-apply.");
        }
        if (eligibility is PromotionEligibility.StudentOrTeacher or PromotionEligibility.AgeLimit)
        {
            throw new InvalidOperationException("StudentOrTeacher/AgeLimit eligibility cannot be auto-applied online (no verification available) — leave AutoApply off.");
        }
    }
}
