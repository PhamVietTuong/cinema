using System.Text.Json;
using Cinema.Business.DTO.Operations;
using Cinema.Business.DTO.Staff;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Maps incidents to DTOs and audit entries.</summary>
internal static class IncidentMappings
{
    public static IncidentDTO ToDto(IncidentRow row, IReadOnlyDictionary<Guid, string> names)
    {
        var incident = row.Incident;
        string? seatLabel = null;
        if (row.SeatRowName != null)
        {
            seatLabel = $"{row.SeatRowName}{row.SeatColIndex}";
        }
        names.TryGetValue(incident.ReportedByUserId, out var reporterName);
        string? resolverName = null;
        if (incident.ResolvedByUserId.HasValue && names.TryGetValue(incident.ResolvedByUserId.Value, out var name))
        {
            resolverName = name;
        }

        return new IncidentDTO
        {
            Id = incident.Id,
            TheaterId = incident.TheaterId,
            RoomId = incident.RoomId,
            RoomName = row.RoomName,
            SeatId = incident.SeatId,
            SeatLabel = seatLabel,
            ShowTimeId = incident.ShowTimeId,
            Category = incident.Category,
            Severity = incident.Severity,
            Status = incident.Status,
            Title = incident.Title,
            Description = incident.Description,
            ReportedByUserId = incident.ReportedByUserId,
            ReportedByName = reporterName,
            ResolvedByUserId = incident.ResolvedByUserId,
            ResolvedByName = resolverName,
            ResolvedAt = incident.ResolvedAt,
            ResolutionNote = incident.ResolutionNote,
            BlocksSeat = incident.BlocksSeat,
            BlocksRoom = incident.BlocksRoom,
            CreationTime = incident.CreationTime
        };
    }

    public static AffectedTicketDTO ToDto(AffectedTicketRow row)
    {
        return new AffectedTicketDTO
        {
            InvoiceId = row.InvoiceId,
            InvoiceCode = row.InvoiceCode,
            CustomerName = row.CustomerName,
            CustomerPhone = row.CustomerPhone,
            ShowTimeId = row.ShowTimeId,
            RoomId = row.RoomId,
            RoomName = row.RoomName,
            MovieTitle = row.MovieTitle,
            StartTime = row.StartTime,
            SeatId = row.SeatId,
            SeatLabel = $"{row.SeatRowName}{row.SeatColIndex}"
        };
    }

    public static AuditEntry BuildAudit(Incident incident, Guid? approverId, Guid actorUserId, AuditAction action, string entityType, Guid? entityId, object data)
    {
        return new AuditEntry
        {
            TheaterId = incident.TheaterId,
            ActorUserId = actorUserId,
            ApproverUserId = approverId,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            ReasonCode = StaffReasonCode.TechnicalIssue,
            Reason = incident.Title,
            DataJson = JsonSerializer.Serialize(data)
        };
    }
}
