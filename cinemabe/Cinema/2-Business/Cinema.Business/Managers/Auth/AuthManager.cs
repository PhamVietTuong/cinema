using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Auth;
using Cinema.Business.DTO;
using Cinema.Business.DTO.Auth;
using Cinema.Business.DTO.Requests;
using Cinema.Business.DTO.Staff;
using Cinema.Business.Extensions;
using Cinema.Foundation.Logging;
using Cinema.Business.Helpers;
using Cinema.Business.Notifications;
using Cinema.Business.Security;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Managers.Auth;

public class AuthManager : IAuthManager
{
    private readonly IApplicationUnitOfWork _uow;
    private readonly ITokenService _tokenService;
    private readonly INotificationService _notifications;
    private readonly ISmsNotificationService _sms;
    private readonly IGoogleTokenValidator _googleValidator;
    private readonly IFacebookTokenValidator _facebookValidator;
    private readonly IAuditLogger _audit;
    // Base URL of the CinemaUser app, used to build the absolute links in account emails.
    private readonly string? _publicUrl;

    public AuthManager(
        IApplicationUnitOfWork uow,
        ITokenService tokenService,
        INotificationService notifications,
        ISmsNotificationService sms,
        IGoogleTokenValidator googleValidator,
        IFacebookTokenValidator facebookValidator,
        IAuditLogger? audit = null,
        IConfiguration? configuration = null)
    {
        _publicUrl = configuration?["App:PublicUrl"];
        _uow = uow;
        _tokenService = tokenService;
        _notifications = notifications;
        _sms = sms;
        _googleValidator = googleValidator;
        _facebookValidator = facebookValidator;
        _audit = audit ?? new AuditLogger(uow);
    }

    private const string ConsentChannelPromotionEmail = "PromotionEmail";
    private const string ConsentSourceRegistration = "registration";
    private const string ConsentSourceProfile = "profile";

    // Consent evidence: the audit row's own timestamp is the time consent was given or withdrawn. Staged on the
    // unit of work, so it persists with the caller's next SaveChanges (the user insert or the preference update).
    private Task StageInitialConsentAsync(User user)
    {
        return StageConsentAsync(user, user.NotifyPromotionEmails, ConsentSourceRegistration);
    }

    private Task StageConsentAsync(User user, bool value, string source)
    {
        return _audit.LogAsync(new AuditEntry
        {
            ActorUserId = user.Id,
            Action = AuditAction.ConsentChanged,
            EntityType = nameof(User),
            EntityId = user.Id,
            DataJson = JsonSerializer.Serialize(new { Channel = ConsentChannelPromotionEmail, Value = value, Source = source })
        });
    }

    // Account-lockout policy: lock after this many consecutive failures, for this long.
    private const int _maxFailedLogins = 5;
    private static readonly TimeSpan _lockoutDuration = TimeSpan.FromMinutes(15);

    public async Task<AuthResponse> LoginAsync(LoginRequest request)
    {
        var user = await _uow.UserStore.GetByEmailAsync(request.EmailOrPhone)
                   ?? await _uow.UserStore.GetByPhoneAsync(request.EmailOrPhone);
        if (user == null)
        {
            throw new UnauthorizedAccessException("Invalid credentials.");
        }

        // Reject while a lockout window is still active.
        if (user.LockoutEndUtc is { } lockoutEnd && lockoutEnd > DateTime.UtcNow)
        {
            var minutes = (int)Math.Ceiling((lockoutEnd - DateTime.UtcNow).TotalMinutes);
            throw new UnauthorizedAccessException(
                $"Account locked due to too many failed attempts. Try again in {minutes} minute(s).");
        }

        if (!VerifyPassword(request.Password, user.PasswordHash, user.PasswordSalt))
        {
            await RegisterFailedLoginAsync(user);
            throw new UnauthorizedAccessException("Invalid credentials.");
        }

        // Soft-deleted (Inactive) and Banned accounts must not sign in, however they authenticate.
        EnsureAccountActive(user);

        // Email must be confirmed before a password login is allowed.
        if (!user.EmailConfirmed)
        {
            throw new UnauthorizedAccessException("Please verify your email address before signing in.");
        }

        // A successful password login clears any accumulated failures / lockout — except the failure counter of
        // a 2FA account: it also counts wrong 2FA codes, and resetting it here would let an attacker who knows
        // the password re-login every few guesses, get a fresh code and never reach the lockout. For those
        // accounts only a successful 2FA verification resets the counter.
        if (user.FailedLoginCount != 0 || user.LockoutEndUtc != null)
        {
            if (!user.TwoFactorEnabled)
            {
                user.FailedLoginCount = 0;
            }
            user.LockoutEndUtc = null;
            await _uow.UserStore.UpdateAsync(user);
            await _uow.SaveChangesAsync();
        }

        // Transparently migrate legacy (single-round HMAC) hashes to PBKDF2 on successful login.
        if (IsLegacyHash(user.PasswordSalt))
        {
            CreatePasswordHash(request.Password, out var hash, out var salt);
            user.PasswordHash = hash;
            user.PasswordSalt = salt;
            await _uow.UserStore.UpdateAsync(user);
            await _uow.SaveChangesAsync();
        }

        // Two-factor: password is valid, but issue an emailed code and defer the token.
        if (user.TwoFactorEnabled)
        {
            await IssueTwoFactorCodeAsync(user);
            return new AuthResponse { RequiresTwoFactor = true };
        }

        return BuildAuthResponse(user);
    }

    // Increment the failure counter; once it hits the threshold, start a lockout window.
    private async Task RegisterFailedLoginAsync(User user)
    {
        user.FailedLoginCount++;
        if (user.FailedLoginCount >= _maxFailedLogins)
        {
            user.LockoutEndUtc = DateTime.UtcNow.Add(_lockoutDuration);
            user.FailedLoginCount = 0; // the lockout window now governs access
        }
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    // Only Active accounts may obtain a token. DeleteUser only soft-deletes (Inactive) and admins can Ban, so
    // every sign-in path (password, 2FA, Google, Facebook) checks this.
    private static void EnsureAccountActive(User user)
    {
        if (user.Status != UserStatus.Active)
        {
            throw new UnauthorizedAccessException("This account is disabled.");
        }
    }

    public async Task<AuthResponse> RegisterAsync(RegisterRequest request)
    {
        if (await _uow.UserStore.GetByEmailAsync(request.Email) != null)
        {
            throw new InvalidOperationException("Email already in use.");
        }

        if (await _uow.UserStore.GetByPhoneAsync(request.Phone) != null)
        {
            throw new InvalidOperationException("Phone already in use.");
        }

        CreatePasswordHash(request.Password, out var hash, out var salt);

        var customerType = await _uow.UserTypeStore.FindSingleAsync(t => t.Name == "Customer");
        if (customerType == null)
        {
            throw new InvalidOperationException("Customer user type not found.");
        }

        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var user = new User
        {
            Name = request.Name,
            Email = request.Email,
            Phone = request.Phone,
            PasswordHash = hash,
            PasswordSalt = salt,
            UserTypeId = customerType.Id,
            EmailConfirmed = false,
            EmailVerificationTokenHash = HashToken(rawToken),
            EmailVerificationExpiresAt = DateTime.UtcNow.AddDays(1),
        };

        await StageInitialConsentAsync(user);
        await _uow.UserStore.CreateAsync(user);
        await SendVerificationEmailAsync(user, rawToken);

        // No session yet: the caller has not proven it owns the address. The client must confirm the email
        // (the link we just sent) and then sign in. Returning a token here let anyone mint a working session
        // for an email they do not control.
        user = await _uow.UserStore.GetByEmailAsync(request.Email) ?? user;
        return new AuthResponse { User = ToUserDTO(user) };
    }

    // A social sign-in proves the caller owns the email. If the row was pre-registered by someone else
    // (unconfirmed, with a password and phone THEY chose), drop everything they set before confirming it,
    // otherwise their credentials keep working once the real owner signs in.
    private static void ResetUnconfirmedAccountForSocialLogin(User user, string phonePrefix)
    {
        CreatePasswordHash(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)), out var hash, out var salt);
        user.PasswordHash = hash;
        user.PasswordSalt = salt;
        user.Phone = phonePrefix + Guid.NewGuid().ToString("N")[..15];
        user.EmailConfirmed = true;
        user.EmailVerificationTokenHash = null;
        user.EmailVerificationExpiresAt = null;
        user.TwoFactorEnabled = false;
        user.TwoFactorCodeHash = null;
        user.TwoFactorCodeExpiresAt = null;
        user.FailedLoginCount = 0;
        user.LockoutEndUtc = null;
    }

    private Task SendVerificationEmailAsync(User user, string rawToken)
    {
        var link = AccountEmailTemplates.BuildLink(_publicUrl, "/auth/verify-email", user.Email, rawToken);
        return SendAccountEmailAsync(
            user.Email,
            TemplateCodes.VerifyEmailEmail,
            link,
            "24 giờ",
            "Xác nhận email tài khoản Midnight Premium",
            AccountEmailTemplates.VerifyEmail(user.Email, link, 24));
    }

    // Renders the admin-editable Template row (Template table, Code = templateCode) with {{Email}}, {{Link}} and
    // {{ValidFor}}. Falls back to the built-in layout when the row is missing, inactive, not an e-mail template,
    // or rendering fails, so a template problem can never block sign-up or password reset.
    private async Task SendAccountEmailAsync(string to, string templateCode, string link, string validFor, string fallbackSubject, string fallbackBody)
    {
        var subject = fallbackSubject;
        var body = fallbackBody;
        try
        {
            var template = (await _uow.TemplateStore.GetActiveByCodesAsync(new[] { templateCode }))
                .FirstOrDefault(t => t.Code == templateCode && t.Channel == TemplateChannel.Email);
            if (template != null)
            {
                var values = new Dictionary<string, string>
                {
                    ["Email"] = to,
                    ["Link"] = link,
                    ["ValidFor"] = validFor,
                };
                var renderedSubject = TemplateRenderer.Render(template.Subject, values, encodeHtml: false);
                if (!string.IsNullOrWhiteSpace(renderedSubject))
                {
                    subject = renderedSubject;
                }
                var renderedBody = TemplateRenderer.Render(template.Body, values);
                if (!string.IsNullOrWhiteSpace(renderedBody))
                {
                    body = renderedBody;
                }
            }
        }
        catch (Exception e)
        {
            LogProvider.Current.Warning(e, $"{nameof(AuthManager)}.{nameof(SendAccountEmailAsync)} template {templateCode} lookup/render failed, using built-in layout: {e.Message}");
        }

        await _notifications.SendAsync(to, subject, body, Array.Empty<EmailInlineImage>());
    }

    public async Task ConfirmEmailAsync(ConfirmEmailRequest request)
    {
        var user = await _uow.UserStore.GetByEmailAsync(request.Email);
        if (user == null
            || string.IsNullOrEmpty(user.EmailVerificationTokenHash)
            || user.EmailVerificationExpiresAt == null
            || user.EmailVerificationExpiresAt < DateTime.UtcNow
            || !CryptographicOperations.FixedTimeEquals(
                   Convert.FromHexString(user.EmailVerificationTokenHash),
                   Convert.FromHexString(HashToken(request.Token))))
            throw new InvalidOperationException("Invalid or expired verification token.");

        user.EmailConfirmed = true;
        user.EmailVerificationTokenHash = null;
        user.EmailVerificationExpiresAt = null;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    public async Task ResendVerificationAsync(ResendVerificationRequest request)
    {
        var user = await _uow.UserStore.GetByEmailAsync(request.Email);
        // Silent if unknown (no enumeration) or already confirmed (nothing to do).
        if (user == null || user.EmailConfirmed)
        {
            return;
        }

        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        user.EmailVerificationTokenHash = HashToken(rawToken);
        user.EmailVerificationExpiresAt = DateTime.UtcNow.AddDays(1);
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();

        await SendVerificationEmailAsync(user, rawToken);
    }

    // Generate a 6-digit code, store its hash (5-min expiry) and email it to the user.
    private async Task IssueTwoFactorCodeAsync(User user)
    {
        var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        user.TwoFactorCodeHash = HashToken(code);
        user.TwoFactorCodeExpiresAt = DateTime.UtcNow.AddMinutes(5);
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();

        await _notifications.SendAsync(
            user.Email,
            "Your Cinema login code",
            $"Your verification code is {code} (valid 5 minutes).");

        // Also deliver the login code by SMS when the user has a phone number (dev-log unless Twilio is configured).
        if (!string.IsNullOrWhiteSpace(user.Phone))
        {
            await _sms.SendSmsAsync(user.Phone, $"Cinema login code: {code} (valid 5 minutes).");
        }
    }

    public async Task<AuthResponse> VerifyTwoFactorAsync(VerifyTwoFactorRequest request)
    {
        var user = await _uow.UserStore.GetByEmailAsync(request.EmailOrPhone)
                   ?? await _uow.UserStore.GetByPhoneAsync(request.EmailOrPhone);
        if (user == null)
        {
            throw new UnauthorizedAccessException("Invalid or expired code.");
        }

        // Wrong-code guesses share the password lockout window, so a 6-digit code cannot be brute-forced.
        if (user.LockoutEndUtc is { } lockoutEnd && lockoutEnd > DateTime.UtcNow)
        {
            var minutes = (int)Math.Ceiling((lockoutEnd - DateTime.UtcNow).TotalMinutes);
            throw new UnauthorizedAccessException(
                $"Account locked due to too many failed attempts. Try again in {minutes} minute(s).");
        }

        var codePending = user.TwoFactorEnabled
            && !string.IsNullOrEmpty(user.TwoFactorCodeHash)
            && user.TwoFactorCodeExpiresAt != null
            && user.TwoFactorCodeExpiresAt >= DateTime.UtcNow;
        if (!codePending
            || !CryptographicOperations.FixedTimeEquals(
                   Convert.FromHexString(user.TwoFactorCodeHash!),
                   Convert.FromHexString(HashToken(request.Code))))
        {
            if (codePending)
            {
                await RegisterFailedLoginAsync(user);
                if (user.LockoutEndUtc != null)
                {
                    // Threshold reached: burn the code so the attacker has to pass the password step again.
                    user.TwoFactorCodeHash = null;
                    user.TwoFactorCodeExpiresAt = null;
                    await _uow.UserStore.UpdateAsync(user);
                    await _uow.SaveChangesAsync();
                }
            }
            throw new UnauthorizedAccessException("Invalid or expired code.");
        }

        EnsureAccountActive(user);

        // Consume the code so it can't be replayed.
        user.TwoFactorCodeHash = null;
        user.TwoFactorCodeExpiresAt = null;
        user.FailedLoginCount = 0;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();

        return BuildAuthResponse(user);
    }

    public async Task SetTwoFactorAsync(Guid userId, bool enabled)
    {
        var user = await _uow.UserStore.GetByIdAsync(userId);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }
        user.TwoFactorEnabled = enabled;
        if (!enabled)
        {
            user.TwoFactorCodeHash = null;
            user.TwoFactorCodeExpiresAt = null;
        }
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    public async Task<AuthResponse> LoginWithGoogleAsync(GoogleLoginRequest request)
    {
        var info = await _googleValidator.ValidateAsync(request.IdToken);
        if (info == null)
        {
            throw new UnauthorizedAccessException("Invalid Google token.");
        }

        if (!info.EmailVerified)
        {
            throw new UnauthorizedAccessException("Google account email is not verified.");
        }

        var user = await _uow.UserStore.GetByEmailAsync(info.Email);
        if (user == null)
        {
            var customerType = await _uow.UserTypeStore.FindSingleAsync(t => t.Name == "Customer");
            if (customerType == null)
            {
                throw new InvalidOperationException("Customer user type not found.");
            }

            // The account authenticates via Google, so give it a random unusable password.
            CreatePasswordHash(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)), out var hash, out var salt);
            user = new User
            {
                Name = info.Name,
                Email = info.Email,
                // Phone is unique + required; Google gives us none, so store a unique placeholder.
                Phone = "g" + Guid.NewGuid().ToString("N")[..15],
                PasswordHash = hash,
                PasswordSalt = salt,
                UserTypeId = customerType.Id,
                EmailConfirmed = true, // Google already verified the address
            };
            await StageInitialConsentAsync(user);
            await _uow.UserStore.CreateAsync(user);
            user = await _uow.UserStore.GetByEmailAsync(info.Email) ?? user;
        }
        else if (!user.EmailConfirmed)
        {
            // Signing in with Google proves ownership — confirm the existing account, discarding whatever
            // credentials the pre-registrant chose.
            ResetUnconfirmedAccountForSocialLogin(user, "g");
            await _uow.UserStore.UpdateAsync(user);
            await _uow.SaveChangesAsync();
        }

        EnsureAccountActive(user);

        // Google logins bypass the app's own 2FA (Google enforces its own).
        return BuildAuthResponse(user);
    }

    public async Task<AuthResponse> LoginWithFacebookAsync(FacebookLoginRequest request)
    {
        var info = await _facebookValidator.ValidateAsync(request.AccessToken);
        if (info == null)
        {
            throw new UnauthorizedAccessException("Invalid Facebook token.");
        }

        var user = await _uow.UserStore.GetByEmailAsync(info.Email);
        if (user == null)
        {
            var customerType = await _uow.UserTypeStore.FindSingleAsync(t => t.Name == "Customer");
            if (customerType == null)
            {
                throw new InvalidOperationException("Customer user type not found.");
            }

            // The account authenticates via Facebook, so give it a random unusable password.
            CreatePasswordHash(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)), out var hash, out var salt);
            user = new User
            {
                Name = info.Name,
                Email = info.Email,
                // Phone is unique + required; Facebook gives us none, so store a unique placeholder.
                Phone = "f" + Guid.NewGuid().ToString("N")[..15],
                PasswordHash = hash,
                PasswordSalt = salt,
                UserTypeId = customerType.Id,
                EmailConfirmed = true, // Facebook already verified the address
            };
            await StageInitialConsentAsync(user);
            await _uow.UserStore.CreateAsync(user);
            user = await _uow.UserStore.GetByEmailAsync(info.Email) ?? user;
        }
        else if (!user.EmailConfirmed)
        {
            ResetUnconfirmedAccountForSocialLogin(user, "f");
            await _uow.UserStore.UpdateAsync(user);
            await _uow.SaveChangesAsync();
        }

        EnsureAccountActive(user);

        return BuildAuthResponse(user);
    }

    public async Task<UserDTO> GetProfileAsync(Guid userId)
    {
        var user = await _uow.UserStore.GetByIdAsync(userId);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }
        return ToUserDTO(user);
    }

    public async Task UpdateProfileAsync(Guid userId, UpdateProfileRequest request)
    {
        var user = await _uow.UserStore.GetByIdAsync(userId);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }
        // Same rule as register and admin CreateUser: a phone another account owns is a 400, not a unique-index failure
        // at SaveChanges (which surfaced as a 500). Keeping my own phone is fine.
        if (request.Phone != user.Phone)
        {
            var owner = await _uow.UserStore.GetByPhoneAsync(request.Phone);
            if (owner != null && owner.Id != user.Id)
            {
                throw new InvalidOperationException("Phone already in use.");
            }
        }
        user.PatchEntity<User, UpdateProfileRequest>(request);
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    public async Task UpdateNotificationPreferencesAsync(Guid userId, UpdateNotificationPreferencesRequest request)
    {
        var user = await _uow.UserStore.GetByIdAsync(userId);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }
        user.NotifyBookingEmails   = request.NotifyBookingEmails;
        if (user.NotifyPromotionEmails != request.NotifyPromotionEmails)
        {
            await StageConsentAsync(user, request.NotifyPromotionEmails, ConsentSourceProfile);
        }
        user.NotifyPromotionEmails = request.NotifyPromotionEmails;
        user.NotifyReminderEmails  = request.NotifyReminderEmails;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    public async Task ChangePasswordAsync(Guid userId, ChangePasswordRequest request)
    {
        var user = await _uow.UserStore.GetByIdAsync(userId);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }

        if (!VerifyPassword(request.CurrentPassword, user.PasswordHash, user.PasswordSalt))
        {
            throw new UnauthorizedAccessException("Current password is incorrect.");
        }

        CreatePasswordHash(request.NewPassword, out var hash, out var salt);
        user.PasswordHash = hash;
        user.PasswordSalt = salt;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    public async Task RequestPasswordResetAsync(ForgotPasswordRequest request)
    {
        var user = await _uow.UserStore.GetByEmailAsync(request.Email);
        // Do not reveal whether the email exists — return silently if there's no such account.
        if (user == null)
        {
            return;
        }

        var rawToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        user.PasswordResetTokenHash = HashToken(rawToken);
        user.PasswordResetExpiresAt = DateTime.UtcNow.AddHours(1);
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();

        var resetLink = AccountEmailTemplates.BuildLink(_publicUrl, "/auth/reset-password", user.Email, rawToken);
        await SendAccountEmailAsync(
            user.Email,
            TemplateCodes.ResetPasswordEmail,
            resetLink,
            "1 giờ",
            "Đặt lại mật khẩu Midnight Premium",
            AccountEmailTemplates.ResetPassword(user.Email, resetLink, 1));
    }

    public async Task ResetPasswordAsync(ResetPasswordRequest request)
    {
        var user = await _uow.UserStore.GetByEmailAsync(request.Email);
        if (user == null
            || string.IsNullOrEmpty(user.PasswordResetTokenHash)
            || user.PasswordResetExpiresAt == null
            || user.PasswordResetExpiresAt < DateTime.UtcNow
            || !CryptographicOperations.FixedTimeEquals(
                   Convert.FromHexString(user.PasswordResetTokenHash),
                   Convert.FromHexString(HashToken(request.Token))))
            throw new InvalidOperationException("Invalid or expired reset token.");

        CreatePasswordHash(request.NewPassword, out var hash, out var salt);
        user.PasswordHash            = hash;
        user.PasswordSalt            = salt;
        user.PasswordResetTokenHash  = null;
        user.PasswordResetExpiresAt  = null;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    private static string HashToken(string token)
        => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public async Task<DefaultSearchResults<UserDTO>> GetUsersAsync(PagingSearchDTO search)
    {
        var searchText = search.Filters.GetString("search");
        var theaterId  = search.Filters.GetGuid(FilterKeys.TheaterId);
        var page       = search.PageIndex > 0 ? search.PageIndex : 1;
        var pageSize   = search.PageSize  > 0 ? search.PageSize  : 20;

        var (items, total) = await _uow.UserStore.GetPagedAsync(searchText, page, pageSize, theaterId);
        var itemsList = items.ToList();

        // One batched id -> name lookup for the whole page (no per-row query).
        var theaterIds = itemsList
            .Where(u => u.TheaterId.HasValue)
            .Select(u => u.TheaterId!.Value)
            .Distinct()
            .ToList();
        var theaterNames = await _uow.TheaterStore.GetNamesByIdsAsync(theaterIds);

        return new DefaultSearchResults<UserDTO>
        {
            Results      = itemsList.Select(u => ToUserDTO(u, theaterNames)),
            TotalCount   = total,
            CountPerPage = pageSize,
            Page         = page
        };
    }

    public async Task<UserDTO> CreateUserAsync(CreateUserRequest request)
    {
        if (await _uow.UserStore.GetByEmailAsync(request.Email) != null)
        {
            throw new InvalidOperationException("Email already in use.");
        }
        if (await _uow.UserStore.GetByPhoneAsync(request.Phone) != null)
        {
            throw new InvalidOperationException("Phone already in use.");
        }

        Guid userTypeId;
        if (request.UserTypeId != Guid.Empty)
        {
            userTypeId = request.UserTypeId;
        }
        else
        {
            var customerType = await _uow.UserTypeStore.FindSingleAsync(t => t.Name == "Customer");
            if (customerType == null)
            {
                throw new InvalidOperationException("Customer user type not found.");
            }
            userTypeId = customerType.Id;
        }

        var theaterId = await ResolveTheaterIdAsync(userTypeId, request.TheaterId);

        CreatePasswordHash(request.Password, out var hash, out var salt);
        var user = new User
        {
            Name         = request.Name,
            Email        = request.Email,
            Phone        = request.Phone,
            PasswordHash = hash,
            PasswordSalt = salt,
            UserTypeId   = userTypeId,
            TheaterId    = theaterId,
            Status       = request.Status,
            // An admin vouches for the address and no confirmation e-mail is sent here, so an account left unconfirmed
            // could never sign in (Login refuses unconfirmed accounts).
            EmailConfirmed = true,
        };
        await _uow.UserStore.CreateAsync(user);
        return ToUserDTO(await _uow.UserStore.GetByIdAsync(user.Id) ?? user);
    }

    public async Task<UserDTO> UpdateUserAsync(UpdateUserRequest request)
    {
        var user = await _uow.UserStore.GetByIdAsync(request.Id);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }
        var targetUserTypeId = request.UserTypeId != Guid.Empty ? request.UserTypeId : user.UserTypeId;
        var theaterId = await ResolveTheaterIdAsync(targetUserTypeId, request.TheaterId);

        // Demoting or deactivating the last active administrator would lock everyone out of admin tools.
        var targetTypeName = (await _uow.UserTypeStore.GetByIdAsync(targetUserTypeId))?.Name;
        await EnsureAnotherActiveAdminRemainsAsync(
            user, staysActiveAdmin: request.Status == UserStatus.Active && targetTypeName == RoleNames.Admin);

        user.Name   = request.Name;
        user.Phone  = request.Phone;
        user.Status = request.Status;
        if (request.Avatar != null)
        {
            user.Avatar = request.Avatar;
        }
        user.UserTypeId = targetUserTypeId;
        user.TheaterId = theaterId;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
        return ToUserDTO(await _uow.UserStore.GetByIdAsync(request.Id) ?? user);
    }

    /// <summary>
    /// Theater-scoped staff roles (<see cref="RoleNames.TheaterScopedRoles"/>) must belong to an existing theater; every other role is theater-less.
    /// </summary>
    private async Task<Guid?> ResolveTheaterIdAsync(Guid userTypeId, Guid? requestedTheaterId)
    {
        var userType = await _uow.UserTypeStore.GetByIdAsync(userTypeId);
        if (userType == null)
        {
            throw new InvalidOperationException("User type not found.");
        }

        if (!RoleNames.TheaterScopedRoles.Split(',').Contains(userType.Name))
        {
            return null;
        }

        if (requestedTheaterId == null || requestedTheaterId == Guid.Empty)
        {
            throw new InvalidOperationException($"A theater is required for the {userType.Name} role.");
        }

        var theaterId = requestedTheaterId.Value;
        if (!await _uow.TheaterStore.ExistsAsync(t => t.Id == theaterId))
        {
            throw new InvalidOperationException("Theater not found.");
        }

        return theaterId;
    }

    public async Task DeleteUserAsync(Guid id)
    {
        var user = await _uow.UserStore.GetByIdAsync(id);
        if (user == null)
        {
            throw new KeyNotFoundException("User not found.");
        }
        await EnsureAnotherActiveAdminRemainsAsync(user, staysActiveAdmin: false);
        // Soft-delete: deactivating preserves the user's invoices/comments history.
        user.Status = UserStatus.Inactive;
        await _uow.UserStore.UpdateAsync(user);
        await _uow.SaveChangesAsync();
    }

    // Throws when `user` is currently an active Admin, would stop being one, and no other active Admin exists.
    private async Task EnsureAnotherActiveAdminRemainsAsync(User user, bool staysActiveAdmin)
    {
        if (staysActiveAdmin || user.Status != UserStatus.Active || user.UserType?.Name != RoleNames.Admin)
        {
            return;
        }
        var others = await _uow.UserStore.CountAsync(
            u => u.Id != user.Id && u.Status == UserStatus.Active && u.UserType.Name == RoleNames.Admin);
        if (others == 0)
        {
            throw new InvalidOperationException("Cannot remove, demote or deactivate the last active administrator.");
        }
    }

    private AuthResponse BuildAuthResponse(User user)
    {
        return new()
        {
            Token = _tokenService.GenerateToken(user),
            ExpiresAt = _tokenService.GetTokenExpiry(),
            User = ToUserDTO(user)
        };
    }

    private static UserDTO ToUserDTO(User user)
    {
        var dto = user.ToDTO<User, UserDTO>();
        dto.UserTypeName = user.UserType?.Name ?? string.Empty;
        dto.MemberShipName = user.MemberShip?.Name;
        return dto;
    }

    private static UserDTO ToUserDTO(User user, IReadOnlyDictionary<Guid, string> theaterNames)
    {
        var dto = ToUserDTO(user);
        if (user.TheaterId.HasValue && theaterNames.TryGetValue(user.TheaterId.Value, out var theaterName))
        {
            dto.TheaterName = theaterName;
        }
        return dto;
    }

    private static void CreatePasswordHash(string password, out byte[] hash, out byte[] salt)
    {
        PasswordHasher.CreateHash(password, out hash, out salt);
    }

    private static bool VerifyPassword(string password, byte[] hash, byte[] salt)
    {
        return PasswordHasher.Verify(password, hash, salt);
    }

    private static bool IsLegacyHash(byte[] salt)
    {
        return PasswordHasher.IsLegacy(salt);
    }
}
