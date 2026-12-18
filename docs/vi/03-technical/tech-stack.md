# Công nghệ sử dụng (Tech Stack)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/tech-stack.md)

> Mục đích: Ngôn ngữ, framework và các thư viện chính kèm phiên bản.
> Nguồn: cinemabe/**/*.csproj, cinemafe/package.json
> Rà soát lần cuối: 2026-11-12

## Backend (`cinemabe/`)

| Lĩnh vực | Thư viện | Phiên bản |
|---|---|---|
| Ngôn ngữ/runtime | C# / .NET | 9 |
| Web | ASP.NET Core | 9 |
| Xác thực | Microsoft.AspNetCore.Authentication.JwtBearer | 9.0.0 |
| Real-time | `Microsoft.AspNetCore.SignalR` (package host phía server trong `Cinema.Service.WebApiHost.csproj`; SignalR đã tích hợp sẵn trong ASP.NET Core 9, nên đây là package tương thích cũ) | 1.2.0 |
| Tài liệu API | NSwag.AspNetCore | 14.2.0 |
| ORM | Microsoft.EntityFrameworkCore.SqlServer / .Design | 9.0.0 |
| JWT | System.IdentityModel.Tokens.Jwt | 8.3.3 |
| Logging | Serilog / Serilog.AspNetCore | 4.2.0 / 9.0.0 |
| Logging sinks | Serilog.Sinks.Console / .Sinks.File / .Enrichers.Thread | 6.0.0 / 6.0.0 / 4.0.0 |
| Google OAuth | Google.Apis.Auth | 1.75.0 |
| Mã QR | QRCoder | 1.6.0 |
| Caching | Microsoft.Extensions.Caching.Memory | 9.0.0 |
| Kiểm thử | xUnit | 2.9.2 |
| Kiểm thử | Moq | 4.20.72 |
| Kiểm thử | FluentAssertions | 7.2.0 |
| Kiểm thử | coverlet.collector | 6.0.2 |

Không có `Directory.Packages.props` tập trung — phiên bản được ghim riêng trong từng `.csproj`.

_Chỉ liệt kê các thư viện chính. Còn tham chiếu thêm: Newtonsoft.Json 13.0.3, Microsoft.Extensions.Http 9.0.0, Microsoft.Extensions.Diagnostics.HealthChecks.EntityFrameworkCore 9.0.0, Serilog.Settings.Configuration 9.0.0, và cho test là Microsoft.AspNetCore.Mvc.Testing 9.0.0, Microsoft.NET.Test.Sdk 17.12.0, xunit.runner.visualstudio 2.8.2._

## Frontend (`cinemafe/`)

| Lĩnh vực | Thư viện | Phiên bản |
|---|---|---|
| Framework | Angular (core/common/forms/router/animations/cdk/material/platform-browser) | 21.2.x |
| State | NgRx (`@ngrx/store`, `@ngrx/effects`, `@ngrx/store-devtools`) | 21.1.0 |
| Real-time | `@microsoft/signalr` | 10.0.0 |
| i18n | `@ngx-translate/core` + `@ngx-translate/http-loader` | 18.0.0 |
| Bảng dữ liệu | `@swimlane/ngx-datatable` | 25.1.0 |
| Biểu tượng | `@ngneat/svg-icon` | 8.0.0 |
| Mã QR | `qrcode` | ^1.5.4 |
| Typings mã QR | `@types/qrcode` | ^1.5.6 |
| Reactive | rxjs | ~7.8.0 |
| Ngôn ngữ | TypeScript | ~5.9.2 |
| Kiểm thử | Vitest (`@angular/build:unit-test`) | 4.x |
| Lint/format | ESLint 9 + angular-eslint 21, Prettier | 3.8 |
| Build thư viện | ng-packagr | 21 |

Yêu cầu Node >= 22.12.0 (xem `.nvmrc`; Node mặc định của hệ thống là v14 — hãy đặt thư mục `%APPDATA%\nvm\v22.12.0` vào `PATH`; không bao giờ chạy `nvm use` trên Windows, vì nó bật hộp thoại UAC).

## Dùng chung (Cross-cutting)

| Lĩnh vực | Công cụ |
|---|---|
| Cơ sở dữ liệu | SQL Server 2019+ / Express (mặc định khi dev là `.\SQLEXPRESS`, db `Cinema`) |
| Quản lý schema | Script SQL viết tay (`cinemabe/sql/create_db.sql`, `upgrade_db.sql`); không thêm EF Core migration mới kể từ `InitialBaseline` (cái cuối cùng đã bị xóa ở `7065d9c`) — xem [`ADR-0003`](../04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md) |
| CI | GitHub Actions (`.github/workflows/ci.yml`) — build+test backend, lint+test+build frontend, build Docker image, DB upgrade harness (bộ e2e Playwright chạy local, không chạy trong CI) |
| Test thanh toán khi dev | ngrok (tunnel nhận IPN của VNPay sandbox) |
