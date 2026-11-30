using Cinema.Business.Helpers;
using Cinema.Business.Contracts;
using Cinema.Business.Contracts.Payments;
using Cinema.Business.DTO.Auth;
using Cinema.Business.DTO.Booking;
using Cinema.Business.DTO.Invoices;
using Cinema.Business.DTO.Requests;
using Cinema.Business.Payments;
using Cinema.Data.Entities;
using Cinema.Foundation.Logging;
using Cinema.Service.WebApiHost.Helpers;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Cinema.Service.WebApiHost.Controllers;

[ApiController]
[Route("api/[controller]/[action]")]
[Authorize]
[ApiExplorerSettings(GroupName = "payment")]
public class PaymentController : ApiControllerBase
{
    private readonly IBookingManager _bookingManager;
    private readonly IInvoiceManager _invoiceManager;
    private readonly IPaymentGatewayResolver _gateways;

    public PaymentController(IBookingManager bookingManager, IInvoiceManager invoiceManager, IPaymentGatewayResolver gateways)
    {
        _bookingManager = bookingManager;
        _invoiceManager = invoiceManager;
        _gateways = gateways;
    }

    // ── Booking ───────────────────────────────────────────────────────────────

    [AllowAnonymous]
    [HttpPost]
    [ProducesResponseType(typeof(DefaultSearchResults<SeatDTO>), 200)]
    public async Task<IActionResult> GetSeats([FromBody] PagingSearchDTO search)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetSeats being awakened to process request...");
        try
        {
            var result = await _bookingManager.GetSeatsAsync(search);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetSeats));
        }
    }

    [AllowAnonymous]
    [HttpPost]
    [ProducesResponseType(typeof(List<ShowTimePriceDTO>), 200)]
    public async Task<IActionResult> GetShowTimePrices([FromQuery] Guid showTimeId, [FromQuery] Guid roomId)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetShowTimePrices being awakened to process request...");
        try
        {
            var result = await _bookingManager.GetShowTimePricesAsync(showTimeId, roomId);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetShowTimePrices));
        }
    }

    /// <summary>The price <c>CreateBooking</c> would commit for the same request, without creating anything (checkout summary).</summary>
    [HttpPost]
    [ProducesResponseType(typeof(BookingQuoteDTO), 200)]
    public async Task<IActionResult> QuoteBooking([FromBody] CreateBookingRequest request)
    {
        LogProvider.Current.Information($"{GetType().Name}.{nameof(QuoteBooking)} being awakened to process request...");
        try
        {
            var result = await _bookingManager.QuoteBookingAsync(User.GetUserId(), request);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(QuoteBooking));
        }
    }

    [HttpPost]
    [ProducesResponseType(typeof(BookingResultDTO), 200)]
    public async Task<IActionResult> CreateBooking([FromBody] CreateBookingRequest request)
    {
        LogProvider.Current.Information($"{GetType().Name}.CreateBooking being awakened to process request...");
        try
        {
            var result = await _bookingManager.CreateBookingAsync(User.GetUserId(), request);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(CreateBooking));
        }
    }

    [HttpPost]
    [ProducesResponseType(200)]
    [ProducesResponseType(400)]
    public async Task<IActionResult> ConfirmPayment([FromBody] ConfirmPaymentRequest request)
    {
        LogProvider.Current.Information($"{GetType().Name}.ConfirmPayment being awakened to process request...");
        try
        {
            var success = await _bookingManager.ConfirmPaymentAsync(User.GetUserId(), request.InvoiceId, request.PaymentReference);
            return success
                ? Ok(new { message = "Payment confirmed." })
                : BadRequest(new { error = "Failed to confirm payment." });
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(ConfirmPayment));
        }
    }

    [HttpPost]
    [ProducesResponseType(typeof(PaymentInitiationDTO), 200)]
    [ProducesResponseType(400)]
    public async Task<IActionResult> InitiatePayment([FromBody] InitiatePaymentRequest request)
    {
        LogProvider.Current.Information($"{GetType().Name}.InitiatePayment being awakened to process request...");
        try
        {
            var result = await _bookingManager.InitiatePaymentAsync(User.GetUserId(), request.InvoiceId, request.Provider, request.ReturnUrl, HttpContext.GetClientIp());
            if (result is null)
            {
                return BadRequest(new { error = "Cannot start payment for this invoice." });
            }
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(InitiatePayment));
        }
    }

    /// <summary>Server-to-server gateway callback (VNPay IPN). Signature is verified
    /// inside the resolved gateway; only a valid, paid callback flips the invoice to Paid. VNPay requires its
    /// specific {RspCode, Message} acknowledgement shape (see <see cref="VnPayGateway.BuildIpnResponse"/>) —
    /// other providers keep the generic Ok/BadRequest shape.</summary>
    [AllowAnonymous]
    [HttpPost]
    [HttpGet]
    [ProducesResponseType(200)]
    [ProducesResponseType(400)]
    public async Task<IActionResult> PaymentCallback([FromQuery] string provider)
    {
        LogProvider.Current.Information($"{GetType().Name}.PaymentCallback being awakened to process request...");
        var isVnPay = string.Equals(_gateways.Resolve(provider).Name, VnPayGateway.ProviderName, StringComparison.OrdinalIgnoreCase);
        try
        {
            var data = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var kv in Request.Query)
            {
                data[kv.Key] = kv.Value.ToString();
            }
            if (Request.HasFormContentType)
            {
                var form = await Request.ReadFormAsync();
                foreach (var kv in form)
                {
                    data[kv.Key] = kv.Value.ToString();
                }
            }
            else
            {
                using var reader = new StreamReader(Request.Body, leaveOpen: true);
                data["__rawBody"] = await reader.ReadToEndAsync();
            }

            var handling = await _bookingManager.HandlePaymentCallbackAsync(provider, data);
            if (isVnPay)
            {
                LogProvider.Current.Information($"{GetType().Name}.{nameof(PaymentCallback)}: VNPay outcome {handling.Outcome}.");
                return Ok(VnPayGateway.BuildIpnResponse(handling.Outcome));
            }
            if (handling.Outcome is PaymentCallbackOutcome.Confirmed or PaymentCallbackOutcome.AlreadyConfirmed)
            {
                return Ok(new { message = "Payment processed." });
            }
            return BadRequest(new { error = "Callback rejected." });
        }
        catch (Exception e)
        {
            if (isVnPay)
            {
                LogProvider.Current.Fatal(e, $"{GetType().Name}.{nameof(PaymentCallback)}->Exception: {e.Message}");
                return Ok(VnPayGateway.BuildIpnResponse(PaymentCallbackOutcome.Error));
            }
            return HandleException(e, nameof(PaymentCallback));
        }
    }

    [HttpPost]
    [ProducesResponseType(typeof(DiscountCodeValidationDTO), 200)]
    public async Task<IActionResult> ValidateDiscountCode([FromBody] ValidateDiscountCodeRequest request)
    {
        LogProvider.Current.Information($"{GetType().Name}.ValidateDiscountCode being awakened to process request...");
        try
        {
            var result = await _bookingManager.ValidateDiscountCodeAsync(User.GetUserId(), request.Code, request.RoomId, request.ShowTimeId, request.Total, request.Seats);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(ValidateDiscountCode));
        }
    }

    [Authorize(Roles = RoleNames.Admin)]
    [HttpPost]
    [ProducesResponseType(typeof(TicketValidationDTO), 200)]
    public async Task<IActionResult> ValidateTicket([FromBody] ValidateTicketRequest request)
    {
        LogProvider.Current.Information($"{GetType().Name}.ValidateTicket being awakened to process request...");
        try
        {
            var result = await _bookingManager.ValidateTicketAsync(request.QrCode, User.GetUserId());
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(ValidateTicket));
        }
    }

    // ── Invoices ──────────────────────────────────────────────────────────────

    [HttpPost]
    [ProducesResponseType(typeof(DefaultSearchResults<InvoiceDTO>), 200)]
    public async Task<IActionResult> GetMyInvoices([FromBody] PagingSearchDTO search)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetMyInvoices being awakened to process request...");
        try
        {
            var result = await _invoiceManager.GetMyInvoicesAsync(User.GetUserId(), search);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetMyInvoices));
        }
    }

    [HttpGet]
    [ProducesResponseType(typeof(InvoiceDTO), 200)]
    public async Task<IActionResult> GetInvoice([FromQuery] Guid id)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetInvoice being awakened to process request...");
        try
        {
            var result = await _invoiceManager.GetByIdAsync(id, User.GetUserId(), User.IsInRole(RoleNames.Admin));
            return Ok(result);
        }
        catch (UnauthorizedAccessException)
        {
            return Forbid();
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetInvoice));
        }
    }

    [Authorize(Roles = RoleNames.Admin)]
    [HttpPost]
    [ProducesResponseType(typeof(DefaultSearchResults<InvoiceDTO>), 200)]
    public async Task<IActionResult> GetInvoices([FromBody] PagingSearchDTO search)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetInvoices being awakened to process request...");
        try
        {
            var result = await _invoiceManager.GetInvoicesAsync(search);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetInvoices));
        }
    }

    [Authorize(Roles = RoleNames.Admin)]
    [HttpGet]
    [ProducesResponseType(typeof(object), 200)]
    public async Task<IActionResult> GetRevenue([FromQuery] DateTime from, [FromQuery] DateTime to)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetRevenue being awakened to process request...");
        try
        {
            var revenue = await _invoiceManager.GetTotalRevenueAsync(from, to);
            return Ok(new { revenue });
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetRevenue));
        }
    }

    [Authorize(Roles = RoleNames.Admin)]
    [HttpGet]
    [ProducesResponseType(typeof(List<RevenueByDayDTO>), 200)]
    public async Task<IActionResult> GetRevenueByDay([FromQuery] int days = 7)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetRevenueByDay being awakened to process request...");
        try
        {
            var span = days > 0 ? days : 7;
            var to   = BusinessCalendar.LocalNow();
            var from = to.Date.AddDays(-(span - 1));
            var result = await _invoiceManager.GetRevenueByDayAsync(from, to);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetRevenueByDay));
        }
    }

    [Authorize(Roles = RoleNames.Admin)]
    [HttpGet]
    [ProducesResponseType(typeof(List<RevenueBreakdownDTO>), 200)]
    public async Task<IActionResult> GetRevenueByMovie([FromQuery] DateTime from, [FromQuery] DateTime to)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetRevenueByMovie being awakened to process request...");
        try
        {
            var result = await _invoiceManager.GetRevenueByMovieAsync(from, to);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetRevenueByMovie));
        }
    }

    [Authorize(Roles = RoleNames.Admin)]
    [HttpGet]
    [ProducesResponseType(typeof(List<RevenueBreakdownDTO>), 200)]
    public async Task<IActionResult> GetRevenueByTheater([FromQuery] DateTime from, [FromQuery] DateTime to)
    {
        LogProvider.Current.Information($"{GetType().Name}.GetRevenueByTheater being awakened to process request...");
        try
        {
            var result = await _invoiceManager.GetRevenueByTheaterAsync(from, to);
            return Ok(result);
        }
        catch (Exception e)
        {
            return HandleException(e, nameof(GetRevenueByTheater));
        }
    }
}
