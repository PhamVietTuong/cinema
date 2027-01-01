using Cinema.Business.DTO.Catalog;
using Cinema.Business.DTO.Loyalty;
using Cinema.Business.DTO.Theaters;
using Cinema.Business.Extensions;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Maps theaters, showtimes, stock levels and loyalty settings to DTOs.</summary>
internal static class CatalogMappings
{
    public static LoyaltySettingDTO ToLoyaltySettingDTO(LoyaltySetting? setting, Guid theaterId)
    {
        var (pointsPerUnit, pointValueVnd) = LoyaltyRates.Resolve(setting);
        DateTime? lastUpdatedTime = null;
        if (setting is not null)
        {
            lastUpdatedTime = setting.LastUpdatedTime;
        }

        return new LoyaltySettingDTO
        {
            TheaterId       = theaterId,
            PointsPerUnit   = pointsPerUnit,
            PointValueVnd   = pointValueVnd,
            LastUpdatedTime = lastUpdatedTime,
        };
    }

    public static TheaterDTO ToTheaterDTO(Theater theater)
    {
        var roomCount = 0;
        if (theater.Rooms != null)
        {
            roomCount = theater.Rooms.Count;
        }
        return ToTheaterDTO(theater, roomCount);
    }

    public static TheaterDTO ToTheaterDTO(Theater theater, int roomCount)
    {
        var dto = theater.ToDTO<Theater, TheaterDTO>();
        dto.RoomCount = roomCount;
        return dto;
    }

    public static FoodStockDTO ToStockDTO(FoodAndDrink food)
    {
        return new FoodStockDTO
        {
            FoodAndDrinkId = food.Id,
            TrackInventory = food.TrackInventory,
            QuantityOnHand = food.TrackInventory ? food.QuantityOnHand : 0,
        };
    }

    public static ShowTimeDTO ToShowTimeDTO(ShowTime s)
    {
        var dto = s.ToDTO<ShowTime, ShowTimeDTO>();
        var sr = s.ShowTimeRooms?.FirstOrDefault();
        if (sr != null)
        {
            dto.RoomId = sr.RoomId;
            dto.RoomName = sr.Room?.Name;
            dto.RoomTypeName = sr.Room?.RoomType?.Name;
            dto.BasePrice = sr.BasePrice;
            dto.TurnoverBufferMinutes = sr.Room?.RoomType?.TurnoverBufferMinutes ?? 0;
        }
        return dto;
    }

    public static ShowTimeCalendarItemDTO ToShowTimeCalendarItemDTO(ShowTimeCalendarRow r)
    {
        return new ShowTimeCalendarItemDTO
        {
            Id = r.Id,
            MovieId = r.MovieId,
            StartTime = r.StartTime,
            EndTime = r.EndTime,
            ProjectionForm = r.ProjectionForm,
            ShowTimeType = r.ShowTimeType,
            RoomId = r.RoomId,
            TurnoverBufferMinutes = r.TurnoverBufferMinutes
        };
    }
}
