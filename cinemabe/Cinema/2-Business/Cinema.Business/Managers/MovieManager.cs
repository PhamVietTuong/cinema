using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Exceptions;
using Cinema.Business.DTO.Movies;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Extensions;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;

namespace Cinema.Business.Managers;

public class MovieManager : IMovieManager
{
    private readonly IApplicationUnitOfWork _uow;
    private readonly IExternalRatingsProvider _externalRatings;

    /// <summary>The movie-detail page shows today + the next 3 days; its date tabs slice this window
    /// entirely client-side (no re-fetch per tab), so the response must cover exactly it.</summary>
    private const int ScheduleWindowDays = 4;

    /// <summary>Top-level comments shown on first load and fetched per "load more" page.</summary>
    private const int CommentPageSize = 10;
    private const int MaxReviewLength = 1000;
    private const int MinScore = 1;
    private const int MaxScore = 10;
    /// <summary>A rating at or above this counts as a "like" when recommending by favourite genre (scale 1-10).</summary>
    private const int LikedScoreThreshold = 7;

    private const string ReviewNotAllowedMessage = "You can only rate or comment on a movie after watching it.";

    public MovieManager(IApplicationUnitOfWork uow, IExternalRatingsProvider externalRatings)
    {
        _uow = uow;
        _externalRatings = externalRatings;
    }

    public async Task<DefaultSearchResults<ImdbMatchDTO>> SearchImdbMatchesAsync(PagingSearchDTO search)
    {
        var title = search.Filters.GetString("title");
        int? year = null;
        if (int.TryParse(search.Filters.GetString("year"), out var parsedYear) && parsedYear > 0)
        {
            year = parsedYear;
        }

        IReadOnlyList<ImdbMatchDTO> matches = new List<ImdbMatchDTO>();
        if (!string.IsNullOrWhiteSpace(title))
        {
            matches = await _externalRatings.SearchImdbAsync(title, year);
        }

        return new DefaultSearchResults<ImdbMatchDTO>
        {
            Results      = matches.ToList(),
            TotalCount   = matches.Count,
            CountPerPage = matches.Count,
            Page         = 1
        };
    }

    public async Task<DefaultSearchResults<MovieDTO>> GetMoviesAsync(PagingSearchDTO search)
    {
        var page     = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize = search.PageSize  > 0 ? search.PageSize  : 12;

        // Date alone means "any theater showing it that day"; theater alone means "from now on".
        // Screenings that already started never count, so today (or a past date) is clamped to now.
        var date = search.Filters.GetDateOnly("date");
        var theaterId = search.Filters.GetGuid(FilterKeys.TheaterId);
        DateTime? showFrom = null;
        DateTime? showTo = null;
        if (date is DateOnly d)
        {
            var dayStart = d.ToDateTime(TimeOnly.MinValue);
            showFrom = dayStart > BusinessCalendar.LocalNow() ? dayStart : BusinessCalendar.LocalNow();
            showTo = dayStart.AddDays(1);
        }
        else if (theaterId.HasValue)
        {
            showFrom = BusinessCalendar.LocalNow();
        }

        var status = search.Filters.GetString("status");
        var filter = new MovieSearchFilter(
            Search: search.Filters.GetString("search") ?? search.Filters.GetString("title"),
            Director: search.Filters.GetString("director"),
            MovieTypeId: search.Filters.GetGuid("movieTypeId"),
            Language: search.Filters.GetString("language"),
            TheaterId: theaterId,
            ShowFrom: showFrom,
            ShowTo: showTo,
            Status: status is "now" or "coming" ? status : null);

        var (items, total) = await _uow.MovieStore.GetPagedAsync(filter, page, pageSize);
        var dtos = items.Select(MovieMappings.ToMovieDTO).ToList();

        // One grouped query for the whole page. Querying per movie made this endpoint issue
        // 1 + N queries, and GetRecommendedAsync calls it with a 200-row page.
        var ratings = await _uow.MovieStore.GetAverageRatingsAsync(dtos.Select(d => d.Id).ToList());
        foreach (var dto in dtos)
        {
            dto.AverageRating = ratings.TryGetValue(dto.Id, out var avg) ? avg : 0;
        }

        return new DefaultSearchResults<MovieDTO>
        {
            Results      = dtos,
            TotalCount   = total,
            CountPerPage = pageSize,
            Page         = page
        };
    }

    public async Task<DefaultSearchResults<MovieDTO>> GetNowShowingAsync(PagingSearchDTO search)
    {
        // Paged in SQL on a no-tracking query. This used to load every now-showing movie (plus all its evaluations, which
        // the DTO never read) as tracked entities and slice the page in memory.
        var page     = search.PageIndex > 0 ? search.PageIndex : 1;
        var hasSize  = search.PageSize > 0;
        var (items, total) = await _uow.MovieStore.GetPagedAsync(
            new MovieSearchFilter(Status: "now"), page, hasSize ? search.PageSize : int.MaxValue);

        return new DefaultSearchResults<MovieDTO>
        {
            Results      = items.Select(MovieMappings.ToMovieDTO).ToList(),
            TotalCount   = total,
            CountPerPage = hasSize ? search.PageSize : total,
            Page         = page
        };
    }

    public async Task<DefaultSearchResults<MovieDTO>> GetComingSoonAsync(PagingSearchDTO search)
    {
        // Paged in SQL (same query as the "coming" status filter) instead of loading every upcoming movie. An
        // unspecified page size keeps the old "everything" behaviour via an unbounded page.
        var page    = search.PageIndex > 0 ? search.PageIndex : 1;
        var hasSize = search.PageSize > 0;
        var (items, total) = await _uow.MovieStore.GetPagedAsync(
            new MovieSearchFilter(Status: "coming"), page, hasSize ? search.PageSize : int.MaxValue);

        return new DefaultSearchResults<MovieDTO>
        {
            Results      = items.Select(MovieMappings.ToMovieDTO).ToList(),
            TotalCount   = total,
            CountPerPage = hasSize ? search.PageSize : total,
            Page         = page
        };
    }

    public async Task<DefaultSearchResults<ShowTimeListDTO>> GetShowTimesAsync(PagingSearchDTO search)
    {
        var movieId   = search.Filters.GetGuid("movieId")   ?? Guid.Empty;
        var theaterId = search.Filters.GetGuid(FilterKeys.TheaterId) ?? Guid.Empty;
        var date      = search.Filters.GetDateOnly("date")  ?? DateOnly.FromDateTime(BusinessCalendar.LocalNow().Date);

        var showTimes = await _uow.ShowTimeStore.GetByMovieAndDateAsync(movieId, theaterId, date);
        var dtos = showTimes.Select(MovieMappings.ToShowTimeListDTO).ToList();

        return new DefaultSearchResults<ShowTimeListDTO>
        {
            Results      = dtos,
            TotalCount   = dtos.Count,
            CountPerPage = dtos.Count,
            Page         = 1
        };
    }

    public async Task<DefaultSearchResults<ShowTimeSearchResultDTO>> SearchShowTimesAsync(PagingSearchDTO search)
    {
        var page     = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize = search.PageSize  > 0 ? Math.Min(search.PageSize, 100) : 20;

        var date     = search.Filters.GetDateOnly("date");
        var timeFrom = TimeOfDayParser.ParseOrThrow(search.Filters.GetString("timeFrom"));
        var timeTo   = TimeOfDayParser.ParseOrThrow(search.Filters.GetString("timeTo"));
        if (timeFrom.HasValue && timeTo.HasValue && timeFrom > timeTo)
        {
            throw new InvalidOperationException("The start of the time range must not be after its end.");
        }

        // A given date covers that day, but only screenings that have not started yet: today (or a past
        // date) is clamped to now, so a past date yields nothing.
        var dayStart = date.HasValue ? date.Value.ToDateTime(TimeOnly.MinValue) : BusinessCalendar.LocalNow();
        var from = dayStart > BusinessCalendar.LocalNow() ? dayStart : BusinessCalendar.LocalNow();
        DateTime? to = date.HasValue ? dayStart.AddDays(1) : null;

        var filter = new ShowTimeSearchFilter(
            MovieId: search.Filters.GetGuid("movieId"),
            TheaterId: search.Filters.GetGuid(FilterKeys.TheaterId),
            MovieTypeId: search.Filters.GetGuid("movieTypeId"),
            Language: search.Filters.GetString("language"),
            From: from,
            To: to,
            TimeFrom: timeFrom,
            TimeTo: timeTo);

        var (rows, total) = await _uow.ShowTimeStore.SearchRoomsAsync(filter, page, pageSize);
        return new DefaultSearchResults<ShowTimeSearchResultDTO>
        {
            Results = rows.Select(MovieMappings.ToShowTimeSearchResultDTO).ToList(),
            TotalCount   = total,
            CountPerPage = pageSize,
            Page         = page
        };
    }

    public async Task<List<string>> GetMovieLanguagesAsync()
    {
        return (await _uow.MovieStore.GetLanguagesAsync()).ToList();
    }

    public async Task<MovieDetailDTO> GetDetailAsync(Guid id, Guid? userId)
    {
        var movie = await _uow.MovieStore.GetDetailAsync(id);
        if (movie == null)
        {
            throw new KeyNotFoundException($"Movie {id} not found.");
        }
        return await BuildDetailAsync(movie, userId);
    }

    public async Task<MovieDetailDTO> GetDetailBySlugAsync(string slug, Guid? userId)
    {
        var normalizedSlug = slug?.Trim().ToLowerInvariant() ?? string.Empty;
        var movie = normalizedSlug.Length > 0 ? await _uow.MovieStore.GetDetailBySlugAsync(normalizedSlug) : null;
        // A deactivated (deleted) movie is gone for the public, exactly as in the listing (MovieStore only lists IsActive).
        if (movie == null || !movie.IsActive)
        {
            throw new KeyNotFoundException($"Movie '{slug}' not found.");
        }
        return await BuildDetailAsync(movie, userId);
    }

    private async Task<MovieDetailDTO> BuildDetailAsync(Movie movie, Guid? userId)
    {
        var id = movie.Id;
        // Started first so it overlaps the DB queries below; the provider never touches the DbContext.
        var externalRatingsTask = _externalRatings.GetRatingsAsync(movie.Title, movie.ReleaseDate.Year, movie.ImdbId);
        var dto = movie.ToDTO<Movie, MovieDetailDTO>();
        MovieMappings.ApplyMovieComputedFields(movie, dto);
        dto.AgeRestrictionDescription = movie.AgeRestriction?.Description ?? string.Empty;
        dto.AgeRestrictionMinAge      = movie.AgeRestriction?.MinAge ?? 0;
        // Bounded schedule window (today + next ScheduleWindowDays-1 more days): the detail page's
        // date tabs slice this client-side with no further requests, and "now" (not just "today")
        // excludes screenings that have already started — the detail page's showtimes are booking
        // links, so a screening that already started must not be clickable.
        var now  = BusinessCalendar.LocalNow();
        var from = now;
        var to   = BusinessCalendar.LocalNow().Date.AddDays(ScheduleWindowDays);
        var scheduleRows = await _uow.ShowTimeStore.GetMovieScheduleAsync(id, from, to);

        // AvailableSeats = room capacity minus seats already booked (Pending/Paid) for that showtime.
        // Booked counts come from one grouped query for the whole movie — querying per showtime-room
        // turned a public page into 1 + N round-trips as a film's schedule grew.
        var bookedCounts = await _uow.SeatStore.GetBookedSeatCountsByMovieAsync(id);
        var summaries = scheduleRows.Select(row =>
        {
            var booked = bookedCounts.TryGetValue((row.ShowTimeId, row.RoomId), out var n) ? n : 0;
            return MovieMappings.ToShowTimeSummaryDTO(row, booked);
        }).ToList();
        dto.ShowTimes = summaries;
        dto.AverageRating             = await _uow.MovieStore.GetAverageRatingAsync(id);
        dto.RatingCount               = await _uow.MovieStore.GetRatingCountAsync(id);
        dto.TotalComments             = await _uow.CommentStore.CountApprovedForMovieAsync(id);
        dto.RecentComments = (await _uow.CommentStore.GetRecentForMovieAsync(id, CommentPageSize))
            .Select(c => MovieMappings.ToCommentDTO(c, userId)).ToList();
        if (userId is Guid uid)
        {
            dto.CanReview = await CanReviewAsync(id, uid);
            var mine = await _uow.EvaluationStore.GetUserEvaluationAsync(id, uid);
            if (mine is { } m)
            {
                dto.MyRating = m.Score;
                dto.MyReview = m.Review;
            }
        }
        dto.Credits = (await _uow.MovieCreditStore.GetByMovieAsync(id)).Select(MovieMappings.ToCreditDTO).ToList();
        dto.ExternalRatings = await externalRatingsTask;
        return dto;
    }

    public async Task<MovieDTO> CreateAsync(CreateMovieRequest request)
    {
        var movie = request.ToNewEntity<CreateMovieRequest, Movie>();
        movie.Slug = await GenerateUniqueSlugAsync(request.Title);
        movie.ImdbId = TextNormalizer.TrimToNull(request.ImdbId);
        movie.MovieTypeDetails = request.MovieTypeIds.Select(id => new MovieTypeDetail { MovieTypeId = id }).ToList();
        if (request.Credits is { Count: > 0 })
        {
            var normalized = await MovieCreditNormalizer.NormalizeCreditsAsync(request.Credits, _uow.PersonStore);
            movie.MovieCredits = normalized.Select(c => new MovieCredit
            {
                PersonId      = c.PersonId,
                CreditType    = c.CreditType,
                CharacterName = c.CharacterName,
                DisplayOrder  = c.DisplayOrder,
            }).ToList();
        }
        // Any Person created or edited by NormalizeCreditsAsync (staged via PersonStore.TrackNew, or
        // mutated on an already-tracked/loaded entity) commits here, atomically with the movie.
        await _uow.MovieStore.CreateAsync(movie);
        return await GetBasicDTOAsync(movie.Id);
    }

    public async Task<MovieDTO> UpdateAsync(UpdateMovieRequest request)
    {
        var movie = await _uow.MovieStore.GetForUpdateAsync(request.Id);
        if (movie == null)
        {
            throw new KeyNotFoundException($"Movie {request.Id} not found.");
        }

        // Validate before mutating anything, so a bad request leaves the movie untouched.
        var normalizedCredits = request.Credits != null ? await MovieCreditNormalizer.NormalizeCreditsAsync(request.Credits, _uow.PersonStore) : null;

        // Slug is deliberately not patched here: it is generated once at creation and stays stable
        // across title edits so shared links and bookmarks keep working.
        movie.PatchEntity<Movie, UpdateMovieRequest>(request);
        movie.EndDate = request.EndDate;
        movie.ImdbId = TextNormalizer.TrimToNull(request.ImdbId);

        // Reconcile genre links against the requested set on the tracked collection.
        movie.MovieTypeDetails.Clear();
        foreach (var typeId in request.MovieTypeIds.Distinct())
        {
            movie.MovieTypeDetails.Add(new MovieTypeDetail { MovieId = movie.Id, MovieTypeId = typeId });
        }

        if (normalizedCredits != null)
        {
            MovieCreditSync.SyncCredits(movie, normalizedCredits, _uow.MovieCreditStore);
        }

        movie.LastUpdatedTime = DateTime.UtcNow;
        await _uow.SaveChangesAsync();
        return await GetBasicDTOAsync(request.Id);
    }

    public async Task DeleteAsync(Guid id)
    {
        var movie = await _uow.MovieStore.GetByIdAsync(id);
        if (movie == null)
        {
            throw new KeyNotFoundException($"Movie {id} not found.");
        }
        movie.IsActive = false;
        await _uow.MovieStore.UpdateAsync(movie);
        await _uow.SaveChangesAsync();
    }

    public async Task<CommentDTO> AddCommentAsync(Guid movieId, Guid userId, string content, Guid? parentId)
    {
        var text = ReviewRules.ValidateCommentContent(content);
        await EnsureCanReviewAsync(movieId, userId);

        if (parentId is Guid pid)
        {
            // Replies are one level deep: the parent must exist on this movie, be visible and be top-level.
            var parent = await _uow.CommentStore.GetByIdAsync(pid);
            if (parent is null || parent.MovieId != movieId || !parent.IsApproved || parent.ParentId != null)
            {
                throw new InvalidOperationException("You can only reply to an existing top-level comment on this movie.");
            }
        }

        var comment = new Comment { MovieId = movieId, UserId = userId, Content = text, ParentId = parentId };
        await _uow.CommentStore.CreateAsync(comment);
        return new CommentDTO { Id = comment.Id, Content = text, ParentId = parentId, UserId = userId, IsMine = true, CreationTime = DateTime.UtcNow };
    }

    public async Task<DefaultSearchResults<CommentDTO>> GetCommentsAsync(Guid movieId, Guid? userId, PagingSearchDTO search)
    {
        var page     = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize = search.PageSize  > 0 ? Math.Min(search.PageSize, 50) : CommentPageSize;
        var (items, total) = await _uow.CommentStore.GetPagedForMovieAsync(movieId, page, pageSize);
        return new DefaultSearchResults<CommentDTO>
        {
            Results      = items.Select(c => MovieMappings.ToCommentDTO(c, userId)).ToList(),
            TotalCount   = total,
            CountPerPage = pageSize,
            Page         = page
        };
    }

    public async Task<CommentDTO> UpdateOwnCommentAsync(Guid commentId, Guid userId, string content)
    {
        var text = ReviewRules.ValidateCommentContent(content);
        var comment = await _uow.CommentStore.GetByIdAsync(commentId)
            ?? throw new KeyNotFoundException($"Comment {commentId} not found.");
        if (comment.UserId != userId)
        {
            throw new AccessDeniedException("You can only edit your own comments.");
        }
        comment.Content = text;
        comment.LastUpdatedTime = DateTime.UtcNow;
        await _uow.CommentStore.UpdateAsync(comment);
        await _uow.SaveChangesAsync();
        return new CommentDTO
        {
            Id = comment.Id, Content = text, ParentId = comment.ParentId, UserId = userId, IsMine = true,
            CreationTime = comment.CreationTime,
        };
    }

    public async Task DeleteOwnCommentAsync(Guid commentId, Guid userId)
    {
        var comment = await _uow.CommentStore.GetByIdAsync(commentId)
            ?? throw new KeyNotFoundException($"Comment {commentId} not found.");
        if (comment.UserId != userId)
        {
            throw new AccessDeniedException("You can only delete your own comments.");
        }
        await DeleteWithRepliesAsync(comment);
    }

    public async Task<DefaultSearchResults<CommentModerationDTO>> GetCommentsForModerationAsync(PagingSearchDTO search)
    {
        var approved = search.Filters.GetBool("approved");
        var movieId  = search.Filters.GetGuid("movieId");
        var (page, size) = PagingHelper.ResolvePaging(search);

        var (items, total) = await _uow.CommentStore.GetForModerationAsync(approved, movieId, page, size);
        return new DefaultSearchResults<CommentModerationDTO>
        {
            Results = items.Select(MovieMappings.ToCommentModerationDTO).ToList(),
            TotalCount   = total,
            Page         = page,
            CountPerPage = size,
        };
    }

    public async Task<bool> ModerateCommentAsync(Guid commentId, bool approved)
    {
        var comment = await _uow.CommentStore.GetByIdAsync(commentId);
        if (comment is null)
        {
            return false;
        }
        comment.IsApproved = approved;
        await _uow.CommentStore.UpdateAsync(comment);
        await _uow.SaveChangesAsync();
        return true;
    }

    public async Task<bool> DeleteCommentAsync(Guid commentId)
    {
        var comment = await _uow.CommentStore.GetByIdAsync(commentId);
        if (comment is null)
        {
            return false;
        }
        await DeleteWithRepliesAsync(comment);
        return true;
    }

    /// <summary>Removes a comment and its direct replies (replies are one level deep) so none is left orphaned.
    /// Each store delete commits on its own, so an explicit transaction keeps a failure partway through from
    /// leaving some replies deleted and the parent still standing.</summary>
    private async Task DeleteWithRepliesAsync(Comment comment)
    {
        await _uow.BeginTransactionAsync();
        try
        {
            // One set-based delete for all direct replies instead of loading and deleting them one by one.
            await _uow.CommentStore.ExecuteDeleteAsync(c => c.ParentId == comment.Id);
            await _uow.CommentStore.DeleteAsync(comment);
            await _uow.SaveChangesAsync();
            await _uow.CommitTransactionAsync();
        }
        catch
        {
            await _uow.RollbackTransactionAsync();
            throw;
        }
    }

    public async Task<int> RateMovieAsync(Guid movieId, Guid userId, int score, string? review)
    {
        if (score < MinScore || score > MaxScore)
        {
            throw new InvalidOperationException($"A rating must be between {MinScore} and {MaxScore}.");
        }
        var reviewText = review?.Trim();
        if (reviewText != null && reviewText.Length > MaxReviewLength)
        {
            throw new InvalidOperationException($"A review cannot be longer than {MaxReviewLength} characters.");
        }
        await EnsureCanReviewAsync(movieId, userId);

        // null review = "keep what is saved" (a star click); a blank string clears it.
        var existing = (await _uow.EvaluationStore.FindAsync(e => e.MovieId == movieId && e.UserId == userId)).FirstOrDefault();
        if (existing != null)
        {
            ReviewRules.ApplyRating(existing, score, reviewText);
            await _uow.EvaluationStore.UpdateAsync(existing);
            await _uow.SaveChangesAsync();
            return score;
        }

        var created = await _uow.EvaluationStore.TryAddAsync(new Evaluation
        {
            MovieId = movieId, UserId = userId, Score = score,
            Review = string.IsNullOrEmpty(reviewText) ? null : reviewText,
        });
        if (!created)
        {
            // Two concurrent first ratings: the unique (MovieId, UserId) index rejected the second insert,
            // so it becomes an update of the row the first request created.
            var winner = (await _uow.EvaluationStore.FindAsync(e => e.MovieId == movieId && e.UserId == userId)).First();
            ReviewRules.ApplyRating(winner, score, reviewText);
            await _uow.EvaluationStore.UpdateAsync(winner);
            await _uow.SaveChangesAsync();
        }
        return score;
    }

    public async Task<List<MovieDTO>> GetRecommendedAsync(Guid? userId, int count)
    {
        // Candidate pool: active movies (GetMoviesAsync already fills rating + genres).
        var pool = (await GetMoviesAsync(new PagingSearchDTO { PageIndex = 1, PageSize = 200, Filters = new() }))
            .Results.Where(m => m.IsActive).ToList();

        var ratedIds  = new HashSet<Guid>();
        var favGenres = new HashSet<string>();
        if (userId is Guid uid)
        {
            var evals = (await _uow.EvaluationStore.FindAsync(e => e.UserId == uid)).ToList();
            ratedIds  = evals.Select(e => e.MovieId).ToHashSet();
            var liked = evals.Where(e => e.Score >= LikedScoreThreshold).Select(e => e.MovieId).ToHashSet();
            favGenres = pool.Where(m => liked.Contains(m.Id)).SelectMany(m => m.Genres).ToHashSet();
        }

        // Movies in a favourite genre first, then highest-rated; exclude ones already rated.
        return pool
            .Where(m => !ratedIds.Contains(m.Id))
            .OrderByDescending(m => m.Genres.Any(g => favGenres.Contains(g)) ? 1 : 0)
            .ThenByDescending(m => m.AverageRating)
            .ThenByDescending(m => m.RatingCount)
            .Take(count > 0 ? count : 8)
            .ToList();
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private async Task<string> GenerateUniqueSlugAsync(string title)
    {
        var baseSlug = SlugHelper.ToBaseSlug(title);
        var taken = await _uow.MovieStore.GetSlugsStartingWithAsync(baseSlug);
        return SlugHelper.PickUnique(baseSlug, taken);
    }

    private Task<bool> CanReviewAsync(Guid movieId, Guid userId)
    {
        return _uow.InvoiceStore.HasWatchedMovieAsync(userId, movieId, BusinessCalendar.LocalNow());
    }

    private async Task EnsureCanReviewAsync(Guid movieId, Guid userId)
    {
        if (!await CanReviewAsync(movieId, userId))
        {
            throw new AccessDeniedException(ReviewNotAllowedMessage);
        }
    }

    private async Task<MovieDTO> GetBasicDTOAsync(Guid id)
    {
        var movie = await _uow.MovieStore.GetDetailAsync(id);
        if (movie == null)
        {
            throw new KeyNotFoundException();
        }
        return MovieMappings.ToMovieDTO(movie);
    }
}
