using Cinema.Business.DTO.Catalog;
using Cinema.Business.DTO.Invoices;
using Cinema.Business.Extensions;
using Cinema.Data.Entities;

namespace Cinema.Business.Helpers;

/// <summary>Maps invoices to the customer and the admin DTOs.</summary>
internal static class InvoiceMappings
{
    public static InvoiceDTO ToInvoiceDTO(Invoice invoice)
    {
        var dto = invoice.ToDTO<Invoice, InvoiceDTO>();
        dto.UserName  = invoice.User?.Name  ?? string.Empty;
        dto.UserEmail = invoice.User?.Email ?? string.Empty;
        dto.Tickets   = invoice.InvoiceTickets?.Select(ToInvoiceTicketDTO).ToList() ?? [];
        dto.Foods     = invoice.InvoiceFoodAndDrinks?.Select(ToInvoiceFoodDTO).ToList() ?? [];
        return dto;
    }

    private static InvoiceTicketDTO ToInvoiceTicketDTO(InvoiceTicket ticket)
    {
        var dto = ticket.ToDTO<InvoiceTicket, InvoiceTicketDTO>();
        dto.MovieTitle  = ticket.ShowTimeRoom?.ShowTime?.Movie?.Title ?? string.Empty;
        dto.TheaterName = ticket.ShowTimeRoom?.Room?.Theater?.Name    ?? string.Empty;
        dto.RoomName    = ticket.ShowTimeRoom?.Room?.Name             ?? string.Empty;
        dto.ShowTime    = ticket.ShowTimeRoom?.ShowTime?.StartTime    ?? default;
        dto.SeatLabel   = SeatNumbering.TicketLabel(ticket);
        dto.SeatType    = ticket.Seat?.SeatGroupId != null ? "Double" : "Single";
        return dto;
    }

    private static InvoiceFoodDTO ToInvoiceFoodDTO(InvoiceFoodAndDrink food)
    {
        var dto = food.ToDTO<InvoiceFoodAndDrink, InvoiceFoodDTO>();
        dto.FoodName = food.FoodAndDrink?.Name ?? string.Empty;
        return dto;
    }

    public static InvoiceAdminDTO ToInvoiceAdminDTO(Invoice i, IReadOnlyDictionary<Guid, string> theaterNames)
    {
        return new InvoiceAdminDTO
        {
            Id = i.Id,
            Code = i.Code,
            UserId = i.UserId,
            UserName = i.User?.Name ?? string.Empty,
            UserEmail = i.User?.Email ?? string.Empty,
            TotalAmount = i.TotalAmount,
            DiscountAmount = i.DiscountAmount,
            FinalAmount = i.FinalAmount,
            TheaterId = i.TheaterId,
            TheaterName = i.TheaterId.HasValue && theaterNames.TryGetValue(i.TheaterId.Value, out var tn) ? tn : null,
            Status = i.Status,
            PaymentMethod = i.PaymentMethod,
            PaidAt = i.PaidAt,
            CreationTime = i.CreationTime,
        };
    }
}
