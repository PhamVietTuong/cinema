using System.Net;

namespace Cinema.Business.Notifications;

/// <summary>HTML bodies for the account emails that carry a one-time link (verify email, reset password).
/// Table layout with inline styles only, because mail clients ignore &lt;style&gt; blocks and flexbox. Every
/// interpolated value is HTML-encoded here.</summary>
public static class AccountEmailTemplates
{
    public const string DefaultPublicUrl = "http://localhost:4202";

    /// <summary>Absolute link into the CinemaUser app. <paramref name="publicUrl"/> is the "App:PublicUrl" config value.</summary>
    public static string BuildLink(string? publicUrl, string path, string email, string rawToken)
    {
        var baseUrl = string.IsNullOrWhiteSpace(publicUrl) ? DefaultPublicUrl : publicUrl.Trim().TrimEnd('/');
        return $"{baseUrl}{path}?email={Uri.EscapeDataString(email)}&token={Uri.EscapeDataString(rawToken)}";
    }

    public static string VerifyEmail(string email, string link, int validHours)
    {
        return Action(
            icon: "&#9993;",
            title: "Xác nhận địa chỉ email",
            intro: "Cảm ơn bạn đã đăng ký. Hãy xác nhận email để bảo vệ tài khoản và bắt đầu đặt vé xem phim.",
            email: email,
            buttonText: "Xác nhận email",
            link: link,
            validity: $"{validHours} giờ",
            ignoreNote: "Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.");
    }

    public static string ResetPassword(string email, string link, int validHours)
    {
        return Action(
            icon: "&#128273;",
            title: "Đặt lại mật khẩu",
            intro: "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Bấm nút bên dưới để chọn mật khẩu mới.",
            email: email,
            buttonText: "Đặt lại mật khẩu",
            link: link,
            validity: validHours == 1 ? "1 giờ" : $"{validHours} giờ",
            ignoreNote: "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu hiện tại vẫn được giữ nguyên.");
    }

    private static string Action(string icon, string title, string intro, string email, string buttonText, string link, string validity, string ignoreNote)
    {
        var safeLink = WebUtility.HtmlEncode(link);
        return $"""
<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#f6f2ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4dccf;">
<tr><td style="background:#1c1613;padding:22px 32px;font:bold 14px Arial,Helvetica,sans-serif;letter-spacing:3px;color:#e5a63a;">MIDNIGHT PREMIUM</td></tr>
<tr><td style="padding:34px 32px 6px;text-align:center;"><div style="display:inline-block;width:64px;height:64px;line-height:64px;border-radius:50%;background:#fbf1dc;font-size:30px;">{icon}</div></td></tr>
<tr><td style="padding:10px 32px;text-align:center;font:bold 24px Arial,Helvetica,sans-serif;color:#1c1613;">{WebUtility.HtmlEncode(title)}</td></tr>
<tr><td style="padding:0 40px 8px;text-align:center;font:15px/1.6 Arial,Helvetica,sans-serif;color:#5b5047;">{WebUtility.HtmlEncode(intro)}</td></tr>
<tr><td style="padding:0 40px 24px;text-align:center;font:14px/1.6 Arial,Helvetica,sans-serif;color:#1c1613;"><b>{WebUtility.HtmlEncode(email)}</b></td></tr>
<tr><td align="center" style="padding:0 32px 26px;"><a href="{safeLink}" style="display:inline-block;background:#e5a63a;color:#1c1613;font:bold 16px Arial,Helvetica,sans-serif;text-decoration:none;padding:15px 40px;border-radius:8px;">{WebUtility.HtmlEncode(buttonText)}</a></td></tr>
<tr><td style="padding:0 40px 28px;text-align:center;font:13px/1.6 Arial,Helvetica,sans-serif;color:#8a7e73;">Liên kết hết hạn sau <b>{WebUtility.HtmlEncode(validity)}</b>.<br>Nút không hoạt động? Sao chép liên kết này vào trình duyệt:<br><a href="{safeLink}" style="color:#b97d12;word-break:break-all;">{safeLink}</a></td></tr>
<tr><td style="background:#f6f2ec;padding:18px 32px;text-align:center;font:12px/1.6 Arial,Helvetica,sans-serif;color:#8a7e73;">{WebUtility.HtmlEncode(ignoreNote)}<br>&copy; Midnight Premium</td></tr>
</table>
</body></html>
""";
    }
}
