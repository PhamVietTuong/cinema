namespace Cinema.Business.Helpers;

/// <summary>Normalizes optional text coming from a request.</summary>
internal static class TextNormalizer
{
    /// <summary>The trimmed text, or null when it is null, empty or only white space.</summary>
    public static string? TrimToNull(string? value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }
}
