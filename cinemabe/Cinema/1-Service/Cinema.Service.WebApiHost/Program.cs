using System.Text;
using Cinema.Business;
using Cinema.Data;
using Cinema.Data.Contexts;
using Cinema.Data.Services;
using Cinema.Foundation.Logging;
using Cinema.Service.WebApiHost.Helpers;
using Cinema.Service.WebApiHost.Hubs;
using Cinema.Service.WebApiHost.Middlewares;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.FileProviders;
using Microsoft.IdentityModel.Tokens;
using NSwag.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

FoundationLoggerFactory.SetupLogger(builder.Configuration);
builder.Services.AddFoundationLogging();

// Layers
builder.Services.AddBusiness();
builder.Services.AddData(builder.Configuration);

// Real-time seat-map broadcasts (SignalR) replace AddBusiness's no-op sender.
builder.Services.AddSingleton<Cinema.Business.Contracts.ISeatNotificationService, Cinema.Service.WebApiHost.Hubs.SignalRSeatNotificationService>();

// Real-time staff-app events (kitchen queue, low stock, incidents) replace AddBusiness's no-op sender.
builder.Services.AddSingleton<Cinema.Business.Contracts.IStaffNotificationService, Cinema.Service.WebApiHost.Hubs.SignalRStaffNotificationService>();

// Messaging providers. Each is validated at startup (a half-filled section fails fast with every problem
// listed, instead of silently failing on the first booking email/SMS) and only replaces AddBusiness's
// dev-log sender when its section is actually configured.
var smtpOptions = Cinema.Business.Notifications.SmtpOptions.Load(builder.Configuration);
var twilioOptions = Cinema.Business.Notifications.TwilioOptions.Load(builder.Configuration);
var messagingErrors = smtpOptions.Validate().Concat(twilioOptions.Validate()).ToList();
if (messagingErrors.Count > 0)
{
    throw new InvalidOperationException("Invalid messaging configuration: " + string.Join(" ", messagingErrors));
}

if (smtpOptions.IsConfigured)
{
    builder.Services.AddSingleton(smtpOptions);
    builder.Services.AddSingleton<Cinema.Business.Contracts.INotificationService, Cinema.Business.Notifications.SmtpNotificationService>();
}

if (twilioOptions.IsConfigured)
{
    builder.Services.AddSingleton(twilioOptions);
    builder.Services.AddSingleton<Cinema.Business.Contracts.ISmsNotificationService, Cinema.Business.Notifications.TwilioSmsNotificationService>();
}

// Payment gateways. The Sandbox gateway approves unsigned callbacks and synchronous confirms, so it is
// registered only in Development or when "Payments:EnableSandbox" is explicitly true (local e2e, docker-compose
// demo) — never by default in Production. VNPay activates when its "Payments:*" config is filled in.
// "Payments:Provider" picks the default provider.
builder.Services.AddHttpClient();
var sandboxPaymentsEnabled = builder.Environment.IsDevelopment()
    || builder.Configuration.GetValue<bool>("Payments:EnableSandbox");
if (sandboxPaymentsEnabled)
{
    builder.Services.AddSingleton<Cinema.Business.Contracts.Payments.IPaymentGateway, Cinema.Business.Payments.SandboxPaymentGateway>();
}
builder.Services.AddSingleton<Cinema.Business.Contracts.Payments.IPaymentGateway, Cinema.Business.Payments.VnPayGateway>();
builder.Services.AddSingleton<Cinema.Business.Contracts.Payments.IPaymentGatewayResolver>(sp =>
    new Cinema.Business.Payments.PaymentGatewayResolver(
        sp.GetServices<Cinema.Business.Contracts.Payments.IPaymentGateway>(),
        builder.Configuration["Payments:Provider"]));

// Response compression (Brotli preferred, Gzip fallback), also over HTTPS. Fastest level: the payloads are JSON
// lists, where the CPU/latency trade-off beats the extra ratio of the default level.
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
});
builder.Services.Configure<BrotliCompressionProviderOptions>(o => o.Level = System.IO.Compression.CompressionLevel.Fastest);
builder.Services.Configure<GzipCompressionProviderOptions>(o => o.Level = System.IO.Compression.CompressionLevel.Fastest);

// Controllers
builder.Services.AddControllers();

// SignalR
builder.Services.AddSignalR();

// Rate limiting for the unauthenticated identity endpoints
builder.Services.AddCinemaRateLimiting(builder.Configuration);

// Background job: expire abandoned unpaid bookings and free their seats
builder.Services.AddHostedService<Cinema.Service.WebApiHost.Services.PendingBookingReaper>();
// Background worker: sends booking confirmation email/SMS off the payment/IPN request path
builder.Services.AddHostedService<Cinema.Service.WebApiHost.Services.NotificationDispatchService>();
// Background job: email showtime reminders ~1h before start
builder.Services.AddHostedService<Cinema.Service.WebApiHost.Services.ShowtimeReminderService>();

// CORS
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        var origins = builder.Configuration.GetSection("AllowedOrigins").Get<string[]>() ?? Array.Empty<string>();
        policy.WithOrigins(origins)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});

// JWT Authentication
var jwtSecret = builder.Configuration["JWT:Secret"];
// Fail fast if the signing key is missing or is the old committed default. Provide it out-of-band via
// user-secrets (dev) or the JWT__Secret environment variable (prod) — never commit it to source.
const string insecureDefaultJwtSecret = "CinemaSecretKey2024!SuperSecureAndLongEnoughForHS256Algorithm";
if (string.IsNullOrWhiteSpace(jwtSecret) || jwtSecret == insecureDefaultJwtSecret)
{
    throw new InvalidOperationException(
        "JWT:Secret is not configured, or is the insecure built-in default. Set a strong random value via " +
        "`dotnet user-secrets set \"JWT:Secret\" \"<value>\"` (Development) or the JWT__Secret environment variable.");
}
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["JWT:Issuer"],
            ValidAudience = builder.Configuration["JWT:Audience"],
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
            ClockSkew = TimeSpan.Zero
        };
        options.Events = new JwtBearerEvents
        {
            // Re-check the account (status, role, theater, credentials) so a ban/demotion/password change
            // takes effect immediately instead of when the token expires.
            OnTokenValidated = TokenRevalidator.ValidateAsync,
            OnMessageReceived = ctx =>
            {
                var token = ctx.Request.Query["access_token"];
                if (!string.IsNullOrEmpty(token) &&
                    ctx.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                    ctx.Token = token;
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization();

// Health checks — liveness at /health, readiness (incl. DB) at /health/ready
builder.Services.AddHealthChecks()
    .AddDbContextCheck<CinemaContext>("database", tags: new[] { "ready" });

// NSwag — one OpenAPI document per controller group
static void ConfigureSecurity(NSwag.Generation.AspNetCore.AspNetCoreOpenApiDocumentGeneratorSettings cfg)
{
    cfg.AddSecurity("Bearer", new NSwag.OpenApiSecurityScheme
    {
        Type        = NSwag.OpenApiSecuritySchemeType.Http,
        Scheme      = "bearer",
        BearerFormat = "JWT",
        Description = "Enter your JWT token"
    });
    cfg.OperationProcessors.Add(
        new NSwag.Generation.Processors.Security.OperationSecurityScopeProcessor("Bearer"));
}

builder.Services.AddOpenApiDocument(cfg =>
{
    cfg.DocumentName  = "cinema";
    cfg.Title         = "Cinema API";
    cfg.Version       = "v1";
    cfg.ApiGroupNames = new[] { "cinema" };
    ConfigureSecurity(cfg);
});

builder.Services.AddOpenApiDocument(cfg =>
{
    cfg.DocumentName  = "payment";
    cfg.Title         = "Payment API";
    cfg.Version       = "v1";
    cfg.ApiGroupNames = new[] { "payment" };
    ConfigureSecurity(cfg);
});

builder.Services.AddOpenApiDocument(cfg =>
{
    cfg.DocumentName  = "identity";
    cfg.Title         = "Identity API";
    cfg.Version       = "v1";
    cfg.ApiGroupNames = new[] { "identity" };
    ConfigureSecurity(cfg);
});

var app = builder.Build();

// First in the pipeline so it also catches exceptions thrown by every later middleware.
app.UseMiddleware<ExceptionMiddleware>();
app.UseResponseCompression();

// Seed database
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<CinemaContext>();
}

if (app.Environment.IsDevelopment())
{
    app.UseOpenApi();
    app.UseSwaggerUi(settings =>
    {
        settings.Path = "/swagger";
        settings.SwaggerRoutes.Add(new NSwag.AspNetCore.SwaggerUiRoute("Cinema API",    "/swagger/cinema/swagger.json"));
        settings.SwaggerRoutes.Add(new NSwag.AspNetCore.SwaggerUiRoute("Payment API",   "/swagger/payment/swagger.json"));
        settings.SwaggerRoutes.Add(new NSwag.AspNetCore.SwaggerUiRoute("Identity API",  "/swagger/identity/swagger.json"));
    });
    app.UseReDoc(settings =>
    {
        settings.Path           = "/redoc";
        settings.DocumentPath   = "/swagger/cinema/swagger.json";
    });
}

app.UseCors("AllowFrontend");
// Baseline response hardening, before static files so /uploads gets it too: nosniff stops a browser from
// treating an uploaded file as a script/HTML page, DENY stops the API being framed, and the referrer policy
// keeps URLs (which can carry an access_token on the SignalR paths) out of cross-site Referer headers.
app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    await next();
});
app.UseRateLimiter();
// Serve uploaded images at /uploads/* from the on-disk uploads folder.
var uploadsPath = Path.Combine(app.Environment.ContentRootPath, "wwwroot", "uploads");
Directory.CreateDirectory(uploadsPath);
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(uploadsPath),
    RequestPath = "/uploads",
    // Uploads are named by a fresh GUID and never overwritten, so the URL is a content version: cache forever.
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "public,max-age=2592000,immutable"
});
// Serve committed demo/seed images (e.g. promotion program banners) at /seed-assets/* — unlike
// wwwroot/uploads, this folder is checked into git so seed data resolves on every app, not just
// whichever frontend happens to bundle the same file under its own /assets.
var seedAssetsPath = Path.Combine(app.Environment.ContentRootPath, "wwwroot", "seed-assets");
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(seedAssetsPath),
    RequestPath = "/seed-assets",
    // Committed demo images can change between deployments under the same name, so only a short cache.
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "public,max-age=3600"
});
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapHub<BookingHub>("/hubs/booking");
app.MapHub<StaffHub>("/hubs/staff");
app.MapHealthChecks("/health");
app.MapHealthChecks("/health/ready", new Microsoft.AspNetCore.Diagnostics.HealthChecks.HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready")
});

app.Run();

// Lets WebApplicationFactory<Program> in the integration tests host the real app.
public partial class Program { }
