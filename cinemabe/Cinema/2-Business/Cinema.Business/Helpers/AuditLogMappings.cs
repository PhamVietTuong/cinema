using Cinema.Business.DTO.Staff;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Maps audit log rows to DTOs.</summary>
internal static class AuditLogMappings
{
    public static AuditLogDTO ToAuditLogDTO(AuditLog r, IReadOnlyDictionary<Guid, string> names)
    {
        return new AuditLogDTO
        {
            Id = r.Id,
            TheaterId = r.TheaterId,
            ActorUserId = r.ActorUserId,
            ActorName = names.TryGetValue(r.ActorUserId, out var actorName) ? actorName : null,
            ApproverUserId = r.ApproverUserId,
            ApproverName = r.ApproverUserId.HasValue && names.TryGetValue(r.ApproverUserId.Value, out var approverName) ? approverName : null,
            Action = r.Action,
            EntityType = r.EntityType,
            EntityId = r.EntityId,
            Amount = r.Amount,
            ReasonCode = r.ReasonCode,
            Reason = r.Reason,
            DataJson = r.DataJson,
            CreationTime = r.CreationTime
        };
    }
}
