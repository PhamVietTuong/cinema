using Cinema.Business.Contracts;
using Cinema.Business.DTO.Catalog;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Extensions;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Managers;

public class ShowTimeManager : IShowTimeManager
{
    protected readonly IApplicationUnitOfWork _uow;

    public ShowTimeManager(IApplicationUnitOfWork uow)
    {
        _uow = uow;
    }

    public async Task<bool> ExistsAsync(Guid id)
    {
        return await _uow.ShowTimeStore.ExistsAsync(e => e.Id == id);
    }

    public async Task<DefaultSearchResults<ShowTimeDTO>> GetAsync(PagingSearchDTO search)
    {
        search ??= new PagingSearchDTO();
        var page = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize = search.PageSize > 0 ? search.PageSize : 20;

        var (items, total) = await _uow.ShowTimeStore.SearchAsync(
            search.Filters.GetGuid("movieId"),
            search.Filters.GetGuid("roomId"),
            search.Filters.GetBool("isActive"),
            search.Filters.GetDateTime("from"),
            search.Filters.GetDateTime("to"),
            page, pageSize);

        return new DefaultSearchResults<ShowTimeDTO>
        {
            Results = items.Select(CatalogMappings.ToShowTimeDTO).ToList(),
            TotalCount = total,
            CountPerPage = pageSize,
            Page = page
        };
    }

    /// <summary>Page size the calendar endpoint serves by default. Matches the <c>[Range(0, 200)]</c> cap on
    /// <see cref="PagingSearchDTO.PageSize"/>, which model validation enforces before this code runs.</summary>
    private const int CalendarMaxPageSize = 200;

    public async Task<DefaultSearchResults<ShowTimeCalendarItemDTO>> GetCalendarAsync(PagingSearchDTO search)
    {
        search ??= new PagingSearchDTO();
        var page = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize = search.PageSize > 0 ? Math.Min(search.PageSize, CalendarMaxPageSize) : CalendarMaxPageSize;

        var (items, total) = await _uow.ShowTimeStore.SearchCalendarAsync(
            search.Filters.GetGuid("movieId"),
            search.Filters.GetGuid(FilterKeys.TheaterId),
            search.Filters.GetEnum<ProjectionForm>("projectionForm"),
            search.Filters.GetDateTime("from"),
            search.Filters.GetDateTime("to"),
            page, pageSize);

        return new DefaultSearchResults<ShowTimeCalendarItemDTO>
        {
            Results = items.Select(r => new ShowTimeCalendarItemDTO
            {
                Id = r.Id,
                MovieId = r.MovieId,
                StartTime = r.StartTime,
                EndTime = r.EndTime,
                ProjectionForm = r.ProjectionForm,
                ShowTimeType = r.ShowTimeType,
                RoomId = r.RoomId,
                TurnoverBufferMinutes = r.TurnoverBufferMinutes
            }).ToList(),
            TotalCount = total,
            CountPerPage = pageSize,
            Page = page
        };
    }

    public async Task<ShowTimeDTO> GetByIdAsync(Guid id)
    {
        var entity = await _uow.ShowTimeStore.GetByIdWithRoomsAsync(id);
        if (entity == null)
        {
            throw new KeyNotFoundException($"ShowTime {id} not found.");
        }
        return CatalogMappings.ToShowTimeDTO(entity);
    }

    public async Task<ShowTimeDTO> CreateAsync(CreateShowTimeRequest request)
    {
        ShowTimeRules.ValidateWindow(request.StartTime, request.EndTime, mustBeFuture: true);
        var movie = await LoadMovieRuntimeAsync(request.MovieId);
        ShowTimeRules.ValidateAgainstRuntime(request.StartTime, request.EndTime, movie);
        ShowTimeRules.ValidateMovieAvailability(request.StartTime, movie);

        var entity = request.ToNewEntity<CreateShowTimeRequest, ShowTime>();
        if (request.RoomId != Guid.Empty)
        {
            var roomClass = await LoadRoomClassAsync(request.RoomId);
            ShowTimeRules.ValidateRoomAvailability(roomClass);
            ShowTimeRules.ValidateRoomSupportsFormat(roomClass, entity.ProjectionForm);
            if (await _uow.ShowTimeStore.HasRoomOverlapAsync(request.RoomId, entity.StartTime, entity.EndTime, roomClass.TurnoverBufferMinutes, null))
            {
                throw new InvalidOperationException(ShowTimeRules.RoomOverlapMessage(roomClass.TurnoverBufferMinutes));
            }
            entity.ShowTimeRooms.Add(new ShowTimeRoom { RoomId = request.RoomId, BasePrice = request.BasePrice });
        }
        // Single SaveChanges inserts the showtime and its room together (atomic).
        await _uow.ShowTimeStore.CreateAsync(entity);
        return CatalogMappings.ToShowTimeDTO(await _uow.ShowTimeStore.GetByIdWithRoomsAsync(entity.Id) ?? entity);
    }

    public async Task<ShowTimeDTO> UpdateAsync(UpdateShowTimeRequest request)
    {
        // Editing an existing showtime doesn't require a future start (an admin may be correcting
        // the record of one that already screened), but the window must still make sense.
        ShowTimeRules.ValidateWindow(request.StartTime, request.EndTime, mustBeFuture: false);

        var entity = await _uow.ShowTimeStore.GetByIdWithRoomsAsync(request.Id);
        if (entity == null)
        {
            throw new KeyNotFoundException($"ShowTime {request.Id} not found.");
        }
        entity.PatchEntity<ShowTime, UpdateShowTimeRequest>(request);
        entity.LastUpdatedTime = DateTime.UtcNow;
        // Availability (movie retired/out-of-window, room/theater inactive) reflects present-day
        // state, not what was true when the showtime ran — so, like ValidateWindow's own
        // mustBeFuture carve-out, it's only enforced when the (possibly just-edited) start time is
        // still in the future. An admin fixing a typo on a historical record isn't blocked by a
        // movie or room that has since gone inactive; moving a past showtime into the future
        // re-arms both checks.
        var enforceAvailability = entity.StartTime > BusinessCalendar.LocalNow();
        var movie = await LoadMovieRuntimeAsync(entity.MovieId);
        ShowTimeRules.ValidateAgainstRuntime(entity.StartTime, entity.EndTime, movie);
        if (enforceAvailability)
        {
            ShowTimeRules.ValidateMovieAvailability(entity.StartTime, movie);
        }
        if (request.RoomId != Guid.Empty)
        {
            var roomClass = await LoadRoomClassAsync(request.RoomId);
            if (enforceAvailability)
            {
                ShowTimeRules.ValidateRoomAvailability(roomClass);
            }
            ShowTimeRules.ValidateRoomSupportsFormat(roomClass, entity.ProjectionForm);
            if (await _uow.ShowTimeStore.HasRoomOverlapAsync(request.RoomId, entity.StartTime, entity.EndTime, roomClass.TurnoverBufferMinutes, entity.Id))
            {
                throw new InvalidOperationException(ShowTimeRules.RoomOverlapMessage(roomClass.TurnoverBufferMinutes));
            }
        }
        ShowTimeRules.ApplyRoom(entity, request.RoomId, request.BasePrice);
        // The showtime patch and room change are saved in one transaction on the tracked graph.
        await _uow.SaveChangesAsync();
        return CatalogMappings.ToShowTimeDTO(await _uow.ShowTimeStore.GetByIdWithRoomsAsync(request.Id) ?? entity);
    }

    public async Task DeleteAsync(Guid id)
    {
        await _uow.ShowTimeStore.DeleteAsync(id);
    }

    private async Task<RoomClassInfo> LoadRoomClassAsync(Guid roomId)
    {
        var roomClass = await _uow.RoomStore.FindSelectAsync<RoomClassInfo>(
            r => r.Id == roomId,
            r => new RoomClassInfo(r.RoomType.Name, r.RoomType.SupportsThreeD, r.RoomType.TurnoverBufferMinutes, r.Status, r.Theater.Name, r.Theater.IsActive));
        if (roomClass == null)
        {
            throw new KeyNotFoundException($"Room {roomId} not found.");
        }
        return roomClass;
    }

    private async Task<MovieRuntimeInfo> LoadMovieRuntimeAsync(Guid movieId)
    {
        var movie = await _uow.MovieStore.FindSelectAsync<MovieRuntimeInfo>(
            m => m.Id == movieId,
            m => new MovieRuntimeInfo(m.Title, m.Duration, m.IsActive, m.ReleaseDate, m.EndDate));
        if (movie == null)
        {
            throw new KeyNotFoundException($"Movie {movieId} not found.");
        }
        return movie;
    }
}
