using Cinema.Business.Contracts;
using Cinema.Business.Helpers;
using Cinema.Data.Contracts;
using Cinema.Data.Entities;
using Cinema.Data.Enums;
using Cinema.Foundation.Logging;

namespace Cinema.Business.Notifications;

/// <summary>Renders the booking confirmation from its templates and sends it by e-mail and SMS.</summary>
internal sealed class BookingConfirmationSender
{
    private readonly IApplicationUnitOfWork _uow;
    private readonly INotificationService _notifications;
    private readonly ISmsNotificationService _sms;
    private readonly INotificationDispatcher? _dispatcher;

    public BookingConfirmationSender(IApplicationUnitOfWork uow, INotificationService notifications, ISmsNotificationService sms, INotificationDispatcher? dispatcher)
    {
        _uow = uow;
        _notifications = notifications;
        _sms = sms;
        _dispatcher = dispatcher;
    }

    public async Task SendAsync(Invoice invoice, User user)
    {
        var hasEmail = !string.IsNullOrWhiteSpace(user.Email);
        var hasPhone = !string.IsNullOrWhiteSpace(user.Phone);
        if (!hasEmail && !hasPhone)
        {
            return;
        }

        // Fallback text, used when no active template is found/configured for a channel, or if
        // template lookup/render fails — a notification failure here must never break the payment.
        var fallbackSubject = $"Booking confirmed — {invoice.Code}";
        var fallbackBody = $"Your payment was received. Booking code: {invoice.Code}. " +
            $"Total paid: {invoice.FinalAmount:0} VND. Show your e-ticket QR at the entrance.";
        var fallbackSms = $"Cinema: booking {invoice.Code} confirmed. Total {invoice.FinalAmount:0} VND. Show your e-ticket QR at the entrance.";

        var emailSubject = fallbackSubject;
        var emailBody = fallbackBody;
        var smsBody = fallbackSms;
        var inlineImages = new List<EmailInlineImage>();

        try
        {
            var templates = (await _uow.TemplateStore.GetActiveByCodesAsync(
                new[] { TemplateCodes.BookingConfirmationEmail, TemplateCodes.BookingConfirmationSms }))
                .ToDictionary(t => t.Code);

            if (templates.Count > 0)
            {
                var row = await _uow.InvoiceStore.GetBookingConfirmationAsync(invoice.Id);
                var values = BookingConfirmationContent.BuildValues(invoice, user, row);

                if (templates.TryGetValue(TemplateCodes.BookingConfirmationEmail, out var emailTemplate)
                    && emailTemplate.Channel == TemplateChannel.Email)
                {
                    var renderedSubject = TemplateRenderer.Render(emailTemplate.Subject, values, encodeHtml: false);
                    if (string.IsNullOrWhiteSpace(renderedSubject))
                    {
                        emailSubject = fallbackSubject;
                    }
                    else
                    {
                        emailSubject = renderedSubject;
                    }
                    emailBody = TemplateRenderer.Render(emailTemplate.Body, values, rawKeys: BookingConfirmationContent.RawHtmlKeys);

                    var qrTickets = BookingConfirmationContent.GetQrTickets(row?.Tickets ?? new List<BookingConfirmationTicketRow>());
                    inlineImages = BookingConfirmationContent.BuildQrImages(qrTickets)
                        .Where(image => emailBody.Contains($"cid:{image.ContentId}", StringComparison.Ordinal))
                        .Concat(EmailIcons.ReferencedBy(emailBody))
                        .ToList();
                }

                if (templates.TryGetValue(TemplateCodes.BookingConfirmationSms, out var smsTemplate)
                    && smsTemplate.Channel == TemplateChannel.Sms)
                {
                    smsBody = TemplateRenderer.Render(smsTemplate.Body, values, encodeHtml: false);
                }
            }
        }
        catch (Exception e)
        {
            LogProvider.Current.Warning(e, $"{nameof(BookingConfirmationSender)}.{nameof(SendAsync)} template lookup/render failed for {invoice.Code}: {e.Message}");
            inlineImages = new List<EmailInlineImage>();
        }

        // Delivery is slow network I/O and must never fail or delay the payment/IPN path: it is queued to a
        // background worker (inline with a try/catch when no dispatcher is wired, e.g. unit tests).
        var email = hasEmail ? user.Email : null;
        var phone = hasPhone ? user.Phone : null;
        var notifications = _notifications;
        var sms = _sms;
        async Task DeliverAsync()
        {
            if (email is not null)
            {
                await notifications.SendAsync(email, emailSubject, emailBody, inlineImages);
            }

            // Also send an SMS confirmation when the user has a phone (dev-log unless Twilio is configured).
            if (phone is not null)
            {
                await sms.SendSmsAsync(phone, smsBody);
            }
        }

        if (_dispatcher is not null)
        {
            _dispatcher.Enqueue(DeliverAsync);
            return;
        }

        try
        {
            await DeliverAsync();
        }
        catch (Exception e)
        {
            LogProvider.Current.Warning(e, $"{nameof(BookingConfirmationSender)}.{nameof(SendAsync)} delivery failed for {invoice.Code}: {e.Message}");
        }
    }
}
