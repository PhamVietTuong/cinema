import { test, expect } from './fixtures';
import { API_URL, CUSTOMER } from './helpers';
import {
  auth, call, callOk, cleanupAll, createBooking, createShowTime, getPrices, getSeats, patronFor, pickSeats,
  type ShowTimeFixture,
} from './data';

// API: the online booking price quote (`POST /api/Payment/QuoteBooking`) that the checkout summary shows.
//
// Why it exists: the checkout used to add up list prices in the browser, while CreateBooking also applies the best auto-apply
// promotion program and any price rule the browser does not know, so the number the customer saw could differ from the invoice
// amount VNPay charges (seen: summary 249,400 vs VNPay 145,000, and 80,000 vs 90,000 the other way round).
//
// Rules proved here (AC-06.9, AC-06.10): the quote equals the amount CreateBooking then commits; asking for a quote creates
// nothing (no invoice appears in the customer's list); it needs a signed-in customer; it fails like CreateBooking when the
// order is not valid.
//
// Data: one showtime created through the admin API; the booking made for the comparison is cancelled by cleanupAll.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial' });

test.describe('API: booking quote', () => {
  test.setTimeout(90_000);

  let showTime: ShowTimeFixture;

  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    showTime = await createShowTime(request);
  });

  test.afterAll(async ({ request }) => {
    expect(await cleanupAll(request), 'cleanup of the showtime and invoice').toEqual([]);
  });

  async function quoteBody(request: import('@playwright/test').APIRequestContext, seatCount: number, skip: string[] = []) {
    const seats = pickSeats(await getSeats(request, showTime.showTimeId, showTime.roomId), seatCount, skip);
    const prices = await getPrices(request, showTime.showTimeId, showTime.roomId);
    return {
      seats,
      body: {
        showTimeId: showTime.showTimeId,
        roomId: showTime.roomId,
        seats: seats.map((s) => ({ seatId: s.id, patronCategoryId: patronFor(prices, s).patronCategoryId })),
        foods: [],
        paymentMethod: 'VNPay',
        pointsToRedeem: 0,
        ageConfirmed: true,
      },
    };
  }

  // ── Step 1 · A quote is the price booking then commits, and it creates nothing ─────────────────────
  test('the quote equals the booking amount and creates no invoice', { tag: ['@BR-PRICE-01', '@BR-PROMO-03'] }, async ({ request }) => {
    const customer = await auth(request, CUSTOMER);
    const { seats, body } = await quoteBody(request, 2);
    const listCount = async () => (await callOk<{ totalCount: number }>(request, 'POST', '/api/Payment/GetMyInvoices', { headers: customer, data: { pageIndex: 1, pageSize: 1 } })).totalCount;
    const before = await listCount();

    const quote = await callOk<{ totalAmount: number; discountAmount: number; pointsValue: number; finalAmount: number; appliedPromotionTitle?: string }>(
      request, 'POST', '/api/Payment/QuoteBooking', { headers: customer, data: body });

    expect(quote.totalAmount, 'list total of the two tickets').toBeGreaterThan(0);
    expect(quote.finalAmount, 'never more than the list total minus nothing it did not discount').toBeLessThanOrEqual(quote.totalAmount + 1);
    expect(await listCount(), 'asking for a quote created no invoice').toBe(before);

    // The booking commits exactly the quoted amount (same composition), with the same discount and promotion.
    const res = await createBooking(request, { showTimeId: showTime.showTimeId, roomId: showTime.roomId, seats });
    expect(res.status(), await res.text()).toBe(200);
    const booked = await res.json();
    expect(booked.finalAmount, 'CreateBooking charges what QuoteBooking showed').toBe(quote.finalAmount);
    expect(booked.discountAmount).toBe(quote.discountAmount + quote.pointsValue);
    expect(booked.appliedPromotionTitle ?? null).toBe(quote.appliedPromotionTitle ?? null);
    expect(await listCount(), 'the booking added exactly one invoice').toBe(before + 1);
  });

  // ── Step 2 · Who may ask, and what an invalid order does ─────────────────────────────────────────
  test('a quote needs a signed-in customer', async ({ request }) => {
    const { body } = await quoteBody(request, 1);
    const anonymous = await call(request, 'POST', '/api/Payment/QuoteBooking', { data: body });
    expect(anonymous.status(), 'anonymous callers are refused').toBe(401);
  });

  test('an order that CreateBooking would refuse is refused by the quote too', async ({ request }) => {
    const customer = await auth(request, CUSTOMER);
    const { body } = await quoteBody(request, 1);
    const unknownSeat = { ...body, seats: [{ seatId: '00000000-0000-0000-0000-000000000000', patronCategoryId: body.seats[0].patronCategoryId }] };
    const res = await call(request, 'POST', '/api/Payment/QuoteBooking', { headers: customer, data: unknownSeat });
    expect(res.status(), await res.text()).toBeGreaterThanOrEqual(400);
    expect(res.status(), 'a client error, never a server fault').toBeLessThan(500);
  });
});
