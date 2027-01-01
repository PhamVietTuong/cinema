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
}
