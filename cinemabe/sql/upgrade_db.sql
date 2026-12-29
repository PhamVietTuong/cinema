-- ============================================================
-- upgrade_db.sql  —  Schema upgrade script
-- Run this on an existing Cinema database when updating from a database
-- predating the current create_db.sql baseline.
--
-- Reset alongside a full rewrite of create_db.sql (new baseline, new database) —
-- there is nothing to apply from the old baseline to the new one. Add new
-- ALTER TABLE / CREATE TABLE statements below as the schema evolves from here.
-- Each change should be guarded with IF NOT EXISTS checks so the script stays
-- safely re-runnable.
-- ============================================================

-- ============================================================
-- Inventory: opt-in stock tracking, combos, stock ledger, storage plans
-- ============================================================
-- Existing rows end up untracked (TrackInventory = 0) and non-combo, so behaviour is unchanged until
-- an admin switches tracking on.

IF COL_LENGTH('dbo.FoodAndDrink', 'TrackInventory') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [TrackInventory] bit NOT NULL CONSTRAINT [DF_FoodAndDrink_TrackInventory] DEFAULT 0;
END

IF COL_LENGTH('dbo.FoodAndDrink', 'QuantityOnHand') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [QuantityOnHand] int NOT NULL CONSTRAINT [DF_FoodAndDrink_QuantityOnHand] DEFAULT 0;
END

IF COL_LENGTH('dbo.FoodAndDrink', 'LowStockThreshold') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [LowStockThreshold] int NOT NULL CONSTRAINT [DF_FoodAndDrink_LowStockThreshold] DEFAULT 0;
END

IF COL_LENGTH('dbo.FoodAndDrink', 'TargetStockLevel') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [TargetStockLevel] int NOT NULL CONSTRAINT [DF_FoodAndDrink_TargetStockLevel] DEFAULT 0;
END

IF COL_LENGTH('dbo.FoodAndDrink', 'IsCombo') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [IsCombo] bit NOT NULL CONSTRAINT [DF_FoodAndDrink_IsCombo] DEFAULT 0;
END

IF COL_LENGTH('dbo.FoodAndDrink', 'IsDrink') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [IsDrink] bit NOT NULL CONSTRAINT [DF_FoodAndDrink_IsDrink] DEFAULT 0;
    -- One-time backfill of the known seeded drinks; admins classify anything else from the item dialog.
    EXEC('UPDATE [FoodAndDrink] SET [IsDrink] = 1 WHERE [IsCombo] = 0 AND [Name] IN (N''Coca-Cola'', N''Pepsi'', N''Trà Đào Cam Sả'', N''Nước Suối'', N''Trà Sữa Trân Châu'')');
END

IF OBJECT_ID('dbo.CK_FoodAndDrink_QuantityOnHand', 'C') IS NULL
BEGIN
    EXEC('ALTER TABLE [FoodAndDrink] ADD CONSTRAINT [CK_FoodAndDrink_QuantityOnHand] CHECK ([QuantityOnHand] >= 0)');
END

IF OBJECT_ID('dbo.ComboItem', 'U') IS NULL
BEGIN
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
END

IF OBJECT_ID('dbo.StockMovement', 'U') IS NULL
BEGIN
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
END

-- ============================================================
-- Staff security foundation: override PIN, audit log
-- ============================================================
IF COL_LENGTH('dbo.User', 'OverridePinHash') IS NULL
BEGIN
    ALTER TABLE [User] ADD [OverridePinHash] varbinary(64) NULL;
END

IF COL_LENGTH('dbo.User', 'OverridePinSalt') IS NULL
BEGIN
    ALTER TABLE [User] ADD [OverridePinSalt] varbinary(128) NULL;
END

IF COL_LENGTH('dbo.User', 'OverridePinFailedCount') IS NULL
BEGIN
    ALTER TABLE [User] ADD [OverridePinFailedCount] int NOT NULL CONSTRAINT [DF_User_OverridePinFailedCount] DEFAULT 0;
END

IF COL_LENGTH('dbo.User', 'OverridePinLockoutEndUtc') IS NULL
BEGIN
    ALTER TABLE [User] ADD [OverridePinLockoutEndUtc] datetime NULL;
END

IF OBJECT_ID('dbo.AuditLog', 'U') IS NULL
BEGIN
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
END

-- ── P8a incidents ────────────────────────────────────────────────────────────
IF OBJECT_ID('dbo.Incident', 'U') IS NULL
BEGIN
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
END
-- ── end P8a incidents ────────────────────────────────────────────────────────

-- ── P8c workforce ────────────────────────────────────────────────────────────
IF OBJECT_ID('dbo.StaffShift', 'U') IS NULL
BEGIN
    CREATE TABLE [StaffShift] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [TheaterId] uniqueidentifier NOT NULL,
        [UserId] uniqueidentifier NOT NULL,
        [StartTime] datetime NOT NULL,
        [EndTime] datetime NOT NULL,
        [Note] nvarchar(500) NULL,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_StaffShift] PRIMARY KEY ([Id])
    );
    CREATE INDEX [IX_StaffShift_TheaterId_StartTime] ON [StaffShift] ([TheaterId], [StartTime]);
    CREATE INDEX [IX_StaffShift_UserId_StartTime] ON [StaffShift] ([UserId], [StartTime]);
END

-- ── end P8c workforce ────────────────────────────────────────────────────────

-- ============================================================
-- P3 gate: InvoiceTicket.UsedAt / UsedByUserId
-- ============================================================
IF COL_LENGTH('dbo.InvoiceTicket', 'UsedAt') IS NULL
BEGIN
    ALTER TABLE [InvoiceTicket] ADD [UsedAt] datetime NULL;
END
IF COL_LENGTH('dbo.InvoiceTicket', 'UsedByUserId') IS NULL
BEGIN
    ALTER TABLE [InvoiceTicket] ADD [UsedByUserId] uniqueidentifier NULL;
END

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
-- Removed staff roles cleanup: TheaterManager, BoxOfficeStaff, GateStaff, KitchenStaff, RegionalManager
-- ============================================================
IF EXISTS (
    SELECT 1 FROM [User] u
    JOIN [UserType] ut ON ut.Id = u.UserTypeId
    WHERE ut.[Name] IN (N'TheaterManager', N'BoxOfficeStaff', N'GateStaff', N'KitchenStaff', N'RegionalManager')
)
BEGIN
    THROW 50001, 'Users still hold a removed role (TheaterManager/BoxOfficeStaff/GateStaff/KitchenStaff/RegionalManager). Reassign them to another role before re-running this script.', 1;
END

IF OBJECT_ID('dbo.UserTheater', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.UserTheater;
END

DELETE FROM [UserType] WHERE [Name] IN (N'TheaterManager', N'BoxOfficeStaff', N'GateStaff', N'KitchenStaff', N'RegionalManager');

-- ============================================================
-- Weekly ticket pricing (TicketPrice.DayOfWeek)
-- ============================================================
-- Replaces the old IsHoliday bit with a System.DayOfWeek column (0=Sunday..6=Saturday), so a row can
-- price Mon-Sun independently. Holiday pricing moves to the Holiday table, matched by calendar date,
-- so former IsHoliday=1 rows are dropped and each remaining row fans out to all 7 days with the same
-- multiplier it already had. Re-running this block is a no-op.
IF COL_LENGTH('dbo.TicketPrice', 'IsHoliday') IS NOT NULL
BEGIN
    SET XACT_ABORT ON;
    BEGIN TRAN;

    -- Drop every index that references IsHoliday, not just the one name this baseline expects —
    -- a database that picked up a differently-named index on that column (e.g. from an older,
    -- unmigrated baseline) would otherwise fail at DROP COLUMN below instead of here.
    DECLARE @dropIndexSql nvarchar(max) = (
        SELECT STRING_AGG(CAST('DROP INDEX [' + i.name + '] ON [TicketPrice];' AS nvarchar(max)), ' ')
        FROM sys.indexes i
        JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
        JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
        WHERE i.object_id = OBJECT_ID('dbo.TicketPrice') AND c.name = 'IsHoliday'
    );
    IF @dropIndexSql IS NOT NULL
    BEGIN
        EXEC(@dropIndexSql);
    END

    IF COL_LENGTH('dbo.TicketPrice', 'DayOfWeek') IS NULL
    BEGIN
        ALTER TABLE [TicketPrice] ADD [DayOfWeek] int NULL;
    END

    EXEC('DELETE FROM [TicketPrice] WHERE [IsHoliday] = 1');

    EXEC('ALTER TABLE [TicketPrice] DROP COLUMN [IsHoliday]');

    EXEC('UPDATE [TicketPrice] SET [DayOfWeek] = 0');

    EXEC('INSERT INTO [TicketPrice] ([Id], [TheaterId], [RoomTypeId], [TimeSlotId], [DayOfWeek], [PriceMultiplier], [CreationTime])
          SELECT NEWID(), tp.[TheaterId], tp.[RoomTypeId], tp.[TimeSlotId], d.[D], tp.[PriceMultiplier], GETUTCDATE()
          FROM [TicketPrice] tp
          CROSS JOIN (VALUES (1), (2), (3), (4), (5), (6)) AS d(D)
          WHERE tp.[DayOfWeek] = 0');

    EXEC('ALTER TABLE [TicketPrice] ALTER COLUMN [DayOfWeek] int NOT NULL');

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TicketPrice_TheaterId_RoomTypeId_TimeSlotId_DayOfWeek' AND object_id = OBJECT_ID('dbo.TicketPrice'))
    BEGIN
        EXEC('CREATE UNIQUE INDEX [IX_TicketPrice_TheaterId_RoomTypeId_TimeSlotId_DayOfWeek] ON [TicketPrice] ([TheaterId], [RoomTypeId], [TimeSlotId], [DayOfWeek])');
    END

    COMMIT TRAN;
END

-- ============================================================
-- Seat.Kind: Standard (0) or Aisle (2). Double is still derived from SeatGroupId.
-- ============================================================
IF COL_LENGTH('dbo.Seat', 'Kind') IS NULL
BEGIN
    ALTER TABLE [Seat] ADD [Kind] int NOT NULL CONSTRAINT [DF_Seat_Kind] DEFAULT 0;
END

-- ============================================================
-- InvoiceTicket.SeatLabel: seat label frozen at sale time
-- ============================================================
-- InvoiceTicket has a filtered index (IX_InvoiceTicket_ActiveSeat), so any UPDATE against it requires
-- these session settings, matching the defaults EF Core's own migrations always emit.
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;

IF COL_LENGTH('dbo.InvoiceTicket', 'SeatLabel') IS NULL
BEGIN
    ALTER TABLE [InvoiceTicket] ADD [SeatLabel] nvarchar(16) NULL;
END

-- One-time BEST-EFFORT backfill: numbers each existing ticket's seat with TODAY's room layout
-- (row-position numbering; a double seat = one slot; an aisle takes no slot; blocked seats still
-- count). If the room was re-paired/resized since the sale this is NOT a true historical
-- reconstruction — it only keeps old rows from being blank. Must stay equivalent to
-- Cinema.Business/Helpers/SeatNumbering.cs. Safe to re-run: only rows where SeatLabel IS NULL are
-- touched. An aisle seat is never ticketed, so it never matches the JOIN below.
EXEC('
;WITH s1 AS (
    SELECT s.[Id], s.[RoomId], s.[RowName], s.[ColIndex], s.[Kind],
           CASE WHEN s.[Kind] = 2 THEN NULL ELSE s.[SeatGroupId] END AS [SeatGroupId],
           LAG(CASE WHEN s.[Kind] = 2 THEN NULL ELSE s.[SeatGroupId] END)
               OVER (PARTITION BY s.[RoomId], s.[RowName] ORDER BY s.[ColIndex]) AS [PrevGroupId],
           COUNT(*) OVER (PARTITION BY s.[RoomId], s.[RowName], s.[SeatGroupId]) AS [GroupSizeInRow]
    FROM [Seat] s
), s2 AS (
    SELECT [Id], [RowName],
           SUM(CASE WHEN [Kind] = 2 THEN 0
                    WHEN [SeatGroupId] IS NOT NULL AND [PrevGroupId] = [SeatGroupId] AND [GroupSizeInRow] = 2
                    THEN 0 ELSE 1 END)
               OVER (PARTITION BY [RoomId], [RowName] ORDER BY [ColIndex] ROWS UNBOUNDED PRECEDING) AS [DisplayNumber]
    FROM s1
)
UPDATE t SET t.[SeatLabel] = s2.[RowName] + CAST(s2.[DisplayNumber] AS nvarchar(10))
FROM [InvoiceTicket] t
JOIN s2 ON s2.[Id] = t.[SeatId]
WHERE t.[SeatLabel] IS NULL');

-- ============================================================
-- Removed staff features cleanup (after-sales, cash close, drawer, complaints, time clock, tasks, storage plans, refund, checklists)
-- ============================================================
-- No role check like the "removed staff roles" block above: these tables just stop being used by the
-- app (EF no longer maps them), so dropping them is safe even before this script runs. FK-safe order:
-- children before parents.
IF OBJECT_ID('dbo.CashMovement', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.CashMovement;
END

IF OBJECT_ID('dbo.CashDrawerSession', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.CashDrawerSession;
END

IF OBJECT_ID('dbo.StoragePlanItem', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.StoragePlanItem;
END

IF OBJECT_ID('dbo.StoragePlan', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.StoragePlan;
END

IF OBJECT_ID('dbo.StaffTask', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.StaffTask;
END

IF OBJECT_ID('dbo.TimeClockEntry', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.TimeClockEntry;
END

IF OBJECT_ID('dbo.Complaint', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.Complaint;
END

-- Refund feature removed: old Refunded (4) invoices already had their seats/points/stock reversed, so
-- they are reclassified as Cancelled before the now-unused columns are dropped.
IF COL_LENGTH('dbo.Invoice', 'Status') IS NOT NULL
BEGIN
    UPDATE [Invoice] SET [Status] = 2 WHERE [Status] = 4;
END

IF COL_LENGTH('dbo.Invoice', 'RefundedAt') IS NOT NULL
BEGIN
    ALTER TABLE [Invoice] DROP COLUMN [RefundedAt];
END

IF COL_LENGTH('dbo.Invoice', 'RefundReasonCode') IS NOT NULL
BEGIN
    ALTER TABLE [Invoice] DROP COLUMN [RefundReasonCode];
END

IF OBJECT_ID('dbo.ChecklistRunItem', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.ChecklistRunItem;
END

IF OBJECT_ID('dbo.ChecklistRun', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.ChecklistRun;
END

IF OBJECT_ID('dbo.ChecklistTemplateItem', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.ChecklistTemplateItem;
END

IF OBJECT_ID('dbo.ChecklistTemplate', 'U') IS NOT NULL
BEGIN
    DROP TABLE dbo.ChecklistTemplate;
END

-- ============================================================
-- Loyalty points: admin-configurable conversion rate, per theater
-- ============================================================
IF OBJECT_ID('dbo.LoyaltySetting', 'U') IS NULL
BEGIN
    CREATE TABLE [LoyaltySetting] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [TheaterId] uniqueidentifier NOT NULL,
        [PointsPerUnit] int NOT NULL,
        [PointValueVnd] int NOT NULL,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_LoyaltySetting] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_LoyaltySetting_TheaterId] ON [LoyaltySetting] ([TheaterId]);
END

-- Per-theater only: drop the global default row (TheaterId NULL) and make TheaterId mandatory. A theater without a
-- row now uses the built-in default (1,000 VND = 1 point; 100 points = 1,000 VND, i.e. PointValueVnd = 10).
SET QUOTED_IDENTIFIER ON;
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.LoyaltySetting') AND name = 'TheaterId' AND is_nullable = 1)
BEGIN
    DELETE FROM [LoyaltySetting] WHERE [TheaterId] IS NULL;
    DROP INDEX [IX_LoyaltySetting_TheaterId] ON [LoyaltySetting];
    ALTER TABLE [LoyaltySetting] ALTER COLUMN [TheaterId] uniqueidentifier NOT NULL;
    CREATE UNIQUE INDEX [IX_LoyaltySetting_TheaterId] ON [LoyaltySetting] ([TheaterId]);
END

-- ===== patron category ID-check notice =====
IF COL_LENGTH('dbo.PatronCategory', 'RequiresIdCheck') IS NULL
BEGIN
    ALTER TABLE [PatronCategory] ADD [RequiresIdCheck] bit NOT NULL CONSTRAINT [DF_PatronCategory_RequiresIdCheck] DEFAULT 0;
END

IF COL_LENGTH('dbo.PatronCategory', 'IdCheckMessage') IS NULL
BEGIN
    ALTER TABLE [PatronCategory] ADD [IdCheckMessage] nvarchar(1000) NULL;
END
-- ===== end patron category ID-check notice =====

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

-- Hide the "Bắp nước" block when the booking has no concessions: swap the stock label + {{Concessions}} lines for
-- {{ConcessionsSection}} (empty without food). Only the exact stock lines are replaced; other customizations stay.
UPDATE [Template]
SET [Body] = REPLACE([Body], N'<div style="font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#8a8176;margin:0 0 4px;">Bắp nước</div>
        <div style="font-size:14px;margin:0 0 16px;">{{Concessions}}</div>', N'{{ConcessionsSection}}'),
    [LastUpdatedTime] = GETUTCDATE()
WHERE [Code] = N'BookingConfirmationEmail'
  AND [Body] LIKE N'%<div style="font-size:14px;margin:0 0 16px;">{{Concessions}}</div>%'
  AND [Body] NOT LIKE N'%{{ConcessionsSection}}%';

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
-- Promotion programs: customer-facing promo cards (Cinestar-style), separate from Discount.
-- Idempotent. Historical: this creates StacksWithMembershipDiscount, which the "Discount simplification" block below drops again
-- (create_db.sql no longer has the column).
-- ============================================================
IF OBJECT_ID('dbo.PromotionProgram', 'U') IS NULL
BEGIN
    CREATE TABLE [PromotionProgram] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [Title] nvarchar(200) NOT NULL,
        [Summary] nvarchar(500) NULL,
        [BannerUrl] nvarchar(max) NULL,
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
        [StacksWithMembershipDiscount] bit NOT NULL DEFAULT 0,
        [TermsText] nvarchar(2000) NULL,
        [DisplayOrder] int NOT NULL DEFAULT 0,
        [IsPublished] bit NOT NULL DEFAULT 0,
        [AutoApply] bit NOT NULL DEFAULT 0,
        [LinkedDiscountId] uniqueidentifier NULL,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_PromotionProgram] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_PromotionProgram_MemberShip_MinMemberShipId] FOREIGN KEY ([MinMemberShipId]) REFERENCES [MemberShip] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_PromotionProgram_Discount_LinkedDiscountId] FOREIGN KEY ([LinkedDiscountId]) REFERENCES [Discount] ([Id]) ON DELETE SET NULL
    );
    CREATE INDEX [IX_PromotionProgram_IsPublished_EndDate] ON [PromotionProgram] ([IsPublished], [EndDate]);
    CREATE INDEX [IX_PromotionProgram_MinMemberShipId] ON [PromotionProgram] ([MinMemberShipId]);
    CREATE INDEX [IX_PromotionProgram_LinkedDiscountId] ON [PromotionProgram] ([LinkedDiscountId]);
END

IF OBJECT_ID('dbo.PromotionProgramPrice', 'U') IS NULL
BEGIN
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
    CREATE UNIQUE INDEX [IX_PromotionProgramPrice_PromotionProgramId_ProjectionForm_SeatKind] ON [PromotionProgramPrice] ([PromotionProgramId], [ProjectionForm], [SeatKind]);
END

IF OBJECT_ID('dbo.PromotionProgramSchedule', 'U') IS NULL
BEGIN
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
    CREATE INDEX [IX_PromotionProgramSchedule_PromotionProgramId] ON [PromotionProgramSchedule] ([PromotionProgramId]);
    CREATE INDEX [IX_PromotionProgramSchedule_TheaterId] ON [PromotionProgramSchedule] ([TheaterId]);
END

IF COL_LENGTH('dbo.Invoice', 'PromotionProgramId') IS NULL
BEGIN
    ALTER TABLE [Invoice] ADD [PromotionProgramId] uniqueidentifier NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_Invoice_PromotionProgram_PromotionProgramId')
BEGIN
    EXEC('ALTER TABLE [Invoice] ADD CONSTRAINT [FK_Invoice_PromotionProgram_PromotionProgramId] FOREIGN KEY ([PromotionProgramId]) REFERENCES [PromotionProgram] ([Id]) ON DELETE SET NULL');
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_PromotionProgramId' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_PromotionProgramId] ON [Invoice] ([PromotionProgramId])');
END
-- ===== end promotion programs =====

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
-- Movie.ImdbId: optional IMDb id used for the OMDb ratings lookup
-- ============================================================
IF COL_LENGTH('dbo.Movie', 'ImdbId') IS NULL
BEGIN
    ALTER TABLE [Movie] ADD [ImdbId] nvarchar(20) NULL;
END
-- ===== end movie imdb id =====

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
-- Removed: Roster / shift scheduling (StaffShift) and the manager-override PIN
-- ============================================================
-- Both features were removed outright; blocking/unblocking seats and rooms, and POS price
-- overrides, now require the Approvers role (Admin) directly — no PIN-based alternate path.

IF OBJECT_ID('dbo.StaffShift', 'U') IS NOT NULL
BEGIN
    DROP TABLE [StaffShift];
END

IF COL_LENGTH('dbo.User', 'OverridePinLockoutEndUtc') IS NOT NULL
BEGIN
    ALTER TABLE [User] DROP COLUMN [OverridePinLockoutEndUtc];
END

IF COL_LENGTH('dbo.User', 'OverridePinFailedCount') IS NOT NULL
BEGIN
    DECLARE @df sysname = (SELECT d.name FROM sys.default_constraints d
        JOIN sys.columns c ON c.object_id = d.parent_object_id AND c.column_id = d.parent_column_id
        WHERE d.parent_object_id = OBJECT_ID('dbo.User') AND c.name = 'OverridePinFailedCount');
    IF @df IS NOT NULL
    BEGIN
        EXEC('ALTER TABLE [User] DROP CONSTRAINT [' + @df + ']');
    END
    ALTER TABLE [User] DROP COLUMN [OverridePinFailedCount];
END

IF COL_LENGTH('dbo.User', 'OverridePinSalt') IS NOT NULL
BEGIN
    ALTER TABLE [User] DROP COLUMN [OverridePinSalt];
END

IF COL_LENGTH('dbo.User', 'OverridePinHash') IS NOT NULL
BEGIN
    ALTER TABLE [User] DROP COLUMN [OverridePinHash];
END
-- ===== end removed roster / manager-override PIN =====

-- ============================================================
-- Theater.Latitude/Longitude: manually-entered geo-coordinates (WGS84 decimal degrees) for
-- "nearest theater" search
-- ============================================================
IF COL_LENGTH('dbo.Theater', 'Latitude') IS NULL
BEGIN
    ALTER TABLE [Theater] ADD [Latitude] float NULL;
END

IF COL_LENGTH('dbo.Theater', 'Longitude') IS NULL
BEGIN
    ALTER TABLE [Theater] ADD [Longitude] float NULL;
END
-- ===== end theater latitude/longitude =====

-- ============================================================
-- Theater.MaxSeatsPerBooking: per-theater cap on seats in one online booking (1-50, default 10)
-- ============================================================
IF COL_LENGTH('dbo.Theater', 'MaxSeatsPerBooking') IS NULL
BEGIN
    ALTER TABLE [Theater] ADD [MaxSeatsPerBooking] int NOT NULL CONSTRAINT [DF_Theater_MaxSeatsPerBooking] DEFAULT 10;
END
-- ===== end theater max seats per booking =====

-- ============================================================
-- Theater promotion discount caps were removed: drop the two columns (and their default constraints) where they exist
-- ============================================================
IF OBJECT_ID('dbo.DF_Theater_MaxPromotionDiscountPercent', 'D') IS NOT NULL
BEGIN
    ALTER TABLE [Theater] DROP CONSTRAINT [DF_Theater_MaxPromotionDiscountPercent];
END
IF COL_LENGTH('dbo.Theater', 'MaxPromotionDiscountPercent') IS NOT NULL
BEGIN
    ALTER TABLE [Theater] DROP COLUMN [MaxPromotionDiscountPercent];
END
IF OBJECT_ID('dbo.DF_Theater_MaxHolidayPromotionDiscountPercent', 'D') IS NOT NULL
BEGIN
    ALTER TABLE [Theater] DROP CONSTRAINT [DF_Theater_MaxHolidayPromotionDiscountPercent];
END
IF COL_LENGTH('dbo.Theater', 'MaxHolidayPromotionDiscountPercent') IS NOT NULL
BEGIN
    ALTER TABLE [Theater] DROP COLUMN [MaxHolidayPromotionDiscountPercent];
END
-- ===== end theater promotion caps removed =====

-- ============================================================
-- Merge Discount/DiscountType/DiscountTheater into PromotionProgram
-- ============================================================
-- PromotionProgram becomes the single pricing entity: a program is triggered by either a
-- customer-entered Code or auto-apply, never both (see PromotionProgramManager.ValidateAsync). Every
-- existing Discount row is copied into PromotionProgram first (reusing the same Id, so a historical
-- Invoice.DiscountId value still names the row, now living in PromotionProgram) before the old tables
-- are dropped. Known limitation: a Discount's DaysOfWeekMask/StartTimeOfDay/EndTimeOfDay scope is
-- preserved only for rows with ApplyToAllTheaters = 0 (carried onto each new PromotionProgramSchedule
-- row); an all-theaters Discount that also had a day/time restriction loses that restriction, same as
-- the documented migration mapping (one Schedule row per DiscountTheater, zero rows when
-- ApplyToAllTheaters = 1).
IF COL_LENGTH('dbo.PromotionProgram', 'Code') IS NULL
BEGIN
    ALTER TABLE [PromotionProgram] ADD [Category] int NOT NULL CONSTRAINT [DF_PromotionProgram_Category] DEFAULT 0;
    ALTER TABLE [PromotionProgram] ADD [Code] nvarchar(50) NULL;
    ALTER TABLE [PromotionProgram] ADD [MaxUsage] int NULL;
    ALTER TABLE [PromotionProgram] ADD [UsedCount] int NOT NULL CONSTRAINT [DF_PromotionProgram_UsedCount] DEFAULT 0;
    ALTER TABLE [PromotionProgram] ADD [MaxDiscountAmount] float NULL;
    ALTER TABLE [PromotionProgram] ADD [MovieId] uniqueidentifier NULL;

    -- Deferred (EXEC) so the batch compiles before the columns above exist.
    EXEC('
    INSERT INTO [PromotionProgram] (
        [Id], [Title], [Summary], [BannerUrl], [Category], [Mechanic], [PercentOff], [Eligibility],
        [MinMemberShipId], [MaxAge], [StartDate], [EndDate], [ExcludeHolidays], [AllowedChannelsMask],
        [MaxTicketsPerTransaction], [StacksWithMembershipDiscount], [TermsText], [DisplayOrder],
        [IsPublished], [AutoApply], [Code], [MaxUsage], [UsedCount], [MaxDiscountAmount], [MovieId],
        [CreationTime], [LastUpdatedTime])
    SELECT
        d.[Id], LEFT(COALESCE(NULLIF(d.[Description], N''''), d.[Code], N''Discount''), 200), d.[Description], NULL,
        CASE dt.[Name] WHEN N''Theo Mùa'' THEN 1 WHEN N''Thành Viên'' THEN 2 ELSE 0 END /* Promotion/Seasonal/Membership, mapped from the old DiscountType name */,
        2 /* PercentOff */, d.[Percent], 0 /* Everyone */,
        NULL, NULL, d.[StartDate], d.[EndDate], 0, NULL,
        NULL, 1 /* StacksWithMembershipDiscount: keep stacking exactly as Discount did */, NULL, 0,
        d.[IsActive], d.[AutoApply], d.[Code], d.[MaxUsage], d.[UsedCount], d.[MaxDiscountAmount], d.[MovieId],
        d.[CreationTime], d.[LastUpdatedTime]
    FROM [Discount] d
    LEFT JOIN [DiscountType] dt ON dt.[Id] = d.[DiscountTypeId]
    WHERE NOT EXISTS (SELECT 1 FROM [PromotionProgram] p WHERE p.[Id] = d.[Id]);

    INSERT INTO [PromotionProgramSchedule] (
        [Id], [PromotionProgramId], [TheaterId], [DaysOfWeekMask], [StartTimeOfDay], [EndTimeOfDay],
        [CreationTime], [LastUpdatedTime])
    SELECT
        NEWID(), dt.[DiscountId], dt.[TheaterId], d.[DaysOfWeekMask], d.[StartTimeOfDay], d.[EndTimeOfDay],
        dt.[CreationTime], dt.[LastUpdatedTime]
    FROM [DiscountTheater] dt
    JOIN [Discount] d ON d.[Id] = dt.[DiscountId]
    WHERE d.[ApplyToAllTheaters] = 0;

    -- An all-theaters Discount that also had a day/time restriction needs its own Schedule row (TheaterId
    -- NULL = any theater, same convention PromotionProgramSchedule already uses) carrying that
    -- restriction forward — otherwise it is silently dropped (e.g. a weekend-only auto-discount would
    -- become always-on).
    INSERT INTO [PromotionProgramSchedule] (
        [Id], [PromotionProgramId], [TheaterId], [DaysOfWeekMask], [StartTimeOfDay], [EndTimeOfDay],
        [CreationTime], [LastUpdatedTime])
    SELECT
        NEWID(), d.[Id], NULL, d.[DaysOfWeekMask], d.[StartTimeOfDay], d.[EndTimeOfDay],
        d.[CreationTime], d.[LastUpdatedTime]
    FROM [Discount] d
    WHERE d.[ApplyToAllTheaters] = 1
      AND (d.[DaysOfWeekMask] IS NOT NULL OR d.[StartTimeOfDay] IS NOT NULL OR d.[EndTimeOfDay] IS NOT NULL);
    ');

    EXEC('CREATE UNIQUE INDEX [IX_PromotionProgram_Code] ON [PromotionProgram] ([Code]) WHERE [Code] IS NOT NULL');
    EXEC('CREATE INDEX [IX_PromotionProgram_MovieId] ON [PromotionProgram] ([MovieId])');
    EXEC('ALTER TABLE [PromotionProgram] ADD CONSTRAINT [FK_PromotionProgram_Movie_MovieId] FOREIGN KEY ([MovieId]) REFERENCES [Movie] ([Id]) ON DELETE SET NULL');
END

-- Drop the now-unused LinkedDiscountId (superseded by Code above).
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_PromotionProgram_Discount_LinkedDiscountId')
BEGIN
    ALTER TABLE [PromotionProgram] DROP CONSTRAINT [FK_PromotionProgram_Discount_LinkedDiscountId];
END

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PromotionProgram_LinkedDiscountId' AND object_id = OBJECT_ID('dbo.PromotionProgram'))
BEGIN
    DROP INDEX [IX_PromotionProgram_LinkedDiscountId] ON [PromotionProgram];
END

IF COL_LENGTH('dbo.PromotionProgram', 'LinkedDiscountId') IS NOT NULL
BEGIN
    ALTER TABLE [PromotionProgram] DROP COLUMN [LinkedDiscountId];
END

-- Invoice.DiscountId becomes vestigial (historical data only, same precedent as a removed-feature
-- column) — drop its FK/index but keep the column so old invoices keep their value.
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_Invoice_Discount_DiscountId')
BEGIN
    ALTER TABLE [Invoice] DROP CONSTRAINT [FK_Invoice_Discount_DiscountId];
END

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_DiscountId' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    DROP INDEX [IX_Invoice_DiscountId] ON [Invoice];
END

IF OBJECT_ID('dbo.DiscountTheater', 'U') IS NOT NULL
BEGIN
    DROP TABLE [DiscountTheater];
END

IF OBJECT_ID('dbo.Discount', 'U') IS NOT NULL
BEGIN
    DROP TABLE [Discount];
END

IF OBJECT_ID('dbo.DiscountType', 'U') IS NOT NULL
BEGIN
    DROP TABLE [DiscountType];
END
-- ===== end merge Discount/DiscountType/DiscountTheater into PromotionProgram =====

-- ============================================================
-- Replace PromotionProgram.Category (fixed Promotion/Seasonal/Membership enum) with a managed,
-- growable PromotionCampaign table (e.g. "C'Student", "Happy Hour") — the fixed 3-value enum mostly
-- funneled everything into "Promotion" in practice, so it wasn't a useful customer-page filter.
-- Existing rows cannot be mapped automatically (the old 3 buckets don't correspond to specific
-- campaign names), so every program's CampaignId starts NULL ("uncategorized") after this runs; an
-- admin assigns campaigns via the new management screen.
-- ============================================================

IF OBJECT_ID('dbo.PromotionCampaign', 'U') IS NULL
BEGIN
    CREATE TABLE [PromotionCampaign] (
        [Id] uniqueidentifier NOT NULL DEFAULT NEWID(),
        [Name] nvarchar(100) NOT NULL,
        [CreationTime] datetime NOT NULL,
        [LastUpdatedTime] datetime NULL,
        CONSTRAINT [PK_PromotionCampaign] PRIMARY KEY ([Id])
    );
    CREATE UNIQUE INDEX [IX_PromotionCampaign_Name] ON [PromotionCampaign] ([Name]);
END

IF COL_LENGTH('dbo.PromotionProgram', 'CampaignId') IS NULL
BEGIN
    ALTER TABLE [PromotionProgram] ADD [CampaignId] uniqueidentifier NULL;
    CREATE INDEX [IX_PromotionProgram_CampaignId] ON [PromotionProgram] ([CampaignId]);
    ALTER TABLE [PromotionProgram] ADD CONSTRAINT [FK_PromotionProgram_PromotionCampaign_CampaignId]
        FOREIGN KEY ([CampaignId]) REFERENCES [PromotionCampaign] ([Id]) ON DELETE SET NULL;
END

IF COL_LENGTH('dbo.PromotionProgram', 'Category') IS NOT NULL
BEGIN
    DECLARE @categoryDefault nvarchar(200) = (
        SELECT dc.name FROM sys.default_constraints dc
        JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id
        WHERE dc.parent_object_id = OBJECT_ID('dbo.PromotionProgram') AND c.name = 'Category');
    IF @categoryDefault IS NOT NULL
    BEGIN
        EXEC('ALTER TABLE [PromotionProgram] DROP CONSTRAINT [' + @categoryDefault + ']');
    END
    ALTER TABLE [PromotionProgram] DROP COLUMN [Category];
END
-- ===== end PromotionProgram.Category -> PromotionCampaign =====

-- ============================================================
-- Evaluation: one rating per (MovieId, UserId)
-- ============================================================
-- create_db.sql / EvaluationConfiguration already declare the unique index; databases built before it
-- was enforced may hold duplicate pairs from concurrent double-rates. BACK UP FIRST: this deletes rows,
-- keeping the newest (by CreationTime, then Id) per (MovieId, UserId).
-- ============================================================

;WITH ranked AS (
    SELECT [Id], ROW_NUMBER() OVER (PARTITION BY [MovieId], [UserId] ORDER BY [CreationTime] DESC, [Id] DESC) AS rn
    FROM [Evaluation]
)
DELETE FROM ranked WHERE rn > 1;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Evaluation_MovieId_UserId' AND object_id = OBJECT_ID('dbo.Evaluation'))
BEGIN
    CREATE UNIQUE INDEX [IX_Evaluation_MovieId_UserId] ON [Evaluation] ([MovieId], [UserId]);
END
-- ===== end Evaluation unique (MovieId, UserId) =====

-- ============================================================
-- Discount simplification (2026-11-14): remove gift cards and the membership-tier percentage discount
-- ============================================================
-- Only two mechanisms stay: one PromotionProgram per invoice, then points redemption.
-- DESTRUCTIVE. Owner decision 2026-11-14: every trace of gift cards goes, including the invoices that used one.
-- Apply to the local dev database only. Any other environment needs the owner's fresh confirmation and a
-- verified backup first. Idempotent: each step is guarded and a second run changes nothing.

-- Step 1 (purge): delete each invoice that used a gift card (Invoice.GiftCardAmount > 0, or an InvoicePayment with
-- Method = 3) together with its tickets, payments, food lines and StockMovement rows (StockMovement.InvoiceId has no FK,
-- so it is deleted explicitly). The redeemed points of a purged Pending invoice are given back to its customer. Runs
-- before the columns/table are dropped, as ONE transaction (XACT_ABORT + TRY/CATCH): all of it or none of it.
-- Deliberately NOT reversed: loyalty points earned on purged Paid invoices, PromotionProgram.UsedCount, food stock
-- (the sale/restock ledger rows go, the FoodAndDrink quantities stay as they are) and historical revenue, which drops
-- by the purged invoices. InvoiceStatus: 0 Pending.
-- Dynamic SQL so the batch compiles on a database where the columns are already gone.
IF COL_LENGTH('dbo.Invoice', 'GiftCardAmount') IS NOT NULL
BEGIN
    EXEC('
    SET QUOTED_IDENTIFIER ON; -- Invoice has a filtered index, which DML requires this for (sqlcmd defaults it OFF)
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;
        DECLARE @GiftInvoices TABLE ([Id] uniqueidentifier PRIMARY KEY);
        INSERT INTO @GiftInvoices ([Id])
        SELECT [Id] FROM [Invoice] WHERE [GiftCardAmount] > 0
        UNION
        SELECT [InvoiceId] FROM [InvoicePayment] WHERE [Method] = 3;

        -- Pending invoices still hold the points they reserved: give them back.
        UPDATE u SET u.[Points] = u.[Points] + p.[Total]
        FROM [User] u
        JOIN (SELECT i.[UserId], SUM(i.[PointsRedeemed]) AS [Total]
              FROM [Invoice] i JOIN @GiftInvoices g ON g.[Id] = i.[Id]
              WHERE i.[Status] = 0 AND i.[UserId] IS NOT NULL AND i.[PointsRedeemed] > 0
              GROUP BY i.[UserId]) p ON p.[UserId] = u.[Id];

        DELETE FROM [StockMovement]       WHERE [InvoiceId] IN (SELECT [Id] FROM @GiftInvoices);
        DELETE FROM [InvoiceTicket]       WHERE [InvoiceId] IN (SELECT [Id] FROM @GiftInvoices);
        DELETE FROM [InvoicePayment]      WHERE [InvoiceId] IN (SELECT [Id] FROM @GiftInvoices);
        DELETE FROM [InvoiceFoodAndDrink] WHERE [InvoiceId] IN (SELECT [Id] FROM @GiftInvoices);
        DELETE FROM [Invoice]             WHERE [Id]        IN (SELECT [Id] FROM @GiftInvoices);
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 BEGIN ROLLBACK TRANSACTION; END;
        THROW;
    END CATCH
    ');
END

-- Step 2: drop the gift-card columns on Invoice (the unnamed DEFAULT on GiftCardAmount is looked up by name).
DECLARE @dc sysname;
SELECT @dc = dc.[name] FROM sys.default_constraints dc
JOIN sys.columns c ON c.[object_id] = dc.[parent_object_id] AND c.[column_id] = dc.[parent_column_id]
WHERE dc.[parent_object_id] = OBJECT_ID('dbo.Invoice') AND c.[name] = 'GiftCardAmount';
IF @dc IS NOT NULL
BEGIN
    EXEC('ALTER TABLE [Invoice] DROP CONSTRAINT [' + @dc + ']');
END
IF COL_LENGTH('dbo.Invoice', 'GiftCardAmount') IS NOT NULL
BEGIN
    ALTER TABLE [Invoice] DROP COLUMN [GiftCardAmount];
END
IF COL_LENGTH('dbo.Invoice', 'GiftCardId') IS NOT NULL
BEGIN
    ALTER TABLE [Invoice] DROP COLUMN [GiftCardId];
END

-- Step 3: drop the GiftCard table (its unique index goes with it).
IF OBJECT_ID('dbo.GiftCard', 'U') IS NOT NULL
BEGIN
    DROP TABLE [GiftCard];
END

-- Step 4: drop PromotionProgram.StacksWithMembershipDiscount (look up its unnamed DEFAULT first).
SET @dc = NULL;
SELECT @dc = dc.[name] FROM sys.default_constraints dc
JOIN sys.columns c ON c.[object_id] = dc.[parent_object_id] AND c.[column_id] = dc.[parent_column_id]
WHERE dc.[parent_object_id] = OBJECT_ID('dbo.PromotionProgram') AND c.[name] = 'StacksWithMembershipDiscount';
IF @dc IS NOT NULL
BEGIN
    EXEC('ALTER TABLE [PromotionProgram] DROP CONSTRAINT [' + @dc + ']');
END
IF COL_LENGTH('dbo.PromotionProgram', 'StacksWithMembershipDiscount') IS NOT NULL
BEGIN
    ALTER TABLE [PromotionProgram] DROP COLUMN [StacksWithMembershipDiscount];
END

-- Step 5: drop MemberShip.DiscountPercent (the tier percentage discount is gone; tiers keep their point ranges).
SET @dc = NULL;
SELECT @dc = dc.[name] FROM sys.default_constraints dc
JOIN sys.columns c ON c.[object_id] = dc.[parent_object_id] AND c.[column_id] = dc.[parent_column_id]
WHERE dc.[parent_object_id] = OBJECT_ID('dbo.MemberShip') AND c.[name] = 'DiscountPercent';
IF @dc IS NOT NULL
BEGIN
    EXEC('ALTER TABLE [MemberShip] DROP CONSTRAINT [' + @dc + ']');
END
IF COL_LENGTH('dbo.MemberShip', 'DiscountPercent') IS NOT NULL
BEGIN
    ALTER TABLE [MemberShip] DROP COLUMN [DiscountPercent];
END
-- ===== end discount simplification =====

-- ===== consent records =====
-- New accounts default to no promotional email. Only the column's DEFAULT constraint is replaced;
-- existing users' preferences are never updated. Guarded: re-running is a no-op once the named default constraint exists.
DECLARE @consentDc sysname, @consentSql nvarchar(400);
SELECT @consentDc = dc.[name] FROM sys.default_constraints dc
JOIN sys.columns c ON c.[object_id] = dc.[parent_object_id] AND c.[column_id] = dc.[parent_column_id]
WHERE dc.[parent_object_id] = OBJECT_ID('dbo.User') AND c.[name] = 'NotifyPromotionEmails';
IF @consentDc IS NULL OR @consentDc <> 'DF_User_NotifyPromotionEmails'
BEGIN
    IF @consentDc IS NOT NULL
    BEGIN
        SET @consentSql = N'ALTER TABLE [User] DROP CONSTRAINT ' + QUOTENAME(@consentDc);
        EXEC(@consentSql);
    END
    ALTER TABLE [User] ADD CONSTRAINT [DF_User_NotifyPromotionEmails] DEFAULT 0 FOR [NotifyPromotionEmails];
END
-- ===== end consent records =====

-- ============================================================
-- Remove the child ticket category (2026-11-14)
-- ============================================================
-- DESTRUCTIVE, ONE-SHOT. Owner decision 2026-11-14: no child ticket is sold, so the PatronCategory named Tre Em
-- (exact name with its Vietnamese diacritics, built from NCHAR(7867) so no non-ASCII literal is typed) goes,
-- including every invoice that has a ticket sold under it. Apply to the local dev database only, with the API
-- stopped (no payment in flight). Any other environment needs the owner's fresh confirmation and a verified
-- backup first. One-shot, not "matches nothing the second time": it records the database extended property
-- purge_child_ticket_done in the same transaction and skips itself whenever that property exists, so a category
-- created later with the same name is never purged. One transaction (XACT_ABORT + TRY/CATCH): all of it or none.
-- Order: survivors' ExchangedFromInvoiceId pointing at a purged invoice is nulled (no FK); redeemed points of purged
-- Pending invoices go back to their users; the invoices with their tickets, payments, food lines and StockMovement
-- rows (StockMovement.InvoiceId has no FK, so it is deleted explicitly); then the RoomTypePatronCategoryPrice rows;
-- then the categories. Not reversed: points earned on purged Paid invoices, PromotionProgram.UsedCount, food stock.
-- InvoiceStatus: 0 Pending.
SET QUOTED_IDENTIFIER ON; -- Invoice has a filtered index, which DML requires this for (sqlcmd defaults it OFF)
SET XACT_ABORT ON;
IF NOT EXISTS (SELECT 1 FROM sys.extended_properties WHERE [class] = 0 AND [name] = N'purge_child_ticket_done')
BEGIN
    BEGIN TRY
        BEGIN TRANSACTION;
        DECLARE @ChildCategories TABLE ([Id] uniqueidentifier PRIMARY KEY);
        INSERT INTO @ChildCategories ([Id])
        SELECT [Id] FROM [PatronCategory] WHERE [Name] = N'Tr' + NCHAR(7867) + N' Em';

        DECLARE @ChildInvoices TABLE ([Id] uniqueidentifier PRIMARY KEY);
        INSERT INTO @ChildInvoices ([Id])
        SELECT DISTINCT [InvoiceId] FROM [InvoiceTicket]
        WHERE [PatronCategoryName] = N'Tr' + NCHAR(7867) + N' Em'
           OR [PatronCategoryId] IN (SELECT [Id] FROM @ChildCategories);

        UPDATE [Invoice] SET [ExchangedFromInvoiceId] = NULL
        WHERE [ExchangedFromInvoiceId] IN (SELECT [Id] FROM @ChildInvoices)
          AND [Id] NOT IN (SELECT [Id] FROM @ChildInvoices);

        UPDATE u SET u.[Points] = u.[Points] + p.[Total]
        FROM [User] u
        JOIN (SELECT i.[UserId], SUM(i.[PointsRedeemed]) AS [Total]
              FROM [Invoice] i JOIN @ChildInvoices g ON g.[Id] = i.[Id]
              WHERE i.[Status] = 0 AND i.[UserId] IS NOT NULL AND i.[PointsRedeemed] > 0
              GROUP BY i.[UserId]) p ON p.[UserId] = u.[Id];

        DELETE FROM [StockMovement]       WHERE [InvoiceId] IN (SELECT [Id] FROM @ChildInvoices);
        DELETE FROM [InvoiceTicket]       WHERE [InvoiceId] IN (SELECT [Id] FROM @ChildInvoices);
        DELETE FROM [InvoicePayment]      WHERE [InvoiceId] IN (SELECT [Id] FROM @ChildInvoices);
        DELETE FROM [InvoiceFoodAndDrink] WHERE [InvoiceId] IN (SELECT [Id] FROM @ChildInvoices);
        DELETE FROM [Invoice]             WHERE [Id]        IN (SELECT [Id] FROM @ChildInvoices);
        DELETE FROM [RoomTypePatronCategoryPrice] WHERE [PatronCategoryId] IN (SELECT [Id] FROM @ChildCategories);
        DELETE FROM [PatronCategory]      WHERE [Id]        IN (SELECT [Id] FROM @ChildCategories);

        EXEC sys.sp_addextendedproperty @name = N'purge_child_ticket_done', @value = N'2026-11-14';
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 BEGIN ROLLBACK TRANSACTION; END;
        THROW;
    END CATCH
END
-- ===== end remove child ticket category =====

-- ===== ShowTime.StartTime index (admin week calendar) =====
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ShowTime_StartTime' AND object_id = OBJECT_ID('ShowTime'))
BEGIN
    CREATE INDEX [IX_ShowTime_StartTime] ON [ShowTime] ([StartTime]);
END
-- ===== end ShowTime.StartTime index =====

-- ===== performance indexes + InvoiceTicket.QrCode bound (2026-11) =====
-- Altering a table that carries a filtered index needs QUOTED_IDENTIFIER ON.
SET QUOTED_IDENTIFIER ON;
GO
-- InvoiceTicket.QrCode: nvarchar(max) -> nvarchar(64) (the QR is a 32-char GUID) so it can be indexed for gate
-- lookups. Skipped (with a notice) if any existing row is longer than 64 characters.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.InvoiceTicket') AND name = 'QrCode' AND max_length = -1)
BEGIN
    IF EXISTS (SELECT 1 FROM [InvoiceTicket] WHERE LEN([QrCode]) > 64)
    BEGIN
        PRINT 'InvoiceTicket.QrCode has values longer than 64 characters - column left as nvarchar(max), QrCode index skipped.';
    END
    ELSE
    BEGIN
        ALTER TABLE [InvoiceTicket] ALTER COLUMN [QrCode] nvarchar(64) NULL;
    END
END

-- Not unique: rows written before the GUID scheme are not guaranteed distinct.
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.InvoiceTicket') AND name = 'QrCode' AND max_length = 128)
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InvoiceTicket_QrCode' AND object_id = OBJECT_ID('dbo.InvoiceTicket'))
BEGIN
    EXEC('CREATE INDEX [IX_InvoiceTicket_QrCode] ON [InvoiceTicket] ([QrCode]) WHERE [QrCode] IS NOT NULL');
END

-- IX_Invoice_UserId becomes (UserId, CreationTime DESC): "my invoices" newest-first without a sort. Replaces the
-- old single-column index (same name) when it is still the single-column one.
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_UserId' AND object_id = OBJECT_ID('dbo.Invoice'))
   AND NOT EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                   WHERE i.name = 'IX_Invoice_UserId' AND i.object_id = OBJECT_ID('dbo.Invoice') AND ic.key_ordinal = 2)
BEGIN
    DROP INDEX [IX_Invoice_UserId] ON [Invoice];
END
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_UserId' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_UserId] ON [Invoice] ([UserId], [CreationTime] DESC)');
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_Status_CreationTime' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_Status_CreationTime] ON [Invoice] ([Status], [CreationTime])');
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_Status_PaidAt' AND object_id = OBJECT_ID('dbo.Invoice'))
BEGIN
    EXEC('CREATE INDEX [IX_Invoice_Status_PaidAt] ON [Invoice] ([Status], [PaidAt]) INCLUDE ([FinalAmount])');
END

-- (MovieId, StartTime) supersedes the MovieId-only index.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ShowTime_MovieId_StartTime' AND object_id = OBJECT_ID('dbo.ShowTime'))
BEGIN
    EXEC('CREATE INDEX [IX_ShowTime_MovieId_StartTime] ON [ShowTime] ([MovieId], [StartTime])');
END
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ShowTime_MovieId' AND object_id = OBJECT_ID('dbo.ShowTime'))
BEGIN
    DROP INDEX [IX_ShowTime_MovieId] ON [ShowTime];
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Movie_IsActive_ReleaseDate' AND object_id = OBJECT_ID('dbo.Movie'))
BEGIN
    EXEC('CREATE INDEX [IX_Movie_IsActive_ReleaseDate] ON [Movie] ([IsActive], [ReleaseDate])');
END
-- ===== end performance indexes =====

-- ===== Holiday per-time-slot prices =====
IF OBJECT_ID('dbo.HolidayTimeSlotPrice', 'U') IS NULL
BEGIN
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
    CREATE INDEX [IX_HolidayTimeSlotPrice_TimeSlotId] ON [HolidayTimeSlotPrice] ([TimeSlotId]);
    CREATE UNIQUE INDEX [IX_HolidayTimeSlotPrice_HolidayId_TimeSlotId] ON [HolidayTimeSlotPrice] ([HolidayId], [TimeSlotId]);
END
-- ===== end Holiday per-time-slot prices =====

-- ===== list-page sort indexes (invoice list / audit log without a filter) =====
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_CreationTime' AND object_id = OBJECT_ID('Invoice'))
BEGIN
    CREATE INDEX [IX_Invoice_CreationTime] ON [Invoice] ([CreationTime] DESC, [Id]);
END
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AuditLog_CreationTime' AND object_id = OBJECT_ID('AuditLog'))
BEGIN
    CREATE INDEX [IX_AuditLog_CreationTime] ON [AuditLog] ([CreationTime] DESC, [Id] DESC);
END
-- ===== end list-page sort indexes =====

-- ============================================================
-- Opening stock: every existing food/drink item starts with 50 units
-- ============================================================
-- Until now no item could be given a quantity, so every item was untracked (sold without any stock check). This gives each
-- existing single item an opening balance of 50 and turns tracking on, recorded the way the app does it: one signed
-- `Adjust` StockMovement row (Type 3, ReasonCode 6 = OpeningBalance, Quantity +50) per item, in the same transaction as the
-- new FoodAndDrink.QuantityOnHand, so the ledger invariant (QuantityOnHand only changes with a StockMovement) holds.
-- Combos are skipped: they hold no stock, their components do. They are recognised by having ComboItem rows rather
-- than by a flag column, so this batch keeps compiling after the IsCombo column is replaced by Kind further below.
-- One-time in effect although this script runs on every deploy: only an item that is still untracked, has no ledger row at
-- all and was created before the cutoff below is touched, and once it has its opening row a second run skips it. The cutoff
-- keeps an item an admin adds later, and deliberately leaves untracked (unlimited), from being stocked by a later deploy.
-- Dynamic SQL so the batch compiles on a database where the stock columns are only added earlier in this same script.
IF COL_LENGTH('dbo.FoodAndDrink', 'TrackInventory') IS NOT NULL AND OBJECT_ID('dbo.StockMovement', 'U') IS NOT NULL
BEGIN
    EXEC('
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;
        DECLARE @OpeningStock TABLE ([Id] uniqueidentifier PRIMARY KEY, [TheaterId] uniqueidentifier NOT NULL);
        INSERT INTO @OpeningStock ([Id], [TheaterId])
        SELECT f.[Id], f.[TheaterId]
        FROM [FoodAndDrink] f
        WHERE NOT EXISTS (SELECT 1 FROM [ComboItem] c WHERE c.[ComboId] = f.[Id])
          AND f.[TrackInventory] = 0
          AND f.[CreationTime] < ''20261222''
          AND NOT EXISTS (SELECT 1 FROM [StockMovement] m WHERE m.[FoodAndDrinkId] = f.[Id]);

        UPDATE f SET f.[TrackInventory] = 1, f.[QuantityOnHand] = 50, f.[LastUpdatedTime] = GETUTCDATE()
        FROM [FoodAndDrink] f JOIN @OpeningStock o ON o.[Id] = f.[Id];

        INSERT INTO [StockMovement] ([Id], [FoodAndDrinkId], [TheaterId], [Type], [Quantity], [ReasonCode], [Reason], [CreationTime])
        SELECT NEWID(), o.[Id], o.[TheaterId], 3, 50, 6, N''Opening balance'', GETUTCDATE()
        FROM @OpeningStock o;
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
    ');
END
-- ===== end opening stock =====

-- ============================================================
-- Product kind: one discriminator column replaces IsCombo + IsDrink
-- ============================================================
-- Identical in create_db.sql and upgrade_db.sql (idempotent). ProductKind: 0 Food, 1 Drink, 2 Combo,
-- 3 Merchandise (souvenirs). The old flag pair could not express a fourth group, and (IsCombo=1,IsDrink=1)
-- was a meaningless state the schema allowed. Backfill maps Combo first, then Drink, then Food.

IF COL_LENGTH('dbo.FoodAndDrink', 'Kind') IS NULL
BEGIN
    ALTER TABLE [FoodAndDrink] ADD [Kind] int NOT NULL CONSTRAINT [DF_FoodAndDrink_Kind] DEFAULT 0;

    IF COL_LENGTH('dbo.FoodAndDrink', 'IsCombo') IS NOT NULL
    BEGIN
        EXEC('UPDATE [FoodAndDrink]
                 SET [Kind] = CASE WHEN [IsCombo] = 1 THEN 2 WHEN [IsDrink] = 1 THEN 1 ELSE 0 END');
    END
END

-- Drop the superseded flags once Kind holds the answer. Each column's DEFAULT has to go first, and its name is
-- looked up rather than assumed: create_db.sql wrote these columns with an inline DEFAULT, so on a database built
-- from that script SQL Server named the constraints itself (DF__FoodAndDr__IsCom__…).
DECLARE @FlagCol sysname, @FlagDefault sysname, @DropSql nvarchar(max);
DECLARE flag_cursor CURSOR LOCAL FAST_FORWARD FOR
    SELECT c.[name], dc.[name]
    FROM sys.columns c
    LEFT JOIN sys.default_constraints dc ON dc.[parent_object_id] = c.[object_id] AND dc.[parent_column_id] = c.[column_id]
    WHERE c.[object_id] = OBJECT_ID('dbo.FoodAndDrink') AND c.[name] IN ('IsCombo', 'IsDrink');

OPEN flag_cursor;
FETCH NEXT FROM flag_cursor INTO @FlagCol, @FlagDefault;
WHILE @@FETCH_STATUS = 0
BEGIN
    IF @FlagDefault IS NOT NULL
    BEGIN
        SET @DropSql = N'ALTER TABLE [FoodAndDrink] DROP CONSTRAINT ' + QUOTENAME(@FlagDefault) + N';';
        EXEC (@DropSql);
    END
    SET @DropSql = N'ALTER TABLE [FoodAndDrink] DROP COLUMN ' + QUOTENAME(@FlagCol) + N';';
    EXEC (@DropSql);
    FETCH NEXT FROM flag_cursor INTO @FlagCol, @FlagDefault;
END
CLOSE flag_cursor;
DEALLOCATE flag_cursor;
-- ===== end product kind =====


-- ============================================================
-- Row-versioned reads: readers must not block on, or deadlock with, writers
-- ============================================================
-- The booked-seat read (SELECT DISTINCT SeatId FROM InvoiceTicket JOIN Invoice ...) takes shared locks under the default
-- READ COMMITTED, while DeleteInvoice (cascade into InvoiceTicket) and invoice inserts take exclusive locks in the opposite
-- order. Under concurrent booking that produced SQL error 1205 (deadlock victim) on Quote and CreateBooking. With
-- READ_COMMITTED_SNAPSHOT readers use row versions and take no shared locks. Double-booking is still prevented by the
-- per-showtime/room booking gate plus the InvoiceTicket unique filtered index, neither of which relies on reader locks.
-- WITH ROLLBACK IMMEDIATE disconnects other sessions once; run it outside peak hours.
IF EXISTS (SELECT 1 FROM sys.databases WHERE name = DB_NAME() AND is_read_committed_snapshot_on = 0)
BEGIN
    DECLARE @rcsi nvarchar(max) = N'ALTER DATABASE ' + QUOTENAME(DB_NAME()) + N' SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;';
    EXEC (@rcsi);
END

-- ============================================================
-- EF Core migrations baseline
-- ============================================================
-- Stamping the history table here marks a database upgraded via this script as already
-- migrated, so `dotnet ef database update` applies only later migrations instead of trying
-- to re-create everything. Keep this row in sync with create_db.sql's baseline stamp.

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
