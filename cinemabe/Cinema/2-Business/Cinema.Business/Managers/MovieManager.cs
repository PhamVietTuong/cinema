using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Exceptions;
using Cinema.Business.DTO;
using Cinema.Business.DTO.Movies;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Extensions;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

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
    private const int MaxCommentLength = 2000;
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
        var dtos = items.Select(ToMovieDTO).ToList();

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
            Results      = items.Select(ToMovieDTO).ToList(),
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
            Results      = items.Select(ToMovieDTO).ToList(),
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
        var dtos = showTimes.Select(s => new ShowTimeListDTO
        {
            Id             = s.Id,
            StartTime      = s.StartTime,
            EndTime        = s.EndTime,
            ProjectionForm = s.ProjectionForm,
            ShowTimeType   = s.ShowTimeType,
            Rooms = s.Rooms.Select(sr => new ShowTimeRoomDTO
            {
                RoomId       = sr.RoomId,
                RoomName     = sr.RoomName,
                RoomTypeName = sr.RoomTypeName,
                TheaterName  = sr.TheaterName,
                BasePrice    = sr.BasePrice
            }).ToList()
        }).ToList();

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
        var timeFrom = ParseTimeOfDay(search.Filters.GetString("timeFrom"));
        var timeTo   = ParseTimeOfDay(search.Filters.GetString("timeTo"));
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
            Results = rows.Select(r => new ShowTimeSearchResultDTO
            {
                ShowTimeId     = r.ShowTimeId,
                RoomId         = r.RoomId,
                StartTime      = r.StartTime,
                EndTime        = r.EndTime,
                ProjectionForm = r.ProjectionForm,
                MovieId        = r.MovieId,
                MovieTitle     = r.MovieTitle,
                MovieSlug      = r.MovieSlug,
                PosterUrl      = r.PosterUrl,
                Language       = r.Language,
                TheaterId      = r.TheaterId,
                TheaterName    = r.TheaterName,
                RoomName       = r.RoomName,
                RoomTypeName   = r.RoomTypeName,
                BasePrice      = r.BasePrice,
            }).ToList(),
            TotalCount   = total,
            CountPerPage = pageSize,
            Page         = page
        };
    }

    public async Task<List<string>> GetMovieLanguagesAsync()
    {
        return (await _uow.MovieStore.GetLanguagesAsync()).ToList();
    }

    private static TimeOnly? ParseTimeOfDay(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }
        if (!TimeOnly.TryParse(value, System.Globalization.CultureInfo.InvariantCulture, out var time))
        {
            throw new InvalidOperationException($"'{value}' is not a valid time (expected HH:mm).");
        }
        return time;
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
        ApplyMovieComputedFields(movie, dto);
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
            return new ShowTimeSummaryDTO
            {
                Id             = row.ShowTimeId,
                StartTime      = row.StartTime,
                EndTime        = row.EndTime,
                ProjectionForm = row.ProjectionForm,
                RoomId         = row.RoomId,
                RoomName       = row.RoomName,
                RoomTypeName   = row.RoomTypeName,
                TheaterId      = row.TheaterId,
                TheaterName    = row.TheaterName,
                TheaterAddress = row.TheaterAddress,
                AvailableSeats = Math.Max(0, row.Capacity - booked),
            };
        }).ToList();
        dto.ShowTimes = summaries;
        dto.AverageRating             = await _uow.MovieStore.GetAverageRatingAsync(id);
        dto.RatingCount               = await _uow.MovieStore.GetRatingCountAsync(id);
        dto.TotalComments             = await _uow.CommentStore.CountApprovedForMovieAsync(id);
        dto.RecentComments = (await _uow.CommentStore.GetRecentForMovieAsync(id, CommentPageSize))
            .Select(c => ToCommentDTO(c, userId)).ToList();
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
        dto.Credits = (await _uow.MovieCreditStore.GetByMovieAsync(id)).Select(ToCreditDTO).ToList();
        dto.ExternalRatings = await externalRatingsTask;
        return dto;
    }

    public async Task<MovieDTO> CreateAsync(CreateMovieRequest request)
    {
        var movie = request.ToNewEntity<CreateMovieRequest, Movie>();
        movie.Slug = await GenerateUniqueSlugAsync(request.Title);
        movie.ImdbId = NormalizeImdbId(request.ImdbId);
        movie.MovieTypeDetails = request.MovieTypeIds.Select(id => new MovieTypeDetail { MovieTypeId = id }).ToList();
        if (request.Credits is { Count: > 0 })
        {
            var normalized = await NormalizeCreditsAsync(request.Credits);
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
        var normalizedCredits = request.Credits != null ? await NormalizeCreditsAsync(request.Credits) : null;

        // Slug is deliberately not patched here: it is generated once at creation and stays stable
        // across title edits so shared links and bookmarks keep working.
        movie.PatchEntity<Movie, UpdateMovieRequest>(request);
        movie.EndDate = request.EndDate;
        movie.ImdbId = NormalizeImdbId(request.ImdbId);

        // Reconcile genre links against the requested set on the tracked collection.
        movie.MovieTypeDetails.Clear();
        foreach (var typeId in request.MovieTypeIds.Distinct())
        {
            movie.MovieTypeDetails.Add(new MovieTypeDetail { MovieId = movie.Id, MovieTypeId = typeId });
        }

        if (normalizedCredits != null)
        {
            SyncCredits(movie, normalizedCredits, _uow.MovieCreditStore);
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
        var text = ValidateCommentContent(content);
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
            Results      = items.Select(c => ToCommentDTO(c, userId)).ToList(),
            TotalCount   = total,
            CountPerPage = pageSize,
            Page         = page
        };
    }

    public async Task<CommentDTO> UpdateOwnCommentAsync(Guid commentId, Guid userId, string content)
    {
        var text = ValidateCommentContent(content);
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

    private static string ValidateCommentContent(string? content)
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

    public async Task<DefaultSearchResults<CommentModerationDTO>> GetCommentsForModerationAsync(PagingSearchDTO search)
    {
        var approved = search.Filters.GetBool("approved");
        var movieId  = search.Filters.GetGuid("movieId");
        var page     = search.PageIndex > 0 ? search.PageIndex : 1;
        var size     = search.PageSize  > 0 ? search.PageSize  : 20;

        var (items, total) = await _uow.CommentStore.GetForModerationAsync(approved, movieId, page, size);
        return new DefaultSearchResults<CommentModerationDTO>
        {
            Results = items.Select(c => new CommentModerationDTO
            {
                Id           = c.Id,
                MovieId      = c.MovieId,
                MovieTitle   = c.MovieTitle,
                UserName     = c.UserName,
                Content      = c.Content,
                IsApproved   = c.IsApproved,
                ParentId     = c.ParentId,
                CreationTime = c.CreationTime,
            }).ToList(),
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
            ApplyRating(existing, score, reviewText);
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
            ApplyRating(winner, score, reviewText);
            await _uow.EvaluationStore.UpdateAsync(winner);
            await _uow.SaveChangesAsync();
        }
        return score;
    }

    private static void ApplyRating(Evaluation evaluation, int score, string? reviewText)
    {
        evaluation.Score = score;
        if (reviewText != null)
        {
            evaluation.Review = reviewText.Length == 0 ? null : reviewText;
        }
        evaluation.LastUpdatedTime = DateTime.UtcNow;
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

    /// <summary>A credit row after validation/resolution: PersonId is always a real, resolved Guid.</summary>
    private sealed record NormalizedCredit(Guid PersonId, CreditType CreditType, string? CharacterName, int DisplayOrder);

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
    private async Task<List<NormalizedCredit>> NormalizeCreditsAsync(List<MovieCreditRequest> credits)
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
            ? (await _uow.PersonStore.FindAllAsync(p => distinctExplicitIds.Contains(p.Id) || distinctNames.Contains(p.Name))).ToList()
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
            var desired = (Name: trimmedNames[i], Photo: NormalizePhotoUrl(credits[i].PersonPhotoUrl));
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
                var photo = NormalizePhotoUrl(c.PersonPhotoUrl);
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
                var photo = NormalizePhotoUrl(c.PersonPhotoUrl);
                if (pending.PhotoUrl == null && photo != null)
                {
                    pending.PhotoUrl = photo;
                }
            }
            else
            {
                var created = new Person { Name = name, PhotoUrl = NormalizePhotoUrl(c.PersonPhotoUrl) };
                pendingByName[name] = created;
                personId = created.Id;
            }

            if (!hasId && !seenKeys.Add((personId, c.CreditType)))
            {
                throw new InvalidOperationException("The same person cannot be credited twice in the same role.");
            }

            var characterName = c.CreditType == CreditType.Director ? null : NormalizeCharacterName(c.CharacterName);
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
            _uow.PersonStore.TrackNew(person);
        }

        return normalized;
    }

    private static string? NormalizeCharacterName(string? characterName)
    {
        return string.IsNullOrWhiteSpace(characterName) ? null : characterName.Trim();
    }

    private static string? NormalizePhotoUrl(string? photoUrl)
    {
        return string.IsNullOrWhiteSpace(photoUrl) ? null : photoUrl.Trim();
    }

    private static string? NormalizeImdbId(string? imdbId)
    {
        return string.IsNullOrWhiteSpace(imdbId) ? null : imdbId.Trim();
    }

    /// <summary>Reconciles the movie's tracked MovieCredits collection against the requested list by
    /// key (PersonId, CreditType): updates matches in place, adds new rows, removes rows no longer
    /// requested. Keeps Ids stable instead of clearing and re-adding everything.</summary>
    private static void SyncCredits(Movie movie, List<NormalizedCredit> requested, IMovieCreditStore creditStore)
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

    private static MovieCreditDTO ToCreditDTO(MovieCreditRow r)
    {
        return new MovieCreditDTO
        {
            Id              = r.Id,
            PersonId        = r.PersonId,
            PersonName      = r.PersonName,
            PersonPhotoUrl  = r.PersonPhotoUrl,
            CreditType      = r.CreditType,
            CharacterName   = r.CharacterName,
            DisplayOrder    = r.DisplayOrder,
        };
    }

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

    /// <summary>Maps a comment (and its approved replies, recursively) to a DTO; IsMine is set for the viewer's own.</summary>
    private static CommentDTO ToCommentDTO(CommentView c, Guid? viewerId)
    {
        return new()
        {
            Id           = c.Id,
            Content      = c.Content,
            ParentId     = c.ParentId,
            UserId       = c.UserId,
            IsMine       = viewerId.HasValue && viewerId.Value == c.UserId,
            CreationTime = c.CreationTime,
            UserName     = c.UserName,
            UserAvatar   = c.UserAvatar,
            Replies      = c.Replies.Select(r => ToCommentDTO(r, viewerId)).ToList(),
        };
    }

    private async Task<MovieDTO> GetBasicDTOAsync(Guid id)
    {
        var movie = await _uow.MovieStore.GetDetailAsync(id);
        if (movie == null)
        {
            throw new KeyNotFoundException();
        }
        return ToMovieDTO(movie);
    }

    private static MovieDTO ToMovieDTO(Movie movie)
    {
        var dto = movie.ToDTO<Movie, MovieDTO>();
        ApplyMovieComputedFields(movie, dto);
        return dto;
    }

    private static void ApplyMovieComputedFields(Movie movie, MovieDTO dto)
    {
        var today = DateOnly.FromDateTime(BusinessCalendar.LocalNow().Date);
        dto.AgeRestrictionCode = movie.AgeRestriction?.Code ?? string.Empty;
        dto.MovieTypeIds       = movie.MovieTypeDetails?.Select(mt => mt.MovieTypeId).ToList() ?? [];
        dto.Genres             = movie.MovieTypeDetails?.Select(mt => mt.MovieType?.Name ?? string.Empty).ToList() ?? [];
        dto.IsNowShowing       = movie.ReleaseDate <= today && (movie.EndDate == null || movie.EndDate >= today);
        dto.IsComingSoon       = movie.ReleaseDate > today;
    }

    private static DefaultSearchResults<T> Paginate<T>(List<T> all, PagingSearchDTO search)
    {
        var page     = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize = search.PageSize  > 0 ? search.PageSize  : all.Count;
        var paged    = pageSize > 0 ? all.Skip((page - 1) * pageSize).Take(pageSize).ToList() : all;
        return new DefaultSearchResults<T>
        {
            Results      = paged,
            TotalCount   = all.Count,
            CountPerPage = pageSize,
            Page         = page
        };
    }
}
