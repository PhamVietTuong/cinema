namespace Cinema.Business.Helpers;

/// <summary>Validates a splash banner request.</summary>
internal static class SplashBannerRules
{
    public static void Validate(string title, string imageUrl, string? linkUrl, DateTime startDate, DateTime endDate)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            throw new InvalidOperationException("Title is required.");
        }
        if (string.IsNullOrWhiteSpace(imageUrl))
        {
            throw new InvalidOperationException("An image is required.");
        }
        if (endDate.Date < startDate.Date)
        {
            throw new InvalidOperationException("End date must not be before start date.");
        }
        if (linkUrl != null && !IsAllowedLink(linkUrl))
        {
            throw new InvalidOperationException("Link must be an http(s) URL or a site path starting with '/'.");
        }
    }

    private static bool IsAllowedLink(string linkUrl)
    {
        if (linkUrl.StartsWith('/') && !linkUrl.StartsWith("//") && !linkUrl.StartsWith(@"/\"))
        {
            return true;
        }
        return Uri.TryCreate(linkUrl, UriKind.Absolute, out var uri)
            && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
    }
}
