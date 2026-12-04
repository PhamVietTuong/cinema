using Cinema.Data.Enums;

namespace Cinema.Business.DTO.Catalog;

public class InvoiceAdminDTO
{
    public Guid Id { get; set; }
    public string Code { get; set; } = string.Empty;
    /// <summary>Null for a walk-in counter sale.</summary>
    public Guid? UserId { get; set; }
    public string UserName { get; set; } = string.Empty;
    public string UserEmail { get; set; } = string.Empty;
    public double TotalAmount { get; set; }
    public double DiscountAmount { get; set; }
    public double FinalAmount { get; set; }
    /// <summary>Theater the sale belongs to; null only on rows predating the column.</summary>
    public Guid? TheaterId { get; set; }
    public string? TheaterName { get; set; }
    public InvoiceStatus Status { get; set; }
    public string? PaymentMethod { get; set; }
    public DateTime? PaidAt { get; set; }
    public DateTime CreationTime { get; set; }
}
