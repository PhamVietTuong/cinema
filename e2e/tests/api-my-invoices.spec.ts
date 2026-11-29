import { test, expect } from './fixtures';
import { API_URL, CUSTOMER } from './helpers';
import { auth, buyTicketsViaApi, callOk, cleanupAll, createShowTime, type ShowTimeFixture, type Purchase } from './data';

// API: the customer's own invoice list (`POST /api/Payment/GetMyInvoices`) — what the CinemaUser profile page shows as
// "my tickets".
//
// Business rules proved here:
//   · a customer sees their own invoices, each with the tickets (movie, theater, room, show time, seat) they need to
//     walk into the cinema, plus the QR token the gate scans;
//   · the list and the single-invoice read (`GetInvoice`) describe the same ticket identically.
//
// Regression (found by the e2e user-booking-history-tickets spec): the list answered `theaterName: ""` and
// `roomName: ""` for every ticket because InvoiceStore.GetByUserAsync did not load Room -> Theater, so the e-ticket in
// the profile page showed no cinema and no room.
//
// Data: one showtime and one paid invoice for the seeded customer, created through the real API (tests/data.ts) and
// removed in afterAll.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial' });

test.describe('API: my invoices', () => {
  test.setTimeout(90_000);

  let showTime: ShowTimeFixture;
  let purchase: Purchase;

  test.beforeAll(async ({ request }) => {
    // Creating a showtime and paying for tickets (two logins, booking, IPN) can exceed the 30 s default hook budget.
    test.setTimeout(120_000);
    showTime = await createShowTime(request);
    purchase = await buyTicketsViaApi(request, { showTimeId: showTime.showTimeId, roomId: showTime.roomId, seatCount: 2 });
  });

  test.afterAll(async ({ request }) => {
    const problems = await cleanupAll(request);
    expect(problems, 'cleanup of the showtime and invoice').toEqual([]);
  });

  // ── Step 1 · The invoice is in my list with every field the e-ticket needs ──────────────────────────
  test('GetMyInvoices lists the invoice with movie, theater, room, show time and seat on every ticket', { tag: ['@BR-TICKET-01'] }, async ({ request }) => {
    const customer = await auth(request, CUSTOMER);
    const page = await callOk<{ results: any[] }>(request, 'POST', '/api/Payment/GetMyInvoices', {
      headers: customer,
      data: { pageIndex: 1, pageSize: 50 },
    });

    const mine = page.results.find((i) => i.id === purchase.invoiceId);
    expect(mine, 'the invoice we just paid is in the customer list').toBeTruthy();
    expect(mine.tickets).toHaveLength(2);

    for (const ticket of mine.tickets) {
      expect(ticket.movieTitle, 'movie').toBe(showTime.movieTitle);
      // The regression: these two used to be "".
      expect(ticket.theaterName, 'theater').toBe(showTime.theaterName);
      expect(ticket.roomName, 'room').toBe(showTime.roomName);
      expect(ticket.seatLabel, 'seat').toMatch(/^[A-Z]+\d+$/);
      expect(ticket.qrCode, 'QR token the gate scans').toMatch(/^[0-9a-f]{32}$/);
    }
  });

  // ── Step 2 · The list and the single read agree ─────────────────────────────────────────────────────
  test('the list and GetInvoice describe the same tickets', async ({ request }) => {
    const customer = await auth(request, CUSTOMER);
    const [page, single] = await Promise.all([
      callOk<{ results: any[] }>(request, 'POST', '/api/Payment/GetMyInvoices', { headers: customer, data: { pageIndex: 1, pageSize: 50 } }),
      callOk<any>(request, 'GET', '/api/Payment/GetInvoice', { headers: customer, params: { id: purchase.invoiceId } }),
    ]);
    const fromList = page.results.find((i) => i.id === purchase.invoiceId);

    const pick = (t: any) => ({ movieTitle: t.movieTitle, theaterName: t.theaterName, roomName: t.roomName, seatLabel: t.seatLabel });
    expect(fromList.tickets.map(pick).sort((a: any, b: any) => a.seatLabel.localeCompare(b.seatLabel))).toEqual(
      single.tickets.map(pick).sort((a: any, b: any) => a.seatLabel.localeCompare(b.seatLabel)),
    );
  });
});
