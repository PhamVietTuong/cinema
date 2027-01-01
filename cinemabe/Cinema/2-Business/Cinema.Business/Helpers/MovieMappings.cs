using Cinema.Business.DTO.Movies;
using Cinema.Business.Extensions;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Maps movies, credits and comments to the DTOs MovieManager returns.</summary>
internal static class MovieMappings
{
    public static MovieDTO ToMovieDTO(Movie movie)
    {
        var dto = movie.ToDTO<Movie, MovieDTO>();
        ApplyMovieComputedFields(movie, dto);
        return dto;
    }

    public static void ApplyMovieComputedFields(Movie movie, MovieDTO dto)
    {
        var today = DateOnly.FromDateTime(BusinessCalendar.LocalNow().Date);
        dto.AgeRestrictionCode = movie.AgeRestriction?.Code ?? string.Empty;
        dto.MovieTypeIds       = movie.MovieTypeDetails?.Select(mt => mt.MovieTypeId).ToList() ?? [];
        dto.Genres             = movie.MovieTypeDetails?.Select(mt => mt.MovieType?.Name ?? string.Empty).ToList() ?? [];
        dto.IsNowShowing       = movie.ReleaseDate <= today && (movie.EndDate == null || movie.EndDate >= today);
        dto.IsComingSoon       = movie.ReleaseDate > today;
    }

    public static MovieCreditDTO ToCreditDTO(MovieCreditRow r)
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

    /// <summary>Maps a comment (and its approved replies, recursively) to a DTO; IsMine is set for the viewer's own.</summary>
    public static CommentDTO ToCommentDTO(CommentView c, Guid? viewerId)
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

    public static ShowTimeListDTO ToShowTimeListDTO(ShowTimeListRow s)
    {
        return new ShowTimeListDTO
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
        };
    }

    public static ShowTimeSearchResultDTO ToShowTimeSearchResultDTO(ShowTimeSearchRow r)
    {
        return new ShowTimeSearchResultDTO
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
        };
    }

    public static CommentModerationDTO ToCommentModerationDTO(CommentModerationRow c)
    {
        return new CommentModerationDTO
        {
            Id           = c.Id,
            MovieId      = c.MovieId,
            MovieTitle   = c.MovieTitle,
            UserName     = c.UserName,
            Content      = c.Content,
            IsApproved   = c.IsApproved,
            ParentId     = c.ParentId,
            CreationTime = c.CreationTime,
        };
    }

    public static ShowTimeSummaryDTO ToShowTimeSummaryDTO(MovieScheduleRow row, int booked)
    {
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
    }
}
