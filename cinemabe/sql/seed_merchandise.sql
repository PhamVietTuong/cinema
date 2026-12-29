-- ─────────────────────────────────────────────────────────────────────────────
-- Souvenir merchandise (ProductKind.Merchandise = 3) for every theater.
--
-- Gives each theater the catalog below with stock tracking ON and an opening
-- balance of @OpeningStock units per item.
--
-- Safe to re-run. It never touches an item an operator is already managing:
--   · a (theater, name) pair that exists is not inserted again;
--   · an existing merchandise row that already tracks stock keeps its own count;
--   · only a row with tracking OFF is switched on and given the opening balance.
--
-- QuantityOnHand is never changed without a StockMovement row (the app-level
-- invariant the whole stock feature rests on), so every quantity this script
-- writes gets its own Adjust movement: OpeningBalance when the item has no
-- ledger yet, StockCountCorrection when it has one.
--
-- Run:  sqlcmd -C -S <server> -U sa -P <pwd> -d Cinema -f 65001 -b -i seed_merchandise.sql
--       (-f 65001 is required: without it sqlcmd mangles the N'...' Vietnamese literals.)
-- ─────────────────────────────────────────────────────────────────────────────
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @OpeningStock int = 50;
-- 1 = only theaters still open for business; 0 = every theater, as insert_db.sql seeds food.
DECLARE @ActiveTheatersOnly bit = 0;

DECLARE @Catalog TABLE (
    Name        nvarchar(200) NOT NULL PRIMARY KEY,
    Price       float         NOT NULL,
    Description nvarchar(max) NULL,
    ImageUrl    nvarchar(max) NULL
);

-- Wikimedia Commons photos, the same source the food rows in insert_db.sql use. They are stand-ins:
-- someone else's goods, not this chain's, so a theater replaces each with a photo of its own stock
-- through the upload button in the item dialog. Section 4 below never overwrites such a photo.
INSERT INTO @Catalog (Name, Price, Description, ImageUrl) VALUES
    (N'Móc Khóa Phim', 49000,  N'Móc khóa kim loại in logo rạp',         N'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8b/Colorful_cartoon_character_keychains_on_display.jpg/500px-Colorful_cartoon_character_keychains_on_display.jpg'),
    (N'Ly Sưu Tầm',    129000, N'Ly nhựa sưu tầm phiên bản phim, 750ml', N'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e2/2019-10-08_Got_de_pl%C3%A0stic_reutilitzable_a_Xirivella.jpg/500px-2019-10-08_Got_de_pl%C3%A0stic_reutilitzable_a_Xirivella.jpg'),
    (N'Áo Thun Phim',  199000, N'Áo thun cotton in poster phim, size M/L/XL', N'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6f/AFA12_Singapore_Merchandise.jpg/500px-AFA12_Singapore_Merchandise.jpg');

DECLARE @Now datetime = GETUTCDATE();

BEGIN TRANSACTION;

-- ── 1. Insert the items a theater does not have yet ──────────────────────────
DECLARE @Inserted TABLE (Id uniqueidentifier NOT NULL, TheaterId uniqueidentifier NOT NULL);

INSERT INTO [FoodAndDrink]
    ([Id], [TheaterId], [Name], [Price], [Description], [ImageUrl], [IsAvailable],
     [Kind], [TrackInventory], [QuantityOnHand], [CreationTime])
OUTPUT inserted.[Id], inserted.[TheaterId] INTO @Inserted (Id, TheaterId)
SELECT NEWID(), t.[Id], c.Name, c.Price, c.Description, c.ImageUrl, 1,
       3, 1, @OpeningStock, @Now
FROM [Theater] t
CROSS JOIN @Catalog c
WHERE (@ActiveTheatersOnly = 0 OR t.[IsActive] = 1)
  AND NOT EXISTS (
      SELECT 1 FROM [FoodAndDrink] f
      WHERE f.[TheaterId] = t.[Id] AND f.[Name] = c.Name
  );

DECLARE @NewItems int = (SELECT COUNT(*) FROM @Inserted);

INSERT INTO [StockMovement]
    ([Id], [FoodAndDrinkId], [TheaterId], [Type], [Quantity], [ReasonCode], [Reason], [CreationTime])
SELECT NEWID(), i.Id, i.TheaterId, 3, @OpeningStock, 6, N'Nhập kho ban đầu quà lưu niệm (seed_merchandise.sql)', @Now
FROM @Inserted i;

-- ── 2. Switch tracking on for merchandise rows that were left untracked ──────
-- insert_db.sql seeds the three souvenirs with the column default (tracking off,
-- i.e. unlimited). They are physical goods, so they get a real count here.
DECLARE @Enabled TABLE (
    Id        uniqueidentifier NOT NULL,
    TheaterId uniqueidentifier NOT NULL,
    OldQty    int              NOT NULL
);

UPDATE f
SET f.[TrackInventory]  = 1,
    f.[QuantityOnHand]  = @OpeningStock,
    f.[LastUpdatedTime] = @Now
OUTPUT inserted.[Id], inserted.[TheaterId], deleted.[QuantityOnHand] INTO @Enabled (Id, TheaterId, OldQty)
FROM [FoodAndDrink] f
JOIN [Theater] t ON t.[Id] = f.[TheaterId]
JOIN @Catalog c ON c.Name = f.[Name]
WHERE f.[Kind] = 3
  AND f.[TrackInventory] = 0
  AND (@ActiveTheatersOnly = 0 OR t.[IsActive] = 1)
  AND f.[Id] NOT IN (SELECT Id FROM @Inserted);

DECLARE @Switched int = (SELECT COUNT(*) FROM @Enabled);

-- The delta, not the new total: the ledger has to add up to QuantityOnHand.
-- OpeningBalance (6) for an item with no ledger yet, StockCountCorrection (5) once it has one.
INSERT INTO [StockMovement]
    ([Id], [FoodAndDrinkId], [TheaterId], [Type], [Quantity], [ReasonCode], [Reason], [CreationTime])
SELECT NEWID(), e.Id, e.TheaterId, 3, @OpeningStock - e.OldQty,
       CASE WHEN EXISTS (SELECT 1 FROM [StockMovement] m WHERE m.[FoodAndDrinkId] = e.Id) THEN 5 ELSE 6 END,
       N'Bật theo dõi tồn kho quà lưu niệm (seed_merchandise.sql)', @Now
FROM @Enabled e
WHERE @OpeningStock - e.OldQty <> 0;   -- nothing changed, nothing to record

-- ── 3. Repair any row that carries the catalog name but not the kind ─────────
-- A theater created before the ProductKind change may hold these names as plain Food.
UPDATE f
SET f.[Kind] = 3, f.[LastUpdatedTime] = @Now
FROM [FoodAndDrink] f
JOIN @Catalog c ON c.Name = f.[Name]
WHERE f.[Kind] = 0;

DECLARE @Reclassified int = @@ROWCOUNT;

-- ── 4. Give a catalog item still without a picture the shipped one ──────────────────
-- Only when ImageUrl is empty: a photo a theater uploaded of its own stock is never replaced.
UPDATE f
SET f.[ImageUrl] = c.ImageUrl, f.[LastUpdatedTime] = @Now
FROM [FoodAndDrink] f
JOIN @Catalog c ON c.Name = f.[Name]
WHERE f.[Kind] = 3
  AND c.ImageUrl IS NOT NULL
  AND (f.[ImageUrl] IS NULL OR LTRIM(RTRIM(f.[ImageUrl])) = N'');

DECLARE @Pictured int = @@ROWCOUNT;

COMMIT TRANSACTION;

-- ── Summary ─────────────────────────────────────────────────────────────────
PRINT CONCAT(N'Items inserted          : ', @NewItems);
PRINT CONCAT(N'Tracking switched on    : ', @Switched);
PRINT CONCAT(N'Re-classified to Kind 3 : ', @Reclassified);
PRINT CONCAT(N'Pictures filled in      : ', @Pictured);

SELECT t.[Name] AS Theater, f.[Name] AS Item, f.[Price], f.[ImageUrl], f.[TrackInventory], f.[QuantityOnHand],
       (SELECT COUNT(*) FROM [StockMovement] m WHERE m.[FoodAndDrinkId] = f.[Id]) AS LedgerRows
FROM [FoodAndDrink] f
JOIN [Theater] t ON t.[Id] = f.[TheaterId]
WHERE f.[Kind] = 3
ORDER BY t.[Name], f.[Name];
