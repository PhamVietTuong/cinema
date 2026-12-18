# Kịch bản cho người điều phối

> Purpose: Hướng dẫn từng bước người điều phối thực hiện một buổi thử nghiệm: chuẩn bị dữ liệu, lời thoại, quy tắc không gợi ý, cách xử lý tình huống, ghi chép và dọn dữ liệu, để mọi người tham gia được đối xử như nhau.
> Sources: `plan.md`, `participant-handout.md`, `observation-sheet.md`, `sus-form.md`
> Last reviewed: 2026-12-15

## 1. Chuẩn bị trước cả đợt (một lần)

| Việc | Kiểm tra |
|---|---|
| Có bản chạy truy cập được từ thiết bị của người tham gia (server staging hoặc tunnel) | Mở địa chỉ từ một điện thoại không phải máy của bạn |
| Tài khoản thử: 1 khách mẫu, 1 nhân viên quầy (có thể bán và soát vé), 1 quản trị | Đăng nhập thử từng tài khoản. Tài khoản chỉ dùng cho thử nghiệm |
| Cổng thanh toán thử hoạt động | Đặt thử một vé và thanh toán xong, thấy vé có mã QR. Với VNPay thử cần địa chỉ IPN khớp địa chỉ server |
| **Dữ liệu cho tác vụ**: phim "[TÊN PHIM]" đang chiếu; có **suất tối mai** còn ghế liền kề; có **suất 19:00 hôm nay** ở rạp của tài khoản nhân viên; phòng 1 trống lúc 21:30 ngày mai; đã có doanh thu tuần trước (nếu cần cho A2, ghi sẵn con số đúng từ báo cáo) | Tự làm thử từng thẻ một lần (không tính vào số liệu) |
| In hoặc mở sẵn: `participant-handout.md`, `sus-form.md`, `observation-sheet.md` (một bản mỗi người) | |
| Đồng hồ bấm giờ | |

Chọn **một tên phim** và dùng cho mọi người, để số liệu so sánh được. Ghi vào các thẻ C2 và A1.

## 2. Trước mỗi buổi (5 phút)

1. Dọn dữ liệu của người trước (mục 6). Mỗi người bắt đầu từ cùng một tình trạng.
2. Mở trình duyệt ở trang chủ, đã **đăng xuất**. Dùng cửa sổ riêng tư hoặc xóa cookie.
3. Điền mã người tham gia, nhóm, vòng, thiết bị lên phiếu quan sát.
4. Bật ghi âm/quay màn hình **chỉ khi người tham gia đồng ý bằng văn bản**; mặc định không ghi.

## 3. Trong buổi: lời thoại

1. Đọc "Phần 1. Giới thiệu" của tờ hướng dẫn, đúng nguyên văn. Xin đồng ý tham gia **bằng văn bản**: người tham gia ký phiếu đồng ý (ghi mã, không cần ghi tên đầy đủ) hoặc tick trên Google Form. Đồng ý bằng lời không đủ làm bằng chứng.
2. Hỏi 5 câu ở "Phần 2" và ghi vào `data/participants.csv` (không hỏi tên).
3. Với mỗi tác vụ: đưa thẻ, nói "Bạn có thể bắt đầu khi sẵn sàng", **bấm giờ khi họ bắt đầu thao tác**. Dừng giờ khi tiêu chí thành công đã đạt, hoặc khi họ nói "xong", hoặc khi hết giờ.
4. Sau tác vụ cuối, đưa phiếu `sus-form.md` để họ tự điền. Không giải thích câu hỏi ngoài việc đọc lại đúng chữ.
5. Hỏi hai câu mở và ghi gần nguyên văn. Cảm ơn.

## 4. Quy tắc không gợi ý (quan trọng nhất)

Chỉ số "tỉ lệ thành công" chỉ có nghĩa nếu bạn không giúp.

| Tình huống | Bạn nói hoặc làm | Ghi vào phiếu |
|---|---|---|
| Họ hỏi "Bấm ở đâu?", "Có phải bấm cái này không?" | "Bạn cứ làm như bạn thấy hợp lý." | không ghi gợi ý |
| Họ im lặng quá 30 giây | "Bạn đang nghĩ gì vậy?" | không ghi gợi ý |
| Họ sai hướng và quay lại | Không can thiệp | cộng 1 vào "số lần sai" |
| Họ mắc kẹt hơn 2 phút và nói họ không làm được | Hỏi "Bạn muốn bỏ qua việc này hay thử tiếp?" | nếu bỏ qua: "Hoàn thành = N" |
| Họ mắc kẹt, bạn buộc phải nói chỗ bấm để họ tiếp tục sang việc sau | Nói đúng một câu chỉ chỗ bấm | **"Có gợi ý = Y"**; việc này tính là **không thành công** |
| Lỗi do hệ thống (trang lỗi, server chậm) không phải do thiết kế | Ghi rõ là lỗi hệ thống, làm lại việc đó một lần | ghi chú "lỗi hệ thống"; báo lại cho nhóm phát triển, loại khỏi tỉ lệ thành công nếu lỗi chắc chắn không liên quan đến giao diện |

Không bao giờ: chỉ trỏ, dùng tên nút ("bạn bấm Thanh toán"), cười hay thở dài khi họ sai, nói "đúng rồi" hoặc "sai rồi" trong lúc họ làm.

## 5. Tiêu chí thành công từng tác vụ

| Tác vụ | Thành công khi | Giới hạn giờ |
|---|---|---|
| C1 | Đang ở danh sách phim đang chiếu sau khi đã đăng nhập hoặc đăng ký xong | 5 phút |
| C2 | Nói đúng độ tuổi phim **và** nêu đúng một suất tối mai | 5 phút |
| C3 | Hai ghế liền kề đã được chọn và trang tóm tắt hiển thị đúng hai ghế đó | 5 phút |
| C4 | Hóa đơn ở trạng thái đã thanh toán và họ mở được vé điện tử có mã QR | 5 phút |
| C5 | Mở lại được vé điện tử từ lịch sử đặt vé | 5 phút |
| S1 | Hóa đơn đã thanh toán đúng 2 vé suất 19:00 **và** họ nói đúng tiền thối (500.000 trừ tổng tiền hiển thị) | 10 phút |
| S2 | Màn hình soát vé báo vé hợp lệ (cho vào) | 5 phút |
| S3 | Tìm đúng vé theo mã hóa đơn | 5 phút |
| A1 | Suất 21:30 ngày mai ở phòng 1 xuất hiện trong danh sách | 10 phút |
| A2 | Đọc đúng số liệu tuần trước (số bạn đã ghi sẵn) | 5 phút |

## 6. Sau mỗi buổi: dọn dữ liệu và nhập số liệu

1. Hủy hoặc xóa các hóa đơn thử, tài khoản khách người tham gia vừa tạo, suất chiếu 21:30 vừa thêm (qua trang quản trị) để buổi sau bắt đầu giống nhau. Ghi vé cho thẻ S2 và S3 làm lại nếu đã dùng.
2. Trả lại ghế đã giữ (hóa đơn đang chờ sẽ tự hủy sau 15 phút, nhưng nên dọn ngay).
3. Nhập vào `data/task-results.csv` (một dòng mỗi tác vụ) và `data/sus.csv` ngay trong ngày, khi còn nhớ. Kiểm tra bằng `python analyze.py data`.
4. Ghi các điểm đau vào `report.md` mục "Findings".
5. Lưu bằng chứng gốc trong ngày: chụp phiếu đồng ý (che tên), phiếu quan sát, phiếu SUS (hoặc xuất dòng Google Form) vào thư mục Drive `P__-round__/` như `evidence-index.md` mô tả; thêm một dòng vào bảng của `evidence-index.md` và ghi đường dẫn thư mục vào mục "Bằng chứng gốc" của biên bản. Xin người tham gia ký tắt xác nhận biên bản.

## 7. Số người cần có cho Mức 5

| Nhóm | Vòng 1 | Vòng 2 | Tối thiểu cả đợt |
|---|---|---|---|
| A. Khách hàng | 4 | 4 | 8 |
| B. Nhân viên quầy/soát vé | 1 | 1 | 2 |
| C. Quản trị | 1 | 0 | 1 |
| **Tổng** | **6** | **5** | **11** (vòng 2 dùng người khác với vòng 1) |

Đặt thêm 1-2 người dự phòng vì có người hủy. Ghi cách tìm từng người (nguồn) vào `data/participants.csv` hay ghi chú riêng, và nêu rõ ai không thuộc lớp hay nhóm dự án.

## 8. Giữa hai vòng

1. Sau vòng 1 chạy `python analyze.py data`. Liệt kê các điểm đau theo số người gặp phải.
2. Sửa các điểm đau xếp đầu (gắn mỗi thay đổi với một commit). **Không sửa riêng cho các tác vụ trong thẻ** bằng cách thêm gợi ý trên giao diện chỉ để tăng điểm: sửa cho người dùng thật.
3. Triển khai bản sửa lên server, kiểm tra lại bằng chính các thẻ tác vụ.
4. Vòng 2 dùng **cùng thẻ, cùng phiếu, cùng quy tắc**, người tham gia khác.
5. Điền `report.md` với số liệu hai vòng và so sánh.
