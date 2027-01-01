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
}
