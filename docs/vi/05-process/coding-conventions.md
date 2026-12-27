# Quy ước lập trình

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/coding-conventions.md)

> Mục đích: Các quy ước lập trình được ép buộc và quan sát được cho backend và frontend.
> Nguồn: E:\cinema\CLAUDE.md, E:\cinema\cinemabe\.editorconfig, E:\cinema\cinemafe\eslint.config.js, E:\cinema\cinemafe\.editorconfig, E:\cinema\cinemafe\.prettierrc
> Rà soát lần cuối: 2026-11-12

Phần lớn quy ước trong repo này được ghi trong `AGENTS.md` ở thư mục gốc repo (được `CLAUDE.md` import). Trang này trích dẫn
trực tiếp các quy ước đó và bổ sung những gì được ép buộc bởi các file cấu hình mà `CLAUDE.md` không nêu rõ.

## Đã được ghi trong CLAUDE.md (trích dẫn, không suy ra lại)

| Quy tắc | Vị trí trong AGENTS.md |
|---|---|
| Luôn dùng block statement `{ }`, không bao giờ viết thân control-flow một dòng | "Policy" / "Conventions that differ from defaults" |
| Không bao giờ thêm controller thứ 4 — giữ ở `CinemaController`, `IdentityController`, `PaymentController` | "Policy" / "Conventions that differ from defaults" |
| Không dùng partial controller file — một `CinemaController.cs` duy nhất với các khối `#region` | "Policy" / "Conventions that differ from defaults" |
| Hướng phụ thuộc giữa các tầng — tầng số cao hơn (`1-Service` > `2-Business` > `3-Data` > `4-Foundation`) không bao giờ được tham chiếu một tầng số cao hơn từ tầng thấp hơn (ngoại lệ duy nhất: `Cinema.Data` -> `Cinema.Business.Contracts` cho `ITokenService`, ADR-0001) | "Policy" |
| Controller dùng mẫu try/catch + `LogProvider.Current` (`{GetType().Name}.{Method} being awakened…` khi vào, `Fatal` khi có exception, `StatusCode(500, e.Message)`) | "Policy" / "Conventions that differ from defaults" |
| Mọi endpoint danh sách/tìm kiếm nhận `PagingSearchDTO` trong body qua POST, trả `DefaultSearchResults<T>`; bộ lọc qua `search.Filters.GetGuid("key")` v.v. | "Policy" / "Conventions that differ from defaults" |
| Hiệu quả truy vấn: `AsNoTracking()` cho các lần đọc, tránh N+1, chỉ project các cột cần, lọc/đếm/phân trang ở DB | "Conventions that differ from defaults" |
| Không sửa tay các file do NSwag sinh (`Cinema.Service.Clients/**`, `*-http.service.ts`) | "Policy" / "Conventions that differ from defaults" |
| Ánh xạ datetime — entity mới tự động nhận SQL `datetime` (không phải `datetime2`) | "Conventions that differ from defaults" |
| Thay đổi schema đi qua `create_db.sql`/`upgrade_db.sql` sửa tay, không bao giờ `dotnet ef migrations add` (quy tắc trong memory của người dùng, nhất quán với thực tế repo hiện tại) | — (quy tắc memory; cũng được ghi trong `CLAUDE.md` gốc) |
| Dùng `nameof(X)` thay cho chuỗi literal gõ tay khi chuỗi đó nhằm khớp với tên type/class/method (quy tắc memory của người dùng) | — |
| Các tra cứu enum→nhãn của NSwag thuộc về `cinema.model.ts` của `CinemaLib`, không bao giờ inline trong feature component (quy tắc memory của người dùng) | — |
| UI dùng chung cho từ 2 app Angular trở lên thuộc về một component `CinemaLib` có thể cấu hình, không bao giờ copy-paste (quy tắc memory của người dùng) | — |
| Một bảng `AuditLog` dùng chung duy nhất cho mọi nhu cầu logging, không bao giờ tạo bảng mới theo từng tính năng | "Policy" / "Conventions that differ from defaults" |

## Từ `.editorconfig` (`cinemabe/.editorconfig`) — không được nhắc trong CLAUDE.md

```ini
root = true
[*]
charset = utf-8
end_of_line = crlf
insert_final_newline = true
trim_trailing_whitespace = true
indent_style = space

[*.cs]
indent_size = 4
csharp_style_namespace_declarations = file_scoped:suggestion
csharp_style_var_when_type_is_apparent = true:suggestion
dotnet_sort_system_directives_first = true
dotnet_style_require_accessibility_modifiers = for_non_interface_members:suggestion

[*.{json,yml,yaml,csproj,props}]
indent_size = 2

[*.sql]
indent_size = 4

# last section of the real file (excerpt): xUnit names are Method_Scenario_Expected
[**/*Tests/**.cs]
dotnet_diagnostic.CA1707.severity = none
```

- Kết thúc dòng là **CRLF**, UTF-8, có dòng trống cuối file và cắt khoảng trắng thừa ở cuối dòng, trên toàn repo.
- File C#: thụt lề 4 dấu cách, ưu tiên **namespace dạng file-scoped**, ưu tiên `var` khi kiểu
  hiển nhiên từ vế phải, các `using System.*` xếp lên đầu, bắt buộc có access modifier
  tường minh trên các thành viên không thuộc interface.
- JSON/YAML/csproj/props: thụt lề 2 dấu cách. SQL: thụt lề 4 dấu cách.

Định dạng frontend: `cinemafe/.editorconfig` đặt UTF-8, thụt lề 2 dấu cách, dòng trống cuối file và cắt khoảng trắng thừa cho mọi file, dấu nháy đơn cho `*.ts` (cùng gợi ý IntelliJ `ij_typescript_use_double_quotes = false`), và tắt giới hạn độ dài dòng cùng việc cắt khoảng trắng cho `*.md`. `cinemafe/.prettierrc` đặt `printWidth` 100, `singleQuote` true và parser `angular` cho `*.html`. `prettier` là devDependency (`cinemafe/package.json`) nhưng không có npm script hay bước CI nào chạy nó, nên cả hai file chỉ đóng vai trò thiết lập IDE/editor; CI chỉ ép ESLint (bên dưới).

## Từ `cinemafe/eslint.config.js` — không được nhắc trong CLAUDE.md

- Flat config (`tseslint.config(...)`), mở rộng `eslint:recommended`, `typescript-eslint:recommended`,
  và `angular-eslint` (`tsRecommended` cho `.ts`, `templateRecommended` + `templateAccessibility`
  cho `.html`).
- Bị bỏ qua hoàn toàn: `dist/**`, `out-tsc/**`, `coverage/**`, `node_modules/**`, `.angular/**`, `**/*.spec.ts`.
- Cũng bị bỏ qua (được sinh tự động, không bao giờ sửa tay): `projects/CinemaLib/src/lib/services/*-http.service.ts`
  (NSwag) và `projects/CinemaLib/src/lib/svg/**` (barrel icon từ `npm run generate-icons`).
- Tiền tố selector của component/directive được ép buộc: `app`, `cl`, `staff` (component, kebab-case) và
  `app`, `cl`, `staff`, `cinema` (attribute directive, camelCase; `cinema` bao gồm `cinemaDragScroll` và `cinemaThousands` cũ).
- **Chính sách mức độ nghiêm trọng** (có chú thích tường minh trong file): linting được đưa vào một
  codebase đã có sẵn với một tồn đọng lớn các vi phạm từ trước (số lượng hiện tại theo từng luật nằm trong bảng cổng chất lượng của `deployment.md`; các số trong chú thích của chính file đã cũ). Các luật đã được đưa về 0 là `error`; các luật có
  tồn đọng là "một đợt refactor riêng" được giữ ở `warn` để CI vẫn có ý nghĩa mà không bị
  đỏ vĩnh viễn:
  - `warn`: `@angular-eslint/template/prefer-control-flow` (`*ngIf`/`*ngFor` → `@if`/`@for`),
    `@angular-eslint/template/label-has-associated-control` (a11y),
    `@angular-eslint/prefer-inject` (constructor DI → `inject()`),
    `@typescript-eslint/no-explicit-any` (dựa vào nhiều ở ranh giới NSwag/store),
    `@angular-eslint/prefer-standalone` (cả hai app shell đều `standalone: false` theo thiết kế),
    `@angular-eslint/template/click-events-have-key-events`,
    `@angular-eslint/template/interactive-supports-focus`,
    `@angular-eslint/template/no-negated-async` (7 chỗ — việc viết lại không tương đương về hành vi
    ở mọi nơi; xem chú thích của file).
  - `error`: mọi thứ còn lại trong các bộ luật được mở rộng, cộng `@typescript-eslint/no-unused-vars`
    (với `argsIgnorePattern`/`varsIgnorePattern: '^_'`, `caughtErrors: 'none'`, `ignoreRestSiblings: true`
    để cho phép `const { secret, ...rest } = obj`).
  - Mọi luật giờ đều ở mức `error`: toàn bộ tồn đọng mà các luật mức warn từng giữ (cao nhất là 1.378 cảnh báo) đã được xử lý hết,
    nên không chỗ nào trong workspace được phép phát cảnh báo.
- Có đúng một ngoại lệ, ghi rõ trong `eslint.config.js`: `@angular-eslint/prefer-standalone` được tắt (`off`) cho
  `projects/CinemaAdmin/src/app/features/modules/**`. Các trang đó được khai báo bởi `OverviewModule`,
  `TheatersModule`, `ShowTimesModule`, `OperationsModule` và `CatalogAdminModule` để `SharedModule` chỉ được liệt kê một lần và mọi trang thừa hưởng nó;
  standalone không có cơ chế tương đương, vì một standalone component chỉ đọc `imports` của chính nó. Luật vẫn bật
  cho ba app shell, CinemaUser, CinemaStaff và CinemaLib — những nơi standalone và phải giữ standalone.
- CI (`.github/workflows/ci.yml`) chạy `npm run lint:ci` (`eslint . --max-warnings 0`): bất kỳ vi phạm nào cũng làm fail build.
  Một luật trở nên ồn ào là chuyện để bàn về chính luật đó — đưa lại ngưỡng `--max-warnings` chính là cách tồn đọng quay về lần trước.

Xem đoạn Định dạng frontend ở trên cho `cinemafe/.editorconfig` và `cinemafe/.prettierrc`.
