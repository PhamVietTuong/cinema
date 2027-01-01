using System.Text.Json;
using Cinema.Business.DTO.Gate;
using Cinema.Data.Contracts;
using Cinema.Data.Enums;
using Microsoft.Extensions.Configuration;

namespace Cinema.Business.Helpers;

/// <summary>Result mapping, phone masking and settings parsing for the ticket gate.</summary>
internal static class GateHelper
{
    private const string _guardianRatingCode = "K";
    private const int _visiblePhoneDigits = 3;
    private const int _maxLoggedCodeLength = 200;

    public static ScanTicketResultDTO ToScanResult(ScanOutcome outcome, GateTicketRow ticket)
    {
        return new ScanTicketResultDTO
        {
            Outcome = outcome,
            InvoiceCode = ticket.InvoiceCode,
            SeatLabel = ticket.SeatLabel,
            MovieTitle = ticket.MovieTitle,
            RoomName = ticket.RoomName,
            ShowTime = ticket.StartTime,
            PatronCategory = ticket.PatronCategoryName ?? string.Empty,
            AgeRatingCode = ticket.AgeRatingCode,
            RequiresIdCheck = ticket.RequiresIdCheck,
            MinAge = ticket.MinAge,
            GuardianRequired = outcome == ScanOutcome.Admitted
                && string.Equals(ticket.AgeRatingCode, _guardianRatingCode, StringComparison.OrdinalIgnoreCase),
            UsedAt = outcome == ScanOutcome.AlreadyUsed ? ticket.UsedAt : null,
            UsedBy = outcome == ScanOutcome.AlreadyUsed ? ticket.UsedByName : null
        };
    }

    public static string MaskPhone(string phone)
    {
        if (string.IsNullOrEmpty(phone))
        {
            return string.Empty;
        }
        if (phone.Length <= _visiblePhoneDigits)
        {
            return phone;
        }
        return new string('*', phone.Length - _visiblePhoneDigits) + phone[^_visiblePhoneDigits..];
    }

    public static int ReadInt(IConfiguration config, string key, int fallback)
    {
        return int.TryParse(config[key], out var value) ? value : fallback;
    }

    public static GateLookupResultDTO ToLookupResult(IGrouping<string, GateLookupRow> g)
    {
        return new GateLookupResultDTO
        {
            InvoiceCode = g.Key,
            CustomerName = g.First().CustomerName,
            MaskedPhone = MaskPhone(g.First().CustomerPhone),
            Tickets = g.Select(r => new GateLookupTicketDTO
            {
                QrCode = r.QrCode ?? string.Empty,
                SeatLabel = r.SeatLabel,
                MovieTitle = r.MovieTitle,
                RoomName = r.RoomName,
                ShowTime = r.StartTime,
                IsUsed = r.IsUsed
            }).ToList()
        };
    }

    /// <summary>The audit row of a scan: what was scanned, the outcome and a snapshot of what the screen showed.</summary>
    public static string BuildScanLogJson(ScanTicketRequest request, ScanTicketResultDTO result, GateTicketRow? ticket)
    {
        var code = (request.Code ?? string.Empty).Trim();
        if (code.Length > _maxLoggedCodeLength)
        {
            code = code[.._maxLoggedCodeLength];
        }

        object? snapshot = string.IsNullOrEmpty(result.InvoiceCode)
            ? null
            : new
            {
                result.InvoiceCode,
                result.SeatLabel,
                result.MovieTitle,
                result.RoomName,
                ShowStartTime = result.ShowTime
            };

        return JsonSerializer.Serialize(new
        {
            Code = code,
            Outcome = result.Outcome.ToString(),
            request.AgeConfirmed,
            RequestedShowTimeId = request.ShowTimeId,
            ticket?.InvoiceId,
            ticket?.ShowTimeId,
            ticket?.SeatId,
            TicketTheaterId = ticket?.TheaterId,
            Snapshot = snapshot
        });
    }
}
