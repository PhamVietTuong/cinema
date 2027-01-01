using Cinema.Business.Helpers;
using Cinema.Business.Managers;
using Cinema.Business.Security;
using Xunit;

namespace Cinema.Business.Tests;

/// <summary>Direct tests of the helpers that several managers share; the single-manager ones are covered by that manager's tests.</summary>
public class ManagerHelpersTests
{
    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   ", null)]
    [InlineData("  a b ", "a b")]
    public void TrimToNull_BlankIsNull_OtherwiseTrimmed(string? input, string? expected)
    {
        Assert.Equal(expected, TextNormalizer.TrimToNull(input));
    }

    [Fact]
    public void TimeOfDay_InvalidText_ThrowsOnlyInTheStrictParser()
    {
        Assert.Null(TimeOfDayParser.ParseOrThrow(" "));
        Assert.Equal(new TimeOnly(9, 30), TimeOfDayParser.ParseOrThrow("09:30"));
        Assert.Throws<InvalidOperationException>(() => TimeOfDayParser.ParseOrThrow("nope"));

        Assert.Null(TimeOfDayParser.ParseOrNull("nope"));
        Assert.Equal(new TimeOnly(9, 30), TimeOfDayParser.ParseOrNull("09:30"));
    }

    [Fact]
    public void TokenHasher_MatchesOnlyTheTokenItHashed()
    {
        var token = TokenHasher.NewToken();

        Assert.Equal(64, token.Length);
        Assert.NotEqual(token, TokenHasher.NewToken());
        Assert.True(TokenHasher.Matches(token, TokenHasher.Hash(token)));
        Assert.False(TokenHasher.Matches(token + "0", TokenHasher.Hash(token)));
    }

    [Fact]
    public async Task BookingGate_SameShowTimeAndRoom_WaitsForRelease_OtherRoomDoesNot()
    {
        var showTimeId = Guid.NewGuid();
        var roomId = Guid.NewGuid();
        var first = BookingGate.Enter(showTimeId, roomId);
        await first.WaitAsync();

        var second = BookingGate.Enter(showTimeId, roomId);
        var waiting = second.WaitAsync();
        Assert.Same(first, second);
        Assert.False(waiting.IsCompleted);

        var otherRoom = BookingGate.Enter(showTimeId, Guid.NewGuid());
        Assert.True(otherRoom.WaitAsync().IsCompleted);
        otherRoom.Release();

        first.Release();
        await waiting.WaitAsync(TimeSpan.FromSeconds(5));
        second.Release();

        // Nobody holds or awaits it any more: the idle gate was dropped, so the next caller gets a new one.
        var next = BookingGate.Enter(showTimeId, roomId);
        Assert.NotSame(first, next);
        await next.WaitAsync();
        next.Release();
    }
}
