using System.Globalization;
using System.Net;
using System.Net.Mime;
using Cinema.Business.Contracts;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;

namespace Cinema.Business.Helpers;

/// <summary>Builds the placeholder values and inline QR images of the booking confirmation e-mail/SMS. Sending stays in BookingManager.</summary>
internal static class BookingConfirmationContent
{
    // Base URL of CinemaUser for the email's call-to-action buttons; override per environment with CINEMA_PUBLIC_URL.
    private static readonly string PublicSiteUrl =
        (Environment.GetEnvironmentVariable("CINEMA_PUBLIC_URL") ?? "http://localhost:4202").TrimEnd('/');

    private const string QrImagesKey = "QrImages";
    private const string ConcessionsSectionKey = "ConcessionsSection";

    /// <summary>Values that are server-built HTML: the template renderer inserts them without encoding.</summary>
    public static readonly HashSet<string> RawHtmlKeys = new() { QrImagesKey, ConcessionsSectionKey };

    public static Dictionary<string, string> BuildValues(Invoice invoice, User user, BookingConfirmationRow? row)
    {
        var tickets = row?.Tickets ?? new List<BookingConfirmationTicketRow>();
        var foods = row?.Foods ?? new List<BookingConfirmationFoodRow>();

        string projectionForm;
        string showDate;
        string showStartTime;
        string showTime;
        if (row?.ShowStartTime is DateTime start)
        {
            if (row.ProjectionForm == ProjectionForm.ThreeD)
            {
                projectionForm = "3D";
            }
            else
            {
                projectionForm = "2D";
            }
            showDate = start.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);
            showStartTime = start.ToString("HH:mm", CultureInfo.InvariantCulture);
            showTime = start.ToString("HH:mm · dd/MM/yyyy", CultureInfo.InvariantCulture);
        }
        else
        {
            projectionForm = "-";
            showDate = "-";
            showStartTime = "-";
            showTime = "-";
        }

        return new Dictionary<string, string>
        {
            ["CustomerName"] = user.Name,
            ["BookingCode"] = invoice.Code,
            ["MovieTitle"] = row?.MovieTitle ?? "-",
            ["TheaterName"] = row?.TheaterName ?? "-",
            ["RoomName"] = row?.RoomName ?? "-",
            ["RoomTypeName"] = row?.RoomTypeName ?? "-",
            ["ProjectionForm"] = projectionForm,
            ["ShowDate"] = showDate,
            ["ShowStartTime"] = showStartTime,
            ["ShowTime"] = showTime,
            ["TicketTypes"] = JoinOrDash(tickets.Select(t => t.PatronCategoryName ?? string.Empty).Distinct()),
            ["SeatLabels"] = JoinOrDash(tickets.Select(t => t.SeatLabel)),
            ["TicketCount"] = tickets.Count.ToString(CultureInfo.InvariantCulture),
            ["Concessions"] = JoinOrDash(foods.Select(f => $"{f.Quantity} × {f.Name}")),
            [ConcessionsSectionKey] = BuildConcessionsSectionHtml(foods),
            ["TicketsUrl"] = PublicSiteUrl + "/profile",
            ["HomeUrl"] = PublicSiteUrl,
            ["SubTotal"] = Money(invoice.TotalAmount),
            ["DiscountAmount"] = Money(invoice.DiscountAmount),
            ["TotalAmount"] = Money(invoice.FinalAmount),
            ["QrCodes"] = JoinOrDash(tickets.Select(t => t.QrCode ?? string.Empty)),
            [QrImagesKey] = BuildQrImagesHtml(GetQrTickets(tickets)),
        };
    }

    public static List<BookingConfirmationTicketRow> GetQrTickets(IReadOnlyList<BookingConfirmationTicketRow> tickets)
    {
        return tickets.Where(t => !string.IsNullOrWhiteSpace(t.QrCode)).ToList();
    }

    public static List<EmailInlineImage> BuildQrImages(IReadOnlyList<BookingConfirmationTicketRow> qrTickets)
    {
        var images = new List<EmailInlineImage>();
        for (var i = 0; i < qrTickets.Count; i++)
        {
            var ticket = qrTickets[i];
            images.Add(new EmailInlineImage(QrContentId(i), QrCodeImage.ToPng(ticket.QrCode!), MediaTypeNames.Image.Png, $"qr-{ticket.SeatLabel}.png"));
        }
        return images;
    }

    private static string BuildQrImagesHtml(IReadOnlyList<BookingConfirmationTicketRow> qrTickets)
    {
        if (qrTickets.Count == 0)
        {
            return "-";
        }

        var blocks = qrTickets.Select((t, i) =>
            $"<div style=\"display:inline-block;margin:4px 6px;text-align:center;\">" +
            $"<div style=\"background:#ffffff;border-radius:12px;padding:12px;\">" +
            $"<img src=\"cid:{QrContentId(i)}\" width=\"152\" height=\"152\" alt=\"QR {WebUtility.HtmlEncode(t.SeatLabel)}\" style=\"display:block;border:0;\" />" +
            "</div>" +
            (qrTickets.Count > 1
                ? $"<div style=\"font-size:12px;color:#8a8176;margin-top:4px;\">{WebUtility.HtmlEncode(t.SeatLabel)}</div>"
                : string.Empty) +
            "</div>");
        return string.Join(string.Empty, blocks);
    }

    // The whole "Bắp nước" block of the email; empty when the booking has no food so the label isn't shown with a dash.
    private static string BuildConcessionsSectionHtml(IReadOnlyList<BookingConfirmationFoodRow> foods)
    {
        if (foods.Count == 0)
        {
            return string.Empty;
        }

        var items = WebUtility.HtmlEncode(string.Join(", ", foods.Select(f => $"{f.Quantity} × {f.Name}")));
        return "<div style=\"font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;\">Bắp nước</div>"
            + $"<div style=\"font-size:14px;margin:0 0 16px;\">{items}</div>";
    }

    private static string Money(double amount)
    {
        return amount.ToString("N0", CultureInfo.InvariantCulture) + "đ";
    }

    private static string JoinOrDash(IEnumerable<string> values)
    {
        var list = values.Where(v => !string.IsNullOrWhiteSpace(v)).ToList();
        if (list.Count > 0)
        {
            return string.Join(", ", list);
        }
        return "-";
    }

    private static string QrContentId(int index)
    {
        return $"qr-{index}@cinema";
    }
}
