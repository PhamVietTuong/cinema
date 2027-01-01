# User Stories (Câu chuyện người dùng)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/01-business/user-stories.md)

> Mục đích: Các năng lực trong `docs/en/01-business/requirements.md` được diễn đạt lại dưới dạng user story với tiêu chí chấp nhận có thể kiểm thử, nhóm theo vai trò.
> Nguồn: `docs/en/03-technical/api-spec.md`, `docs/en/01-business/roles-permissions.md`, `docs/en/01-business/requirements.md`, `docs/en/01-business/business-rules.md`, cùng code và test được trích dẫn ở từng tiêu chí
> Rà soát lần cuối: 2026-12-21

Định dạng: `As a <role>, I want to <capability>, so that <value>.` (Là một <vai trò>, tôi muốn <năng lực>, để <giá trị>.) Mỗi story ứng với một năng lực đã tồn tại trong hệ thống hiện tại (đã đối chiếu với code) — đây là mô tả hành vi hiện tại, không phải backlog các tính năng chưa xây.

## Cách đọc các tiêu chí chấp nhận

- Các story được đánh số `US-01` đến `US-29` (`US-24` cố ý bỏ trống để các id khác giữ ổn định); mỗi tiêu chí là `AC-<story>.<n>` (ví dụ `AC-07.3`), để một test, một lỗi hay một nhận xét review có thể gọi đúng tên một tiêu chí.
- Mỗi tiêu chí theo dạng Given / When / Then (Cho / Khi / Thì) và kết thúc bằng **Nguồn**: một test (`Class.Method`, nằm trong `cinemabe/Cinema/2-Business/Cinema.Business.Tests` trừ khi đường dẫn ghi khác) hoặc một `file:line` trong code. Mỗi tiêu chí được gắn thẻ **success**, **error**, **boundary** hoặc **gap**.
- **gap** đánh dấu tiêu chí mà code hoặc test không đáp ứng điều story ngụ ý: một cờ được lưu nhưng không bao giờ được đọc, hoặc một endpoint không có test. Đó là một nhận định về code tại thời điểm rà soát này (2026-11-14), không phải yêu cầu phải xây.
- Khi một tiêu chí ghi "no test covers" một trường hợp, hành vi được suy ra từ code, nên không được bảo vệ chống hồi quy.
- Các ngưỡng được nêu ở đây (5 phút, 15 phút, 5 lần thất bại, v.v.) cũng được liệt kê cùng file:line trong `requirements.md` mục 5.

## Customer (Khách hàng)

### US-01 Đăng ký hoặc đăng nhập

- As a Customer, I want to register with email/phone/password or sign in with Google/Facebook, so that I can book tickets without re-entering my details each time. (Là Khách hàng, tôi muốn đăng ký bằng email/số điện thoại/mật khẩu hoặc đăng nhập bằng Google/Facebook, để đặt vé mà không phải nhập lại thông tin mỗi lần.)

- **AC-01.1** (success) Cho một email và số điện thoại chưa dùng trước đó và một mật khẩu dài 8 đến 100 ký tự khớp với phần xác nhận, khi tôi đăng ký, thì một tài khoản được tạo nhưng tôi không nhận token (phản hồi chỉ mang user, không có phiên). Email chưa được xác nhận và một email xác minh được gửi; đăng nhập bằng mật khẩu bị từ chối cho đến khi tôi xác nhận. Nguồn: `AuthServiceTests.Register_NewEmail_CreatesUserAndIssuesNoSession` (`AuthServiceTests.cs:218`, khẳng định token rỗng); `RegisterRequest.cs:21`; `AuthManager.RegisterAsync` (`AuthManager.cs:161-204`); việc từ chối email chưa xác nhận nằm trong `AuthManager.LoginAsync` (`AuthManager.cs:100`).
- **AC-01.2** (error) Cho một email đã tồn tại, khi tôi đăng ký, thì thất bại với "Email already in use." Nguồn: `AuthServiceTests.Register_DuplicateEmail_ThrowsInvalidOperation`; `AuthManager.cs:165`.
- **AC-01.3** (error) Cho một số điện thoại đã tồn tại, khi tôi đăng ký, thì thất bại với "Phone already in use." Nguồn: `AuthManager.cs:162`.
- **AC-01.3a** (error) Cho một số điện thoại mà tài khoản khác đang dùng, khi tôi đổi số điện thoại trong hồ sơ, thì thất bại với "Phone already in use." (400, không phải lỗi server); giữ nguyên số của chính mình thì được chấp nhận. Nguồn: `AuthProfileTests.UpdateProfile_PhoneUsedByAnotherAccount_IsRejectedBeforeTheDatabase`.
- **AC-01.4** (boundary) Cho một mật khẩu ngắn hơn 8 ký tự, hoặc phần xác nhận khác mật khẩu, khi tôi đăng ký, thì validation từ chối request. Nguồn: `RegisterRequest.cs:21`, `RegisterRequest.cs:24-25`.
- **AC-01.5** (error) Cho một tài khoản không tồn tại hoặc sai mật khẩu trên một tài khoản chưa bị khóa, khi tôi đăng nhập, thì câu trả lời đều là 401 "Invalid credentials." như nhau và việc sai mật khẩu làm tăng bộ đếm thất bại. Một tài khoản bị khóa thì phân biệt được: `LoginAsync` kiểm tra khóa trước mật khẩu, nên một tài khoản đang bị khóa sẽ trả lời "Account locked due to too many failed attempts. Try again in N minute(s)." kể cả khi mật khẩu đúng. Nguồn: `AuthServiceTests.Login_InvalidPassword_ThrowsUnauthorized`, `Login_UserNotFound_ThrowsUnauthorized`; `AuthManager.cs:79`, `AuthManager.cs:83-87`, `AuthManager.cs:93`.
- **AC-01.6** (boundary) Cho 5 lần sai mật khẩu liên tiếp, khi tôi thử lần thứ 6 kể cả với mật khẩu đúng, thì tài khoản bị khóa 15 phút với "Account locked due to too many failed attempts. Try again in N minute(s)." Nguồn: `AuthServiceTests.Login_FiveWrongPasswords_LocksTheAccount_ThenTheCorrectPasswordIsRefused`; `AuthManager.cs:70-71`, `AuthManager.cs:146`.
- **AC-01.7** (error) Cho một tài khoản Inactive hoặc Banned, khi tôi đăng nhập bằng mật khẩu, Google hoặc Facebook, thì thất bại với "This account is disabled." Nguồn: `AuthServiceTests.Login_DisabledAccount_ThrowsUnauthorized_NoToken`, `GoogleLogin_BannedAccount_ThrowsUnauthorized`; `UserAccountRules.EnsureAccountActive` (`UserAccountRules.cs:13-19`).
- **AC-01.8** (success) Cho một token Google hợp lệ với email đã xác minh và chưa có user nào, khi tôi đăng nhập bằng Google, thì một tài khoản Customer đã xác nhận được tạo và tôi nhận được token. Nguồn: `AuthServiceTests.GoogleLogin_NewUser_CreatesConfirmedUserAndReturnsToken`.
- **AC-01.9** (error) Cho một token Google không hợp lệ, hoặc có email chưa được xác minh, khi tôi đăng nhập bằng Google, thì thất bại với 401. Nguồn: `AuthServiceTests.GoogleLogin_InvalidToken_ThrowsUnauthorized`; `AuthManager.cs:340`, `AuthManager.cs:345`.
- **AC-01.10** (success) Cho một email đã đăng ký, khi tôi yêu cầu đặt lại mật khẩu rồi gửi một token hợp lệ cùng mật khẩu mới, thì mật khẩu được đổi. Một email không tồn tại trả về im lặng, nên không tiết lộ email nào có trong hệ thống. Nguồn: `AuthManager.RequestPasswordResetAsync` (`AuthManager.cs:505-516`, return im lặng ở `:540`), `AuthManager.ResetPasswordAsync` (`AuthManager.cs:527-543`).
- **AC-01.11** (error) Cho hơn 10 request mỗi phút từ một client tới các endpoint đăng nhập, hoặc hơn 3 request mỗi 15 phút tới các endpoint gửi email, khi tôi gửi thêm một request, thì được trả lời 429 "Too many requests. Please wait and try again." Nguồn: `RateLimitPolicies.cs:64-65` (10 mỗi phút), `RateLimitPolicies.cs:73-74` (3 mỗi 15 phút); `RateLimitPolicies.cs:57` (thông báo 429).

### US-02 Xác thực hai yếu tố

- As a Customer, I want to enable 2FA on my account (today only through the `SetTwoFactor` API; no app screen offers the toggle yet), so that my login is protected even if my password leaks (note: this protection does not apply when I sign in via Google/Facebook). (Là Khách hàng, tôi muốn bật 2FA cho tài khoản của mình (hiện chỉ qua API `SetTwoFactor`; chưa có màn hình nào trong app cung cấp công tắc), để việc đăng nhập được bảo vệ kể cả khi mật khẩu bị lộ (lưu ý: sự bảo vệ này không áp dụng khi tôi đăng nhập qua Google/Facebook).)

- **AC-02.1** (success) Cho 2FA đã bật và tôi nhập đúng mật khẩu, khi tôi đăng nhập, thì chưa có token nào được cấp; một mã 6 chữ số có hiệu lực 5 phút được gửi qua email (và gửi SMS nếu tôi có số điện thoại) và phản hồi cho biết cần yếu tố thứ hai. Nguồn: `AuthServiceTests.Login_TwoFactorEnabled_ReturnsRequiresTwoFactorWithoutToken`; `AuthManager.cs:131-134` (`IssueTwoFactorCodeAsync`, `:274-278`).
- **AC-02.2** (success) Cho tôi gửi đúng mã còn hạn, khi tôi xác minh, thì tôi nhận được token và mã bị tiêu thụ (dùng một lần). Nguồn: `AuthServiceTests.VerifyTwoFactor_CorrectCode_ResetsFailureCounter`; `AuthManager.cs:307-315`.
- **AC-02.3** (error) Cho một mã sai, đã dùng, hết hạn hoặc chưa từng được cấp, khi tôi xác minh, thì mọi trường hợp đều cho cùng một 401 "Invalid or expired code." Nguồn: `AuthServiceTests.VerifyTwoFactor_WrongCode_ThrowsUnauthorized`; `AuthManager.cs:271`, `AuthManager.cs:303`.
- **AC-02.4** (boundary) Cho việc sai mật khẩu và sai mã 2FA dùng chung một bộ đếm thất bại (5 lần thất bại cộng gộp), khi lần thất bại thứ 5 là một mã sai, thì tài khoản bị khóa 15 phút và mã đang chờ bị hủy; lần thử thứ 6 nhận thông báo "Account locked ..." và kể cả mã đúng cũng bị từ chối trong thời gian khóa. Nguồn: `AuthServiceTests.VerifyTwoFactor_FiveWrongCodes_LocksAccountAndBurnsTheCode`; `AuthManager.cs:274-280`, `AuthManager.cs:291-300`.
- **AC-02.5** (boundary) Cho tôi đăng nhập bằng Google hoặc Facebook, khi tài khoản có bật 2FA, thì không có yếu tố thứ hai nào được hỏi. Nguồn: `AuthManager.LoginWithGoogleAsync` (`AuthManager.cs:335-386`) và `LoginWithFacebookAsync` (`:418-461`) dựng phản hồi mà không kiểm tra `TwoFactorEnabled` (xem `business-rules.md` mục 6, "Social login bypasses 2FA").

### US-03 Duyệt phim

- As a Customer, I want to browse now-showing and coming-soon movies with ratings (including OMDb critic scores), so that I can decide what to watch. (Là Khách hàng, tôi muốn duyệt phim đang chiếu và sắp chiếu cùng điểm đánh giá (gồm điểm phê bình từ OMDb), để quyết định xem phim gì.)

- **AC-03.1** (success) Cho các phim đang hoạt động, khi tôi liệt kê phim đang chiếu hoặc sắp chiếu, thì tôi nhận một danh sách phân trang được ánh xạ từ catalog. Nguồn: `MovieServiceTests.GetMoviesAsync_ReturnsMappedResults`, `GetNowShowingAsync_PagesInTheStoreAndMapsTheResult` (`MovieServiceTests.cs:718`), `GetNowShowingAsync_PageSizeZero_ReturnsEverythingAsOnePage` (`:733`).
- **AC-03.2** (success) Cho một phim có IMDb id, khi tôi mở chi tiết, thì các điểm đánh giá bên ngoài được tra cứu và hiển thị. Nguồn: `MovieServiceTests.GetDetailAsync_ExternalRatingsFound_SetsExternalRatings`, `GetDetailAsync_PassesMovieImdbIdToProvider`.
- **AC-03.3** (error) Cho OMDb không có kết quả khớp hoặc không trả lời trong 3 giây, khi tôi mở chi tiết, thì trang vẫn hiển thị, chỉ thiếu điểm đánh giá bên ngoài. Nguồn: `MovieServiceTests.GetDetailAsync_ExternalRatingsNotFound_LeavesExternalRatingsNull`; `DependencyInjection.cs:27`.
- **AC-03.4** (boundary) Cho một request liệt kê, khi nó được dựng, thì provider điểm đánh giá bên ngoài không bao giờ được gọi, nên danh sách không bao giờ chờ OMDb; và kích thước trang trên 100 bị giới hạn về 100. Nguồn: `MovieServiceTests.GetMoviesAsync_NeverCallsExternalRatingsProvider`, `SearchShowTimesAsync_PageSizeCappedAt100`; `MovieManager.cs:187`.
- **AC-03.5** (error) Cho một id hoặc slug phim không tồn tại, khi tôi mở chi tiết, thì thất bại dưới dạng not found. Nguồn: `MovieServiceTests.GetDetailAsync_NotFound_Throws`, `GetDetailBySlugAsync_UnknownSlug_Throws`.

### US-04 Tìm rạp và suất chiếu

- As a Customer, I want to see which theaters are screening a given movie and when, so that I can pick a convenient showtime. (Là Khách hàng, tôi muốn xem rạp nào đang chiếu một phim nhất định và vào lúc nào, để chọn suất chiếu thuận tiện.)

- **AC-04.1** (success) Cho một phim có các suất chiếu sắp tới, khi tôi mở chi tiết, thì tôi thấy các dòng lịch chiếu trong khoảng 4 ngày kể từ bây giờ, với số ghế đã đặt được trừ khỏi số ghế trống. Nguồn: `MovieServiceTests.GetDetailAsync_RequestsFourDayWindowFromNow`, `GetDetailAsync_MapsScheduleRowsToSummaries_SubtractingBookedSeats`.
- **AC-04.2** (boundary) Cho tôi tìm suất chiếu của hôm nay hoặc một ngày trong quá khứ, khi lượt tìm chạy, thì thời điểm bắt đầu bị kẹp về bây giờ, nên một suất chiếu đã qua không bao giờ được đề xuất. Nguồn: `MovieServiceTests.SearchShowTimesAsync_Today_ClampsFromToNow`, `SearchShowTimesAsync_PastDate_ClampsFromToNow`.
- **AC-04.3** (error) Cho một lượt tìm có thời điểm kết thúc trước thời điểm bắt đầu, khi nó chạy, thì thất bại. Nguồn: `MovieServiceTests.SearchShowTimesAsync_InvertedTimeRange_Throws`.
- **AC-04.4** (success) Cho tôi lọc phim theo rạp, khi tôi tìm kiếm, thì chỉ các phim có suất chiếu từ bây giờ trở đi tại rạp đó được trả về. Nguồn: `MovieServiceTests.GetMoviesAsync_TheaterOnly_ShowFromNowAndNoUpperBound`.

### US-05 Sơ đồ ghế thời gian thực

- As a Customer, I want to see which seats are available, locked by someone else, or already booked in real time while I'm choosing seats, so that I don't pick a seat someone else is about to take. (Là Khách hàng, tôi muốn thấy theo thời gian thực ghế nào còn trống, bị người khác khóa, hoặc đã được đặt trong lúc chọn ghế, để không chọn một ghế mà người khác sắp lấy.)

- **AC-05.1** (success) Cho một ghế trống, khi tôi khóa nó, thì khóa được ghi nhận và mọi người đang xem trong phòng đó được báo rằng ghế đã bị khóa. Nguồn: `BookingHubTests.LockSeat_WhenFree_LocksAndBroadcastsToTheRoom`.
- **AC-05.2** (error) Cho một kết nối khác đang giữ ghế, khi tôi khóa nó, thì tôi bị từ chối và không ai khác được thông báo. Nguồn: `BookingHubTests.LockSeat_WhenAnotherConnectionHoldsIt_IsRefusedToTheCallerOnly`.
- **AC-05.3** (boundary) Cho tôi đang giữ một khóa, khi 5 phút trôi qua, thì người xem khác có thể lấy ghế; khóa lại ghế của chính mình không kéo dài thời gian giữ. Nguồn: `BookingServiceTests.LockSeat_AfterExpiry_TakesANewLockForTheNextConnection`, `LockSeat_ReLockBySameConnection_DoesNotRenewTheHoldWindow`; `SeatLockRegistry._seatLockTtl` (`SeatLockRegistry.cs:20`).
- **AC-05.4** (error) Cho người khác đang giữ một khóa, khi tôi thử mở khóa, thì nó vẫn bị khóa và không có thông báo "unlocked" nào được phát. Nguồn: `BookingHubTests.UnlockSeat_ByANonOwner_BroadcastsNothing`.
- **AC-05.5** (success) Cho tôi ngắt kết nối trong lúc đang giữ ghế, khi kết nối rơi, thì mọi ghế tôi đang giữ được nhả ra và được thông báo. Nguồn: `BookingHubTests.Disconnect_BroadcastsEachHeldSeatToItsOwnRoom`.
- **AC-05.6** (success) Cho một ghế nằm trên hóa đơn Pending hoặc Paid, khi sơ đồ ghế tải, thì nó hiển thị là đã có người. Nguồn: `BookingServiceTests.GetSeatsAsync_ReturnsOccupied_WhenSeatIsBooked`.
- **AC-05.7** (boundary) Cho khóa chỉ mang tính tham khảo và nằm trong một tiến trình server, khi hai request tranh nhau cùng một ghế, thì unique index trên `InvoiceTicket` khiến bên thua thất bại với "One or more selected seats were just booked by someone else." Nguồn: `BookingServiceTests.CreateBookingAsync_SeatTakenByAnotherServerAtInsert_IsRolledBackAsJustBooked`; `cinemabe/sql/create_db.sql:723` (`IX_InvoiceTicket_ActiveSeat`).
- **AC-05.8** (success) Cho tôi chưa đăng nhập, khi tôi mở một suất chiếu, thì tôi thấy trực tiếp các ghế khách hàng khác đang giữ; và khi tôi chọn một ghế, tôi được mời đăng nhập hoặc đăng ký rồi quay lại đúng suất chiếu đó, thay vì giữ ghế. Nguồn: `user-guest-seat-hold.spec.ts`, `BookingHubTests.Guests_MayWatchTheRoom_ButOnlySignedInCustomersMayHoldSeats`, `api-seat-hub.spec.ts`.
- **AC-05.9** (boundary) Cho tôi đã giữ 20 ghế trên mọi tab của mình, hoặc đã gửi 30 yêu cầu khóa trong phút vừa qua, khi tôi khóa thêm một ghế, thì tôi bị từ chối bằng `SeatLockFailed` và ghế vẫn trống. Nguồn: `BookingServiceTests.LockSeat_CapIsPerUserAcrossConnections_NotPerConnection`, `LockSeat_BeyondThirtyRequestsAMinute_IsRefused`, `api-seat-hub.spec.ts`.

### US-06 Giảm giá và điểm tích lũy

- As a Customer, I want to apply a discount code or my loyalty points at checkout, so that I pay less for tickets I'd book anyway. (Là Khách hàng, tôi muốn áp mã giảm giá hoặc điểm tích lũy khi thanh toán, để trả ít hơn cho những vé tôi vẫn sẽ đặt.)

- **AC-06.1** (success) Cho một mã khuyến mãi dùng được, khi tôi kiểm tra nó lúc thanh toán, thì tôi thấy nó giảm bao nhiêu, bị chặn ở mức giảm tối đa của chương trình. Nguồn: `BookingServiceTests.ValidateDiscountCodeAsync_UsableCode_ReportsWhatItTakesOff`, `ValidateDiscountCodeAsync_CapsTheAmountAtMaxDiscount`.
- **AC-06.2** (error) Cho một mã không tồn tại, hết hạn hoặc đã hết lượt, khi tôi kiểm tra, thì câu trả lời là "invalid" mà không báo lỗi; đặt vé với một mã không dùng được thì thất bại. Nguồn: `BookingServiceTests.ValidateDiscountCodeAsync_UnknownCode_IsInvalidWithoutThrowing`, `ValidateDiscountCodeAsync_ExpiredOrExhaustedCode_IsInvalid`.
- **AC-06.3** (success) Cho tôi là thành viên một hạng và không có chương trình nào áp dụng, khi tôi đặt vé, thì tôi trả giá niêm yết: hạng thành viên không cho giảm theo phần trăm. Nguồn: `BookingServiceTests.CreateBookingAsync_TierMemberWithoutProgram_PaysListPrice_NoTierPercentage`.
- **AC-06.4** (success) Cho tôi là thành viên một hạng và có một chương trình áp dụng, khi tôi đặt vé, thì tôi chỉ trả giá của chương trình, không cộng dồn thêm gì. Nguồn: `BookingServiceTests.CreateBookingAsync_TierMemberWithProgram_PaysProgramPriceAlone`.
- **AC-06.5** (boundary) Cho điểm của tôi bị một đơn đặt vé khác tiêu mất cùng lúc, khi tôi đặt vé, thì thất bại với "Not enough loyalty points." và rollback. Nguồn: `BookingServiceTests.CreateBookingAsync_PointsAlreadySpentByAConcurrentBooking_IsRejectedAndRolledBack`.
- **AC-06.6** (success) Cho rạp không có tỷ lệ tích điểm tùy chỉnh, khi tôi tích hoặc đổi điểm, thì 1.000 VND được 1 điểm và 1 điểm trị giá 10 VND (100 điểm = 1.000 VND); một cấu hình riêng của rạp thay thế cả hai tỷ lệ. Nguồn: `LoyaltyRates.cs:13-14`; `BookingServiceTests.CreateBookingAsync_RedeemsPoints_UsesTheaterLoyaltyOverrideRate`, `ConfirmPaymentAsync_CreditsPoints_FallsBackToGlobalDefaultWhenNoOverride`.
- **AC-06.7** (boundary) Cho một khuyến mãi tự động áp dụng đã chạm trần số lượt dùng hoặc chỉ áp dụng cho phim khác, khi tôi đặt vé, thì nó không được áp dụng. Nguồn: `BookingServiceTests.CreateBookingAsync_AutoApplyProgramAtItsUsageCap_IsNotApplied`, `CreateBookingAsync_AutoApplyProgramScopedToAnotherMovie_IsNotApplied`.
- **AC-06.8** (boundary) Cho một mã còn một lượt dùng mà một đơn đặt vé khác lấy mất giữa lúc tôi kiểm tra và lúc tôi đặt vé, khi tôi đặt vé, thì tôi được báo mã không còn khả dụng và không có gì được lưu; và một đơn đặt vé bị hủy hoặc hết hạn sẽ trả lại lượt dùng của nó. Nguồn: `BookingServiceTests.CreateBookingAsync_LastUseTakenByAnotherBooking_IsRejectedAndNothingIsSaved`, `PaymentCallbackTests.ExpireStalePendingBookingsAsync_GivesBackThePromotionUse`, `InvoiceAdminManagerTests.UpdateStatus_PendingToCancelled_GivesBackThePromotionUse`.
- **AC-06.9** (success) Cho một chương trình khuyến mãi tự động áp dụng cho đơn của tôi, khi tôi mở trang thanh toán, thì phần tóm tắt hiển thị tên chương trình cùng mức giảm và số tiền phải trả bằng đúng số tiền cổng thanh toán được yêu cầu thu (bản tóm tắt là báo giá của server, không phải giá niêm yết). Nguồn: `BookingServiceTests.QuoteBookingAsync_PricesLikeCreateBooking_WithTheAutoApplyProgram_AndWritesNothing`; e2e `user-booking-checkout`.
- **AC-06.10** (success) Cho bất kỳ đơn nào, khi trang thanh toán xin báo giá, thì không có gì được tạo hoặc giữ chỗ: không hóa đơn, tồn kho, lượt dùng khuyến mãi hay điểm nào bị thay đổi. Nguồn: cùng test trên (`InvoiceStore.CreateAsync`, `TryReserveUseAsync` và `SaveChangesAsync` không bao giờ được gọi).

### US-07 Thanh toán qua cổng thanh toán

- As a Customer, I want to pay through a gateway (VNPay) and get my booking confirmed automatically once payment clears, so that I don't have to manually confirm payment myself. (Là Khách hàng, tôi muốn thanh toán qua cổng (VNPay) và được xác nhận đặt vé tự động khi thanh toán hoàn tất, để không phải tự xác nhận thanh toán thủ công.)

- **AC-07.1** (success) Cho hóa đơn Pending của chính tôi, khi tôi bắt đầu thanh toán, thì hóa đơn ghi lại cổng sở hữu nó và tôi nhận một URL chuyển hướng. Nguồn: `PaymentCallbackTests.InitiatePaymentAsync_RecordsTheResolvedGatewayAsTheInvoiceOwner`.
- **AC-07.2** (success) Cho một IPN VNPay có chữ ký hợp lệ cho hóa đơn Pending với đúng số tiền, khi nó đến, thì hóa đơn chuyển thành Paid đúng một lần, một dòng thanh toán được ghi, điểm tích lũy được cộng, và IPN trả lời `{"RspCode":"00","Message":"Confirm Success"}`. Nguồn: `PaymentCallbackTests.HandlePaymentCallbackAsync_ValidPayment_ConfirmsInvoiceAndFinalizes`; `business-rules.md` mục 3.
- **AC-07.3** (error) Cho một chữ ký bị can thiệp, khi IPN đến, thì không có gì thay đổi và câu trả lời là HTTP 200 với `RspCode` 97. Nguồn: `PaymentCallbackTests.HandlePaymentCallbackAsync_TamperedSignature_ReturnsInvalidSignature_NoInvoiceLookup`; `docs/en/05-process/testing.md` quy tắc BR-PAY-02.
- **AC-07.4** (error) Cho số tiền khác với hóa đơn, khi IPN đến, thì hóa đơn vẫn là Pending và câu trả lời là `RspCode` 04. Nguồn: `PaymentCallbackTests.HandlePaymentCallbackAsync_AmountMismatch_ReturnsInvalidAmount_InvoiceStaysPending`; `PaymentControllerCallbackTests.PaymentCallback_VnPay_InvalidAmount_ReturnsRspCode04`.
- **AC-07.5** (boundary) Cho cùng một IPN được gửi hai lần, kể cả cùng lúc, khi cả hai được xử lý, thì các tác dụng phụ chạy một lần và lần thứ hai nhận "already confirmed" (`RspCode` 02). Nguồn: `PaymentCallbackTests.HandlePaymentCallbackAsync_AlreadyPaidInvoice_ReturnsAlreadyConfirmed_NoWrites`, `HandlePaymentCallbackAsync_TwoConcurrentDeliveries_ApplyTheSideEffectsExactlyOnce`.
- **AC-07.6** (error) Cho một lỗi server không được xử lý khi đang xử lý IPN VNPay, khi nó xảy ra, thì câu trả lời vẫn là HTTP 200 với `RspCode` 99, để VNPay không thử lại dồn dập. Nguồn: `PaymentControllerCallbackTests.PaymentCallback_VnPay_UnhandledException_ReturnsRspCode99_Not500`.
- **AC-07.7** (error) Cho một callback Sandbox không chữ ký cho hóa đơn thuộc về VNPay, khi nó đến, thì bị từ chối và không có gì được ghi. Nguồn: `PaymentCallbackTests.HandlePaymentCallbackAsync_SandboxCallbackOnVnPayInvoice_IsRejected_NoWrites`.
- **AC-07.8** (boundary) Cho số tiền phải trả bằng không hoặc nhỏ hơn (khuyến mãi 100% hoặc điểm trả hết phần còn lại), khi tôi bắt đầu thanh toán, thì hóa đơn được chốt là Paid mà không gọi cổng thanh toán nào. Nguồn: `PaymentCallbackTests.InitiatePaymentAsync_ZeroAmountDue_FinalizesWithoutAnyGateway`.
- **AC-07.9** (error) Cho một hóa đơn không phải của tôi, hoặc không ở trạng thái Pending, khi tôi bắt đầu thanh toán, thì không có gì xảy ra. Nguồn: `PaymentCallbackTests.InitiatePaymentAsync_ByANonOwner_ReturnsNull_AndTouchesNothing`, `InitiatePaymentAsync_OnANonPendingInvoice_ReturnsNull`.

### US-08 Trạng thái chờ trung thực sau khi chuyển hướng

- As a Customer, if my payment gateway redirect returns before the payment is actually confirmed, I want the app to keep checking and tell me "payment pending" rather than falsely confirming my booking, so that I'm never shown a ticket I didn't actually pay for. (Là Khách hàng, nếu việc chuyển hướng từ cổng thanh toán quay về trước khi thanh toán thực sự được xác nhận, tôi muốn app tiếp tục kiểm tra và báo "payment pending" thay vì xác nhận đặt vé sai, để tôi không bao giờ thấy một vé mà thực tế tôi chưa trả tiền.)

- **AC-08.0** (error) Cho tôi quay về từ VNPay với `vnp_ResponseCode` khác `00` (tôi đã hủy hoặc thẻ bị từ chối), khi trang quay về tải, thì nó hiển thị ngay "Payment not completed", không poll, và hóa đơn được giữ nguyên. Nguồn: `cinemafe/projects/CinemaUser/src/app/features/modules/booking/payment-return/payment-return.component.ts` (`VNPAY_SUCCESS_CODE`).
- **AC-08.1** (success) Cho tôi quay về từ cổng thanh toán trước khi IPN đến, khi trang quay về tải, thì nó poll hóa đơn mỗi 2 giây, tối đa 15 lần (khoảng 30 giây), và hiển thị "payment pending" nếu hóa đơn vẫn là Pending. Nguồn: `cinemafe/projects/CinemaUser/src/app/features/modules/booking/payment-return/payment-return.component.ts:20-21` (`POLL_INTERVAL_MS`, `MAX_ATTEMPTS`).
- **AC-08.2** (error) Cho một cổng thật, khi trình duyệt yêu cầu server xác nhận thanh toán, thì yêu cầu xác nhận bị từ chối; chỉ IPN có chữ ký mới có thể đánh dấu hóa đơn là Paid. Nguồn: `cinemabe/Cinema/2-Business/Cinema.Business/Payments/VnPayGateway.cs:85-86` (`VerifyPaymentAsync` luôn trả về not-confirmed); `business-rules.md` mục 3 ("Callback-authoritative"); `PaymentCallbackTests.ConfirmPaymentAsync_InvoiceOwnedByUnavailableProvider_DoesNotFallBackToSandbox`.
- **AC-08.3** (boundary) Cho hóa đơn đã bị hủy hoặc thanh toán thất bại, khi tôi đang ở trang quay về, thì việc poll dừng lại và trạng thái đã hủy được hiển thị, thay vì "pending" trong 30 giây. Nguồn: `payment-return.component.ts:85-90`; bản sửa `dfdcc2c`.

### US-09 Hết hạn giữ ghế

- As a Customer, I want my seat hold to expire automatically if I abandon checkout, so that other customers can book those seats again. (Là Khách hàng, tôi muốn việc giữ ghế của mình tự hết hạn nếu tôi bỏ dở thanh toán, để khách khác có thể đặt lại các ghế đó.)

- **AC-09.1** (success) Cho một hóa đơn Pending cũ hơn 15 phút mà chưa bắt đầu thanh toán, khi reaper chạy (mỗi phút), thì nó bị hủy, ghế được giải phóng, điểm đã dùng được hoàn lại, và tồn kho đồ ăn được hoàn kho. Nguồn: `PaymentCallbackTests.ExpireStalePendingBookingsAsync_RestoresRedeemedPoints_AndFreesTheSeats`; `PendingBookingReaper.cs:14-15`.
- **AC-09.2** (boundary) Cho một khoản thanh toán đã được bắt đầu, khi reaper chạy, thì hóa đơn được thêm 15 phút gia hạn (tổng cộng 30 phút), để một IPN đến muộn vẫn có thể xác nhận nó. Nguồn: `PaymentCallbackTests.ExpireStalePendingBookingsAsync_GivesAnInFlightPaymentTheExtraGraceWindow`; `BookingManager._paymentGrace` (`BookingManager.cs:1686`).
- **AC-09.3** (boundary) Cho một hóa đơn được thanh toán đúng lúc reaper xem xét nó, khi cả hai chạy, thì reaper bỏ qua nó. Nguồn: `PaymentCallbackTests.ExpireStalePendingBookingsAsync_SkipsInvoiceThatWasJustPaid`.
- **AC-09.4** (error) Cho một khách hàng, khi họ tìm nút hủy trên một đơn Pending, thì không có: chỉ reaper mới dọn một hóa đơn Pending. Nguồn: `requirements.md` mục 1, "Explicitly not supported (Customer)".

### US-10 Đánh giá và nhận xét một bộ phim

- As a Customer, I want to rate and comment on a movie once I hold a paid ticket for a screening of it that has already finished (not before), so that reviews come from people who bought a seat. (The rule checks a `Paid`, active ticket whose showtime `EndTime` has passed; it does not require the ticket to have been scanned at the gate, so a no-show who paid can still review.) (Là Khách hàng, tôi muốn đánh giá và bình luận về một bộ phim khi tôi có vé đã thanh toán của một suất chiếu phim đó đã kết thúc (không phải trước đó), để các đánh giá đến từ những người đã mua ghế. (Quy tắc kiểm tra một vé `Paid`, còn hiệu lực mà `EndTime` của suất chiếu đã qua; nó không yêu cầu vé đã được quét ở cổng, nên người đã trả tiền nhưng không đến vẫn có thể đánh giá.))

- **AC-10.1** (success) Cho một vé Paid của một suất chiếu đã kết thúc của bộ phim, khi tôi chấm điểm từ 1 đến 10, thì đánh giá của tôi được lưu hoặc cập nhật. Nguồn: `MovieServiceTests.RateMovieAsync_Watched_Upserts`.
- **AC-10.2** (error) Cho tôi chưa xem phim, khi tôi đánh giá hoặc bình luận, thì câu trả lời là 403 và không có gì được ghi. Nguồn: `MovieServiceTests.RateMovieAsync_NotWatched_ThrowsAccessDenied_AndDoesNotWrite`, `AddCommentAsync_NotWatched_ThrowsAccessDenied_AndDoesNotCreate`.
- **AC-10.3** (boundary) Cho điểm 0 hoặc 11, khi tôi đánh giá, thì bị từ chối với 400; cho một bình luận 2.000 ký tự thì được chấp nhận, 2.001 ký tự hoặc để trống thì bị từ chối. Nguồn: `MovieServiceTests.RateMovieAsync_ScoreOutsideOneToTen_Throws_AndDoesNotWrite`, `AddCommentAsync_Exactly2000Chars_Succeeds`, `AddCommentAsync_Over2000Chars_Throws`, `AddCommentAsync_Blank_Throws`.
- **AC-10.4** (boundary) Cho hai lượt đánh giá đầu tiên đồng thời từ tôi, khi cả hai đến, thì lượt thứ hai trở thành một lần cập nhật của lượt đầu. Nguồn: `MovieServiceTests.RateMovieAsync_ConcurrentFirstRating_BecomesUpdateOfWinningRow`.
- **AC-10.5** (error) Cho một phản hồi mà bình luận cha không tồn tại, thuộc phim khác, chưa được duyệt hoặc chính nó là một phản hồi, khi tôi đăng, thì bị từ chối; phản hồi chỉ sâu một cấp. Nguồn: `MovieServiceTests.AddCommentAsync_InvalidReplyParent_Throws`.
- **AC-10.6** (error) Cho một bình luận của người khác, khi tôi sửa hoặc xóa nó, thì câu trả lời là 403; xóa bình luận của chính mình cũng xóa các phản hồi của nó. Nguồn: `MovieServiceTests.UpdateOwnCommentAsync_NonAuthor_ThrowsAccessDenied`, `DeleteOwnCommentAsync_Author_RemovesCommentAndReplies`.

### US-11 Banner chào (splash banner)

- As a Customer, I want to see a one-time promotional popup (splash banner) when a new campaign is live, so that I notice special offers without it reappearing every visit. (Là Khách hàng, tôi muốn thấy một popup quảng bá hiện một lần (splash banner) khi có chiến dịch mới đang chạy, để nhận ra các ưu đãi đặc biệt mà không bị lặp lại mỗi lần truy cập.)

- **AC-11.1** (success) Cho một banner đã xuất bản có khoảng ngày bao gồm hôm nay (ngày địa phương Việt Nam), khi tôi lần đầu vào một trang ngoài luồng đặt vé hoặc đăng nhập, thì popup mở một lần và được ghi nhớ cho phiên trình duyệt này. Nguồn: `SplashBannerServiceTests.GetActiveAsync_ReturnsSingleItemWhenOneIsActive`; `cinemafe/projects/CinemaUser/src/app/shared/splash-banner/splash-banner.service.ts:8-10`, `:28-34`.
- **AC-11.2** (boundary) Cho tôi đã xem banner đó trong phiên trình duyệt này, khi tôi tải lại app, thì nó không mở lại (được ghi nhớ theo từng banner id trong `sessionStorage`). Việc kiểm tra chạy một lần mỗi lần khởi động app (`init` chỉ lấy điều hướng được phép đầu tiên, `take(1)`), nên một banner được xuất bản khi tôi vẫn mở app chỉ xuất hiện sau khi tải lại hoàn toàn. Một trình duyệt chặn storage sẽ hiển thị banner ở mỗi lần khởi động app. Nguồn: `splash-banner.service.ts:43-57`.
- **AC-11.3** (boundary) Cho điều hướng đầu tiên của tôi kết thúc ở `/booking` hoặc `/auth`, khi nó kết thúc, thì chưa có popup nào hiển thị: các điều hướng đó bị lọc trước `take(1)`, nên popup được hoãn tới điều hướng đầu tiên sau đó nằm ngoài các tiền tố này, không bị bỏ qua cho cả lượt truy cập. Nguồn: `splash-banner.service.ts:10`.
- **AC-11.4** (boundary) Cho hai banner cùng đang hoạt động, khi banner đang hoạt động được yêu cầu, thì banner có ngày bắt đầu muộn nhất được trả về. Nguồn: `cinemabe/Cinema/3-Data/Cinema.Data/Stores/SplashBannerStore.cs:22` (`OrderByDescending(b => b.StartDate)`); `business-rules.md` mục 8. Không test nào bao phủ trường hợp hai banner cùng hoạt động: `SplashBannerServiceTests.GetActiveAsync_ReturnsSingleItemWhenOneIsActive` và `GetActiveAsync_UsesLocalDate_ReturnsEmptyWhenNoneActive` bao phủ trường hợp một và không có banner nào.

### US-12 Lịch sử đặt vé và vé điện tử

- As a Customer, I want to view my booking history and e-tickets, so that I can find my QR code at the gate. (Là Khách hàng, tôi muốn xem lịch sử đặt vé và vé điện tử, để tìm mã QR của mình ở cổng.)

- **AC-12.1** (success) Cho tôi đã đăng nhập, khi tôi liệt kê hóa đơn của mình, thì tôi nhận các hóa đơn của chính mình, có phân trang. Nguồn: `PaymentController.cs:242` (`GetMyInvoicesAsync(User.GetUserId(), search)`).
- **AC-12.1a** (success) Cho một hóa đơn trong danh sách của tôi, thì mỗi vé hiển thị phim, rạp, phòng, giờ chiếu, ghế và QR token, giống hệt khi đọc từng hóa đơn đơn lẻ. Nguồn: e2e `api-my-invoices` (hồi quy: rạp và phòng từng bị trống).
- **AC-12.2** (error) Cho một id hóa đơn không phải của tôi, khi tôi mở nó với vai trò Customer, thì câu trả lời là 403. Nguồn: `PaymentController.cs:258`, `:263` (`GetByIdAsync(id, userId, isAdmin)`, `Forbid()` khi gặp `UnauthorizedAccessException`).
- **AC-12.3** (success) Cho hóa đơn của tôi là Paid, khi nó được chốt, thì một xác nhận vé điện tử được gửi qua email, và qua SMS nếu tôi có số điện thoại, theo kiểu cố gắng hết sức: một thông báo thất bại không bao giờ làm thất bại khoản thanh toán. Nguồn: `business-rules.md` mục 2 "Paid side effects"; `BookingConfirmationTemplateTests`.

### US-13 Tùy chọn thông báo

- As a Customer, I want to opt out of promotional/reminder emails while keeping booking confirmations, so that I control what I'm notified about. (Là Khách hàng, tôi muốn từ chối email quảng bá/nhắc nhở nhưng vẫn giữ email xác nhận đặt vé, để tôi kiểm soát những gì mình được thông báo.)

- **AC-13.1** (success) Cho tôi tắt email nhắc suất chiếu, khi job nhắc nhở chạy, thì tôi không nhận email nhắc nào. Nguồn: `ShowtimeReminderService.cs:59` (`NotifyReminderEmails == false` bỏ qua hóa đơn).
- **AC-13.2** (success) Cho bất kỳ thiết lập tùy chọn nào, khi tôi lưu, thì ba cờ `NotifyBookingEmails`, `NotifyPromotionEmails` và `NotifyReminderEmails` được lưu trên tài khoản của tôi. Nguồn: `AuthManager.UpdateNotificationPreferencesAsync`.
- **AC-13.3** (gap) Cho tôi tắt email quảng bá, khi hệ thống gửi thư, thì không có gì để chặn: không có email quảng bá nào được gửi ở bất kỳ đâu, nên cờ này chỉ được lưu. Nguồn: tìm kiếm trên toàn repository thấy `NotifyPromotionEmails` chỉ có trong `AuthManager` (`UpdateNotificationPreferencesAsync` và bản ghi đồng ý mà nó ghi), các DTO và entity; không đường gửi nào đọc nó.
- **AC-13.4** (gap) Cho tôi tắt email đặt vé, khi một đơn đặt vé được xác nhận, thì email xác nhận vẫn được gửi: cờ `NotifyBookingEmails` được lưu nhưng không đường gửi nào đọc nó. Nguồn: cùng lượt tìm kiếm thấy nó chỉ có trong `AuthManager.UpdateNotificationPreferencesAsync`, các DTO và entity.
- **AC-13.5** (success) Cho tôi tạo tài khoản mới, khi nó được lưu, thì email quảng bá ở trạng thái tắt và một dòng audit (`ConsentChanged`, nguồn `registration`) ghi lại điều đó; khi sau này tôi bật hoặc tắt trong hồ sơ, thì một dòng nữa (nguồn `profile`, kèm giá trị mới và dấu thời gian) được ghi, và không có dòng nào được ghi khi giá trị quảng bá không đổi. Nguồn: `AuthManager.StageConsentAsync`.

## TheaterStaff (Nhân viên rạp)

### US-14 Bán vé tại quầy

- As a box-office staff member, I want to quote and ring up a walk-in ticket sale, so that a customer without the app can still buy tickets at the counter. (Là nhân viên quầy vé, tôi muốn báo giá và bán vé cho khách vãng lai, để khách không dùng app vẫn có thể mua vé tại quầy.)

- **AC-14.1** (success) Cho ghế trống và một phần chia tiền mặt cộng thẻ đủ trả số tiền, khi tôi bán, thì một hóa đơn quầy Paid được tạo cùng các khoản thanh toán của nó trong một transaction. Nguồn: `BoxOfficeTests.Sell_SplitCashAndCard_CreatesPaidCounterInvoiceWithTenders`.
- **AC-14.2** (success) Cho tôi chỉ muốn biết giá, khi tôi báo giá, thì nó được tính giá như một lần bán nhưng không có gì được lưu. Nguồn: `BoxOfficeTests.Quote_PricesLikeASale_ButHasNoSideEffects`.
- **AC-14.3** (error) Cho tiền mặt thiếu, khi tôi gửi, thì bị từ chối và không có gì được lưu; trả dư thì trả lại tiền thừa. Nguồn: `BoxOfficeTests.Sell_CashShortfall_IsRejectedAndNothingIsSaved`, `Sell_CashOverpayment_ReturnsChange`.
- **AC-14.4** (error) Cho giỏ hàng trống, ghế không có suất chiếu, hoặc cùng một ghế được liệt kê hai lần, khi tôi gửi, thì bị từ chối. Nguồn: `BoxOfficeTests.Sell_EmptyCart_IsRejected`, `Sell_SeatsWithoutAShowtime_AreRejected`; `BoxOfficeManager.cs:54-62`.
- **AC-14.5** (error) Cho một ghế đã bán, bị chặn, hoặc đang được quầy khác giữ, khi tôi bán nó, thì bị từ chối, trong khi một ghế giữ của chính mình thì được qua. Nguồn: `BoxOfficeTests.Sell_SeatAlreadySold_IsRejected`, `Sell_BlockedSeat_IsRejected_OnBothCounterAndOnlinePaths`, `Sell_SeatHeldByAnotherTerminal_IsRejected_ButTheOwnHoldPasses`.
- **AC-14.6** (error) Cho một suất chiếu đã kết thúc, hoặc thuộc rạp khác, khi tôi bán cho nó, thì bị từ chối (400) hoặc cấm (403). Nguồn: `BoxOfficeTests.Sell_ShowtimeThatHasEnded_IsRejected`, `Sell_ShowtimeOfAnotherTheater_IsForbidden`.
- **AC-14.7** (error) Cho tôi không phải Approver, khi tôi thử ghi đè giá, thì bị cấm và không có gì được lưu; một Approver chỉ có thể hạ giá, không bao giờ tăng, và việc ghi đè được ghi audit. Nguồn: `BoxOfficeTests.Sell_PriceOverrideByNonApprover_IsForbidden_AndNothingIsSaved`, `Sell_PriceOverrideAboveTheListPrice_IsRejected`, `Sell_PriceOverrideByApprover_AppliesTheLowerPriceAndIsAudited`.
- **AC-14.8** (boundary) Cho một khách vãng lai không có tài khoản, khi giao dịch hoàn tất, thì không có điểm nào được cộng và không có email nào được gửi; với một thành viên được gắn vào, điểm được cộng và một xác nhận được gửi. Nguồn: `BoxOfficeTests.Sell_WalkIn_HasNoUser_NoPointsAndNoEmail`, `Sell_WithAttachedMember_AccruesPointsAndSendsConfirmation`.

### US-15 Tra cứu khách hàng theo số điện thoại

- As a box-office staff member, I want to look up a returning customer by phone, so that I can attach their loyalty account to a counter sale. (Là nhân viên quầy vé, tôi muốn tra cứu một khách quay lại theo số điện thoại, để gắn tài khoản tích điểm của họ vào một giao dịch tại quầy.)

- **AC-15.1** (success) Cho một tài khoản Customer có số điện thoại đó, khi tôi tra cứu, thì tôi nhận thông tin khách hàng và thành viên. Nguồn: `BoxOfficeManager.FindCustomerAsync` (`BoxOfficeManager.cs:100-118`).
- **AC-15.2** (error) Cho không có tài khoản nào, hoặc tài khoản không phải Customer, khi tôi tra cứu, thì thất bại với "No customer with that phone number." Nguồn: `BoxOfficeManager.cs:106`.
- **AC-15.3** (error) Cho tôi thử dùng điểm mà không gắn thành viên, khi tôi gửi giao dịch, thì bị từ chối với "Attach a member to redeem points." Nguồn: `BoxOfficeTests.Sell_RedeemingPointsWithoutAMember_IsRejected`; `BoxOfficeManager.cs:70`.

### US-16 Quét vé tại cổng

- As a gate staff member, I want to scan a customer's QR ticket and get an immediate accept/deny result with a reason, so that I can admit valid ticket holders and catch invalid/duplicate/wrong-showtime tickets. (Là nhân viên soát vé, tôi muốn quét vé QR của khách và nhận ngay kết quả chấp nhận/từ chối kèm lý do, để cho người có vé hợp lệ vào và phát hiện vé không hợp lệ/trùng/sai suất chiếu.)

- **AC-16.1** (success) Cho một vé Paid, còn hiệu lực, chưa dùng của rạp này trong khung giờ cho vào, khi tôi quét nó, thì kết quả là Admitted kèm phim, phòng và ghế, và vé được đánh dấu đã dùng bởi tôi. Nguồn: `GateManagerTests.Scan_ValidTicket_IsAdmitted_WithDetails`.
- **AC-16.2** (error) Cho một mã không tồn tại hoặc để trống, khi tôi quét, thì kết quả là NotFound. Nguồn: `GateManagerTests.Scan_UnknownCode_IsNotFound`, `Scan_BlankCode_IsNotFound`.
- **AC-16.3** (error) Cho một hóa đơn chưa thanh toán hoặc một vé đã bị vô hiệu hóa, khi tôi quét, thì kết quả là NotPaid. Nguồn: `GateManagerTests.Scan_InvoiceNotPaid_IsNotPaid`, `Scan_InactiveTicket_IsNotPaid`.
- **AC-16.4** (error) Cho một vé của rạp khác, khi tôi quét, thì kết quả là WrongTheater và không tiết lộ gì về phim, khách hay ai đã dùng nó. Nguồn: `GateManagerTests.Scan_TicketOfAnotherTheater_IsWrongTheater_AndRevealsNothing`, `Scan_UsedTicketOfAnotherTheater_IsWrongTheater_AndDoesNotLeakWhoUsedIt`.
- **AC-16.5** (error) Cho một vé đã được quét, khi tôi quét lại, thì kết quả là AlreadyUsed kèm thời điểm và người đã quét; với bộ lọc suất chiếu sai thì kết quả là WrongShowTime. Nguồn: `GateManagerTests.Scan_UsedTicket_IsAlreadyUsed_WithUsedAtAndBy`, `Scan_ShowTimeFilterMismatch_IsWrongShowTime`.
- **AC-16.6** (boundary) Cho suất chiếu bắt đầu sau hơn 30 phút nữa, khi tôi quét, thì kết quả là TooEarly; đúng 30 phút thì được vào; sau giờ kết thúc thì là Expired; con số 30 có thể cấu hình qua `Gate:AdmitBeforeMinutes`. Nguồn: `GateManagerTests.Scan_MoreThanThirtyMinutesBeforeStart_IsTooEarly`, `Scan_ExactlyThirtyMinutesBeforeStart_IsAdmitted`, `Scan_AfterEndTime_IsExpired`, `Scan_AdmitWindowIsConfigurable`; `GateManager.cs:16`, `:18`.
- **AC-16.7** (boundary) Cho một phim có độ tuổi tối thiểu bằng hoặc cao hơn ngưỡng nhắc kiểm tra tuổi (mặc định 13, cấu hình qua `Gate:AgePromptMinAge`), khi tôi quét mà chưa xác nhận tuổi, thì kết quả là AgeCheckRequired và vé không được đánh dấu đã dùng (T13, T16 và T18 đều nhắc); một vé K không bao giờ nhắc và được cho vào với `GuardianRequired=true` để cổng hiển thị biển "parent or guardian" (cha mẹ hoặc người giám hộ). Nguồn: `GateManagerTests.Scan_T18Ticket_NeedsAgeCheck_AndIsNotMarkedUsed`, `Scan_T16Ticket_AgeConfirmed_IsAdmitted`, `Scan_T13Ticket_NeedsAgeCheck_AndIsNotMarkedUsed`, `Scan_KTicket_IsAdmitted_WithGuardianBanner`; `GateManager.cs:16-19`.
- **AC-16.8** (boundary) Cho hai máy quét cùng quét một vé tại cùng một thời điểm, khi cả hai chạy, thì đúng một máy được Admitted và máy kia nhận AlreadyUsed; mọi lần quét, với bất kỳ kết quả nào, đều được ghi vào audit log theo kiểu cố gắng hết sức. Nguồn: `GateManagerTests.Scan_ConcurrentDoubleScan_AdmitsExactlyOnce`, `Log_ConcurrentDoubleScan_LogsExactlyOneAdmittedAndOneAlreadyUsed_AgainstTheOriginalTicket`, `Log_SaveChangesThrows_ScanStillReturnsCorrectResult_AndDoesNotThrow`.

### US-17 Tra cứu vé thủ công

- As a gate staff member, I want to look up a paid ticket by invoice code or phone when a customer's QR code won't scan, so that I can still admit them manually. (Là nhân viên soát vé, tôi muốn tra cứu một vé đã thanh toán theo mã hóa đơn hoặc số điện thoại khi mã QR của khách không quét được, để vẫn có thể cho họ vào thủ công.)

- **AC-17.1** (success) Cho một mã hóa đơn hoặc số điện thoại, khi tôi tra cứu các vé của hôm nay cho rạp của mình, thì các vé được nhóm theo từng hóa đơn và số điện thoại được che bớt. Nguồn: `GateManagerTests.Lookup_GroupsTicketsPerInvoice_AndMasksPhone`.
- **AC-17.2** (error) Cho không có mã cũng không có số điện thoại, khi tôi tra cứu, thì request bị từ chối. Nguồn: `GateManagerTests.Lookup_WithoutCodeOrPhone_IsRejected`.

### US-18 Bảng lịch chiếu

- As a staff member, I want to view the day's schedule board for my theater, so that I know which rooms/showtimes are running. (Là nhân viên, tôi muốn xem bảng lịch chiếu trong ngày của rạp mình, để biết phòng/suất chiếu nào đang chạy.)

- **AC-18.1** (success) Cho các suất chiếu trong rạp của tôi, khi tôi mở bảng, thì tôi thấy từng suất chiếu với số ghế đã bán so với sức chứa và khoảng đệm quay vòng sau nó, được tính bằng một truy vấn gom nhóm cho số lượng đã bán. Nguồn: `OperationsBoardAndIncidentTests.Board_ShowsBufferGap_SoldAndCapacity_WithOneGroupedSoldQuery`.
- **AC-18.2** (error) Cho tôi không phải Admin cũng không phải TheaterStaff, khi tôi gọi bảng, thì endpoint trả lời 403. Nguồn: `CinemaController.GetScheduleBoard` (`CinemaController.cs:2203-2206`, `[Authorize(Roles = RoleNames.StaffApp)]`); `Cinema.Service.WebApiHost.Tests/StaffToolsetAuthorizationTests.cs`.
- **AC-18.3** (boundary) Cho các ô lối đi trong một phòng, khi sức chứa được đếm, thì lối đi bị loại trừ. Nguồn: `business-rules.md` mục 1 "Aisle cells"; `ShowTimeStore.cs:60` (`s.Kind != SeatKind.Aisle`).

### US-19 Báo cáo sự cố

- As a staff member, I want to report an incident (seat/room/projection/sound/safety/customer/cleanliness issue), so that it's tracked and can be resolved before it affects more customers. (Là nhân viên, tôi muốn báo cáo một sự cố (ghế/phòng/chiếu phim/âm thanh/an toàn/khách hàng/vệ sinh), để nó được theo dõi và giải quyết trước khi ảnh hưởng thêm khách hàng.)

- **AC-19.1** (success) Cho bất kỳ nhân viên nào, khi tôi báo cáo một sự cố, thì một sự cố Open được tạo và không có gì bị chặn. Nguồn: `OperationsBoardAndIncidentTests.Report_AnyStaff_CreatesOpenIncident_WithoutBlockingAnything`.
- **AC-19.2** (error) Cho một ghế không thuộc phòng đã cho, khi tôi báo cáo, thì bị từ chối. Nguồn: `IncidentManager.cs:38`.
- **AC-19.3** (error) Cho tôi không phải Approver, khi tôi chặn một ghế hoặc phòng hoặc giải quyết kèm mở chặn, thì bị cấm (403); chặn một lối đi hoặc một ghế đã bị chặn thì bị từ chối (400); một ghế của rạp khác là 403. Nguồn: `OperationsBoardAndIncidentTests.BlockSeat_AnAisle_Throws`, `BlockSeat_SeatOfAnotherTheater_Is403`, `Resolve_WithUnblock_ReactivatesSeat_ByApproverOnly`; `IncidentManager.cs:99`, `:215`, `:223`.
- **AC-19.4** (boundary) Cho một sự cố đã được giải quyết, khi tôi giải quyết lại, thì bị từ chối (400); một sự cố ngoài rạp của tôi là 403. Nguồn: `OperationsBoardAndIncidentTests.Resolve_WithoutUnblock_LeavesBlockInPlace_AndTwiceIs400`, `Resolve_IncidentOutsideScope_Is403`.
- **AC-19.5** (success) Cho một Approver chặn một ghế đôi, khi nó bị chặn, thì cả hai nửa đều bị chặn và các vé bị ảnh hưởng được trả về (không có gì bị hủy tự động). Nguồn: `OperationsBoardAndIncidentTests.BlockSeat_DoubleSeat_BlocksBothHalves`, `BlockSeat_ByApprover_DeactivatesSeat_ReturnsAffectedTickets_CancelsNothing_AndAudits`.

## Admin (Quản trị viên)

### US-20 Catalog và giá vé

- As an Admin, I want full CRUD over movies, theaters, rooms, room types, seat types, patron categories, pricing (time-slot multipliers, holidays, 3D surcharge, per-showtime base price), so that I can configure the entire catalog and pricing model without code changes. (Là Admin, tôi muốn có đầy đủ CRUD trên phim, rạp, phòng, loại phòng, loại ghế, nhóm đối tượng khách (patron category), giá vé (hệ số theo khung giờ, ngày lễ, phụ thu 3D, giá cơ sở theo từng suất chiếu), để cấu hình toàn bộ catalog và mô hình giá mà không cần sửa code.)

- **AC-20.1** (success) Cho dữ liệu hợp lệ, khi tôi tạo một phim, thì nó có một slug duy nhất (một hậu tố số được thêm nếu slug gốc đã bị dùng). Nguồn: `MovieServiceTests.CreateAsync_FreeBaseSlug_UsesBaseSlug`, `CreateAsync_TakenBaseSlug_AppendsSuffix`.
- **AC-20.2** (success) Cho một phim, khi tôi xóa nó, thì nó bị vô hiệu hóa, không bị gỡ bỏ. Nó không còn được phục vụ công khai: slug của nó trả lời 404 giống như danh sách. Nguồn: `MovieServiceTests.DeleteAsync_ExistingMovie_SetsIsActiveFalse`. 404 công khai: `MovieServiceTests.GetDetailBySlugAsync_DeactivatedMovie_IsNotFound_LikeTheListing`.
- **AC-20.3** (error) Cho một khung suất chiếu ngắn hơn thời lượng phim, một phim không hoạt động, một ngày nằm ngoài khoảng phát hành của phim, hoặc một phòng đang bảo trì, khi tôi xếp lịch, thì bị từ chối. Nguồn: `ShowTimeServiceTests.CreateAsync_RejectsWindowShorterThanMovieRuntime`, `CreateAsync_RejectsShowTime_WhenMovieIsInactive`, `CreateAsync_RejectsShowTime_BeforeMovieReleaseDate`, `CreateAsync_RejectsShowTime_WhenRoomIsUnderMaintenance`.
- **AC-20.4** (boundary) Cho đúng ngày phát hành hoặc ngày kết thúc, khi tôi xếp lịch vào ngày đó, thì được cho phép; một phim không có ngày kết thúc là mở không giới hạn. Nguồn: `ShowTimeServiceTests.CreateAsync_AllowsShowTime_OnTheReleaseDateItself`, `CreateAsync_AllowsShowTime_OnTheEndDateItself`, `CreateAsync_AllowsShowTime_WhenMovieHasNoEndDate` (mỗi test khẳng định suất chiếu được tạo). Các test này chỉ bao phủ `CreateAsync`; với `UpdateAsync`, test bao phủ quy tắc bỏ qua cho suất chiếu đã qua (`UpdateAsync_SkipsMovieAvailability_ForAPastShowTime`), không bao phủ các biên bao gồm.
- **AC-20.5** (error) Cho một suất chiếu chồng lên suất khác trong phòng, hoặc để lại khoảng cách nhỏ hơn khoảng đệm quay vòng của loại phòng, khi tôi xếp lịch, thì bị từ chối; một suất chiếu 3D cần một hạng phòng hỗ trợ 3D. Nguồn: `ShowTimeServiceTests.CreateAsync_RejectsShowTime_WhenGapToExistingIsSmallerThanBuffer`, `CreateAsync_RejectsThreeD_WhenRoomClassHasNoThreeDProjector`.
- **AC-20.6** (error) Cho một nhóm đối tượng khách có loại ghế thuộc rạp khác, hoặc trùng tên và loại ghế, khi tôi lưu, thì bị từ chối. Nguồn: `PatronCategoryServiceTests.CreateAsync_SeatTypeFromAnotherTheater_Throws`, `CreateAsync_DuplicateNameAndSeatType_Throws`.
- **AC-20.7** (success) Cho một ngày lễ, khi một suất chiếu rơi vào ngày đó, thì hệ số ngày lễ thắng hoàn toàn và ma trận theo ngày trong tuần không được áp dụng; phụ thu 3D và giá cơ sở theo từng suất chiếu được cộng phẳng sau đó. Nguồn: `BookingServiceTests.GetShowTimePricesAsync_Holiday_OverridesWeekdayMatrixRow`, `GetShowTimePricesAsync_FullFormula_MatchesWorkedExample`.
- **AC-20.8** (error) Cho một nhóm không có dòng giá cho một hạng phòng, khi khách đặt nó ở đó, thì bị từ chối, không có giá dự phòng. Nguồn: `BookingServiceTests.CreateBookingAsync_RejectsCategoryNotIncludedInRoomType`.
- **AC-20.9** (error) Cho một người gọi không phải Admin, khi họ gọi một endpoint ghi catalog, thì câu trả lời là 403. Nguồn: `Cinema.Service.WebApiHost.Tests/ControllerAuthorizationCoverageTests.cs` (mọi action đều được bảo vệ hoặc nằm trong danh sách cho phép); `docs/en/01-business/roles-permissions.md`.

### US-21 Chương trình khuyến mãi

- As an Admin, I want to create promotion programs (fixed-price or percent-off, scoped by theater/day/time/channel, with an auto-apply option), so that I can run campaigns that automatically discount eligible bookings. (Là Admin, tôi muốn tạo các chương trình khuyến mãi (giá cố định hoặc giảm theo phần trăm, giới hạn theo rạp/ngày/giờ/kênh, có tùy chọn tự động áp dụng), để chạy các chiến dịch tự động giảm giá cho các đơn đặt vé đủ điều kiện.)

- **AC-21.1** (success) Cho một chương trình tự động áp dụng hợp lệ dành cho Everyone hoặc Members, khi tôi lưu, thì nó được lưu. Nguồn: `PromotionProgramServiceTests.CreateAsync_ValidEveryoneAutoApplyProgram_Saved`, `CreateAsync_ValidMembersProgram_Saved`.
- **AC-21.2** (error) Cho tự động áp dụng kết hợp với một mã, với cơ chế Info, hoặc với điều kiện Student/Teacher, khi tôi lưu, thì bị từ chối. Nguồn: `PromotionProgramServiceTests.CreateAsync_AutoApplyWithCode_Rejected`, `CreateAsync_AutoApplyInfo_Rejected`, `CreateAsync_AutoApplyStudentOrTeacher_Rejected`.
- **AC-21.3** (error) Cho một mã trùng, một chương trình giá cố định không có dòng giá, một phần trăm ngoài phạm vi, hoặc ngày kết thúc trước ngày bắt đầu, khi tôi lưu, thì bị từ chối. Nguồn: `PromotionProgramServiceTests.CreateAsync_DuplicateCode_Rejected`, `CreateAsync_FixedPriceWithNoPriceRows_Rejected`, `CreateAsync_PercentOffOutOfRange_Rejected`, `CreateAsync_EndBeforeStart_Rejected`.
- **AC-21.4** (boundary) Cho hai chương trình tự động áp dụng cùng đủ điều kiện, khi một đơn đặt vé được tính giá, thì chương trình tiết kiệm nhiều hơn thắng; một giá cố định cao hơn giá niêm yết không cho khoản tiết kiệm nào. Nguồn: `BookingServiceTests.CreateBookingAsync_TwoAutoApplyPrograms_BiggerSavingWins`, `CreateBookingAsync_FixedPriceAboveListPrice_GivesNoSaving`.
- **AC-21.5** (boundary) Cho một chương trình loại trừ ngày lễ hoặc giới hạn cho ngày khác hay kênh quầy, khi một đơn đặt vé được tính giá, thì nó không được áp dụng. Nguồn: `BookingServiceTests.CreateBookingAsync_ProgramExcludesHolidays_NotAppliedOnHolidayShowtime`, `CreateBookingAsync_ProgramScheduleRestrictedToOtherDay_NotApplied`, `CreateBookingAsync_ProgramChannelRestrictedToCounterOnly_NotAppliedOnline`.

### US-22 Tỷ lệ tích điểm

- As an Admin, I want to configure the loyalty point rates for each theater (default 1,000 VND = 1 point; 100 points = 1,000 VND), so that different theaters can have different point-earning/redemption rates if needed. (Là Admin, tôi muốn cấu hình tỷ lệ điểm tích lũy cho từng rạp (mặc định 1.000 VND = 1 điểm; 100 điểm = 1.000 VND), để các rạp khác nhau có thể có tỷ lệ tích và đổi điểm khác nhau khi cần.)

- **AC-22.1** (success) Cho một rạp không có cấu hình riêng, khi các tỷ lệ được đọc, thì các giá trị mặc định có sẵn được áp dụng (1.000 VND cho mỗi điểm tích, 10 VND cho mỗi điểm đổi). Nguồn: `LoyaltySettingServiceTests.GetEffectiveAsync_NoRow_ReturnsBuiltInDefaults`; `LoyaltyRates.cs:13-14`.
- **AC-22.2** (success) Cho một cấu hình riêng hợp lệ, khi tôi lưu, thì nó được tạo hoặc cập nhật, và việc đặt lại xóa dòng đó để giá trị mặc định quay lại. Nguồn: `LoyaltySettingServiceTests.SaveAsync_NoExistingRow_CreatesOne`, `SaveAsync_ExistingTheaterOverride_UpdatesIt`, `ResetToDefaultAsync_ExistingRow_DeletesAndReturnsTrue`.
- **AC-22.3** (error) Cho một rạp không tồn tại, hoặc một tỷ lệ bằng không hay âm, khi tôi lưu, thì thất bại (not found, hoặc invalid). Nguồn: `LoyaltySettingServiceTests.SaveAsync_UnknownTheater_ThrowsNotFound`, `SaveAsync_NonPositiveValue_Throws`.

### US-23 Kiểm duyệt bình luận

- As an Admin, I want to moderate customer comments (approve/reject/delete), so that inappropriate content doesn't stay visible on the site. (Là Admin, tôi muốn kiểm duyệt bình luận của khách (duyệt/từ chối/xóa), để nội dung không phù hợp không còn hiển thị trên site.)

- **AC-23.1** (success) Cho một bình luận, khi tôi duyệt hoặc từ chối nó, thì cờ `IsApproved` của nó thay đổi và lệnh gọi trả về true. Nguồn: `MovieManager.ModerateCommentAsync` (`MovieManager.cs:489`).
- **AC-23.2** (error) Cho một id bình luận không tồn tại, khi tôi kiểm duyệt hoặc xóa nó, thì lệnh gọi trả về false. Nguồn: `MovieManager.ModerateCommentAsync` (`MovieManager.cs:489`), `MovieManager.DeleteCommentAsync` (`MovieManager.cs:502`).
- **AC-23.3** (success) Cho một bình luận có phản hồi, khi tôi xóa nó, thì các phản hồi của nó bị xóa cùng. Nguồn: `MovieManager.DeleteWithRepliesAsync` (`MovieManager.cs:516`).
- **AC-23.4** (boundary) Cho một phản hồi được đăng dưới một bình luận cha chưa duyệt, khi nó được gửi, thì bị từ chối, nên việc từ chối một bình luận cũng chặn các phản hồi mới cho nó. Nguồn: `MovieServiceTests.AddCommentAsync_InvalidReplyParent_Throws`; `MovieManager.cs:406`.
- **AC-23.5** (gap) Cho các thao tác kiểm duyệt ở trên, khi bộ test chạy, thì không có gì kiểm tra chúng: không test class nào gọi `ModerateCommentAsync` hay `DeleteCommentAsync` (không có unit test; e2e `admin-comment-moderation` bao phủ nó).

### US-25 Ghi đè hóa đơn

- As an Admin, I want to view and override an invoice's status when something goes wrong operationally, so that I can correct bookings outside the normal customer/gateway flow (the override is limited to constrained, atomic transitions and does not refund a Paid invoice). (Là Admin, tôi muốn xem và ghi đè trạng thái của một hóa đơn khi có sự cố vận hành, để sửa các đơn đặt vé ngoài luồng khách hàng/cổng thanh toán thông thường (việc ghi đè chỉ giới hạn ở các chuyển trạng thái có ràng buộc, nguyên tử, và không hoàn tiền cho hóa đơn Paid).)

- **AC-25.1** (success) Cho một hóa đơn Pending, khi tôi chuyển nó sang Cancelled, thì ghế được giải phóng và điểm đã dùng cùng tồn kho đồ ăn được hoàn lại. Nguồn: `InvoiceAdminManagerTests.UpdateStatus_PendingToCancelled_FreesSeatsAndRestoresReservations`.
- **AC-25.2** (success) Cho một hóa đơn Pending, khi tôi chuyển nó sang Paid, thì một dòng thanh toán được thêm và điểm tích lũy được cộng đúng một lần. Nguồn: `InvoiceAdminManagerTests.UpdateStatus_PendingToPaid_AddsPaymentRowAndAccruesLoyaltyOnce`.
- **AC-25.3** (boundary) Cho một hóa đơn Paid, khi tôi chuyển nó sang Cancelled, thì các vé của nó bị vô hiệu hóa nhưng điểm đã tiêu không được hoàn lại. Nguồn: `InvoiceAdminManagerTests.UpdateStatus_PaidToCancelled_DeactivatesTickets_ButDoesNotRefundPoints`.
- **AC-25.4** (error) Cho một hóa đơn đã đóng, khi tôi thử mở lại, thì bị từ chối và không có gì được ghi. Nguồn: `InvoiceAdminManagerTests.UpdateStatus_ReopeningAClosedInvoice_Throws_NoWrites`.
- **AC-25.5** (boundary) Cho hóa đơn thay đổi cùng lúc, khi tôi gửi, thì thay đổi thua sẽ ném lỗi và rollback. Nguồn: `InvoiceAdminManagerTests.UpdateStatus_LosesTheClaim_ThrowsAndRollsBack`.
- **AC-25.6** (success) Cho một hóa đơn Pending, khi tôi xóa nó, thì điểm được hoàn lại; xóa một hóa đơn Paid không hoàn lại gì. Nguồn: `InvoiceAdminManagerTests.Delete_PendingInvoice_RestoresPoints`, `Delete_PaidInvoice_DoesNotRestoreAnything`.

### US-26 Báo cáo

- As an Admin, I want to view revenue and sales/occupancy/KPI reports, so that I can track theater performance. (Là Admin, tôi muốn xem báo cáo doanh thu và bán hàng/tỷ lệ lấp đầy/KPI, để theo dõi hiệu quả hoạt động của rạp.)

- **AC-26.1** (success) Cho một khoảng ngày, khi tôi chạy báo cáo bán hàng theo ngày, phim hoặc phương thức thanh toán, thì doanh thu vé và doanh thu đồ ăn được tách riêng và các ngày trống được điền vào. Nguồn: `StaffReportTests.Sales_ByDay_SplitsTicketAndFood_AndFillsEmptyDays`, `Sales_ByPaymentMethod_UsesTenderNames`.
- **AC-26.2** (boundary) Cho một khoảng 92 ngày thì được chấp nhận, và 93 ngày trở lên thì bị từ chối với "The report range is limited to 92 days."; ngày kết thúc trước ngày bắt đầu cũng bị từ chối với "The end date must not be before the start date." Nguồn: `StaffReportManager.Sales.cs:11`, `:164-166`, `:160-163`. Test duy nhất là phía từ chối, `StaffReportTests.Sales_RangeOver92Days_IsRejected` (From cộng 92 ngày, tức khoảng 93 ngày tính cả hai đầu). Không test nào bao phủ trường hợp thành công ở đúng giới hạn 92 ngày hay trường hợp từ chối khi ngày kết thúc trước ngày bắt đầu.
- **AC-26.3** (error) Cho một rạp ngoài phạm vi của tôi, khi tôi yêu cầu nó, thì câu trả lời là 403; một phạm vi rỗng trả về báo cáo rỗng mà không truy vấn. Nguồn: `StaffReportTests.Sales_ScopedCallerRequestingAnotherTheater_Throws403Exception`, `Sales_EmptyScope_GetsEmptyReport_WithoutQuerying`.
- **AC-26.4** (boundary) Cho không có dữ liệu, khi tôi mở các KPI, thì mọi con số đều bằng không. Nguồn: `StaffReportTests.Kpis_NoData_ReturnsZeros`.
- **AC-26.5** (success) Cho một báo cáo, khi tôi xuất, thì CSV được dựng trong trình duyệt từ JSON; không có xuất từ phía server. Nguồn: `business-rules.md` mục 8 "CSV export is client-side only".

### US-27 Audit log (nhật ký kiểm toán)

- As an Admin, I want to view the audit log, so that I can trace who performed sensitive actions (price overrides, voids, compensation, gate scans, etc.). (Là Admin, tôi muốn xem audit log, để truy vết ai đã thực hiện các thao tác nhạy cảm (ghi đè giá, hủy, bồi thường, quét vé ở cổng, v.v.).)

- **AC-27.1** (success) Cho các mục audit, khi tôi mở log, thì chúng được liệt kê mới nhất trước, có thể lọc theo hành động, khoảng ngày, người thực hiện và rạp. Nguồn: `CinemaController.GetAuditLog` (`CinemaController.cs:2096-2101` phần summary và `[Authorize]`, `:2104-2126`); `StaffReportManager.GetAuditLogAsync` (`StaffReportManager.cs:26`).
- **AC-27.2** (error) Cho một rạp ngoài phạm vi của tôi, khi tôi lọc theo nó, thì câu trả lời là 403; bản thân endpoint bị giới hạn cho `RoleNames.Reporting` (Admin). Nguồn: `CinemaController.GetAuditLog` (`CinemaController.cs:2101`, kiểm tra phạm vi `:2109-2121`); `RoleNames.cs:33`.
- **AC-27.3** (success) Cho một lần quét vé ở cổng với bất kỳ kết quả nào, một lần ghi đè giá hoặc một lần chặn ghế, khi nó xảy ra, thì một dòng `AuditLog` tồn tại cho nó. Nguồn: `GateManagerTests.Log_Admitted_StagesOutcome_WithSnapshotAndRequestedShowTimeId`, `BoxOfficeTests.Sell_PriceOverrideByApprover_AppliesTheLowerPriceAndIsAudited`, `OperationsBoardAndIncidentTests.BlockSeat_ByApprover_DeactivatesSeat_ReturnsAffectedTickets_CancelsNothing_AndAudits`.
- **AC-27.4** (boundary) Cho một user, rạp hoặc thực thể được audit sau đó bị xóa, khi tôi mở log, thì dòng đó vẫn còn, vì bảng không có khóa ngoại. Nguồn: `docs/en/03-technical/database-schema.md` ("AuditLog (insert-only, no FKs by design)").

### US-28 Splash banner và mẫu thông báo

- As an Admin, I want to manage splash banners and notification templates, so that I can control customer-facing messaging without a code deploy. (Là Admin, tôi muốn quản lý splash banner và các mẫu thông báo, để kiểm soát nội dung hiển thị cho khách hàng mà không cần deploy code.)

- **AC-28.1** (success) Cho một tiêu đề, một URL ảnh và một khoảng ngày hợp lệ, khi tôi tạo một banner, thì nó được lưu với tiêu đề đã được cắt khoảng trắng và phần giờ trong ngày bị bỏ khỏi các ngày. Nguồn: `SplashBannerServiceTests.CreateAsync_TrimsTitleAndStripsTimeOfDay`.
- **AC-28.2** (error) Cho ngày kết thúc trước ngày bắt đầu, một URL ảnh để trống, hoặc một liên kết không phải URL http(s) tuyệt đối hay đường dẫn tương đối theo site, khi tôi lưu, thì bị từ chối (điều này chặn các liên kết `javascript:`). Nguồn: `SplashBannerServiceTests.CreateAsync_EndBeforeStart_Rejected`, `CreateAsync_BlankImageUrl_Rejected`, `CreateAsync_DisallowedLink_Rejected`.
- **AC-28.3** (error) Cho một id không tồn tại, khi tôi cập nhật một banner, thì thất bại dưới dạng not found. Nguồn: `SplashBannerServiceTests.UpdateAsync_MissingId_ThrowsKeyNotFound`.
- **AC-28.4** (success) Cho một mẫu, khi một xác nhận đặt vé được gửi, thì nó được render từ mẫu đã lưu với các placeholder `{{Token}}`. Nguồn: `TemplateRendererTests`, `TemplateManagerTests`, `BookingConfirmationTemplateTests`.

### US-29 Tài khoản người dùng và vai trò

- As an Admin, I want to create and manage staff/customer user accounts and assign roles, so that I control who has access to what. (Là Admin, tôi muốn tạo và quản lý tài khoản nhân viên/khách hàng và gán vai trò, để kiểm soát ai được truy cập vào cái gì.)

- **AC-29.1** (success) Cho một vai trò gắn với rạp và một rạp hợp lệ, khi tôi tạo hoặc cập nhật một user, thì rạp được giữ lại; với bất kỳ vai trò nào khác, rạp bị ép về không có. Nguồn: `AuthUserTheaterTests.CreateUser_TheaterRoleWithValidTheater_KeepsTheater`, `CreateUser_NonTheaterRole_ForcesTheaterNull`.
- **AC-29.2** (error) Cho một vai trò gắn với rạp mà không có rạp, hoặc một rạp không tồn tại, khi tôi lưu, thì thất bại với "A theater is required for the {role} role." hoặc "Theater not found." Nguồn: `AuthUserTheaterTests.CreateUser_TheaterRoleWithoutTheater_Throws`, `CreateUser_TheaterRoleWithUnknownTheater_Throws`; `AuthManager.cs:669`, `:707`.
- **AC-29.3** (error) Cho một email hoặc số điện thoại đã được dùng, khi tôi tạo một user, thì thất bại. Nguồn: `AuthManager.cs:582`, `:615` (`CreateUserAsync`).
- **AC-29.4** (boundary) Cho Admin đang hoạt động duy nhất, khi tôi hạ vai trò, vô hiệu hóa hoặc xóa tài khoản đó, thì thất bại với "Cannot remove, demote or deactivate the last active administrator."; khi còn một Admin đang hoạt động khác, việc xóa là xóa mềm (đặt Inactive). Nguồn: `AuthServiceTests.DeleteUser_LastActiveAdmin_Throws_AndStaysActive`, `UpdateUser_DemotingLastActiveAdmin_Throws`, `DeleteUser_AdminWhenAnotherAdminExists_SoftDeletes`; `AuthManager.cs:706` (`EnsureAnotherActiveAdminRemainsAsync`).
- **AC-29.5** (boundary) Cho một tài khoản đã bị vô hiệu hóa, khi token cũ của nó được xuất trình, thì bị từ chối với 401 ở request kế tiếp (`TokenRevalidator` kiểm tra lại trạng thái, vai trò, rạp và credential stamp). Nguồn: `business-rules.md` mục 6 "Only Active accounts sign in"; `TokenRevalidator.cs`.
- **AC-29.6** (success) Cho tôi tạo một user với tư cách Admin, khi tôi lưu, thì tài khoản đã được xác nhận email và có thể đăng nhập bằng mật khẩu tôi đặt (không có email xác nhận nào liên quan). Nguồn: `AuthUserTheaterTests.CreateUser_ByAdmin_IsEmailConfirmed_SoTheAccountCanSignIn`.

## Nằm ngoài phạm vi một cách tường minh (đừng lên kế hoạch như thể chúng tồn tại)

- Không ai — Customer, TheaterStaff hay Admin — có thể hoàn tiền hoặc đảo ngược trạng thái tài chính của một hóa đơn `Paid`. Một hóa đơn `Paid` chỉ có thể bị hủy/ghi đè qua việc cập nhật trạng thái bị ràng buộc của admin, thao tác này không đảo ngược khoản điểm đã tiêu và không chạm tới cổng thanh toán nào.
- Không vai trò nào có thể xuất báo cáo thành file do server tạo — việc tạo CSV diễn ra ở phía client trong giao diện Admin từ cùng JSON mà các endpoint báo cáo trả về.
- Không có lập lịch ca/roster và không có PIN ghi đè của quản lý: việc chặn/mở chặn một ghế hoặc phòng, và ghi đè giá tại POS, yêu cầu trực tiếp vai trò `Approvers` (Admin), không có PIN tự phục vụ hay màn hình roster nào.
