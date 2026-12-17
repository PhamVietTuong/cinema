# External Integrations

> 🌐 Language: English | [Tiếng Việt](../../vi/03-technical/integrations.md)

> Purpose: Every third-party/external service the backend talks to — purpose, call sites, and required credential names (never values).
> Sources: `cinemabe/Cinema/2-Business/Cinema.Business/{Payments,Notifications,ExternalRatings,Managers/Auth}/*.cs`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/{Program.cs,Hubs/*}`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/appsettings.json`, root `E:\cinema\CLAUDE.md`
> Last reviewed: 2026-11-04

## 1. Payment gateways

Abstracted behind `IPaymentGateway` (`Cinema.Business.Contracts.Payments`), one implementation per provider, registered as singletons directly in `Program.cs` (not `AddBusiness()`, since the resolver needs `IConfiguration`); `SandboxPaymentGateway` is registered only in Development or when `Payments:EnableSandbox` is true, VNPay always. `IPaymentGatewayResolver` picks the default from config key `Payments:Provider`, falling back to the first configured gateway, then the first registered gateway at all (so an unconfigured deployment still gets a provider-specific error rather than a generic one).

**Callback-authoritative, not redirect-authoritative** — confirmed for VNPay: the gateway's `VerifyPaymentAsync` (the synchronous, browser-redirect-driven confirm path) is hardcoded to return `Success = false` with a message pointing at the callback; only `SandboxPaymentGateway.VerifyPaymentAsync` ever succeeds synchronously. The only path to `Paid` for a real gateway is the signed server-to-server call to `PaymentController.PaymentCallback?provider=...` → `BookingManager.HandlePaymentCallbackAsync`. `PaymentCallback` is `[AllowAnonymous]` by design (called by the gateway's own servers, not the browser) and accepts both GET and POST; it builds a flattened `data` dict from query + form fields, falling back to the raw request body (`__rawBody`).

**Idempotency**: `HandlePaymentCallbackAsync` checks `invoice.Status == Paid` first and returns `AlreadyConfirmed` without re-finalizing (no double loyalty accrual, no duplicate `InvoicePayment` row) — see the outcome matrix below. A non-`Pending`/non-`Paid` status (e.g. `Cancelled`) returns `NotPending` and leaves the invoice untouched.

**Amount validation**: each gateway's `ParseCallback` re-derives the paid amount from its own provider-signed fields; `HandlePaymentCallbackAsync` cross-checks the reported amount against `invoice.FinalAmount`, both rounded to whole VND by the single helper `PaymentAmounts.GatewayAmount` (round-to-even, the same value `VnPayGateway` sends as `vnp_Amount` ÷ 100, pinned by `PaymentAmountsTests`), before finalizing — a mismatch yields `InvalidAmount` and the invoice is untouched. The whole system is implicitly VND-only (no currency field travels through the callback model).

| `ParseCallback` status / condition | Outcome | Invoice touched? |
|---|---|---|
| `InvalidSignature` | `InvalidSignature` | No |
| `InvalidOrderReference` | `OrderNotFound` | No |
| `InvalidAmount` (unparsable field) | `InvalidAmount` | No |
| `Rejected` (gateway not configured / unrecognized event) | `Rejected` | No |
| success, no invoice found for parsed `InvoiceId` | `OrderNotFound` | No |
| success, amount present and ≠ `invoice.FinalAmount` | `InvalidAmount` | No |
| success, invoice already `Paid` | `AlreadyConfirmed` | No (idempotent) |
| success, invoice status neither `Pending` nor `Paid` | `NotPending` | No |
| `PaymentFailed` on a `Pending` invoice | `PaymentFailedAcknowledged` | No — stays `Pending`, customer can retry |
| `Paid` on a `Pending` invoice | `Confirmed` | Yes — `FinalizePaidInvoiceAsync` |

| Gateway | File | Status | Credentials (names only) | Notes |
|---|---|---|---|---|
| Sandbox | `Cinema.Business.Payments.SandboxPaymentGateway` | Dev/test only, always "configured" | none | Synchronous confirm always succeeds; not for production. |
| VNPay | `Cinema.Business.Payments.VnPayGateway` | Production-shaped | `Payments:VnPay:TmnCode`, `Payments:VnPay:HashSecret`, `Payments:VnPay:PayUrl`, `Payments:VnPay:ReturnUrl` | HMAC-SHA512 signed redirect + IPN. **Callback-authoritative** — `VerifyPaymentAsync` always returns false; only the signed server-to-server IPN (`PaymentController.PaymentCallback?provider=VNPay`) can mark an invoice Paid. Requires a public tunnel (ngrok) for local dev — see §5. |

Selector config: `Payments:Provider` (default provider name when a client doesn't specify one). Registered gateways that are configured (`IsConfigured`) are selectable per-invoice via the `provider` parameter on `PaymentController.InitiatePayment` (Sandbox only where it is registered, see above); the resolver skips an unconfigured or unknown provider and returns the default instead (`PaymentGatewayResolver.Resolve`).

## 2. OAuth / social login

| Provider | Validator class | Call site | Credentials (names only) |
|---|---|---|---|
| Google | `Cinema.Business.GoogleTokenValidator` (`Managers/Auth/GoogleTokenValidator.cs`), interface `IGoogleTokenValidator` | `AuthManager.GoogleLoginAsync` → `IdentityController.GoogleLogin` | `Google:ClientId` |
| Facebook | `Cinema.Business.FacebookTokenValidator` (`Managers/Auth/FacebookTokenValidator.cs`), interface `IFacebookTokenValidator` | `AuthManager.FacebookLoginAsync` → `IdentityController.FacebookLogin` | `Facebook:AppId`, `Facebook:AppSecret` |

Both use `Google.Apis.Auth` / Facebook Graph API (`/me?fields=id,name,email`, `debug_token`) respectively. **Account linking by email**: on a successful token verification, `AuthManager` looks up the user by email — no match auto-creates a `Customer` with a random unguessable password (password login is then impossible) and a placeholder phone (`"g"`/`"f"` + 15 hex chars, since phone is unique+required but these providers give none), `EmailConfirmed=true` immediately; a match found but not yet confirmed is auto-confirmed (signing in via the provider proves email ownership); a match already confirmed logs into the existing account as-is. **2FA bypass**: Google and Facebook logins always build the full `AuthResponse` directly — `TwoFactorEnabled` is never checked, since the social provider's own authentication substitutes for it. Frontend-side client IDs: `cinemafe/projects/*/src/environments/environment.ts` → `googleClientId` / `facebookAppId` (per-app, see `configuration.md`).

## 3. Movie metadata — OMDb

| Piece | File | Purpose |
|---|---|---|
| `IExternalRatingsProvider` / `OmdbRatingsProvider` | `Cinema.Business/ExternalRatings/OmdbRatingsProvider.cs` | Live lookup of external ratings (RottenTomatoes/IMDb/Metascore) for the movie detail page. Matched by `Movie.ImdbId` when present, else title+year. Not entity-backed — result is a runtime DTO (`ExternalRatingsDTO`), never persisted. |
| `IExternalRatingsProvider.SearchImdbAsync` | same file | Admin "Find IMDb ID" in the movie dialog: OMDb `?s=<title>&y=<year>&type=movie` → up to 10 `ImdbMatchDTO` (id, title, year, poster). Exposed as `CinemaController.SearchImdbMatches` (admin only, `PagingSearchDTO` filters `title`, optional `year`). Same cache TTLs and never-throws rule (empty list on any failure). |

Registered in `AddBusiness()` as a named `HttpClient` (`OmdbRatingsProvider.HttpClientName`, base address `https://www.omdbapi.com`, 3s timeout) plus `IExternalRatingsProvider` singleton.

Credential: `OMDb:ApiKey`.

**Checkout options:** CinemaUser checkout lists only VNPAY (`methods` in `booking-checkout.component.ts`).


No evidence of a stub beyond what's listed in §1 — both `IPaymentGateway` implementations under `Cinema.Business/Payments/` (Sandbox, VNPay) are fully implemented.

## 4. SignalR (real-time, in-process — not a third-party service)

| Hub | Route | Purpose |
|---|---|---|
| `BookingHub` | `/hubs/booking` | Seat-lock broadcast during checkout (server methods `JoinRoom`/`LockSeat`/`UnlockSeat`; client events `SeatLocked`/`SeatUnlocked`/`SeatLockFailed`, plus `SeatBooked` broadcast to the room group by `SignalRSeatNotificationService`). |
| `StaffHub` | `/hubs/staff` | Staff-app event `IncidentRaised` (the only one), grouped per `theater:{id}`. |

JWT auth over SignalR uses the `access_token` query-string parameter (browsers can't set custom WebSocket headers) — configured once in `Program.cs`'s `OnMessageReceived`: if the request path starts with `/hubs` and a non-empty `access_token` query value is present, it's used as the bearer token instead of the `Authorization` header; normal HTTP endpoints are unaffected. See `architecture.md` §4. No external dependency; listed here because it's a cross-cutting integration point frontend code must wire into (`CinemaLib`'s `HUB_BASE_URL` token).

## 5. ngrok (dev-only tunnel for VNPay IPN)

Not a runtime dependency of the app — a local developer tool. VNPay's sandbox servers must reach the IPN callback URL directly; `localhost` is never reachable from them. Workflow (from root `CLAUDE.md`):
1. `ngrok http 5102` (installed via `winget install ngrok.ngrok`, authtoken pre-configured on dev machines).
2. Copy the printed `https://....ngrok-free.dev` URL.
3. Set it as the IPN URL in the VNPay sandbox merchant portal (`sandbox.vnpayment.vn`, terminal code = `Payments:VnPay:TmnCode`).
4. Free-plan ngrok issues a new URL per restart — repeat step 3 each time.
5. Sandbox test card: Bank NCB, `9704198526191432198`, name `NGUYEN VAN A`, issue date `07/15`, OTP `123456`.

## 6. Email / SMS notification abstractions

| Interface | Default impl (always registered by `AddBusiness()`) | Real impl (swapped in by `Program.cs` only if configured) | Trigger condition | Credentials |
|---|---|---|---|---|
| `INotificationService` | `DevLogNotificationService` (`Notifications/DevLogNotificationService.cs`) — logs instead of sending | `SmtpNotificationService` (`Notifications/SmtpNotificationService.cs`) | `Smtp:Host` non-blank | `Smtp:Host`, `Smtp:Port`, `Smtp:User`, `Smtp:Password`, `Smtp:From`, `Smtp:EnableSsl` |
| `ISmsNotificationService` | `DevLogSmsNotificationService` (`Notifications/DevLogSmsNotificationService.cs`) | `TwilioSmsNotificationService` (`Notifications/TwilioSmsNotificationService.cs`) | `Sms:Twilio:AccountSid` non-blank | `Sms:Provider`, `Sms:Twilio:AccountSid`, `Sms:Twilio:AuthToken`, `Sms:Twilio:FromNumber` |
| `ISeatNotificationService` | `NoOpSeatNotificationService` | `SignalRSeatNotificationService` (`Hubs/SignalRSeatNotificationService.cs`) | always (no config gate — unconditionally overridden in `Program.cs`) | — |
| `IStaffNotificationService` | `NoOpStaffNotificationService` | `SignalRStaffNotificationService` (`Hubs/SignalRStaffNotificationService.cs`) | always (unconditionally overridden) | — |

Used for: booking confirmations, password reset / email verification / 2FA codes (email + SMS — 2FA sends a 6-digit numeric code, SHA-256-hashed, 5-minute expiry, emailed and also SMS'd if the user has a phone number; forgot-password/resend-verification return 204 silently for an unknown or already-confirmed email, by design, to avoid account enumeration), showtime reminders (`ShowtimeReminderService`), incident staff alerts. Templates are stored in the `Template` entity, rendered via `TemplateRenderer` with `{{Token}}` placeholders (see `database-schema.md` §8). The `BookingConfirmationEmail` template is a card layout (success icon, ticket details, QR box, "Xem Vé Của Tôi" / "Về Trang Chủ" buttons); its icons are PNGs embedded in `Cinema.Business` (`Assets/EmailIcons`) and attached as `cid:icon-*@cinema` inline images by `EmailIcons`, and the buttons use the `{{TicketsUrl}}` / `{{HomeUrl}}` tokens built from the CinemaUser base URL (env var `CINEMA_PUBLIC_URL`, default `http://localhost:4202`).

## 7. Summary — credential config keys by integration

| Integration | Config keys (names only, never values) |
|---|---|
| JWT | `JWT:Secret`, `JWT:Issuer`, `JWT:Audience`, `JWT:ExpiryHours` |
| Google OAuth | `Google:ClientId` |
| Facebook OAuth | `Facebook:AppId`, `Facebook:AppSecret` |
| SMTP | `Smtp:Host`, `Smtp:Port`, `Smtp:User`, `Smtp:Password`, `Smtp:From`, `Smtp:EnableSsl`, `Smtp:TimeoutSeconds` (validated at startup, see configuration.md) |
| SMS (Twilio) | `Sms:Provider`, `Sms:Twilio:AccountSid`, `Sms:Twilio:AuthToken`, `Sms:Twilio:FromNumber`, `Sms:Twilio:TimeoutSeconds` (validated at startup; recipients normalised to E.164 by `PhoneNumberNormalizer`, invalid numbers logged and skipped) |
| VNPay | `Payments:VnPay:TmnCode`, `Payments:VnPay:HashSecret`, `Payments:VnPay:PayUrl`, `Payments:VnPay:ReturnUrl` |
| Payment default | `Payments:Provider` |
| OMDb | `OMDb:ApiKey` |
| Database | `ConnectionStrings:CinemaDatabase` |

See `configuration.md` for the full config reference including non-integration keys.
