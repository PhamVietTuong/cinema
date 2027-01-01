using System.Globalization;

namespace Cinema.Business.Helpers;

/// <summary>Parses an "HH:mm" time of day sent as text.</summary>
internal static class TimeOfDayParser
{
    /// <summary>Null when blank; throws when the text is not a time (search filters).</summary>
    public static TimeOnly? ParseOrThrow(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }
        if (!TimeOnly.TryParse(value, CultureInfo.InvariantCulture, out var time))
        {
            throw new InvalidOperationException($"'{value}' is not a valid time (expected HH:mm).");
        }
        return time;
    }

    /// <summary>Null when the text is blank or not a time; the caller decides whether that is an error.</summary>
    public static TimeOnly? ParseOrNull(string? value)
    {
        return TimeOnly.TryParse(value, out var time) ? time : null;
    }
}
