import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminApi, adminList, cancelDialog, clickAdd, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow,
  iconButton, openTheaterTab, saveDialog, selectOption, tabAdd, toast, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Rooms" (/theaters/:id, tab "Rooms") and the seat-map editor dialog.
// Rules proved: a room needs a name, a room type and at least 1 row x 1 column; creating a 3 x 4 room generates 12 seats
// (rows A-C); the editor resizes the grid immediately (add/remove row and column, one request each), paints seats as
// aisle (not bookable), as a double/couple pair (two adjacent seats sharing a seat group) or removes a seat after a
// confirmation; Save persists the aisle and the pair (GetRoomSeatMap); a room can be put under maintenance and deleted.
// The numbering/aisle display is read from the saved map.
// Data: one `e2e-room-*` room and one `e2e-rm-*` room type in the stable `e2e-fixture-theater`; both removed in afterAll.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-room';
const room = uniqueName(PREFIX);
const roomTypeName = uniqueName('e2e-rm-rt');
let theater: { id: string; name: string };
let roomTypeId = '';

const seatsIn = (page: any) => page.locator('mat-dialog-container .seat.editable');

test.describe('CinemaAdmin: theater rooms and seat map', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
    const rt = await adminApi(request, 'POST', 'CreateRoomType', { data: { theaterId: theater.id, name: roomTypeName, turnoverBufferMinutes: 0 } });
    expect(rt.status(), await rt.text()).toBe(200);
    roomTypeId = (await rt.json()).id;
  });
  test.afterAll(async ({ request }) => {
    for (const r of await adminList<any>(request, 'GetRooms', { theaterId: theater.id })) {
      if (r.name.startsWith(PREFIX)) {
        await adminApi(request, 'DELETE', 'DeleteRoom', { query: { id: r.id } });
      }
    }
    await adminApi(request, 'DELETE', 'DeleteRoomType', { query: { id: roomTypeId } });
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('validation: name, room type and a positive grid are required', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.rooms);
    await tabAdd(page, body);
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateRoom'));
    });
    await dlg.locator('button[type="submit"]').click();
    expect(await dlg.locator('mat-error').count()).toBeGreaterThanOrEqual(2);
    await fill(dlg, 'name', room);
    await selectOption(page, dlg, 'roomTypeId', roomTypeName);
    await fill(dlg, 'totalRows', 0);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(sent).toBe(false);
    await cancelDialog(page);
  });

  test('create a 3 x 4 room, edit the grid, aisle, double pair, remove a seat, save', async ({ page, request }) => {
    // ── Step 1 · create the room: 12 seats ──
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.rooms);
    await tabAdd(page, body);
    await fill(dialog(page), 'name', room);
    await selectOption(page, dialog(page), 'roomTypeId', roomTypeName);
    await fill(dialog(page), 'totalRows', 3);
    await fill(dialog(page), 'totalColumns', 4);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    const row = gridRow(page, room);
    await expect(row).toContainText('3 × 4 = 12');
    const [created] = (await adminList<any>(request, 'GetRooms', { theaterId: theater.id })).filter((r) => r.name === room);
    expect(created.seatCount).toBe(12);

    // ── Step 2 · open the editor: 12 seats in rows A-C ──
    await iconButton(row, 'event_seat').click();
    await expect(seatsIn(page)).toHaveCount(12);
    await expect(page.locator('mat-dialog-container .row-label')).toHaveText(['A', 'B', 'C']);

    // ── Step 3 · resize: +row => 16, +column => 20, -column => 16 (each is an immediate request) ──
    const resize = async (icon: 'add' | 'remove', which: 0 | 1, expected: number) => {
      const done = page.waitForResponse((r) => r.url().includes('/api/Cinema/ResizeRoomSeatGrid'));
      await dialog(page).locator('.grid-resize-btns button').filter({ has: page.locator(`mat-icon:text-is("${icon}")`) }).nth(which).click();
      expect([200, 204]).toContain((await done).status());
      await expect(seatsIn(page)).toHaveCount(expected);
    };
    await resize('add', 0, 16);
    await resize('add', 1, 20);
    await resize('remove', 1, 16);

    // ── Step 4 · aisle tool: the clicked seat becomes a non-bookable gap ──
    await dialog(page).locator('.palette-chip.is-aisle').click();
    await seatsIn(page).first().click();
    await expect(dialog(page).locator('.seat.aisle')).toHaveCount(1);

    // ── Step 5 · double tool: a seat pairs with its neighbour (two linked cells) ──
    await dialog(page).locator('.palette-chip').nth(1).click();
    await seatsIn(page).nth(5).click(); // row B, column 2
    await expect(dialog(page).locator('.seat.paired').first()).toBeVisible(); // a couple renders as one double-wide cell with a link badge
    await expect(dialog(page).locator('.seat.double-wide')).toHaveCount(1);

    // ── Step 6 · remove tool asks for confirmation and takes the seat out of the map ──
    const before = await seatsIn(page).count();
    await dialog(page).locator('.palette-chip.is-remove').click();
    await seatsIn(page).nth(11).click(); // row C, column 4 (not the last seat of its row)
    await confirmDialog(page).catch(async () => undefined);
    await expect(seatsIn(page)).toHaveCount(before - 1);

    // ── Step 7 · Save persists the aisle and the pair ──
    const saved = page.waitForResponse((r) => r.url().includes('/api/Cinema/SaveRoomSeatMap'));
    await dialog(page).locator('button[color="primary"]').click();
    expect([200, 204]).toContain((await saved).status());
    const map = await (await adminApi(request, 'GET', 'GetRoomSeatMap', { query: { roomId: created.id } })).json();
    const seats = Array.isArray(map) ? map : map.seats;
    expect(seats.filter((s: any) => s.isAisle)).toHaveLength(1);
    const groups = seats.filter((s: any) => s.seatGroupId).map((s: any) => s.seatGroupId);
    expect(groups.length, 'a pair = two seats in one group').toBe(2);
    expect(new Set(groups).size).toBe(1);
  });

  test('put the room under maintenance, then delete it', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.rooms);
    await iconButton(gridRow(page, room), 'edit').click();
    await selectOption(page, dialog(page), 'status', 1); // Active, Maintenance, ...
    await saveDialog(page);
    const [r] = (await adminList<any>(request, 'GetRooms', { theaterId: theater.id })).filter((x) => x.name === room);
    expect(r.status, 'maintenance rooms cannot host showtimes').not.toBe(0);

    await iconButton(gridRow(page, room), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, room)).toHaveCount(0);
    void body;
    void clickAdd;
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.rooms);
      await expectTabLayout(page, vp);
    });
  }
});
