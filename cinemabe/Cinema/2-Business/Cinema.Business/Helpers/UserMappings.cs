using Cinema.Business.DTO;
using Cinema.Business.Extensions;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Maps users to <see cref="UserDTO"/>.</summary>
internal static class UserMappings
{
    public static UserDTO ToUserDTO(User user)
    {
        var dto = user.ToDTO<User, UserDTO>();
        dto.UserTypeName = user.UserType?.Name ?? string.Empty;
        dto.MemberShipName = user.MemberShip?.Name;
        return dto;
    }

    public static UserDTO ToUserDTO(User user, IReadOnlyDictionary<Guid, string> theaterNames)
    {
        var dto = ToUserDTO(user);
        if (user.TheaterId.HasValue && theaterNames.TryGetValue(user.TheaterId.Value, out var theaterName))
        {
            dto.TheaterName = theaterName;
        }
        return dto;
    }
}
