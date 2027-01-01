using Cinema.Data.Enums;

namespace Cinema.Business.Managers;

/// <summary>A credit row after validation/resolution: PersonId is always a real, resolved Guid.</summary>
internal sealed record NormalizedCredit(Guid PersonId, CreditType CreditType, string? CharacterName, int DisplayOrder);
