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
}
