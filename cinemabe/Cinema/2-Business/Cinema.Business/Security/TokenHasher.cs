using System.Security.Cryptography;
using System.Text;

namespace Cinema.Business.Security;

/// <summary>Hashes the one-time tokens and codes e-mailed to users; only the hash is stored.</summary>
internal static class TokenHasher
{
    /// <summary>SHA-256 of the token as upper-case hex.</summary>
    public static string Hash(string token)
    {
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
    }

    /// <summary>A random 256-bit token as hex: e-mailed links, and the unusable password of a social account.</summary>
    public static string NewToken()
    {
        return Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    }

    /// <summary>Constant-time check of a presented token against the stored hash.</summary>
    public static bool Matches(string token, string storedHash)
    {
        return CryptographicOperations.FixedTimeEquals(Convert.FromHexString(storedHash), Convert.FromHexString(Hash(token)));
    }
}
