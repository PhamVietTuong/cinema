using System.Linq.Expressions;
using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Auth;
using Cinema.Business.DTO.Auth;
using Cinema.Business.Helpers;
using Cinema.Business.Managers.Auth;
using Cinema.Business.Notifications;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Moq;

namespace Cinema.Business.Tests;

public class AccountEmailTemplateRowTests
{
    private readonly Mock<IApplicationUnitOfWork> _uow = new();
    private readonly Mock<INotificationService> _mail = new();
    private string? _subject;
    private string? _body;

    private AuthManager CreateSut()
    {
        _uow.Setup(u => u.AuditLogStore.Stage(It.IsAny<AuditLog>()));
        _uow.Setup(u => u.UserStore.GetByEmailAsync("new@test.com")).ReturnsAsync((User?)null);
        _uow.Setup(u => u.UserStore.GetByPhoneAsync("0900000000")).ReturnsAsync((User?)null);
        _uow.Setup(u => u.UserStore.CreateAsync(It.IsAny<User>())).ReturnsAsync(new User { Email = "new@test.com", Name = "N", UserType = new UserType { Name = "User" } });
        _uow.Setup(u => u.UserTypeStore.FindSingleAsync(It.IsAny<Expression<Func<UserType, bool>>>()))
            .ReturnsAsync(new UserType { Id = Guid.NewGuid(), Name = "Customer" });
        _uow.Setup(u => u.SaveChangesAsync()).ReturnsAsync(1);
        _mail.Setup(m => m.SendAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<IReadOnlyList<EmailInlineImage>>()))
            .Callback<string, string, string, IReadOnlyList<EmailInlineImage>>((_, subject, body, _) => { _subject = subject; _body = body; })
            .Returns(Task.CompletedTask);
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["App:PublicUrl"] = "https://cinema.example" }).Build();
        return new AuthManager(_uow.Object, new Mock<ITokenService>().Object, _mail.Object, new DevLogSmsNotificationService(),
            new Mock<IGoogleTokenValidator>().Object, new Mock<IFacebookTokenValidator>().Object, configuration: config);
    }

    private static RegisterRequest Request()
    {
        return new RegisterRequest { Email = "new@test.com", Password = "Password@1", Name = "New User", Phone = "0900000000" };
    }

    [Fact]
    public async Task Register_UsesTheActiveTemplateRow_AndFillsTokens()
    {
        _uow.Setup(u => u.TemplateStore.GetActiveByCodesAsync(It.IsAny<IReadOnlyCollection<string>>()))
            .ReturnsAsync(new[]
            {
                new TemplateContentRow
                {
                    Code = TemplateCodes.VerifyEmailEmail,
                    Channel = TemplateChannel.Email,
                    Subject = "Hi {{Email}}",
                    Body = "<a href=\"{{Link}}\">go</a> valid {{ValidFor}}",
                },
            });

        await CreateSut().RegisterAsync(Request());

        _subject.Should().Be("Hi new@test.com");
        _body.Should().Contain("href=\"https://cinema.example/auth/verify-email?email=new%40test.com&amp;token=");
        _body.Should().Contain("valid 24 giờ");
    }

    [Fact]
    public async Task Register_WithoutATemplateRow_FallsBackToTheBuiltInLayout()
    {
        _uow.Setup(u => u.TemplateStore.GetActiveByCodesAsync(It.IsAny<IReadOnlyCollection<string>>()))
            .ReturnsAsync(Array.Empty<TemplateContentRow>());

        await CreateSut().RegisterAsync(Request());

        _subject.Should().Be("Xác nhận email tài khoản Midnight Premium");
        _body.Should().Contain("MIDNIGHT PREMIUM").And.Contain("https://cinema.example/auth/verify-email");
    }
}
