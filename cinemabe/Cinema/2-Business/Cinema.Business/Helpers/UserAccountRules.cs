using System.Security.Cryptography;
using Cinema.Business.Security;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Stateless account rules shared by every sign-in path.</summary>
internal static class UserAccountRules
{
    // Only Active accounts may obtain a token. DeleteUser only soft-deletes (Inactive) and admins can Ban, so
    // every sign-in path (password, 2FA, Google, Facebook) checks this.
    public static void EnsureAccountActive(User user)
    {
        if (user.Status != UserStatus.Active)
        {
            throw new UnauthorizedAccessException("This account is disabled.");
        }
    }

    // A social sign-in proves the caller owns the email. If the row was pre-registered by someone else
    // (unconfirmed, with a password and phone THEY chose), drop everything they set before confirming it,
    // otherwise their credentials keep working once the real owner signs in.
    public static void ResetUnconfirmedAccountForSocialLogin(User user, string phonePrefix)
    {
        PasswordHasher.CreateHash(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)), out var hash, out var salt);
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
}
