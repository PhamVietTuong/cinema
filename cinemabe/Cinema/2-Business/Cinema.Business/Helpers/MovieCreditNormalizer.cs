using Cinema.Business.DTO.Movies;
using Cinema.Business.Managers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Turns the credit list of a movie request into validated rows that point at real people.</summary>
internal static class MovieCreditNormalizer
{
    /// <summary>Validates and resolves a requested credit list. Every row always carries a PersonName
    /// (and optional PersonPhotoUrl): when PersonId is set, these edit that Person in place (applies to
    /// every movie they're credited on); when absent, they match-or-create by name. Phases 1-5 are
    /// read-only; phase 6 is the only mutation, reached only once every row has validated.
    /// 1. Per row, no DB access: a defined CreditType, a non-blank PersonName, and an explicit-id
    ///    (PersonId, CreditType) duplicate check — so a request using only explicit picks never
    ///    touches PersonStore.
    /// 2. One query loads every Person referenced by an explicit PersonId or by any row's PersonName
    ///    (tracked — a row with an id may edit that Person).
    /// 3. Every explicit PersonId must resolve to a loaded Person.
    /// 4. Computes the desired (Name, PhotoUrl) per explicit id (rows disagreeing about the same
    ///    person are rejected), then validates each resulting rename against every other loaded
    ///    person's current name and every other rename in this request — this also rejects a two-way
    ///    name swap, since each side's target name is still "currently taken" by the other.
    /// 5. Resolves every row, in request order, to a real PersonId: explicit; a name matching a phase-4
    ///    rename target; an existing Person matched by name (a non-blank photo here replaces theirs,
    ///    unless that person already has an explicit edit in this request, which wins); or a brand-new,
    ///    not-yet-saved Person (first non-blank photo among same-named new rows wins) — then checks the
    ///    resulting (PersonId, CreditType) pair for duplicates.
    /// 6. Applies every Person edit and stages every new Person via PersonStore.TrackNew.
    /// Throws InvalidOperationException (-> 400) on any violation.</summary>
    public static async Task<List<NormalizedCredit>> NormalizeCreditsAsync(List<MovieCreditRequest> credits, IPersonStore personStore)
    {
        if (credits.Count == 0)
        {
            return new List<NormalizedCredit>();
        }

        var trimmedNames = new string[credits.Count];
        var explicitIds = new List<Guid>();
        var allNames = new List<string>();
        var seenKeys = new HashSet<(Guid PersonId, CreditType CreditType)>();

        for (var i = 0; i < credits.Count; i++)
        {
            var c = credits[i];
            if (!Enum.IsDefined(c.CreditType))
            {
                throw new InvalidOperationException("Invalid credit type.");
            }

            var name = c.PersonName.Trim();
            if (name.Length == 0)
            {
                throw new InvalidOperationException("Each credit must name a person.");
            }
            trimmedNames[i] = name;
            allNames.Add(name);

            if (c.PersonId is { } id && id != Guid.Empty)
            {
                explicitIds.Add(id);
                if (!seenKeys.Add((id, c.CreditType)))
                {
                    throw new InvalidOperationException("The same person cannot be credited twice in the same role.");
                }
            }
        }

        var distinctExplicitIds = explicitIds.Distinct().ToList();
        var distinctNames = allNames.Distinct(StringComparer.OrdinalIgnoreCase).ToList();

        var loaded = distinctExplicitIds.Count > 0 || distinctNames.Count > 0
            ? (await personStore.FindAllAsync(p => distinctExplicitIds.Contains(p.Id) || distinctNames.Contains(p.Name))).ToList()
            : new List<Person>();

        var byId = loaded.ToDictionary(p => p.Id);
        var byName = new Dictionary<string, Person>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in loaded)
        {
            byName[p.Name] = p;
        }

        if (distinctExplicitIds.Any(id => !byId.ContainsKey(id)))
        {
            throw new InvalidOperationException("One or more credited people no longer exist.");
        }

        // Phase 4: the desired Name/PhotoUrl per explicit id, and the renames that result.
        var desiredById = new Dictionary<Guid, (string Name, string? Photo)>();
        for (var i = 0; i < credits.Count; i++)
        {
            if (credits[i].PersonId is not { } id || id == Guid.Empty)
            {
                continue;
            }
            var desired = (Name: trimmedNames[i], Photo: TextNormalizer.TrimToNull(credits[i].PersonPhotoUrl));
            if (desiredById.TryGetValue(id, out var already) &&
                (!string.Equals(already.Name, desired.Name, StringComparison.Ordinal) || already.Photo != desired.Photo))
            {
                throw new InvalidOperationException("Conflicting name/photo for the same person in this save.");
            }
            desiredById[id] = desired;
        }

        var renameTargets = new Dictionary<string, Guid>(StringComparer.OrdinalIgnoreCase);
        foreach (var (id, desired) in desiredById)
        {
            if (string.Equals(byId[id].Name, desired.Name, StringComparison.Ordinal))
            {
                continue;
            }
            if (byName.TryGetValue(desired.Name, out var clash) && clash.Id != id)
            {
                throw new InvalidOperationException("A person with this name already exists.");
            }
            if (renameTargets.TryGetValue(desired.Name, out var claimedBy) && claimedBy != id)
            {
                throw new InvalidOperationException("A person with this name already exists.");
            }
            renameTargets[desired.Name] = id;
        }

        // Phase 5: resolve every row to a real PersonId, in request order.
        var pendingByName = new Dictionary<string, Person>(StringComparer.OrdinalIgnoreCase);
        var matchedPhotoById = new Dictionary<Guid, string?>();
        var normalized = new List<NormalizedCredit>(credits.Count);

        for (var i = 0; i < credits.Count; i++)
        {
            var c = credits[i];
            var name = trimmedNames[i];
            var hasId = c.PersonId is { } pid && pid != Guid.Empty;
            Guid personId;

            if (hasId)
            {
                personId = c.PersonId!.Value;
            }
            else if (renameTargets.TryGetValue(name, out var renamedId))
            {
                personId = renamedId;
            }
            else if (byName.TryGetValue(name, out var existing))
            {
                if (desiredById.TryGetValue(existing.Id, out var existingDesired) &&
                    !string.Equals(existingDesired.Name, name, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException($"'{name}' conflicts with a person being renamed in this save.");
                }
                personId = existing.Id;
                // An explicit edit elsewhere in this request already governs this person's final
                // photo (applied in phase 6); only track a name-matched photo when there isn't one.
                var photo = TextNormalizer.TrimToNull(c.PersonPhotoUrl);
                if (photo != null && !desiredById.ContainsKey(existing.Id))
                {
                    if (matchedPhotoById.TryGetValue(existing.Id, out var already) && already != photo)
                    {
                        throw new InvalidOperationException("Conflicting name/photo for the same person in this save.");
                    }
                    matchedPhotoById[existing.Id] = photo;
                }
            }
            else if (pendingByName.TryGetValue(name, out var pending))
            {
                personId = pending.Id;
                var photo = TextNormalizer.TrimToNull(c.PersonPhotoUrl);
                if (pending.PhotoUrl == null && photo != null)
                {
                    pending.PhotoUrl = photo;
                }
            }
            else
            {
                var created = new Person { Name = name, PhotoUrl = TextNormalizer.TrimToNull(c.PersonPhotoUrl) };
                pendingByName[name] = created;
                personId = created.Id;
            }

            if (!hasId && !seenKeys.Add((personId, c.CreditType)))
            {
                throw new InvalidOperationException("The same person cannot be credited twice in the same role.");
            }

            var characterName = c.CreditType == CreditType.Director ? null : TextNormalizer.TrimToNull(c.CharacterName);
            normalized.Add(new NormalizedCredit(personId, c.CreditType, characterName, c.DisplayOrder));
        }

        // Phase 6: the only mutation, reached only once every row above has validated.
        foreach (var (id, desired) in desiredById)
        {
            var person = byId[id];
            if (!string.Equals(person.Name, desired.Name, StringComparison.Ordinal) || person.PhotoUrl != desired.Photo)
            {
                person.Name = desired.Name;
                person.PhotoUrl = desired.Photo;
                person.LastUpdatedTime = DateTime.UtcNow;
            }
        }
        foreach (var (id, photo) in matchedPhotoById)
        {
            var person = byId[id];
            if (person.PhotoUrl != photo)
            {
                person.PhotoUrl = photo;
                person.LastUpdatedTime = DateTime.UtcNow;
            }
        }
        foreach (var person in pendingByName.Values)
        {
            personStore.TrackNew(person);
        }

        return normalized;
    }
}
