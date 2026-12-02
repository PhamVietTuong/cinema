using Cinema.Business.Contracts;
using Cinema.Business.DTO.Requests;
using Cinema.Business.DTO.Staff;
using Cinema.Business.Extensions;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using Microsoft.Extensions.Configuration;

namespace Cinema.Business.Managers;

public partial class StaffReportManager : IStaffReportManager
{
    private readonly IApplicationUnitOfWork _uow;
    private readonly IConfiguration _config;
    private readonly TimeProvider _clock;

    public StaffReportManager(IApplicationUnitOfWork uow, IConfiguration config, TimeProvider clock)
    {
        _uow = uow;
        _config = config;
        _clock = clock;
    }

    private static bool IsBareDate(DateTime value)
    {
        return value.TimeOfDay == TimeSpan.Zero && value.Kind == DateTimeKind.Unspecified;
    }

    public async Task<DefaultSearchResults<AuditLogDTO>> GetAuditLogAsync(PagingSearchDTO search, IReadOnlyCollection<Guid>? theaterIds)
    {
        search ??= new PagingSearchDTO();
        var (page, pageSize) = PagingHelper.ResolvePaging(search);
        var filters = search.Filters;

        // A bare date ("2026-12-02", what the date pickers send) is a day on the THEATER's clock, while AuditLog.CreationTime
        // is stored in UTC. Comparing them directly put every action taken between 00:00 and 07:00 local on the previous
        // date, so "today" showed nothing in the small hours. Convert the day's local bounds to UTC first.
        var from = filters.GetDateTime("from");
        if (from.HasValue && IsBareDate(from.Value))
        {
            from = BusinessCalendar.ToUtc(from.Value);
        }

        var to = filters.GetDateTime("to");
        if (to.HasValue && IsBareDate(to.Value))
        {
            // Through the end of that local day (SQL datetime resolution is ~3 ms).
            to = BusinessCalendar.ToUtc(to.Value.AddDays(1)).AddMilliseconds(-3);
        }

        var criteria = new AuditLogSearchCriteria(
            TheaterIds: theaterIds,
            Action: filters.GetEnum<AuditAction>("action"),
            From: from,
            To: to,
            ActorUserId: filters.GetGuid("actorId"),
            PageIndex: page - 1,
            PageSize: pageSize);

        var (rows, total) = await _uow.AuditLogStore.SearchAsync(criteria);

        // One batched id -> name lookup for the whole page (no per-row query).
        var userIds = rows.Select(r => r.ActorUserId)
            .Concat(rows.Where(r => r.ApproverUserId.HasValue).Select(r => r.ApproverUserId!.Value))
            .Distinct()
            .ToList();
        var names = await _uow.UserStore.GetNamesByIdsAsync(userIds);

        var results = rows.Select(r => new AuditLogDTO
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
        }).ToList();

        return new DefaultSearchResults<AuditLogDTO>
        {
            Results = results,
            TotalCount = total,
            CountPerPage = pageSize,
            Page = page
        };
    }
}
