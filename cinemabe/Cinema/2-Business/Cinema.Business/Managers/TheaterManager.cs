using Cinema.Business.Contracts;
using Cinema.Business.DTO.Requests;
using Cinema.Business.DTO.Theaters;
using Cinema.Business.Extensions;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;

namespace Cinema.Business.Managers;

public class TheaterManager : ITheaterManager
{
    private readonly IApplicationUnitOfWork _uow;
    private readonly ISeatTypeManager _seatTypes;

    public TheaterManager(IApplicationUnitOfWork uow, ISeatTypeManager seatTypes)
    {
        _uow = uow;
        _seatTypes = seatTypes;
    }

    public async Task<DefaultSearchResults<TheaterDTO>> GetTheatersAsync(PagingSearchDTO search)
    {
        var name = search.Filters.GetString("name");
        var city = search.Filters.GetString("city");
        var page = search.PageIndex > 0 ? search.PageIndex : 1;

        var (items, total) = await _uow.TheaterStore.SearchAsync(name, city, page, search.PageSize);

        int countPerPage;
        if (search.PageSize > 0)
        {
            countPerPage = search.PageSize;
        }
        else
        {
            countPerPage = total;
        }

        return new DefaultSearchResults<TheaterDTO>
        {
            Results      = items.Select(r => CatalogMappings.ToTheaterDTO(r.Theater, r.RoomCount)).ToList(),
            TotalCount   = total,
            CountPerPage = countPerPage,
            Page         = page
        };
    }

    public async Task<DefaultSearchResults<TheaterDTO>> GetTheatersByMovieAsync(PagingSearchDTO search)
    {
        var movieId = search.Filters.GetGuid("movieId") ?? Guid.Empty;
        var date    = search.Filters.GetDateTime("date") ?? BusinessCalendar.LocalNow().Date;

        var theaters = (await _uow.TheaterStore.GetByMovieAsync(movieId, date)).Select(t => CatalogMappings.ToTheaterDTO(t)).ToList();
        return new DefaultSearchResults<TheaterDTO>
        {
            Results      = theaters,
            TotalCount   = theaters.Count,
            CountPerPage = theaters.Count,
            Page         = 1
        };
    }

    public async Task<TheaterDTO> GetByIdAsync(Guid id)
    {
        var theater = await _uow.TheaterStore.GetDetailAsync(id);
        if (theater == null)
        {
            throw new KeyNotFoundException($"Theater {id} not found.");
        }
        return CatalogMappings.ToTheaterDTO(theater);
    }

    public async Task<TheaterDTO> CreateAsync(CreateTheaterRequest request)
    {
        CatalogRules.ValidateMaxSeats(request.MaxSeatsPerBooking);
        var theater = request.ToNewEntity<CreateTheaterRequest, Theater>();
        await _uow.TheaterStore.CreateAsync(theater);
        await _seatTypes.EnsureDefaultsAsync(theater.Id);
        return CatalogMappings.ToTheaterDTO(theater);
    }

    public async Task<TheaterDTO> UpdateAsync(UpdateTheaterRequest request)
    {
        var theater = await _uow.TheaterStore.GetByIdAsync(request.Id);
        if (theater == null)
        {
            throw new KeyNotFoundException($"Theater {request.Id} not found.");
        }
        CatalogRules.ValidateMaxSeats(request.MaxSeatsPerBooking);
        theater.PatchEntity<Theater, UpdateTheaterRequest>(request);
        await _uow.TheaterStore.UpdateAsync(theater);
        await _uow.SaveChangesAsync();
        return CatalogMappings.ToTheaterDTO(theater);
    }

    public async Task DeleteAsync(Guid id)
    {
        var theater = await _uow.TheaterStore.GetByIdAsync(id);
        if (theater == null)
        {
            throw new KeyNotFoundException($"Theater {id} not found.");
        }
        theater.IsActive = false;
        await _uow.TheaterStore.UpdateAsync(theater);
        await _uow.SaveChangesAsync();
    }
}
