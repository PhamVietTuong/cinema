using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Auth;
using Cinema.Business.DTO.Auth;
using Cinema.Business.Managers.Auth;
using Cinema.Business.Notifications;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using FluentAssertions;
using Moq;

namespace Cinema.Business.Tests;

/// <summary>Self-service profile edits (<c>UpdateProfile</c>): a phone another account already uses is a 400, not a DB error.</summary>
public class AuthProfileTests
{
    private readonly Mock<IApplicationUnitOfWork> _uowMock = new();
    private readonly AuthManager _sut;
    private readonly Guid _userId = Guid.NewGuid();
    private readonly User _user;

    public AuthProfileTests()
    {
        _sut = new AuthManager(
            _uowMock.Object,
            new Mock<ITokenService>().Object,
            new DevLogNotificationService(),
            new DevLogSmsNotificationService(),
            new Mock<IGoogleTokenValidator>().Object,
            new Mock<IFacebookTokenValidator>().Object);

        _user = new User { Id = _userId, Name = "Me", Phone = "0900000001", Email = "me@test.com" };
        _uowMock.Setup(u => u.UserStore.GetByIdAsync(_userId)).ReturnsAsync(_user);
        _uowMock.Setup(u => u.UserStore.UpdateAsync(It.IsAny<User>())).ReturnsAsync((User u) => u);
        _uowMock.Setup(u => u.SaveChangesAsync()).ReturnsAsync(1);
    }

    [Fact]
    public async Task UpdateProfile_PhoneUsedByAnotherAccount_IsRejectedBeforeTheDatabase()
    {
        // Found by the e2e api-identity-auth spec: the unique phone index made SaveChanges throw and the API answered 500.
        // CreateUser already answers 400 "Phone already in use."; the profile edit must behave the same.
        var other = new User { Id = Guid.NewGuid(), Phone = "0901111111" };
        _uowMock.Setup(u => u.UserStore.GetByPhoneAsync("0901111111")).ReturnsAsync(other);

        var act = () => _sut.UpdateProfileAsync(_userId, new UpdateProfileRequest { Name = "Me", Phone = "0901111111" });

        await act.Should().ThrowAsync<InvalidOperationException>().WithMessage("Phone already in use.");
        _uowMock.Verify(u => u.SaveChangesAsync(), Times.Never);
    }

    [Fact]
    public async Task UpdateProfile_KeepingMyOwnPhone_Succeeds()
    {
        _uowMock.Setup(u => u.UserStore.GetByPhoneAsync("0900000001")).ReturnsAsync(_user);

        await _sut.UpdateProfileAsync(_userId, new UpdateProfileRequest { Name = "New name", Phone = "0900000001" });

        _user.Name.Should().Be("New name");
        _uowMock.Verify(u => u.SaveChangesAsync(), Times.Once);
    }

    [Fact]
    public async Task UpdateProfile_ToAFreePhone_Succeeds()
    {
        _uowMock.Setup(u => u.UserStore.GetByPhoneAsync("0909999999")).ReturnsAsync((User?)null);

        await _sut.UpdateProfileAsync(_userId, new UpdateProfileRequest { Name = "Me", Phone = "0909999999" });

        _user.Phone.Should().Be("0909999999");
        _uowMock.Verify(u => u.SaveChangesAsync(), Times.Once);
    }
}
