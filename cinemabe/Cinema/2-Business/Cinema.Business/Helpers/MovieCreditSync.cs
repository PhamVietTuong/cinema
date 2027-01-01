using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Reconciles a movie's stored credits with a requested list.</summary>
internal static class MovieCreditSync
{
    /// <summary>Reconciles the movie's tracked MovieCredits collection against the requested list by
    /// key (PersonId, CreditType): updates matches in place, adds new rows, removes rows no longer
    /// requested. Keeps Ids stable instead of clearing and re-adding everything.</summary>
    public static void SyncCredits(Movie movie, List<NormalizedCredit> requested, IMovieCreditStore creditStore)
    {
        var existingByKey = movie.MovieCredits.ToDictionary(c => (c.PersonId, c.CreditType));
        var requestedKeys = new HashSet<(Guid PersonId, CreditType CreditType)>();

        foreach (var r in requested)
        {
            var key = (r.PersonId, r.CreditType);
            requestedKeys.Add(key);
            if (existingByKey.TryGetValue(key, out var existing))
            {
                existing.CharacterName   = r.CharacterName;
                existing.DisplayOrder    = r.DisplayOrder;
                existing.LastUpdatedTime = DateTime.UtcNow;
            }
            else
            {
                // Appending to the tracked Movie's collection isn't enough here: BaseEntity.Id already
                // has a non-default Guid by the time EF sees this object, so the change tracker's
                // fixup would mark it Modified (-> a no-op UPDATE) instead of Added. TrackNew makes
                // the Add explicit.
                creditStore.TrackNew(new MovieCredit
                {
                    MovieId       = movie.Id,
                    PersonId      = r.PersonId,
                    CreditType    = r.CreditType,
                    CharacterName = r.CharacterName,
                    DisplayOrder  = r.DisplayOrder,
                });
            }
        }

        foreach (var stale in existingByKey.Where(kv => !requestedKeys.Contains(kv.Key)).Select(kv => kv.Value).ToList())
        {
            movie.MovieCredits.Remove(stale);
        }
    }
}
