using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Stateless rules for movie comments and ratings.</summary>
internal static class ReviewRules
{
    private const int MaxCommentLength = 2000;

    public static string ValidateCommentContent(string? content)
    {
        var text = content?.Trim() ?? string.Empty;
        if (text.Length == 0)
        {
            throw new InvalidOperationException("A comment cannot be empty.");
        }
        if (text.Length > MaxCommentLength)
        {
            throw new InvalidOperationException($"A comment cannot be longer than {MaxCommentLength} characters.");
        }
        return text;
    }

    public static void ApplyRating(Evaluation evaluation, int score, string? reviewText)
    {
        evaluation.Score = score;
        if (reviewText != null)
        {
            evaluation.Review = reviewText.Length == 0 ? null : reviewText;
        }
        evaluation.LastUpdatedTime = DateTime.UtcNow;
    }
}
