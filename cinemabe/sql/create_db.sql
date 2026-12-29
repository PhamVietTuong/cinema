-- ============================================================
-- create_db.sql  --  Fresh database creation
-- Run this on a new SQL Server instance to set up Cinema DB
-- Tables are ordered so every FK references a table already created above it
-- (no deferred ALTER TABLE block needed).
-- ============================================================

-- ── Drop existing tables (idempotent re-run) ──────────────────────────────────
-- Reverse of the creation order below, so every table is dropped before any
-- table it references (FK target) — otherwise SQL Server refuses the drop.
IF OBJECT_ID('dbo.__EFMigrationsHistory', 'U') IS NOT NULL
DROP TABLE dbo.__EFMigrationsHistory;
-- legacy (removed staff features: time clock, tasks, roster/shift scheduling)
IF OBJECT_ID('dbo.StaffTask', 'U') IS NOT NULL
DROP TABLE dbo.StaffTask;
IF OBJECT_ID('dbo.TimeClockEntry', 'U') IS NOT NULL
DROP TABLE dbo.TimeClockEntry;
IF OBJECT_ID('dbo.StaffShift', 'U') IS NOT NULL
DROP TABLE dbo.StaffShift;
-- legacy (removed staff features: checklists)
IF OBJECT_ID('dbo.ChecklistRunItem', 'U') IS NOT NULL
DROP TABLE dbo.ChecklistRunItem;
IF OBJECT_ID('dbo.ChecklistRun', 'U') IS NOT NULL
DROP TABLE dbo.ChecklistRun;
IF OBJECT_ID('dbo.ChecklistTemplateItem', 'U') IS NOT NULL
DROP TABLE dbo.ChecklistTemplateItem;
IF OBJECT_ID('dbo.ChecklistTemplate', 'U') IS NOT NULL
DROP TABLE dbo.ChecklistTemplate;
IF OBJECT_ID('dbo.Incident', 'U') IS NOT NULL
DROP TABLE dbo.Incident;
-- legacy (removed staff features: customer service / complaints)
IF OBJECT_ID('dbo.Complaint', 'U') IS NOT NULL
DROP TABLE dbo.Complaint;
-- legacy (removed staff roles)
IF OBJECT_ID('dbo.UserTheater', 'U') IS NOT NULL
DROP TABLE dbo.UserTheater;
-- legacy (removed staff features: cash close / drawer)
IF OBJECT_ID('dbo.CashMovement', 'U') IS NOT NULL
DROP TABLE dbo.CashMovement;
IF OBJECT_ID('dbo.CashDrawerSession', 'U') IS NOT NULL
DROP TABLE dbo.CashDrawerSession;
-- P4 box office
IF OBJECT_ID('dbo.InvoicePayment', 'U') IS NOT NULL
DROP TABLE dbo.InvoicePayment;
IF OBJECT_ID('dbo.AuditLog', 'U') IS NOT NULL
DROP TABLE dbo.AuditLog;
-- legacy (removed staff features: storage plans)
IF OBJECT_ID('dbo.StoragePlanItem', 'U') IS NOT NULL
DROP TABLE dbo.StoragePlanItem;
IF OBJECT_ID('dbo.StoragePlan', 'U') IS NOT NULL
DROP TABLE dbo.StoragePlan;
IF OBJECT_ID('dbo.StockMovement', 'U') IS NOT NULL
DROP TABLE dbo.StockMovement;
IF OBJECT_ID('dbo.ComboItem', 'U') IS NOT NULL
DROP TABLE dbo.ComboItem;
IF OBJECT_ID('dbo.GiftCard', 'U') IS NOT NULL -- retired table: a re-run on an older database still removes it
DROP TABLE dbo.GiftCard;
IF OBJECT_ID('dbo.LoyaltySetting', 'U') IS NOT NULL
DROP TABLE dbo.LoyaltySetting;
IF OBJECT_ID('dbo.ReminderLog', 'U') IS NOT NULL
DROP TABLE dbo.ReminderLog;
IF OBJECT_ID('dbo.RoomTypePatronCategoryPrice', 'U') IS NOT NULL
DROP TABLE dbo.RoomTypePatronCategoryPrice;
IF OBJECT_ID('dbo.HolidayTimeSlotPrice', 'U') IS NOT NULL
DROP TABLE dbo.HolidayTimeSlotPrice;
IF OBJECT_ID('dbo.TicketPrice', 'U') IS NOT NULL
DROP TABLE dbo.TicketPrice;
IF OBJECT_ID('dbo.TimeSlot', 'U') IS NOT NULL
DROP TABLE dbo.TimeSlot;
IF OBJECT_ID('dbo.InvoiceTicket', 'U') IS NOT NULL
DROP TABLE dbo.InvoiceTicket;
IF OBJECT_ID('dbo.InvoiceFoodAndDrink', 'U') IS NOT NULL
DROP TABLE dbo.InvoiceFoodAndDrink;
IF OBJECT_ID('dbo.ShowTimeRoom', 'U') IS NOT NULL
DROP TABLE dbo.ShowTimeRoom;
IF OBJECT_ID('dbo.Invoice', 'U') IS NOT NULL
DROP TABLE dbo.Invoice;
IF OBJECT_ID('dbo.PromotionProgramSchedule', 'U') IS NOT NULL
DROP TABLE dbo.PromotionProgramSchedule;
IF OBJECT_ID('dbo.PromotionProgramPrice', 'U') IS NOT NULL
DROP TABLE dbo.PromotionProgramPrice;
IF OBJECT_ID('dbo.PromotionProgram', 'U') IS NOT NULL
DROP TABLE dbo.PromotionProgram;
IF OBJECT_ID('dbo.Evaluation', 'U') IS NOT NULL
DROP TABLE dbo.Evaluation;
IF OBJECT_ID('dbo.Comment', 'U') IS NOT NULL
DROP TABLE dbo.Comment;
IF OBJECT_ID('dbo.Seat', 'U') IS NOT NULL
DROP TABLE dbo.Seat;
IF OBJECT_ID('dbo.ShowTime', 'U') IS NOT NULL
DROP TABLE dbo.ShowTime;
IF OBJECT_ID('dbo.MovieCredit', 'U') IS NOT NULL
DROP TABLE dbo.MovieCredit;
IF OBJECT_ID('dbo.SplashBanner', 'U') IS NOT NULL
DROP TABLE dbo.SplashBanner;
IF OBJECT_ID('dbo.MovieTypeDetail', 'U') IS NOT NULL
DROP TABLE dbo.MovieTypeDetail;
IF OBJECT_ID('dbo.User', 'U') IS NOT NULL
DROP TABLE dbo.[User];
IF OBJECT_ID('dbo.Room', 'U') IS NOT NULL
DROP TABLE dbo.Room;
IF OBJECT_ID('dbo.Movie', 'U') IS NOT NULL
DROP TABLE dbo.Movie;
IF OBJECT_ID('dbo.FoodAndDrink', 'U') IS NOT NULL
DROP TABLE dbo.FoodAndDrink;
IF OBJECT_ID('dbo.PatronCategory', 'U') IS NOT NULL
DROP TABLE dbo.PatronCategory;
IF OBJECT_ID('dbo.SeatType', 'U') IS NOT NULL
DROP TABLE dbo.SeatType;
IF OBJECT_ID('dbo.RoomType', 'U') IS NOT NULL
DROP TABLE dbo.RoomType;
IF OBJECT_ID('dbo.Theater', 'U') IS NOT NULL
DROP TABLE dbo.Theater;
IF OBJECT_ID('dbo.UserType', 'U') IS NOT NULL
DROP TABLE dbo.UserType;
IF OBJECT_ID('dbo.News', 'U') IS NOT NULL
DROP TABLE dbo.News;
IF OBJECT_ID('dbo.Person', 'U') IS NOT NULL
DROP TABLE dbo.Person;
IF OBJECT_ID('dbo.MovieType', 'U') IS NOT NULL
DROP TABLE dbo.MovieType;
IF OBJECT_ID('dbo.MemberShip', 'U') IS NOT NULL
DROP TABLE dbo.MemberShip;
IF OBJECT_ID('dbo.Holiday', 'U') IS NOT NULL
DROP TABLE dbo.Holiday;
IF OBJECT_ID('dbo.AgeRestriction', 'U') IS NOT NULL
DROP TABLE dbo.AgeRestriction;

CREATE TABLE [AgeRestriction] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Code] nvarchar(max) NOT NULL,
    [Description] nvarchar(max) NOT NULL,
    [MinAge] int NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_AgeRestriction] PRIMARY KEY ([Id])
);

CREATE TABLE [Holiday] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(max) NOT NULL,
    [Date] date NOT NULL,
    [PriceMultiplier] float NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Holiday] PRIMARY KEY ([Id])
);

CREATE TABLE [MemberShip] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(max) NOT NULL,
    [MinPoints] int NOT NULL,
    [MaxPoints] int NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_MemberShip] PRIMARY KEY ([Id])
);

CREATE TABLE [MovieType] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(max) NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_MovieType] PRIMARY KEY ([Id])
);

CREATE TABLE [News] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Title] nvarchar(max) NOT NULL,
    [Content] nvarchar(max) NOT NULL,
    [ThumbnailUrl] nvarchar(max) NULL,
    [Author] nvarchar(max) NULL,
    [IsPublished] bit NOT NULL,
    [PublishedAt] datetime NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_News] PRIMARY KEY ([Id])
);

CREATE TABLE [UserType] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(max) NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_UserType] PRIMARY KEY ([Id])
);

CREATE TABLE [Theater] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(200) NOT NULL,
    [Address] nvarchar(500) NOT NULL,
    [City] nvarchar(100) NOT NULL,
    [Phone] nvarchar(max) NULL,
    [Email] nvarchar(max) NULL,
    [ImageUrl] nvarchar(max) NULL,
    [IsActive] bit NOT NULL,
    [Latitude] float NULL, -- WGS84 decimal degrees, manually entered; used by "nearest theater" search
    [Longitude] float NULL, -- WGS84 decimal degrees, manually entered; used by "nearest theater" search
    [MaxSeatsPerBooking] int NOT NULL CONSTRAINT [DF_Theater_MaxSeatsPerBooking] DEFAULT 10, -- online seat cap per order (1-50)
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Theater] PRIMARY KEY ([Id])
);

CREATE TABLE [RoomType] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [Name] nvarchar(100) NOT NULL,
    [Description] nvarchar(max) NULL,
    -- Projection capability of the class, and the flat per-ticket amount a 3D screening adds on
    -- top of its base price. Not derivable from [Name]: a premium class such as N'Lagom' is an
    -- interior brand that may or may not have a 3D projector.
    [SupportsThreeD] bit NOT NULL DEFAULT 0,
    [ThreeDSurcharge] float NOT NULL DEFAULT 0,
    -- Minutes of exclusive room time reserved between the end of one screening and the start of
    -- the next, for audience seating and cleanup. 0 = no buffer required.
    [TurnoverBufferMinutes] int NOT NULL DEFAULT 0,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_RoomType] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_RoomType_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE
);

-- Exactly 2 rows per theater (Standard, Double), seeded on theater creation. Kind is the machine-
-- readable identity (never match on Name, which is display text an admin can rename); no pricing
-- lives here anymore — PatronCategory owns the per-seat-kind price.
CREATE TABLE [SeatType] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [Kind] int NOT NULL DEFAULT 0,
    [Name] nvarchar(100) NOT NULL,
    [Description] nvarchar(max) NULL,
    [Color] nvarchar(max) NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_SeatType] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_SeatType_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE
);

-- One row per (theater, logical category name, seat kind) — e.g. Adult/Standard and Adult/Double are
-- two separate rows sharing the name "Adult". Price is absolute VND, independently configured per row
-- (a Double row is NEVER computed as 2x Standard). Omitting a seat kind for a category means that
-- category cannot book that kind at all — this is the entire eligibility rule, there is no separate
-- allow-list table.
CREATE TABLE [PatronCategory] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [SeatTypeId] uniqueidentifier NOT NULL,
    [Name] nvarchar(100) NOT NULL,
    [Description] nvarchar(max) NULL,
    [Price] float NOT NULL DEFAULT 0,
    [IsActive] bit NOT NULL DEFAULT 1,
    [RequiresIdCheck] bit NOT NULL DEFAULT 0,
    [IdCheckMessage] nvarchar(1000) NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_PatronCategory] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_PatronCategory_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_PatronCategory_SeatType_SeatTypeId] FOREIGN KEY ([SeatTypeId]) REFERENCES [SeatType] ([Id]) ON DELETE NO ACTION
);

CREATE TABLE [FoodAndDrink] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [Name] nvarchar(200) NOT NULL,
    [Price] float NOT NULL,
    [ImageUrl] nvarchar(max) NULL,
    [Description] nvarchar(max) NULL,
    [IsAvailable] bit NOT NULL,
    [TrackInventory] bit NOT NULL DEFAULT 0,
    [QuantityOnHand] int NOT NULL DEFAULT 0,
    [LowStockThreshold] int NOT NULL DEFAULT 0,
    [TargetStockLevel] int NOT NULL DEFAULT 0,
    -- ProductKind: 0 Food, 1 Drink, 2 Combo, 3 Merchandise (souvenirs). Combo holds no stock of its own.
    [Kind] int NOT NULL DEFAULT 0,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_FoodAndDrink] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_FoodAndDrink_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [CK_FoodAndDrink_QuantityOnHand] CHECK ([QuantityOnHand] >= 0)
);

CREATE TABLE [Movie] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Title] nvarchar(300) NOT NULL,
    [Description] nvarchar(2000) NOT NULL,
    [Duration] int NOT NULL,
    [ReleaseDate] date NOT NULL,
    [EndDate] date NULL,
    [PosterUrl] nvarchar(max) NULL,
    [TrailerUrl] nvarchar(max) NULL,
    [Director] nvarchar(200) NULL,
    [Cast] nvarchar(1000) NULL,
    [Language] nvarchar(100) NULL,
    [Subtitle] nvarchar(max) NULL,
    [ImdbId] nvarchar(20) NULL,
    [IsActive] bit NOT NULL,
    [AgeRestrictionId] uniqueidentifier NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Movie] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_Movie_AgeRestriction_AgeRestrictionId] FOREIGN KEY ([AgeRestrictionId]) REFERENCES [AgeRestriction] ([Id]) ON DELETE NO ACTION
);

-- A named promotion campaign family (e.g. "C'Student", "Happy Hour") one or more PromotionProgram rows
-- belong to — the customer-facing Promotions-page filter groups by this. Replaced a fixed
-- Promotion/Seasonal/Membership enum, which only ever had three buckets; a managed, growable list is
-- the useful grouping in practice. Admin-managed via a small CRUD screen (CinemaAdmin /promotion-campaigns).
CREATE TABLE [PromotionCampaign] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(100) NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_PromotionCampaign] PRIMARY KEY ([Id])
);

-- Customer-facing promotion programs (Cinestar-style cards). Single pricing entity: a program is
-- triggered by either a customer-entered [Code] or auto-apply at checkout, never both. Formerly two
-- separate entities (this table and Discount/DiscountType/DiscountTheater); merged so there is one
-- pricing path and one admin screen. See PromotionProgram.cs for the design rationale.
CREATE TABLE [PromotionProgram] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Title] nvarchar(200) NOT NULL,
    [Summary] nvarchar(500) NULL,
    [BannerUrl] nvarchar(max) NULL,
    [CampaignId] uniqueidentifier NULL,
    [Mechanic] int NOT NULL DEFAULT 0,
    [PercentOff] float NULL,
    [Eligibility] int NOT NULL DEFAULT 0,
    [MinMemberShipId] uniqueidentifier NULL,
    [MaxAge] int NULL,
    [StartDate] datetime NOT NULL,
    [EndDate] datetime NOT NULL,
    [ExcludeHolidays] bit NOT NULL DEFAULT 0,
    [AllowedChannelsMask] int NULL,
    [MaxTicketsPerTransaction] int NULL,
    [TermsText] nvarchar(2000) NULL,
    [DisplayOrder] int NOT NULL DEFAULT 0,
    [IsPublished] bit NOT NULL DEFAULT 0,
    [AutoApply] bit NOT NULL DEFAULT 0,
    [Code] nvarchar(50) NULL,
    [MaxUsage] int NULL,
    [UsedCount] int NOT NULL DEFAULT 0,
    [MaxDiscountAmount] float NULL,
    [MovieId] uniqueidentifier NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_PromotionProgram] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_PromotionProgram_MemberShip_MinMemberShipId] FOREIGN KEY ([MinMemberShipId]) REFERENCES [MemberShip] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_PromotionProgram_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE SET NULL,
    CONSTRAINT [FK_PromotionProgram_PromotionCampaign_CampaignId] FOREIGN KEY ([CampaignId]) REFERENCES [PromotionCampaign] ([Id]) ON DELETE SET NULL
);

CREATE TABLE [PromotionProgramPrice] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [PromotionProgramId] uniqueidentifier NOT NULL,
    [ProjectionForm] int NULL,
    [SeatKind] int NULL,
    [Price] float NOT NULL DEFAULT 0,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_PromotionProgramPrice] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_PromotionProgramPrice_PromotionProgram_PromotionProgramId] FOREIGN KEY ([PromotionProgramId]) REFERENCES [PromotionProgram] ([Id]) ON DELETE CASCADE
);

CREATE TABLE [PromotionProgramSchedule] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [PromotionProgramId] uniqueidentifier NOT NULL,
    [TheaterId] uniqueidentifier NULL,
    [DaysOfWeekMask] int NULL,
    [StartTimeOfDay] time NULL,
    [EndTimeOfDay] time NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_PromotionProgramSchedule] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_PromotionProgramSchedule_PromotionProgram_PromotionProgramId] FOREIGN KEY ([PromotionProgramId]) REFERENCES [PromotionProgram] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_PromotionProgramSchedule_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE NO ACTION
);

CREATE TABLE [Room] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Name] nvarchar(100) NOT NULL,
    [TheaterId] uniqueidentifier NOT NULL,
    [RoomTypeId] uniqueidentifier NOT NULL,
    [TotalRows] int NOT NULL,
    [TotalColumns] int NOT NULL,
    [Status] int NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Room] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_Room_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_Room_RoomType_RoomTypeId] FOREIGN KEY ([RoomTypeId]) REFERENCES [RoomType] ([Id]) ON DELETE NO ACTION
);

CREATE TABLE [User] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Phone] nvarchar(20) NOT NULL,
    [Email] nvarchar(200) NOT NULL,
    [Name] nvarchar(200) NOT NULL,
    [Avatar] nvarchar(max) NULL,
    [PasswordHash] varbinary(max) NOT NULL,
    [PasswordSalt] varbinary(max) NOT NULL,
    [Status] int NOT NULL,
    [UserTypeId] uniqueidentifier NOT NULL,
    [TheaterId] uniqueidentifier NULL,
    [MemberShipId] uniqueidentifier NULL,
    [Points] int NOT NULL,
    [NotifyBookingEmails] bit NOT NULL DEFAULT 1,
    [NotifyPromotionEmails] bit NOT NULL CONSTRAINT [DF_User_NotifyPromotionEmails] DEFAULT 0,
    [NotifyReminderEmails] bit NOT NULL DEFAULT 1,
    [PasswordResetTokenHash] nvarchar(max) NULL,
    [PasswordResetExpiresAt] datetime NULL,
    [FailedLoginCount] int NOT NULL DEFAULT 0,
    [LockoutEndUtc] datetime NULL,
    [EmailConfirmed] bit NOT NULL DEFAULT 0,
    [EmailVerificationTokenHash] nvarchar(max) NULL,
    [EmailVerificationExpiresAt] datetime NULL,
    [TwoFactorEnabled] bit NOT NULL DEFAULT 0,
    [TwoFactorCodeHash] nvarchar(max) NULL,
    [TwoFactorCodeExpiresAt] datetime NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_User] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_User_MemberShip_MemberShipId] FOREIGN KEY ([MemberShipId]) REFERENCES [MemberShip] ([Id]) ON DELETE SET NULL,
    CONSTRAINT [FK_User_UserType_UserTypeId] FOREIGN KEY ([UserTypeId]) REFERENCES [UserType] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_User_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE SET NULL
);

CREATE TABLE [MovieTypeDetail] (
    [MovieId] uniqueidentifier NOT NULL,
    [MovieTypeId] uniqueidentifier NOT NULL,
    CONSTRAINT [PK_MovieTypeDetail] PRIMARY KEY ([MovieId], [MovieTypeId]),
    CONSTRAINT [FK_MovieTypeDetail_MovieType_MovieTypeId] FOREIGN KEY ([MovieTypeId]) REFERENCES [MovieType] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_MovieTypeDetail_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE CASCADE
);

CREATE TABLE [ShowTime] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [MovieId] uniqueidentifier NOT NULL,
    [StartTime] datetime NOT NULL,
    [EndTime] datetime NOT NULL,
    [ProjectionForm] int NOT NULL,
    [ShowTimeType] int NOT NULL,
    [IsActive] bit NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_ShowTime] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_ShowTime_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE CASCADE
);

-- [Kind] stores only Standard (0) or Aisle (2): Double is still derived from SeatGroupId being set
-- (a non-null group id always links exactly 2 seats). This avoids two places that could disagree
-- about whether a seat is a double. An aisle is a non-bookable gap cell: SeatGroupId is always NULL
-- and IsActive is always 1 on an aisle.
CREATE TABLE [Seat] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [RoomId] uniqueidentifier NOT NULL,
    [RowName] nvarchar(5) NOT NULL,
    [ColIndex] int NOT NULL,
    [IsActive] bit NOT NULL,
    [Kind] int NOT NULL DEFAULT 0,
    [SeatGroupId] uniqueidentifier NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Seat] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_Seat_Room_RoomId] FOREIGN KEY ([RoomId]) REFERENCES [Room] ([Id]) ON DELETE CASCADE
);

CREATE TABLE [Comment] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [MovieId] uniqueidentifier NOT NULL,
    [UserId] uniqueidentifier NOT NULL,
    [Content] nvarchar(2000) NOT NULL,
    [ParentId] uniqueidentifier NULL,
    [IsApproved] bit NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Comment] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_Comment_Comment_ParentId] FOREIGN KEY ([ParentId]) REFERENCES [Comment] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_Comment_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_Comment_User_UserId] FOREIGN KEY ([UserId]) REFERENCES [User] ([Id]) ON DELETE NO ACTION
);

CREATE TABLE [Evaluation] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [MovieId] uniqueidentifier NOT NULL,
    [UserId] uniqueidentifier NOT NULL,
    [Score] int NOT NULL,
    [Review] nvarchar(1000) NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Evaluation] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_Evaluation_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_Evaluation_User_UserId] FOREIGN KEY ([UserId]) REFERENCES [User] ([Id]) ON DELETE NO ACTION
);

CREATE TABLE [Invoice] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [Code] nvarchar(50) NOT NULL,
    [UserId] uniqueidentifier NOT NULL,
    [TotalAmount] float NOT NULL,
    [DiscountAmount] float NOT NULL,
    [FinalAmount] float NOT NULL,
    [Status] int NOT NULL,
    [PaymentMethod] nvarchar(max) NULL,
    [PaymentReference] nvarchar(max) NULL,
    [PaidAt] datetime NULL,
    [PointsRedeemed] int NOT NULL DEFAULT 0,
    -- Vestigial: the old Discount entity/table is gone. Historical data only — no FK, never written by
    -- new code (see PromotionProgramId below instead).
    [DiscountId] uniqueidentifier NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Invoice] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_Invoice_User_UserId] FOREIGN KEY ([UserId]) REFERENCES [User] ([Id]) ON DELETE NO ACTION
);

CREATE TABLE [ShowTimeRoom] (
    [ShowTimeId] uniqueidentifier NOT NULL,
    [RoomId] uniqueidentifier NOT NULL,
    -- Flat per-showtime surcharge added to every ticket (0 = none) — a manual admin lever per
    -- title/showtime (e.g. a premium for a new release), NOT the seat's base price; PatronCategory
    -- owns that.
    [BasePrice] float NOT NULL,
    CONSTRAINT [PK_ShowTimeRoom] PRIMARY KEY ([ShowTimeId], [RoomId]),
    CONSTRAINT [FK_ShowTimeRoom_Room_RoomId] FOREIGN KEY ([RoomId]) REFERENCES [Room] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_ShowTimeRoom_ShowTime_ShowTimeId] FOREIGN KEY ([ShowTimeId]) REFERENCES [ShowTime] ([Id]) ON DELETE CASCADE
);

CREATE TABLE [InvoiceFoodAndDrink] (
    [InvoiceId] uniqueidentifier NOT NULL,
    [FoodAndDrinkId] uniqueidentifier NOT NULL,
    [Quantity] int NOT NULL,
    [UnitPrice] float NOT NULL,
    [TotalPrice] float NOT NULL,
    CONSTRAINT [PK_InvoiceFoodAndDrink] PRIMARY KEY ([InvoiceId], [FoodAndDrinkId]),
    CONSTRAINT [FK_InvoiceFoodAndDrink_FoodAndDrink_FoodAndDrinkId] FOREIGN KEY ([FoodAndDrinkId]) REFERENCES [FoodAndDrink] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_InvoiceFoodAndDrink_Invoice_InvoiceId] FOREIGN KEY ([InvoiceId]) REFERENCES [Invoice] ([Id]) ON DELETE CASCADE
);

-- Inventory: combo recipes, stock ledger, storage (restock) plans
CREATE TABLE [ComboItem] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [ComboId] uniqueidentifier NOT NULL,
    [ComponentId] uniqueidentifier NOT NULL,
    [Quantity] int NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_ComboItem] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_ComboItem_FoodAndDrink_ComboId] FOREIGN KEY ([ComboId]) REFERENCES [FoodAndDrink] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_ComboItem_FoodAndDrink_ComponentId] FOREIGN KEY ([ComponentId]) REFERENCES [FoodAndDrink] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [CK_ComboItem_Quantity] CHECK ([Quantity] > 0),
    CONSTRAINT [CK_ComboItem_NotSelf] CHECK ([ComboId] <> [ComponentId])
);
CREATE UNIQUE INDEX [IX_ComboItem_ComboId_ComponentId] ON [ComboItem] ([ComboId], [ComponentId]);
CREATE INDEX [IX_ComboItem_ComponentId] ON [ComboItem] ([ComponentId]);

CREATE TABLE [StockMovement] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [FoodAndDrinkId] uniqueidentifier NOT NULL,
    [TheaterId] uniqueidentifier NOT NULL,
    [Type] int NOT NULL,
    [Quantity] int NOT NULL,
    [ReasonCode] int NULL,
    [Reason] nvarchar(500) NULL,
    [InvoiceId] uniqueidentifier NULL,
    [StoragePlanId] uniqueidentifier NULL,
    [UserId] uniqueidentifier NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_StockMovement] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_StockMovement_FoodAndDrink_FoodAndDrinkId] FOREIGN KEY ([FoodAndDrinkId]) REFERENCES [FoodAndDrink] ([Id]) ON DELETE NO ACTION
);
CREATE INDEX [IX_StockMovement_FoodAndDrinkId_CreationTime] ON [StockMovement] ([FoodAndDrinkId], [CreationTime]);
CREATE INDEX [IX_StockMovement_TheaterId_CreationTime] ON [StockMovement] ([TheaterId], [CreationTime]);
CREATE INDEX [IX_StockMovement_InvoiceId] ON [StockMovement] ([InvoiceId]);

CREATE TABLE [InvoiceTicket] (
    [InvoiceId] uniqueidentifier NOT NULL,
    [ShowTimeId] uniqueidentifier NOT NULL,
    [RoomId] uniqueidentifier NOT NULL,
    [SeatId] uniqueidentifier NOT NULL,
    [Price] float NOT NULL,
    -- Snapshot of the patron category applied at booking time (no FK, like Invoice.PromotionProgramId) so
    -- reprints/gate check-in/reports stay truthful even if the category is later renamed or deleted.
    [PatronCategoryId] uniqueidentifier NULL,
    [PatronCategoryName] nvarchar(100) NULL,
    [PatronDiscountPercent] float NOT NULL DEFAULT 0,
    [QrCode] nvarchar(64) NULL,
    [IsUsed] bit NOT NULL,
    [IsActive] bit NOT NULL DEFAULT 1,
    -- P3 gate: stamped atomically with IsUsed when a ticket is admitted at the gate.
    [UsedAt] datetime NULL,
    [UsedByUserId] uniqueidentifier NULL,
    -- Seat label frozen at sale time (row-position numbering: a double seat counts as one slot).
    -- Source of truth for every customer-facing display of a sold ticket. NULL only for rows
    -- written before this column existed. Ops views (gate/incident) deliberately ignore it and
    -- keep showing the seat's live physical RowName+ColIndex.
    [SeatLabel] nvarchar(16) NULL,
    CONSTRAINT [PK_InvoiceTicket] PRIMARY KEY ([InvoiceId], [ShowTimeId], [RoomId], [SeatId]),
    CONSTRAINT [FK_InvoiceTicket_Invoice_InvoiceId] FOREIGN KEY ([InvoiceId]) REFERENCES [Invoice] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_InvoiceTicket_Seat_SeatId] FOREIGN KEY ([SeatId]) REFERENCES [Seat] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_InvoiceTicket_ShowTimeRoom_ShowTimeId_RoomId] FOREIGN KEY ([ShowTimeId], [RoomId]) REFERENCES [ShowTimeRoom] ([ShowTimeId], [RoomId]) ON DELETE NO ACTION
);

CREATE TABLE [TimeSlot] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [Name] nvarchar(100) NOT NULL,
    [StartTime] nvarchar(5) NOT NULL,
    [EndTime] nvarchar(5) NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_TimeSlot] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_TimeSlot_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE
);

-- A time-of-day/day-of-week pricing factor for (theater, room type, time slot, day of week). Multiplies
-- the resolved PatronCategory price — no seat-kind dimension here anymore, since PatronCategory now owns
-- the per-seat-kind price absolutely. Holiday pricing is NOT stored here: it comes from the Holiday table,
-- matched against the showtime's calendar date, and overrides whatever this table says for that date.
CREATE TABLE [TicketPrice] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [RoomTypeId] uniqueidentifier NOT NULL,
    [TimeSlotId] uniqueidentifier NOT NULL,
    [DayOfWeek] int NOT NULL, -- System.DayOfWeek: 0=Sunday, 1=Monday, ... 6=Saturday
    [PriceMultiplier] float NOT NULL DEFAULT 1,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_TicketPrice] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_TicketPrice_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_TicketPrice_RoomType_RoomTypeId] FOREIGN KEY ([RoomTypeId]) REFERENCES [RoomType] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_TicketPrice_TimeSlot_TimeSlotId] FOREIGN KEY ([TimeSlotId]) REFERENCES [TimeSlot] ([Id]) ON DELETE NO ACTION
);

-- A holiday's price factor for one theater time slot. Holiday.PriceMultiplier is the holiday's default
-- factor; a row here overrides it for showtimes starting inside that slot on the holiday's date (so the
-- morning, evening and late-night slots of one holiday can be priced differently). TimeSlot is per
-- theater, so a row is implicitly scoped to that theater. Like the weekday matrix, it is never stacked.
CREATE TABLE [HolidayTimeSlotPrice] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [HolidayId] uniqueidentifier NOT NULL,
    [TimeSlotId] uniqueidentifier NOT NULL,
    [PriceMultiplier] float NOT NULL DEFAULT 1,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_HolidayTimeSlotPrice] PRIMARY KEY ([Id]),
    CONSTRAINT [FK_HolidayTimeSlotPrice_Holiday_HolidayId] FOREIGN KEY ([HolidayId]) REFERENCES [Holiday] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_HolidayTimeSlotPrice_TimeSlot_TimeSlotId] FOREIGN KEY ([TimeSlotId]) REFERENCES [TimeSlot] ([Id]) ON DELETE CASCADE
);

-- A RoomType's patron-category allow-list: a RoomType offers EXACTLY the categories that have a row
-- here, at that row's Price. Zero rows means the RoomType offers nothing — there is no "unrestricted,
-- falls back to the theater-wide default" state. (e.g. Room Type 1 = Adult Standard + Student Standard;
-- Room Type 2 = Student Double + Student Standard + Senior Standard.) RoomTypeManager.CreateAsync seeds a
-- new RoomType with one row per active theater-wide PatronCategory so it's bookable immediately; the
-- admin then removes the ones that shouldn't be offered there.
CREATE TABLE [RoomTypePatronCategoryPrice] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [RoomTypeId] uniqueidentifier NOT NULL,
    [PatronCategoryId] uniqueidentifier NOT NULL,
    [Price] float NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_RoomTypePatronCategoryPrice] PRIMARY KEY ([Id]),
    -- Both RoomType and PatronCategory already cascade from Theater, so only one leg here may cascade
    -- (SQL Server rejects multiple cascade paths). PatronCategory cascades; RoomType deletes clean up
    -- override rows explicitly (RoomTypeManager.DeleteAsync).
    CONSTRAINT [FK_RoomTypePatronCategoryPrice_RoomType_RoomTypeId] FOREIGN KEY ([RoomTypeId]) REFERENCES [RoomType] ([Id]) ON DELETE NO ACTION,
    CONSTRAINT [FK_RoomTypePatronCategoryPrice_PatronCategory_PatronCategoryId] FOREIGN KEY ([PatronCategoryId]) REFERENCES [PatronCategory] ([Id]) ON DELETE CASCADE
);

-- Showtime reminders already sent (persists dedup across restarts). No FKs — a purely transient log.
CREATE TABLE [ReminderLog] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [UserId] uniqueidentifier NOT NULL,
    [ShowTimeId] uniqueidentifier NOT NULL,
    [SentAt] datetime NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_ReminderLog] PRIMARY KEY ([Id])
);

-- Loyalty point conversion rate, one row per theater (no global rate). A theater without a row uses the
-- built-in default: 1,000 VND spent = 1 point (PointsPerUnit = 1000); 100 points = 1,000 VND (PointValueVnd = 10).
CREATE TABLE [LoyaltySetting] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [PointsPerUnit] int NOT NULL,
    [PointValueVnd] int NOT NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_LoyaltySetting] PRIMARY KEY ([Id])
);

-- Indexes
CREATE INDEX [IX_Comment_MovieId] ON [Comment] ([MovieId]);
CREATE INDEX [IX_Comment_ParentId] ON [Comment] ([ParentId]);
CREATE INDEX [IX_Comment_UserId] ON [Comment] ([UserId]);
CREATE INDEX [IX_PromotionProgram_IsPublished_EndDate] ON [PromotionProgram] ([IsPublished], [EndDate]);
CREATE INDEX [IX_PromotionProgram_MinMemberShipId] ON [PromotionProgram] ([MinMemberShipId]);
CREATE UNIQUE INDEX [IX_PromotionProgram_Code] ON [PromotionProgram] ([Code]) WHERE [Code] IS NOT NULL;
CREATE INDEX [IX_PromotionProgram_MovieId] ON [PromotionProgram] ([MovieId]);
CREATE INDEX [IX_PromotionProgram_CampaignId] ON [PromotionProgram] ([CampaignId]);
CREATE UNIQUE INDEX [IX_PromotionCampaign_Name] ON [PromotionCampaign] ([Name]);
CREATE UNIQUE INDEX [IX_PromotionProgramPrice_PromotionProgramId_ProjectionForm_SeatKind] ON [PromotionProgramPrice] ([PromotionProgramId], [ProjectionForm], [SeatKind]);
CREATE INDEX [IX_PromotionProgramSchedule_PromotionProgramId] ON [PromotionProgramSchedule] ([PromotionProgramId]);
CREATE INDEX [IX_PromotionProgramSchedule_TheaterId] ON [PromotionProgramSchedule] ([TheaterId]);
CREATE UNIQUE INDEX [IX_Evaluation_MovieId_UserId] ON [Evaluation] ([MovieId], [UserId]);
CREATE INDEX [IX_Evaluation_UserId] ON [Evaluation] ([UserId]);
CREATE INDEX [IX_FoodAndDrink_TheaterId] ON [FoodAndDrink] ([TheaterId]);
CREATE INDEX [IX_InvoiceFoodAndDrink_FoodAndDrinkId] ON [InvoiceFoodAndDrink] ([FoodAndDrinkId]);
CREATE UNIQUE INDEX [IX_Invoice_Code] ON [Invoice] ([Code]);
CREATE INDEX [IX_Invoice_UserId] ON [Invoice] ([UserId], [CreationTime] DESC);
CREATE INDEX [IX_Invoice_Status_CreationTime] ON [Invoice] ([Status], [CreationTime]);
-- Admin invoice list with no status filter: ORDER BY CreationTime DESC, Id TOP N without sorting the whole table.
CREATE INDEX [IX_Invoice_CreationTime] ON [Invoice] ([CreationTime] DESC, [Id]);
CREATE INDEX [IX_Invoice_Status_PaidAt] ON [Invoice] ([Status], [PaidAt]) INCLUDE ([FinalAmount]);
CREATE INDEX [IX_InvoiceTicket_SeatId] ON [InvoiceTicket] ([SeatId]);
CREATE INDEX [IX_InvoiceTicket_ShowTimeId_RoomId] ON [InvoiceTicket] ([ShowTimeId], [RoomId]);
-- Cross-instance double-booking guard: at most one active ticket per (showtime, room, seat).
CREATE UNIQUE INDEX [IX_InvoiceTicket_ActiveSeat] ON [InvoiceTicket] ([ShowTimeId], [RoomId], [SeatId]) WHERE [IsActive] = 1;
CREATE INDEX [IX_InvoiceTicket_QrCode] ON [InvoiceTicket] ([QrCode]) WHERE [QrCode] IS NOT NULL;
CREATE INDEX [IX_Movie_AgeRestrictionId] ON [Movie] ([AgeRestrictionId]);
CREATE INDEX [IX_Movie_IsActive_ReleaseDate] ON [Movie] ([IsActive], [ReleaseDate]);
CREATE INDEX [IX_MovieTypeDetail_MovieTypeId] ON [MovieTypeDetail] ([MovieTypeId]);
CREATE INDEX [IX_Room_TheaterId] ON [Room] ([TheaterId]);
CREATE UNIQUE INDEX [IX_Seat_RoomId_RowName_ColIndex] ON [Seat] ([RoomId], [RowName], [ColIndex]);
CREATE INDEX [IX_Seat_SeatGroupId] ON [Seat] ([SeatGroupId]);
CREATE UNIQUE INDEX [IX_SeatType_TheaterId_Kind] ON [SeatType] ([TheaterId], [Kind]);
CREATE INDEX [IX_PatronCategory_TheaterId] ON [PatronCategory] ([TheaterId]);
CREATE INDEX [IX_PatronCategory_SeatTypeId] ON [PatronCategory] ([SeatTypeId]);
CREATE UNIQUE INDEX [IX_PatronCategory_TheaterId_Name_SeatTypeId] ON [PatronCategory] ([TheaterId], [Name], [SeatTypeId]);
CREATE INDEX [IX_RoomTypePatronCategoryPrice_PatronCategoryId] ON [RoomTypePatronCategoryPrice] ([PatronCategoryId]);
CREATE UNIQUE INDEX [IX_RoomTypePatronCategoryPrice_RoomTypeId_PatronCategoryId] ON [RoomTypePatronCategoryPrice] ([RoomTypeId], [PatronCategoryId]);
CREATE INDEX [IX_TimeSlot_TheaterId] ON [TimeSlot] ([TheaterId]);
CREATE INDEX [IX_TicketPrice_RoomTypeId] ON [TicketPrice] ([RoomTypeId]);
CREATE INDEX [IX_TicketPrice_TimeSlotId] ON [TicketPrice] ([TimeSlotId]);
CREATE UNIQUE INDEX [IX_TicketPrice_TheaterId_RoomTypeId_TimeSlotId_DayOfWeek] ON [TicketPrice] ([TheaterId], [RoomTypeId], [TimeSlotId], [DayOfWeek]);
CREATE INDEX [IX_HolidayTimeSlotPrice_TimeSlotId] ON [HolidayTimeSlotPrice] ([TimeSlotId]);
CREATE UNIQUE INDEX [IX_HolidayTimeSlotPrice_HolidayId_TimeSlotId] ON [HolidayTimeSlotPrice] ([HolidayId], [TimeSlotId]);
CREATE INDEX [IX_RoomType_TheaterId] ON [RoomType] ([TheaterId]);
CREATE INDEX [IX_Room_RoomTypeId] ON [Room] ([RoomTypeId]);
CREATE INDEX [IX_ShowTimeRoom_RoomId] ON [ShowTimeRoom] ([RoomId]);
CREATE INDEX [IX_ShowTime_MovieId_StartTime] ON [ShowTime] ([MovieId], [StartTime]);
CREATE INDEX [IX_ShowTime_StartTime] ON [ShowTime] ([StartTime]);
CREATE UNIQUE INDEX [IX_User_Email] ON [User] ([Email]);
CREATE INDEX [IX_User_MemberShipId] ON [User] ([MemberShipId]);
CREATE UNIQUE INDEX [IX_User_Phone] ON [User] ([Phone]);
CREATE INDEX [IX_User_UserTypeId] ON [User] ([UserTypeId]);
CREATE INDEX [IX_User_TheaterId] ON [User] ([TheaterId]);
CREATE UNIQUE INDEX [IX_ReminderLog_UserId_ShowTimeId] ON [ReminderLog] ([UserId], [ShowTimeId]);
CREATE UNIQUE INDEX [IX_LoyaltySetting_TheaterId] ON [LoyaltySetting] ([TheaterId]);

-- Insert-only audit trail of sensitive staff actions (no FKs, so it survives deletions).
CREATE TABLE [AuditLog] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NULL,
    [ActorUserId] uniqueidentifier NOT NULL,
    [ApproverUserId] uniqueidentifier NULL,
    [Action] int NOT NULL,
    [EntityType] nvarchar(100) NOT NULL,
    [EntityId] uniqueidentifier NULL,
    [Amount] float NULL,
    [ReasonCode] int NULL,
    [Reason] nvarchar(500) NULL,
    [DataJson] nvarchar(max) NULL,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_AuditLog] PRIMARY KEY ([Id])
);
CREATE INDEX [IX_AuditLog_TheaterId_CreationTime] ON [AuditLog] ([TheaterId], [CreationTime]);
CREATE INDEX [IX_AuditLog_ActorUserId_CreationTime] ON [AuditLog] ([ActorUserId], [CreationTime]);
-- Admin audit log with no theater filter: newest-first page without sorting the whole table.
CREATE INDEX [IX_AuditLog_CreationTime] ON [AuditLog] ([CreationTime] DESC, [Id] DESC);

-- ── P8a incidents ────────────────────────────────────────────────────────────
-- Staff incident reports (seat/room blocks reference them). No FKs, like AuditLog: the history survives deletions.
CREATE TABLE [Incident] (
    [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
    [TheaterId] uniqueidentifier NOT NULL,
    [RoomId] uniqueidentifier NULL,
    [SeatId] uniqueidentifier NULL,
    [ShowTimeId] uniqueidentifier NULL,
    [Category] int NOT NULL,
    [Severity] int NOT NULL,
    [Status] int NOT NULL,
    [Title] nvarchar(200) NOT NULL,
    [Description] nvarchar(2000) NULL,
    [ReportedByUserId] uniqueidentifier NOT NULL,
    [ResolvedByUserId] uniqueidentifier NULL,
    [ResolvedAt] datetime NULL,
    [ResolutionNote] nvarchar(1000) NULL,
    [BlocksSeat] bit NOT NULL DEFAULT 0,
    [BlocksRoom] bit NOT NULL DEFAULT 0,
    [CreationTime] datetime NOT NULL,
    [LastUpdatedTime] datetime NULL,
    CONSTRAINT [PK_Incident] PRIMARY KEY ([Id])
);
CREATE INDEX [IX_Incident_TheaterId_Status_CreationTime] ON [Incident] ([TheaterId], [Status], [CreationTime]);
-- ── end P8a incidents ────────────────────────────────────────────────────────

-- ============================================================
-- P4 box office: counter sales, split tenders, cash drawer
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). Statements that touch a column added in this
-- block run through EXEC so the batch compiles before the column exists.

-- Invoice: sale metadata; UserId becomes NULL so a walk-in counter sale needs no customer account.
IF COL_LENGTH('dbo.Invoice', 'TheaterId') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [TheaterId] uniqueidentifier NULL;
END

IF COL_LENGTH('dbo.Invoice', 'Channel') IS NULL
BEGIN
    -- 0 = Online, 1 = Counter
    ALTER TABLE [Invoice] ADD [Channel] int NOT NULL CONSTRAINT [DF_Invoice_Channel] DEFAULT 0;
END

IF COL_LENGTH('dbo.Invoice', 'SoldByUserId') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [SoldByUserId] uniqueidentifier NULL;
END

IF COL_LENGTH('dbo.Invoice', 'CashDrawerSessionId') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [CashDrawerSessionId] uniqueidentifier NULL;
END

IF COL_LENGTH('dbo.Invoice', 'PromotionProgramId') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [PromotionProgramId] uniqueidentifier NULL;
END

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Invoice') AND name = 'UserId' AND is_nullable = 0)
BEGIN
    ALTER TABLE [Invoice] ALTER COLUMN [UserId] uniqueidentifier NULL;
END

-- Backfill the theater of existing (online) invoices from their tickets' room.
EXEC('UPDATE i SET i.[TheaterId] = x.[TheaterId]
      FROM [Invoice] i
      CROSS APPLY (SELECT TOP 1 r.[TheaterId] FROM [InvoiceTicket] t JOIN [Room] r ON r.[Id] = t.[RoomId] WHERE t.[InvoiceId] = i.[Id]) x
      WHERE i.[TheaterId] IS NULL');

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_Invoice_Theater_TheaterId')
BEGIN
    EXEC('ALTER TABLE [Invoice] ADD CONSTRAINT [FK_Invoice_Theater_TheaterId] FOREIGN KEY ([TheaterId]) REFERENCES [Theater] ([Id]) ON DELETE NO ACTION');
END

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_Invoice_PromotionProgram_PromotionProgramId')
BEGIN
    EXEC('ALTER TABLE [Invoice] ADD CONSTRAINT [FK_Invoice_PromotionProgram_PromotionProgramId] FOREIGN KEY ([PromotionProgramId]) REFERENCES [PromotionProgram] ([Id]) ON DELETE SET NULL');
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_PromotionProgramId' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_PromotionProgramId] ON [Invoice] ([PromotionProgramId])');
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_TheaterId_PaidAt' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_TheaterId_PaidAt] ON [Invoice] ([TheaterId], [PaidAt])');
END

-- One row per tender applied to an invoice (Method: 0 Cash, 1 Card, 2 QrWallet, 3 retired (never reuse), 4 Points, 5 Online).
IF OBJECT_ID('dbo.InvoicePayment', 'U') IS NULL
BEGIN
    CREATE TABLE [InvoicePayment] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [InvoiceId] uniqueidentifier NOT NULL,
        [Method] int NOT NULL,
        [Amount] float NOT NULL,
        [TenderedAmount] float NULL,
        [ChangeAmount] float NULL,
        [Reference] nvarchar(100) NULL,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_InvoicePayment] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_InvoicePayment_Invoice_InvoiceId] FOREIGN KEY ([InvoiceId]) REFERENCES [Invoice] ([Id]) ON DELETE CASCADE
    );
    CREATE INDEX [IX_InvoicePayment_InvoiceId] ON [InvoicePayment] ([InvoiceId]);
END

-- ===== end P4 box office =====

-- ============================================================
-- P6 food pickup: kitchen queue state on the invoice
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). FoodStatus: 0 None, 1 Pending, 2 Preparing, 3 Ready,
-- 4 HandedOver, 5 Cancelled. Statements that touch a column added in this block run through EXEC so the batch
-- compiles before the column exists.
IF COL_LENGTH('dbo.Invoice', 'FoodHandedOverAt') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [FoodHandedOverAt] datetime NULL;
END

IF COL_LENGTH('dbo.Invoice', 'FoodHandedOverByUserId') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [FoodHandedOverByUserId] uniqueidentifier NULL;
END

IF COL_LENGTH('dbo.Invoice', 'FoodStatus') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [FoodStatus] int NOT NULL CONSTRAINT [DF_Invoice_FoodStatus] DEFAULT 0;

    -- Backfill (runs once, with the column): food already sold is history, so a paid invoice with food is HandedOver
    -- (stamped with its payment time), an unpaid one stays Pending, a cancelled/failed/refunded one is Cancelled.
    EXEC('UPDATE i SET i.[FoodStatus] = CASE i.[Status] WHEN 1 THEN 4 WHEN 0 THEN 1 ELSE 5 END,
                       i.[FoodHandedOverAt] = CASE WHEN i.[Status] = 1 THEN i.[PaidAt] ELSE NULL END
          FROM [Invoice] i
          WHERE EXISTS (SELECT 1 FROM [InvoiceFoodAndDrink] f WHERE f.[InvoiceId] = i.[Id])');
END
-- ===== end P6 food pickup =====

-- ============================================================
-- P5 after-sales: exchange link on Invoice
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). The index runs through EXEC so the batch
-- compiles before the column exists.
IF COL_LENGTH('dbo.Invoice', 'ExchangedFromInvoiceId') IS NULL
BEGIN
    -- The invoice this one replaced in an exchange (no FK, like the other audit snapshots).
    ALTER TABLE [Invoice] ADD [ExchangedFromInvoiceId] uniqueidentifier NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_ExchangedFromInvoiceId' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_ExchangedFromInvoiceId] ON [Invoice] ([ExchangedFromInvoiceId]) WHERE [ExchangedFromInvoiceId] IS NOT NULL');
END
-- ===== end P5 after-sales =====

-- ============================================================
-- Notification templates: DB-stored email/SMS templates ({{Token}} placeholders)
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). Code is the lookup key the sending
-- code (BookingManager) uses; Channel: 1 Email, 2 Sms.
IF OBJECT_ID('dbo.Template', 'U') IS NULL
BEGIN
    CREATE TABLE [Template] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [Code] nvarchar(100) NOT NULL,
        [Name] nvarchar(200) NOT NULL,
        [Channel] int NOT NULL,
        [Subject] nvarchar(500) NULL,
        [Body] nvarchar(max) NOT NULL,
        [IsActive] bit NOT NULL DEFAULT 1,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_Template] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_Template_Code] ON [Template] ([Code]);
END

IF NOT EXISTS (SELECT 1 FROM [Template] WHERE [Code] = N'BookingConfirmationEmail')
BEGIN
    INSERT INTO [Template] ([Id], [Code], [Name], [Channel], [Subject], [Body], [IsActive], [CreationTime]) VALUES
    (NEWID(), N'BookingConfirmationEmail', N'Xác nhận đặt vé (Email)', 1, N'Đặt vé thành công — {{BookingCode}}',
N'<div style="background:#f7f2ea;padding:32px 12px;font-family:Work Sans,Segoe UI,Arial,sans-serif;color:#1c1410;">
  <div style="max-width:460px;margin:0 auto;">
    <div style="text-align:center;">
      <img src="cid:icon-check@cinema" width="72" height="72" alt="" style="display:block;margin:0 auto 20px;border:0;" />
      <h1 style="font-family:Oswald,Arial Narrow,Arial,sans-serif;font-size:26px;line-height:32px;font-weight:700;margin:0 0 6px;color:#1c1410;">Đặt Vé Thành Công!</h1>
      <p style="margin:0 0 22px;font-size:14px;line-height:20px;color:#6b6258;">Cảm ơn bạn đã đặt vé. Vé của bạn đã được xác nhận.</p>
    </div>
    <div style="background:#f3ece0;border:1px solid #e0d6c6;border-radius:16px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px dashed #d9cfbf;">
        <tr>
          <td style="padding:18px 20px;font-size:15px;font-weight:600;color:#1c1410;"><img src="cid:icon-clapper@cinema" width="20" height="20" alt="" style="vertical-align:middle;border:0;margin-right:8px;" /><span style="vertical-align:middle;">{{RoomTypeName}}</span></td>
          <td align="right" style="padding:18px 20px;font-family:Consolas,Courier New,monospace;font-size:13px;color:#3d342c;">{{BookingCode}}</td>
        </tr>
      </table>
      <div style="padding:20px;">
        <div style="font-size:17px;line-height:24px;font-weight:700;margin:0 0 16px;color:#1c1410;">{{MovieTitle}}</div>
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Rạp chiếu</div>
        <div style="font-size:14px;margin:0 0 16px;">{{TheaterName}}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;">
          <tr>
            <td width="50%" valign="top">
              <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Suất chiếu</div>
              <div style="font-size:14px;font-weight:600;">{{ShowTime}}</div>
            </td>
            <td width="50%" valign="top">
              <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Phòng chiếu</div>
              <div style="font-size:14px;font-weight:600;">{{RoomName}}</div>
            </td>
          </tr>
        </table>
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Loại vé</div>
        <div style="font-size:14px;margin:0 0 16px;">{{TicketTypes}}</div>
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 6px;">Ghế</div>
        <div style="margin:0 0 16px;"><span style="display:inline-block;background:#e8e0d0;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:700;">{{SeatLabels}}</span></div>
        {{ConcessionsSection}}
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Tổng tiền</div>
        <div style="font-size:16px;font-weight:700;margin:0 0 24px;">{{TotalAmount}}</div>
        <div style="text-align:center;">{{QrImages}}</div>
        <div style="text-align:center;font-size:12px;color:#8a8176;margin-top:14px;">Xuất trình mã QR tại quầy hoặc cổng soát vé</div>
      </div>
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;">
      <tr><td align="center" style="background:#e3a23a;border-radius:999px;"><a href="{{TicketsUrl}}" style="display:block;padding:12px 20px;font-size:15px;color:#1c1410;text-decoration:none;"><img src="cid:icon-ticket@cinema" width="20" height="20" alt="" style="vertical-align:middle;border:0;margin-right:10px;" /><span style="vertical-align:middle;">Xem Vé Của Tôi</span></a></td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
      <tr><td align="center" style="border:1px solid #8a7e72;border-radius:999px;"><a href="{{HomeUrl}}" style="display:block;padding:11px 20px;font-size:15px;color:#8a4a0c;text-decoration:none;"><img src="cid:icon-home@cinema" width="20" height="20" alt="" style="vertical-align:middle;border:0;margin-right:10px;" /><span style="vertical-align:middle;">Về Trang Chủ</span></a></td></tr>
    </table>
  </div>
</div>', 1, GETUTCDATE());
END

-- Existing DBs seeded before {{QrImages}} existed: rewrite only a still-stock body, leave admin customizations alone.
UPDATE [Template]
SET [Body] = REPLACE([Body], N'<p><strong>Mã vé (QR):</strong> {{QrCodes}}</p>', N'<div style="text-align:center;margin-top:12px;">{{QrImages}}</div>
    <p style="text-align:center;color:#9a9186;font-size:12px;">Mã vé: {{QrCodes}}</p>'),
    [LastUpdatedTime] = GETUTCDATE()
WHERE [Code] = N'BookingConfirmationEmail'
  AND [Body] NOT LIKE N'%{{QrImages}}%'
  AND [Body] LIKE N'%<p><strong>Mã vé (QR):</strong> {{QrCodes}}</p>%';

-- Existing DBs seeded with the original plain layout: swap in the redesigned card (icons, QR box, CTA buttons);
-- only a still-stock body is rewritten, admin customizations are left alone.
UPDATE [Template]
SET [Body] = N'<div style="background:#f7f2ea;padding:32px 12px;font-family:Work Sans,Segoe UI,Arial,sans-serif;color:#1c1410;">
  <div style="max-width:460px;margin:0 auto;">
    <div style="text-align:center;">
      <img src="cid:icon-check@cinema" width="72" height="72" alt="" style="display:block;margin:0 auto 20px;border:0;" />
      <h1 style="font-family:Oswald,Arial Narrow,Arial,sans-serif;font-size:26px;line-height:32px;font-weight:700;margin:0 0 6px;color:#1c1410;">Đặt Vé Thành Công!</h1>
      <p style="margin:0 0 22px;font-size:14px;line-height:20px;color:#6b6258;">Cảm ơn bạn đã đặt vé. Vé của bạn đã được xác nhận.</p>
    </div>
    <div style="background:#f3ece0;border:1px solid #e0d6c6;border-radius:16px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px dashed #d9cfbf;">
        <tr>
          <td style="padding:18px 20px;font-size:15px;font-weight:600;color:#1c1410;"><img src="cid:icon-clapper@cinema" width="20" height="20" alt="" style="vertical-align:middle;border:0;margin-right:8px;" /><span style="vertical-align:middle;">{{RoomTypeName}}</span></td>
          <td align="right" style="padding:18px 20px;font-family:Consolas,Courier New,monospace;font-size:13px;color:#3d342c;">{{BookingCode}}</td>
        </tr>
      </table>
      <div style="padding:20px;">
        <div style="font-size:17px;line-height:24px;font-weight:700;margin:0 0 16px;color:#1c1410;">{{MovieTitle}}</div>
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Rạp chiếu</div>
        <div style="font-size:14px;margin:0 0 16px;">{{TheaterName}}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;">
          <tr>
            <td width="50%" valign="top">
              <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Suất chiếu</div>
              <div style="font-size:14px;font-weight:600;">{{ShowTime}}</div>
            </td>
            <td width="50%" valign="top">
              <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Phòng chiếu</div>
              <div style="font-size:14px;font-weight:600;">{{RoomName}}</div>
            </td>
          </tr>
        </table>
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Loại vé</div>
        <div style="font-size:14px;margin:0 0 16px;">{{TicketTypes}}</div>
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 6px;">Ghế</div>
        <div style="margin:0 0 16px;"><span style="display:inline-block;background:#e8e0d0;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:700;">{{SeatLabels}}</span></div>
        {{ConcessionsSection}}
        <div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Tổng tiền</div>
        <div style="font-size:16px;font-weight:700;margin:0 0 24px;">{{TotalAmount}}</div>
        <div style="text-align:center;">{{QrImages}}</div>
        <div style="text-align:center;font-size:12px;color:#8a8176;margin-top:14px;">Xuất trình mã QR tại quầy hoặc cổng soát vé</div>
      </div>
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;">
      <tr><td align="center" style="background:#e3a23a;border-radius:999px;"><a href="{{TicketsUrl}}" style="display:block;padding:12px 20px;font-size:15px;color:#1c1410;text-decoration:none;"><img src="cid:icon-ticket@cinema" width="20" height="20" alt="" style="vertical-align:middle;border:0;margin-right:10px;" /><span style="vertical-align:middle;">Xem Vé Của Tôi</span></a></td></tr>
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
      <tr><td align="center" style="border:1px solid #8a7e72;border-radius:999px;"><a href="{{HomeUrl}}" style="display:block;padding:11px 20px;font-size:15px;color:#8a4a0c;text-decoration:none;"><img src="cid:icon-home@cinema" width="20" height="20" alt="" style="vertical-align:middle;border:0;margin-right:10px;" /><span style="vertical-align:middle;">Về Trang Chủ</span></a></td></tr>
    </table>
  </div>
</div>',
    [LastUpdatedTime] = GETUTCDATE()
WHERE [Code] = N'BookingConfirmationEmail'
  AND [Body] LIKE N'%max-width:600px;margin:0 auto;background:#faf6f0;padding:24px;%'
  AND [Body] NOT LIKE N'%icon-check@cinema%';

IF NOT EXISTS (SELECT 1 FROM [Template] WHERE [Code] = N'BookingConfirmationSms')
BEGIN
    INSERT INTO [Template] ([Id], [Code], [Name], [Channel], [Subject], [Body], [IsActive], [CreationTime]) VALUES
    (NEWID(), N'BookingConfirmationSms', N'Xác nhận đặt vé (SMS)', 2, NULL,
N'Cinema: dat ve {{BookingCode}} thanh cong. {{MovieTitle}} {{ShowTime}} {{RoomName}}, ghe {{SeatLabels}}. Tong {{TotalAmount}}. Xuat trinh ma QR tai cong soat ve.', 1, GETUTCDATE());
END
-- Account e-mails (verify e-mail, reset password): tokens {{Email}}, {{Link}}, {{ValidFor}}. Admin-editable in the Template screen.
IF NOT EXISTS (SELECT 1 FROM [Template] WHERE [Code] = N'VerifyEmailEmail')
BEGIN
    INSERT INTO [Template] ([Id], [Code], [Name], [Channel], [Subject], [Body], [IsActive], [CreationTime]) VALUES
    (NEWID(), N'VerifyEmailEmail', N'Xác nhận email (Email)', 1, N'Xác nhận email tài khoản Midnight Premium',
N'<div style="margin:0;padding:24px 12px;background:#f6f2ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4dccf;">
<tr><td style="background:#1c1613;padding:22px 32px;font:bold 14px Arial,Helvetica,sans-serif;letter-spacing:3px;color:#e5a63a;">MIDNIGHT PREMIUM</td></tr>
<tr><td style="padding:34px 32px 6px;text-align:center;"><div style="display:inline-block;width:64px;height:64px;line-height:64px;border-radius:50%;background:#fbf1dc;font-size:30px;">&#9993;</div></td></tr>
<tr><td style="padding:10px 32px;text-align:center;font:bold 24px Arial,Helvetica,sans-serif;color:#1c1613;">Xác nhận địa chỉ email</td></tr>
<tr><td style="padding:0 40px 8px;text-align:center;font:15px/1.6 Arial,Helvetica,sans-serif;color:#5b5047;">Cảm ơn bạn đã đăng ký. Hãy xác nhận email để bảo vệ tài khoản và bắt đầu đặt vé xem phim.</td></tr>
<tr><td style="padding:0 40px 24px;text-align:center;font:14px/1.6 Arial,Helvetica,sans-serif;color:#1c1613;"><b>{{Email}}</b></td></tr>
<tr><td align="center" style="padding:0 32px 26px;"><a href="{{Link}}" style="display:inline-block;background:#e5a63a;color:#1c1613;font:bold 16px Arial,Helvetica,sans-serif;text-decoration:none;padding:15px 40px;border-radius:8px;">Xác nhận email</a></td></tr>
<tr><td style="padding:0 40px 28px;text-align:center;font:13px/1.6 Arial,Helvetica,sans-serif;color:#8a7e73;">Liên kết hết hạn sau <b>{{ValidFor}}</b>.<br>Nút không hoạt động? Sao chép liên kết này vào trình duyệt:<br><a href="{{Link}}" style="color:#b97d12;word-break:break-all;">{{Link}}</a></td></tr>
<tr><td style="background:#f6f2ec;padding:18px 32px;text-align:center;font:12px/1.6 Arial,Helvetica,sans-serif;color:#8a7e73;">Nếu bạn không đăng ký tài khoản, hãy bỏ qua email này.<br>&copy; Midnight Premium</td></tr>
</table>
</div>', 1, GETUTCDATE());
END
IF NOT EXISTS (SELECT 1 FROM [Template] WHERE [Code] = N'ResetPasswordEmail')
BEGIN
    INSERT INTO [Template] ([Id], [Code], [Name], [Channel], [Subject], [Body], [IsActive], [CreationTime]) VALUES
    (NEWID(), N'ResetPasswordEmail', N'Đặt lại mật khẩu (Email)', 1, N'Đặt lại mật khẩu Midnight Premium',
N'<div style="margin:0;padding:24px 12px;background:#f6f2ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4dccf;">
<tr><td style="background:#1c1613;padding:22px 32px;font:bold 14px Arial,Helvetica,sans-serif;letter-spacing:3px;color:#e5a63a;">MIDNIGHT PREMIUM</td></tr>
<tr><td style="padding:34px 32px 6px;text-align:center;"><div style="display:inline-block;width:64px;height:64px;line-height:64px;border-radius:50%;background:#fbf1dc;font-size:30px;">&#128273;</div></td></tr>
<tr><td style="padding:10px 32px;text-align:center;font:bold 24px Arial,Helvetica,sans-serif;color:#1c1613;">Đặt lại mật khẩu</td></tr>
<tr><td style="padding:0 40px 8px;text-align:center;font:15px/1.6 Arial,Helvetica,sans-serif;color:#5b5047;">Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Bấm nút bên dưới để chọn mật khẩu mới.</td></tr>
<tr><td style="padding:0 40px 24px;text-align:center;font:14px/1.6 Arial,Helvetica,sans-serif;color:#1c1613;"><b>{{Email}}</b></td></tr>
<tr><td align="center" style="padding:0 32px 26px;"><a href="{{Link}}" style="display:inline-block;background:#e5a63a;color:#1c1613;font:bold 16px Arial,Helvetica,sans-serif;text-decoration:none;padding:15px 40px;border-radius:8px;">Đặt lại mật khẩu</a></td></tr>
<tr><td style="padding:0 40px 28px;text-align:center;font:13px/1.6 Arial,Helvetica,sans-serif;color:#8a7e73;">Liên kết hết hạn sau <b>{{ValidFor}}</b>.<br>Nút không hoạt động? Sao chép liên kết này vào trình duyệt:<br><a href="{{Link}}" style="color:#b97d12;word-break:break-all;">{{Link}}</a></td></tr>
<tr><td style="background:#f6f2ec;padding:18px 32px;text-align:center;font:12px/1.6 Arial,Helvetica,sans-serif;color:#8a7e73;">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu hiện tại vẫn được giữ nguyên.<br>&copy; Midnight Premium</td></tr>
</table>
</div>', 1, GETUTCDATE());
END
-- ===== end notification templates =====

-- ============================================================
-- Movie friendly-URL slug
-- Identical in create_db.sql and upgrade_db.sql (idempotent). Backfill + dedupe run through
-- sp_executesql so they compile after the column exists, matching the pattern used for
-- DayOfWeek/TheaterId above. On a fresh database the backfill is a no-op (no rows yet).
-- ============================================================
IF COL_LENGTH('dbo.Movie', 'Slug') IS NULL
BEGIN
    ALTER TABLE [Movie] ADD [Slug] nvarchar(320) NULL;
END

DECLARE @movieSlugVnFrom nvarchar(100) = N'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđäåëîïöûüñç';
DECLARE @movieSlugVnTo   nvarchar(100) =
    REPLICATE(N'a', 17) + REPLICATE(N'e', 11) + REPLICATE(N'i', 5) + REPLICATE(N'o', 17) +
    REPLICATE(N'u', 11) + REPLICATE(N'y', 5) + N'd' +
    REPLICATE(N'a', 2) + N'e' + REPLICATE(N'i', 2) + N'o' + REPLICATE(N'u', 2) + N'n' + N'c';

DECLARE @movieSlugBackfillSql nvarchar(max) = N'
;WITH Base AS (
    SELECT [Id], TRANSLATE(LOWER(LTRIM(RTRIM([Title]))), @vnFrom, @vnTo) AS txt
    FROM [Movie]
    WHERE [Slug] IS NULL OR [Slug] = @empty
),
Tally AS (
    SELECT TOP (320) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
    FROM sys.all_objects
),
Chars AS (
    SELECT b.[Id], t.n, SUBSTRING(b.txt, t.n, 1) AS ch
    FROM Base b CROSS JOIN Tally t
    WHERE t.n <= LEN(b.txt)
),
Mapped AS (
    SELECT [Id], n, CASE WHEN ch LIKE @alnumPattern THEN ch ELSE @dash END AS mch
    FROM Chars
),
Dashed AS (
    SELECT [Id], STRING_AGG(mch, @empty) WITHIN GROUP (ORDER BY n) AS dashed
    FROM Mapped
    GROUP BY [Id]
),
Collapsed AS (
    SELECT [Id],
        TRIM(@dash FROM REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(dashed,
            @doubleDash, @dash), @doubleDash, @dash), @doubleDash, @dash), @doubleDash, @dash),
            @doubleDash, @dash), @doubleDash, @dash), @doubleDash, @dash), @doubleDash, @dash), @doubleDash, @dash)) AS collapsed
    FROM Dashed
),
BaseSlugs AS (
    SELECT [Id],
        CASE
            WHEN collapsed IS NULL OR LEFT(collapsed, 300) = @empty THEN @moviePattern
            WHEN TRY_CONVERT(uniqueidentifier, TRIM(@dash FROM LEFT(collapsed, 300))) IS NOT NULL
                THEN @moviePrefix + TRIM(@dash FROM LEFT(collapsed, 300))
            ELSE TRIM(@dash FROM LEFT(collapsed, 300))
        END AS baseSlug
    FROM Collapsed
)
UPDATE m
SET m.[Slug] = bs.baseSlug
FROM [Movie] m
JOIN BaseSlugs bs ON bs.[Id] = m.[Id];
';
EXEC sp_executesql @movieSlugBackfillSql,
    N'@vnFrom nvarchar(100), @vnTo nvarchar(100), @empty nvarchar(10), @alnumPattern nvarchar(10), @dash nvarchar(5), @doubleDash nvarchar(5), @moviePattern nvarchar(20), @moviePrefix nvarchar(20)',
    @vnFrom = @movieSlugVnFrom, @vnTo = @movieSlugVnTo, @empty = N'', @alnumPattern = N'[a-z0-9]', @dash = N'-', @doubleDash = N'--', @moviePattern = N'movie', @moviePrefix = N'movie-';

-- Safety net: a blank/whitespace-only Title produces no characters to slugify, so the CTE chain
-- above drops that row entirely and its Slug is still NULL here. Title is required at the
-- application layer, so this only guards old/bad data; it runs before dedup so any resulting
-- collisions still get a numeric suffix below.
DECLARE @movieSlugFallbackSql nvarchar(max) = N'UPDATE [Movie] SET [Slug] = @moviePattern WHERE [Slug] IS NULL OR [Slug] = @empty;';
EXEC sp_executesql @movieSlugFallbackSql, N'@moviePattern nvarchar(20), @empty nvarchar(10)', @moviePattern = N'movie', @empty = N'';

-- First collision pass: numeric suffix by creation order.
DECLARE @movieSlugDedupe1Sql nvarchar(max) = N'
;WITH Dupes AS (
    SELECT [Id], [Slug], ROW_NUMBER() OVER (PARTITION BY [Slug] ORDER BY [CreationTime], [Id]) AS rn
    FROM [Movie]
)
UPDATE m
SET m.[Slug] = m.[Slug] + @dash + CAST(d.rn AS nvarchar(10))
FROM [Movie] m
JOIN Dupes d ON d.[Id] = m.[Id] AND d.rn > 1;
';
EXEC sp_executesql @movieSlugDedupe1Sql, N'@dash nvarchar(5)', @dash = N'-';

-- Safety pass: a numeric suffix above can itself collide with an already-taken slug (e.g. "Wicked"
-- and "Wicked 2" both landing on "wicked-2"). Disambiguate any survivors with part of their own Id.
DECLARE @movieSlugDedupe2Sql nvarchar(max) = N'
;WITH StillDupes AS (
    SELECT [Id], [Slug], ROW_NUMBER() OVER (PARTITION BY [Slug] ORDER BY [CreationTime], [Id]) AS rn
    FROM [Movie]
)
UPDATE m
SET m.[Slug] = m.[Slug] + @dash + LOWER(LEFT(CONVERT(nvarchar(36), m.[Id]), 8))
FROM [Movie] m
JOIN StillDupes d ON d.[Id] = m.[Id] AND d.rn > 1;
';
EXEC sp_executesql @movieSlugDedupe2Sql, N'@dash nvarchar(5)', @dash = N'-';

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Movie') AND name = 'Slug' AND is_nullable = 1)
BEGIN
    EXEC('ALTER TABLE [Movie] ALTER COLUMN [Slug] nvarchar(320) NOT NULL');
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Movie_Slug' AND object_id = OBJECT_ID('dbo.Movie'))
BEGIN
    EXEC('CREATE UNIQUE INDEX [IX_Movie_Slug] ON [Movie] ([Slug])');
END
-- ===== end movie slug =====

-- ============================================================
-- Person directory: name -> photo lookup for Cast & Crew (no FKs)
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). Name-keyed lookup only: no
-- relation to Movie, Director or Cast. Used to resolve a photo for a cast/director name.
IF OBJECT_ID('dbo.Person', 'U') IS NULL
BEGIN
    CREATE TABLE [Person] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [Name] nvarchar(200) NOT NULL,
        [PhotoUrl] nvarchar(500) NULL,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_Person] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_Person_Name] ON [Person] ([Name]);
END
-- ===== end person directory =====

-- ============================================================
-- MovieCredit: explicit Person <-> Movie credits (Director/Actor, ordered, optional character name)
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). Movie.Director/Movie.Cast stay as
-- plain text and are unaffected; when a movie has MovieCredit rows the app prefers those.
IF OBJECT_ID('dbo.MovieCredit', 'U') IS NULL
BEGIN
    CREATE TABLE [MovieCredit] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [MovieId] uniqueidentifier NOT NULL,
        [PersonId] uniqueidentifier NOT NULL,
        [CreditType] int NOT NULL,
        [CharacterName] nvarchar(200) NULL,
        [DisplayOrder] int NOT NULL DEFAULT 0,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_MovieCredit] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_MovieCredit_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE CASCADE,
        CONSTRAINT [FK_MovieCredit_Person_PersonId] FOREIGN KEY ([PersonId]) REFERENCES [Person] ([Id])
    );
    CREATE UNIQUE INDEX [IX_MovieCredit_MovieId_PersonId_CreditType] ON [MovieCredit] ([MovieId], [PersonId], [CreditType]);
    CREATE INDEX [IX_MovieCredit_PersonId] ON [MovieCredit] ([PersonId]);
END
-- ===== end movie credit =====

-- ============================================================
-- SplashBanner: single-image popup promo shown once per browser session on CinemaUser (no FKs)
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent).
IF OBJECT_ID('dbo.SplashBanner', 'U') IS NULL
BEGIN
    CREATE TABLE [SplashBanner] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [Title] nvarchar(200) NOT NULL,
        [ImageUrl] nvarchar(500) NOT NULL,
        [LinkUrl] nvarchar(500) NULL,
        [StartDate] datetime NOT NULL,
        [EndDate] datetime NOT NULL,
        [IsPublished] bit NOT NULL DEFAULT 0,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_SplashBanner] PRIMARY KEY ([Id])
    );
    CREATE INDEX [IX_SplashBanner_IsPublished_EndDate] ON [SplashBanner] ([IsPublished], [EndDate]);
END
-- ===== end splash banner =====

-- ============================================================
-- EF Core migrations baseline
-- ============================================================
-- The schema above is intentionally maintained by hand (see CLAUDE.md: schema changes go into
-- create_db.sql/upgrade_db.sql, never `dotnet ef migrations add`). Stamping the history table here
-- marks this fresh database as already migrated, so `dotnet ef database update` applies only later
-- migrations instead of trying to re-create everything.
--
-- Keep this row in sync with the InitialBaseline migration id if it is ever regenerated.

IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = '__EFMigrationsHistory')
BEGIN
    CREATE TABLE [__EFMigrationsHistory] (
        [MigrationId] nvarchar(150) NOT NULL,
        [ProductVersion] nvarchar(32) NOT NULL,
        CONSTRAINT [PK___EFMigrationsHistory] PRIMARY KEY ([MigrationId])
    );
END

IF NOT EXISTS (SELECT 1 FROM [__EFMigrationsHistory] WHERE [MigrationId] = N'20260726064153_InitialBaseline')
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20260726064153_InitialBaseline', N'9.0.0');
END

-- Row-versioned reads: readers must not block on, or deadlock with, writers (see upgrade_db.sql for the full reason).
IF EXISTS (SELECT 1 FROM sys.databases WHERE name = DB_NAME() AND is_read_committed_snapshot_on = 0)
BEGIN
    DECLARE @rcsi nvarchar(max) = N'ALTER DATABASE ' + QUOTENAME(DB_NAME()) + N' SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;';
    EXEC (@rcsi);
END
