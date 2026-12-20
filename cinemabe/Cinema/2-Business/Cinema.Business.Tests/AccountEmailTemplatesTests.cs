using Cinema.Business.Notifications;
using FluentAssertions;
using Xunit;

namespace Cinema.Business.Tests;

public class AccountEmailTemplatesTests
{
    [Fact]
    public void BuildLink_UsesConfiguredBaseUrl_AndEscapesEmailAndToken()
    {
        var link = AccountEmailTemplates.BuildLink("https://cinema-ute.ap.vn/", "/auth/verify-email", "a+b@x.com", "AB12");

        link.Should().Be("https://cinema-ute.ap.vn/auth/verify-email?email=a%2Bb%40x.com&token=AB12");
    }

    [Fact]
    public void BuildLink_FallsBackToLocalDefault_WhenUnconfigured()
    {
        var link = AccountEmailTemplates.BuildLink(null, "/auth/reset-password", "u@x.com", "T");

        link.Should().StartWith(AccountEmailTemplates.DefaultPublicUrl + "/auth/reset-password?");
    }

    [Fact]
    public void VerifyEmail_ContainsAbsoluteLinkAndEncodesEmail()
    {
        var html = AccountEmailTemplates.VerifyEmail("<b>x</b>@mail.com", "https://h/auth/verify-email?email=e&token=t", 24);

        html.Should().Contain("href=\"https://h/auth/verify-email?email=e&amp;token=t\"");
        html.Should().Contain("&lt;b&gt;x&lt;/b&gt;@mail.com");
        html.Should().NotContain("<b>x</b>@mail.com");
    }
}
