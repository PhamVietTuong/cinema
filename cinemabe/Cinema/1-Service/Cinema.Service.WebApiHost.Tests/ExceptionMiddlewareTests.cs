using System.Text.Json;
using Cinema.Business.Contracts.Exceptions;
using Cinema.Service.WebApiHost.Middlewares;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;

namespace Cinema.Service.WebApiHost.Tests;

/// <summary>The backstop middleware maps exceptions that escape a controller's own try/catch the same way
/// <c>ApiControllerBase.HandleException</c> does; above all an <see cref="AccessDeniedException"/> must be 403, never 401 or 500.</summary>
public class ExceptionMiddlewareTests
{
    private static async Task<(int Status, JsonElement Body)> RunAsync(Exception ex)
    {
        var middleware = new ExceptionMiddleware(_ => throw ex, NullLogger<ExceptionMiddleware>.Instance);
        var ctx = new DefaultHttpContext();
        ctx.Response.Body = new MemoryStream();

        await middleware.InvokeAsync(ctx);

        ctx.Response.Body.Position = 0;
        var body = await JsonSerializer.DeserializeAsync<JsonElement>(ctx.Response.Body);
        return (ctx.Response.StatusCode, body);
    }

    [Trait("Req", "BR-AUTH-01")]
    [Fact]
    public async Task AccessDenied_Is403_WithItsMessage()
    {
        var (status, body) = await RunAsync(new AccessDeniedException("The room belongs to another theater."));

        status.Should().Be(StatusCodes.Status403Forbidden);
        body.GetProperty("error").GetString().Should().Be("The room belongs to another theater.");
        body.GetProperty("statusCode").GetInt32().Should().Be(403);
    }

    [Theory]
    [InlineData(typeof(KeyNotFoundException), StatusCodes.Status404NotFound)]
    [InlineData(typeof(UnauthorizedAccessException), StatusCodes.Status401Unauthorized)]
    [InlineData(typeof(InvalidOperationException), StatusCodes.Status400BadRequest)]
    public async Task KnownExceptions_KeepTheirStatus(Type exceptionType, int expected)
    {
        var (status, _) = await RunAsync((Exception)Activator.CreateInstance(exceptionType, "boom")!);

        status.Should().Be(expected);
    }

    [Fact]
    public async Task UnknownException_Is500_WithAGenericMessage()
    {
        var (status, body) = await RunAsync(new ArgumentException("internal detail"));

        status.Should().Be(StatusCodes.Status500InternalServerError);
        body.GetProperty("error").GetString().Should().Be("An unexpected error occurred.");
    }
}
