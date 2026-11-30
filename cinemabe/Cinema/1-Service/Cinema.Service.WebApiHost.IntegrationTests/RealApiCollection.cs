namespace Cinema.Service.WebApiHost.IntegrationTests;

/// <summary>
/// Every class that hosts the real API against its own throw-away database joins this collection, so they run one after
/// another: <see cref="CinemaApiFactory"/> hands the connection string and the JWT secret to the host through process-wide
/// environment variables, which two factories starting at the same moment would overwrite.
/// </summary>
[CollectionDefinition(Name)]
public sealed class RealApiCollection
{
    public const string Name = "Real API + SQL Server";
}
