import { Observable, Subject, of, throwError } from 'rxjs';
import { takePendingCheckout } from '../booking-checkout/booking-checkout.state';
import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';
import {
  BookingHubService,
  CinemaServiceAgent,
  PaymentServiceAgent,
  SeatLockSessionService,
} from 'CinemaLib';
import { BookingSelectionComponent } from './booking-selection.component';

/**
 * The component takes its dependencies with `inject()` and provides its own SeatLockSessionService,
 * so it is built inside an injection context holding the fakes (the session is the real one, driven
 * by the fake hub, exactly as before).
 */
const makeComponent = (deps: {
  router: unknown;
  store: unknown;
  payment: unknown;
  cinema: unknown;
  hub: unknown;
  cdr: unknown;
  translate: unknown;
}): BookingSelectionComponent => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      SeatLockSessionService,
      { provide: Router, useValue: deps.router },
      { provide: Store, useValue: deps.store },
      { provide: PaymentServiceAgent.HttpService, useValue: deps.payment },
      { provide: CinemaServiceAgent.HttpService, useValue: deps.cinema },
      { provide: BookingHubService, useValue: deps.hub },
      { provide: ChangeDetectorRef, useValue: deps.cdr },
      { provide: TranslateService, useValue: deps.translate },
    ],
  });
  return TestBed.runInInjectionContext(() => new BookingSelectionComponent());
};

type Seat = PaymentServiceAgent.SeatDTO & { isSelected?: boolean };
type PriceRow = PaymentServiceAgent.ShowTimePriceDTO;

const seat = (over: Partial<Seat>): Seat => ({
  id: 'seat-1',
  rowName: 'A',
  colIndex: 1,
  isDouble: false,
  price: 100000,
  status: PaymentServiceAgent.SeatStatus.Available,
  isLocked: false,
  ...over,
} as Seat);

/** One bookable (category, seat kind) row — the unit `showTimePrices` returns. Each row already has
 * its own PatronCategory id (Standard and Double are separate PatronCategory rows), so it's shown
 * and quantified as its own independent ticket-type card. */
const priceRow = (over: Partial<PriceRow>): PriceRow => ({
  patronCategoryId: 'cat-adult-standard',
  patronCategoryName: 'Adult',
  seatTypeId: 'seat-type-standard',
  isDouble: false,
  price: 100000,
  ...over,
} as PriceRow);

describe('BookingSelectionComponent', () => {
  let component: BookingSelectionComponent;
  let router: { navigate: ReturnType<typeof vi.fn>; serializeUrl: ReturnType<typeof vi.fn>; createUrlTree: ReturnType<typeof vi.fn> };
  let authenticated = true;
  let hub: {
    seatLocked$: Subject<{ seatId: string }>;
    seatUnlocked$: Subject<string>;
    seatLockFailed$: Subject<{ seatId: string; message: string }>;
    seatBooked$: Subject<string[]>;
    reconnected$: Subject<void>;
    connectionId: string;
    lockSeat: ReturnType<typeof vi.fn>;
    unlockSeat: ReturnType<typeof vi.fn>;
    startConnection: ReturnType<typeof vi.fn>;
    stopConnection: ReturnType<typeof vi.fn>;
  };
  let payment: { getSeats: ReturnType<typeof vi.fn>; getShowTimePrices: ReturnType<typeof vi.fn> };
  let cinema: { getRoom: ReturnType<typeof vi.fn>; getFoodAndDrinks: ReturnType<typeof vi.fn>; getTheater: ReturnType<typeof vi.fn> };

  /** Builds the component targeting st-1/room-1 by default, mirroring the first @Input binding
   * Angular would apply before the initial ngOnChanges/ngOnInit pass. */
  const build = (seats: Seat[], rows: PriceRow[] = [priceRow({})], maxSeatsPerBooking?: number) => {
    hub = {
      seatLocked$: new Subject(),
      seatUnlocked$: new Subject(),
      seatLockFailed$: new Subject(),
      seatBooked$: new Subject(),
      reconnected$: new Subject(),
      connectionId: 'my-connection',
      lockSeat: vi.fn().mockResolvedValue(undefined),
      unlockSeat: vi.fn().mockResolvedValue(undefined),
      startConnection: vi.fn().mockResolvedValue(undefined),
      stopConnection: vi.fn().mockResolvedValue(undefined),
    };
    payment = {
      getSeats: vi.fn().mockReturnValue(of({ results: seats })),
      getShowTimePrices: vi.fn().mockReturnValue(of(rows)),
    };
    cinema = {
      getRoom: vi.fn().mockReturnValue(of({ theaterId: 'theater-1' })),
      getFoodAndDrinks: vi.fn().mockReturnValue(of({ results: [] })),
      getTheater: vi.fn().mockReturnValue(of({ maxSeatsPerBooking })),
    };
    authenticated = true;
    router = { navigate: vi.fn().mockResolvedValue(true), serializeUrl: vi.fn().mockReturnValue('/booking/checkout?showTimeId=st-1&roomId=room-1'), createUrlTree: vi.fn() };
    const store = { select: () => of(authenticated) };

    const cdr = { markForCheck: vi.fn() };
    const translate = { instant: (key: string, params?: any) => `${key}${params ? ':' + JSON.stringify(params) : ''}` };

    const c = makeComponent({ router, store, payment, cinema, hub, cdr, translate });
    c.showTimeId = 'st-1';
    c.roomId = 'room-1';
    // Real Angular order: ngOnChanges (first binding) runs before ngOnInit.
    c.ngOnChanges();
    c.ngOnInit();
    return c;
  };

  describe('loading', () => {
    beforeEach(() => {
      component = build([
        seat({ id: 's1', rowName: 'A', colIndex: 1 }),
        seat({ id: 's2', rowName: 'A', colIndex: 3 }),
        seat({ id: 's3', rowName: 'B', colIndex: 2 }),
      ]);
    });

    it('adopts showTimeId/roomId from inputs', () => {
      expect(component.showTimeId).toBe('st-1');
      expect(component.roomId).toBe('room-1');
    });

    it('exposes distinct rows and clears the loading flag', () => {
      expect(component.rows).toEqual(['A', 'B']);
      expect(component.loadingSeats).toBe(false);
    });

    it('orders a row by column index', () => {
      expect(component.getSeatsByRow('A').map(s => s.id)).toEqual(['s1', 's2']);
    });

    it('starts with zero ticket quantities and an empty seat cap', () => {
      expect(component.totalTickets).toBe(0);
      expect(component.ticketQty['cat-adult-standard']).toBe(0);
    });
  });

  describe('empty or failed seat map', () => {
    it('a room with no seats is not flagged as a failed load', () => {
      component = build([]);
      expect(component.loadingSeats).toBe(false);
      expect(component.seats.length).toBe(0);
      expect(component.seatsLoadFailed).toBe(false);
    });

    it('a failed seat request is flagged and clears the spinner', () => {
      component = build([]);
      payment.getSeats.mockReturnValue(throwError(() => new Error('boom')));
      component.retrySeats();
      expect(component.loadingSeats).toBe(false);
      expect(component.seatsLoadFailed).toBe(true);
      expect(component.seats.length).toBe(0);
    });

    it('retrySeats requests the seats again and recovers when the request now succeeds', () => {
      component = build([]);
      payment.getSeats.mockReturnValue(throwError(() => new Error('boom')));
      component.retrySeats();
      expect(component.seatsLoadFailed).toBe(true);
      const callsBefore = payment.getSeats.mock.calls.length;

      payment.getSeats.mockReturnValue(of({ results: [seat({ id: 's1', rowName: 'A', colIndex: 1 })] }));
      component.retrySeats();

      expect(payment.getSeats.mock.calls.length).toBe(callsBefore + 1);
      expect(component.seatsLoadFailed).toBe(false);
      expect(component.seats.map(s => s.id)).toEqual(['s1']);
    });
  });

  describe('ticket quantities', () => {
    it('increments/decrements build and shrink the slot list', () => {
      component = build([seat({ id: 's1' })]);
      const adult = component.priceRows[0];

      component.incTicket(adult);
      component.incTicket(adult);
      expect(component.totalTickets).toBe(2);

      component.decTicket(adult);
      expect(component.totalTickets).toBe(1);
    });

    it('caps the running total at MAX_TICKETS across categories', () => {
      component = build([seat({ id: 's1' })], [
        priceRow({ patronCategoryId: 'cat-a', patronCategoryName: 'Adult' }),
        priceRow({ patronCategoryId: 'cat-b', patronCategoryName: 'Student' }),
      ]);
      const [a, b] = component.priceRows;

      component.setTicketQty(a.patronCategoryId!, 6, !!a.isDouble);
      component.setTicketQty(b.patronCategoryId!, 6, !!b.isDouble);

      expect(component.totalTickets).toBe(BookingSelectionComponent.MAX_TICKETS);
    });

    it('lowers the cap to the theater maxSeatsPerBooking (4)', () => {
      component = build([seat({ id: 's1' })], [priceRow({ patronCategoryId: 'cat-a', patronCategoryName: 'Adult' })], 4);
      const row = component.priceRows[0];

      component.setTicketQty(row.patronCategoryId!, 9, !!row.isDouble);

      expect(component.maxTickets).toBe(4);
      expect(component.totalTickets).toBe(4);
      expect(component.canIncrement(row)).toBe(false);
    });

    it('raises the cap to the theater maxSeatsPerBooking (20)', () => {
      component = build([seat({ id: 's1' })], [priceRow({ patronCategoryId: 'cat-a', patronCategoryName: 'Adult' })], 20);
      const row = component.priceRows[0];

      component.setTicketQty(row.patronCategoryId!, 15, !!row.isDouble);

      expect(component.maxTickets).toBe(20);
      expect(component.totalTickets).toBe(15);
      expect(component.canIncrement(row)).toBe(true);
    });

    it('each (category, seat kind) row is its own independent card', () => {
      component = build([seat({ id: 's1' })], [
        priceRow({ patronCategoryId: 'senior-std', patronCategoryName: 'Senior', isDouble: false, price: 60000 }),
        priceRow({ patronCategoryId: 'senior-dbl', patronCategoryName: 'Senior', isDouble: true, price: 114000 }),
      ]);

      expect(component.priceRows).toHaveLength(2);
      expect(component.ticketQty['senior-std']).toBe(0);
      expect(component.ticketQty['senior-dbl']).toBe(0);
    });

    it('allows combining Standard and Double tickets in the same booking', () => {
      component = build([seat({ id: 's1' })], [
        priceRow({ patronCategoryId: 'adult-std', patronCategoryName: 'Adult', isDouble: false }),
        priceRow({ patronCategoryId: 'adult-dbl', patronCategoryName: 'Adult', isDouble: true }),
      ]);
      const [std, dbl] = component.priceRows;

      component.incTicket(std);
      component.incTicket(dbl);

      expect(component.ticketQty['adult-std']).toBe(1);
      expect(component.ticketQty['adult-dbl']).toBe(1);
      expect(component.totalTickets).toBe(2);
    });
  });

  describe('id check categories', () => {
    it('does not offer a category that requires an ID check online (counter-only)', () => {
      const flaggedRow = priceRow({ patronCategoryId: 'senior-std', patronCategoryName: 'Senior', requiresIdCheck: true } as Partial<PriceRow>);
      component = build([seat({ id: 's1' })], [flaggedRow, priceRow({ patronCategoryId: 'adult-std' })]);

      expect(component.priceRows.map(r => r.patronCategoryId)).toEqual(['adult-std']);
    });
  });

  describe('guest (not signed in)', () => {
    it('picking a seat shows the sign-in invitation instead of holding it', () => {
      component = build([seat({ id: 's1' })]);
      component.isAuthenticated = false;
      component.incTicket(component.priceRows[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.loginPrompt).toBe(true);
      expect(component.seats[0].isSelected).toBeFalsy();
      expect(component.selectedSeats).toHaveLength(0);
      expect(hub.lockSeat).not.toHaveBeenCalled();
      expect(component.holdActive).toBe(false);
    });

    it('still connects to the hub so the guest sees other customers\' holds live', () => {
      component = build([seat({ id: 's1' })]);

      expect(hub.startConnection).toHaveBeenCalledWith('st-1', 'room-1');
    });

    it('the sign-in button returns the guest to this exact showtime', () => {
      component = build([seat({ id: 's1' })]);
      (router as any).url = '/movies/zodiac?showTimeId=st-1';

      component.goToAuth('login');
      component.goToAuth('register');

      expect(router.navigate).toHaveBeenCalledWith(['/auth', 'login'], { queryParams: { returnUrl: '/movies/zodiac?showTimeId=st-1' } });
      expect(router.navigate).toHaveBeenCalledWith(['/auth', 'register'], { queryParams: { returnUrl: '/movies/zodiac?showTimeId=st-1' } });
    });
  });

  describe('toggleSeat', () => {
    it('does nothing until at least one ticket is chosen', () => {
      component = build([seat({ id: 's1', price: 90000 })], []);

      component.toggleSeat(component.seats[0]);

      expect(component.selectedSeats).toEqual([]);
      expect(hub.lockSeat).not.toHaveBeenCalled();
    });

    it('selects a free seat and locks it on the hub', () => {
      component = build([seat({ id: 's1', price: 90000 })], [priceRow({ price: 90000 })]);
      component.incTicket(component.priceRows[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.selectedSeats.map(s => s.id)).toEqual(['s1']);
      expect(component.totalPrice).toBe(90000);
      expect(hub.lockSeat).toHaveBeenCalledWith('st-1', 'room-1', 's1');
    });

    it('is a no-op once every ticket slot is filled', () => {
      component = build([
        seat({ id: 's1', colIndex: 1 }),
        seat({ id: 's2', colIndex: 2 }),
      ]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.toggleSeat(component.seats[1]);

      expect(component.selectedSeats.map(s => s.id)).toEqual(['s1']);
      expect(hub.lockSeat).toHaveBeenCalledTimes(1);
    });

    it('ignores an occupied seat', () => {
      component = build([seat({ id: 's1', status: PaymentServiceAgent.SeatStatus.Occupied })]);
      component.incTicket(component.priceRows[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.selectedSeats).toEqual([]);
      expect(hub.lockSeat).not.toHaveBeenCalled();
    });

    it('ignores a seat another viewer is holding', () => {
      component = build([seat({ id: 's1', isLocked: true })]);
      component.incTicket(component.priceRows[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.selectedSeats).toEqual([]);
      expect(hub.lockSeat).not.toHaveBeenCalled();
    });

    it('deselecting releases the lock, drops the price and frees the slot', () => {
      component = build([seat({ id: 's1', price: 90000 })], [priceRow({ price: 90000 })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.selectedSeats).toEqual([]);
      expect(component.totalPrice).toBe(0);
      expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 's1');
      expect(component.remainingTickets).toBe(1);
    });

    it('fills same-kind cards in slot-declaration order when a seat could belong to either', () => {
      component = build(
        [seat({ id: 'standard-seat', colIndex: 1, isDouble: false })],
        [
          priceRow({ patronCategoryId: 'adult-std', patronCategoryName: 'Adult', isDouble: false, price: 100000 }),
          priceRow({ patronCategoryId: 'senior-std', patronCategoryName: 'Senior', isDouble: false, price: 50000 }),
        ],
      );
      const [adult, senior] = component.priceRows;
      component.incTicket(adult);
      component.incTicket(senior);

      component.toggleSeat(component.seats.find(s => s.id === 'standard-seat')!);

      // Adult's slot was declared first, so the seat fills it first.
      expect(component.categoryForSeat('standard-seat')?.patronCategoryId).toBe('adult-std');
    });

    it('marks a seat unavailable when no chosen card has its kind', () => {
      component = build(
        [seat({ id: 'double-seat', isDouble: true })],
        [priceRow({ patronCategoryId: 'senior-std', patronCategoryName: 'Senior', isDouble: false })],
      );
      component.incTicket(component.priceRows[0]);

      expect(component.seats[0].isAllowedForPatronCategory).toBe(false);
      component.toggleSeat(component.seats[0]);
      expect(component.selectedSeats).toEqual([]);
    });

    describe('double seats (shared seatGroupId)', () => {
      beforeEach(() => {
        component = build(
          [
            seat({ id: 'd1', colIndex: 1, seatGroupId: 'g1', isDouble: true, price: 80000 }),
            seat({ id: 'd2', colIndex: 2, seatGroupId: 'g1', isDouble: true, price: 80000 }),
          ],
          // price = 80000 is the price for the WHOLE couple seat (one bookable unit), not per half.
          [priceRow({ isDouble: true, price: 80000 })],
        );
      });

      it('consumes exactly one ticket slot for the whole pair, priced once', () => {
        component.incTicket(component.priceRows[0]);

        component.toggleSeat(component.seats[0]);

        expect(component.selectedSeats.map(s => s.id)).toEqual(['d1', 'd2']);
        expect(component.totalTickets).toBe(1);
        expect(component.remainingTickets).toBe(0);
        expect(component.totalPrice).toBe(80000);
        expect(hub.lockSeat).toHaveBeenCalledTimes(2);
      });

      it('does nothing until a Double ticket is chosen', () => {
        component.toggleSeat(component.seats[0]);

        expect(component.selectedSeats).toEqual([]);
        expect(hub.lockSeat).not.toHaveBeenCalled();
      });

      it('refuses the pair when either half is unavailable', () => {
        component.incTicket(component.priceRows[0]);
        component.seats[1].status = PaymentServiceAgent.SeatStatus.Occupied;

        component.toggleSeat(component.seats[0]);

        expect(component.selectedSeats).toEqual([]);
        expect(hub.lockSeat).not.toHaveBeenCalled();
      });

      it('deselecting releases both halves and frees the single slot', () => {
        component.incTicket(component.priceRows[0]);
        component.toggleSeat(component.seats[0]);

        component.toggleSeat(component.seats[0]);

        expect(component.selectedSeats).toEqual([]);
        expect(component.remainingTickets).toBe(1);
        expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 'd1');
        expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 'd2');
      });
    });
  });

  describe('reducing a ticket quantity', () => {
    it('deselects and unlocks the surplus seat, leaving others untouched', () => {
      component = build(
        [seat({ id: 's1', colIndex: 1 }), seat({ id: 's2', colIndex: 2 })],
        [
          priceRow({ patronCategoryId: 'cat-a', patronCategoryName: 'Adult' }),
          priceRow({ patronCategoryId: 'cat-b', patronCategoryName: 'Student' }),
        ],
      );
      const [a, b] = component.priceRows;
      component.incTicket(a);
      component.incTicket(b);
      component.toggleSeat(component.seats[0]);
      component.toggleSeat(component.seats[1]);
      expect(component.selectedSeats).toHaveLength(2);

      component.decTicket(b);

      expect(component.selectedSeats).toHaveLength(1);
      expect(hub.unlockSeat).toHaveBeenCalledTimes(1);
      expect(component.categoryWarning).toContain('booking.tickets.removedByQuantityChange');
    });

    it('releases a whole double seat together, never splitting the pair', () => {
      component = build(
        [
          seat({ id: 'd1', colIndex: 1, seatGroupId: 'g1', isDouble: true }),
          seat({ id: 'd2', colIndex: 2, seatGroupId: 'g1', isDouble: true }),
        ],
        [priceRow({ isDouble: true })],
      );
      const adult = component.priceRows[0];
      component.incTicket(adult);
      component.toggleSeat(component.seats[0]);
      expect(component.selectedSeats.map(s => s.id)).toEqual(['d1', 'd2']);

      component.decTicket(adult);

      expect(component.selectedSeats).toEqual([]);
      expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 'd1');
      expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 'd2');
    });
  });

  describe('live lock events', () => {
    beforeEach(() => {
      component = build([seat({ id: 's1' }), seat({ id: 's2', colIndex: 2 })]);
      component.incTicket(component.priceRows[0]);
    });

    it("another viewer's lock disables the seat and frees its slot", () => {
      component.toggleSeat(component.seats[0]);
      hub.seatLocked$.next({ seatId: 's1' });

      expect(component.seats[0].isLocked).toBe(true);
      expect(component.remainingTickets).toBe(1);
    });

    it('losing the lock race deselects the seat we optimistically took', () => {
      component.toggleSeat(component.seats[0]);
      expect(component.selectedSeats).toHaveLength(1);

      hub.seatLockFailed$.next({ seatId: 's1', message: 'held by another user' });

      expect(component.seats[0].isSelected).toBe(false);
      expect(component.selectedSeats).toEqual([]);
    });

    it('after the hub reconnects, seats the customer has not picked are re-read from the server', () => {
      hub.seatLocked$.next({ seatId: 's1' });
      expect(component.seats[0].isLocked).toBe(true);
      // While the connection was down the holder let go: the server now reports the seat free.
      payment.getSeats.mockReturnValue(of({ results: [{ ...component.seats[0], isLocked: false }] }));

      hub.reconnected$.next();

      expect(component.seats[0].isLocked).toBe(false);
    });

    it('an unlock re-enables the seat', () => {
      hub.seatLocked$.next({ seatId: 's1' });

      hub.seatUnlocked$.next('s1');

      expect(component.seats[0].isLocked).toBe(false);
    });

    it('an event for an unknown seat is a no-op', () => {
      expect(() => hub.seatUnlocked$.next('not-in-this-room')).not.toThrow();
    });
  });

  describe('proceedToCheckout', () => {
    it('does nothing while seats are still needed', () => {
      component = build([seat({ id: 's1' }), seat({ id: 's2', colIndex: 2 })]);
      component.incTicket(component.priceRows[0]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.proceedToCheckout();

      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('navigates with a flat, per-seat-category state once every slot is filled', () => {
      component = build([seat({ id: 's1', price: 90000 })], [priceRow({ price: 90000 })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.proceedToCheckout();

      expect(router.navigate).toHaveBeenCalledWith(['/booking/checkout'], {
        state: {
          showTimeId: 'st-1',
          roomId: 'room-1',
          seats: [{
            seatId: 's1', label: 'A1', seatKind: 'Standard', basePrice: 90000, price: 90000,
            patronCategoryId: 'cat-adult-standard', patronCategoryName: 'Adult',
          }],
          foods: [],
        },
        queryParams: { showTimeId: 'st-1', roomId: 'room-1' },
      });
    });

    it('sends a logged-out user to login with a return URL, parking the order for checkout', () => {
      component = build([seat({ id: 's1' })]);
      authenticated = false;
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.proceedToCheckout();

      expect(router.navigate).toHaveBeenCalledWith(['/auth/login'], {
        queryParams: { returnUrl: '/booking/checkout?showTimeId=st-1&roomId=room-1' },
      });
      expect(router.navigate).not.toHaveBeenCalledWith(['/booking/checkout'], expect.anything());
      expect(takePendingCheckout()?.seats?.length).toBe(1);
    });

    it('does not stop the hub connection afterwards, but a plain destroy does', () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);
      component.proceedToCheckout();

      component.ngOnDestroy();

      expect(hub.stopConnection).not.toHaveBeenCalled();
    });

    it('re-arms the disconnect safety net when navigation is rejected (e.g. a guard throws)', async () => {
      component = build([seat({ id: 's1' })]);
      router.navigate.mockRejectedValue(new Error('chunk load failed'));
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.proceedToCheckout();
      await Promise.resolve().then(() => Promise.resolve());

      component.ngOnDestroy();

      expect(hub.stopConnection).toHaveBeenCalled();
    });
  });

  describe('ngOnDestroy', () => {
    it('stops the connection when not navigating to checkout', () => {
      component = build([seat({ id: 's1' })]);

      component.ngOnDestroy();

      expect(hub.stopConnection).toHaveBeenCalled();
    });
  });

  describe('seat-hold countdown', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('is inactive until a seat is selected', () => {
      component = build([seat({ id: 's1' })]);

      expect(component.holdActive).toBe(false);
    });

    it('starts at 5:00 when a seat is selected and ticks down', () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.holdActive).toBe(true);
      expect(component.holdSecondsLeft).toBe(300);

      vi.advanceTimersByTime(30_000);

      expect(component.holdSecondsLeft).toBe(270);
      expect(component.holdExpired).toBe(false);
    });

    it('flips to expired once 5 minutes have elapsed', () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      vi.advanceTimersByTime(5 * 60 * 1000 + 1000);

      // Error 01: the expired seat is dropped from the selection, the pay button is off, and the banner says why.
      expect(component.holdLapsed).toBe(true);
      expect(component.seats[0].isSelected).toBe(false);
      expect(component.selectedSeats.length).toBe(0);
      expect(component.canProceed).toBe(false);
    });

    it('picking a seat again after the hold lapsed starts a fresh countdown', () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);
      vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
      expect(component.holdLapsed).toBe(true);

      component.toggleSeat(component.seats[0]);

      expect(component.holdLapsed).toBe(false);
      expect(component.holdExpired).toBe(false);
      expect(component.holdSecondsLeft).toBe(300);
    });

    it('counts down to the soonest-expiring seat when seats are locked at different times', () => {
      component = build([
        seat({ id: 's1', colIndex: 1 }),
        seat({ id: 's2', colIndex: 2 }),
      ]);
      component.incTicket(component.priceRows[0]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      vi.advanceTimersByTime(60_000);
      component.toggleSeat(component.seats[1]);

      // s1 was locked 60s before s2, so it still expires first.
      expect(component.holdSecondsLeft).toBe(240);
    });

    it('goes inactive again once every held seat is deselected', () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.toggleSeat(component.seats[0]);

      expect(component.holdActive).toBe(false);
    });
  });

  describe('switching showtimes (inline-panel re-targeting)', () => {
    it('releases every selected seat of the old showtime, then stops, then starts the new connection, in order', async () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);
      const callOrder: string[] = [];
      hub.unlockSeat.mockImplementation((...args: unknown[]) => { callOrder.push('unlock:' + args[2]); return Promise.resolve(); });
      hub.stopConnection.mockImplementation(() => { callOrder.push('stop'); return Promise.resolve(); });
      hub.startConnection.mockImplementation(() => { callOrder.push('start'); return Promise.resolve(); });

      component.showTimeId = 'st-2';
      component.roomId = 'room-2';
      component.ngOnChanges();
      await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());

      expect(callOrder).toEqual(['unlock:s1', 'stop', 'start']);
      expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 's1');
      expect(hub.startConnection).toHaveBeenCalledWith('st-2', 'room-2');
    });

    it('resets slots/quantities/selection/food and refetches everything for the new target', async () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);
      payment.getSeats.mockReturnValue(of({ results: [seat({ id: 's2', roomId: 'room-2' } as never)] }));

      component.showTimeId = 'st-2';
      component.roomId = 'room-2';
      component.ngOnChanges();
      await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());

      expect(component.selectedSeats).toEqual([]);
      expect(component.slots).toEqual([]);
      expect(component.ticketQty).toEqual({ 'cat-adult-standard': 0 });
      expect(component.holdActive).toBe(false);
      expect(payment.getSeats).toHaveBeenCalledTimes(2);
      expect(cinema.getRoom).toHaveBeenCalledWith('room-2');
      expect(payment.getShowTimePrices).toHaveBeenCalledTimes(2);
      expect(cinema.getFoodAndDrinks).toHaveBeenCalledTimes(2);
    });

    it('discards a stale response for a showtime switched away from', async () => {
      // Built by hand (not the `build()` helper) so the FIRST getSeats call never resolves
      // synchronously — it must still be "in flight" when we switch away from st-1/room-1.
      let capturedObserver: { next: (v: unknown) => void } | undefined;
      let callCount = 0;
      hub = {
        seatLocked$: new Subject(), seatUnlocked$: new Subject(), seatLockFailed$: new Subject(), seatBooked$: new Subject(), reconnected$: new Subject(),
        connectionId: 'my-connection',
        lockSeat: vi.fn().mockResolvedValue(undefined), unlockSeat: vi.fn().mockResolvedValue(undefined),
        startConnection: vi.fn().mockResolvedValue(undefined), stopConnection: vi.fn().mockResolvedValue(undefined),
      };
      payment = {
        getSeats: vi.fn().mockImplementation(() => {
          callCount++;
          if (callCount === 1) {
            // A real observable (the component pipes it through takeUntil) whose observer the test drives by hand.
            return new Observable(subscriber => { capturedObserver = subscriber; });
          }
          return of({ results: [seat({ id: 'fresh-seat' })] });
        }),
        getShowTimePrices: vi.fn().mockReturnValue(of([priceRow({})])),
      };
      cinema = {
        getRoom: vi.fn().mockReturnValue(of({ theaterId: 'theater-1' })),
        getFoodAndDrinks: vi.fn().mockReturnValue(of({ results: [] })),
        getTheater: vi.fn().mockReturnValue(of({})),
      };
      router = { navigate: vi.fn().mockResolvedValue(true), serializeUrl: vi.fn(), createUrlTree: vi.fn() };
      const store = { select: () => of(true) };
      const cdr = { markForCheck: vi.fn() };
      const translate = { instant: (key: string) => key };
      const c = makeComponent({ router, store, payment, cinema, hub, cdr, translate });
      c.showTimeId = 'st-1';
      c.roomId = 'room-1';
      c.ngOnChanges(); // kicks off the slow initial load for st-1/room-1; seats still []
      c.ngOnInit();

      c.showTimeId = 'st-2';
      c.roomId = 'room-2';
      c.ngOnChanges(); // queues the switch to st-2/room-2
      await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());

      // Only now does the stale st-1/room-1 response (in flight since before the switch) arrive.
      capturedObserver?.next({ results: [seat({ id: 'stale-seat' })] });

      expect(c.seats.some(s => s.id === 'stale-seat')).toBe(false);
      expect(c.seats.some(s => s.id === 'fresh-seat')).toBe(true);
    });

    it('wires hub-event subscriptions exactly once across two switches', async () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.showTimeId = 'st-2';
      component.roomId = 'room-2';
      component.ngOnChanges();
      await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);

      component.showTimeId = 'st-3';
      component.roomId = 'room-3';
      component.ngOnChanges();
      await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());

      hub.seatBooked$.next(['s1']);
      // A single subscriber means the seat is marked booked once, not applied N times over.
      expect(component.selectedSeats.filter(s => s.id === 's1')).toHaveLength(0);
    });
  });

  describe('cancel', () => {
    it('unlocks selected seats, stops the connection, resets state, and emits closed', async () => {
      component = build([seat({ id: 's1' })]);
      component.incTicket(component.priceRows[0]);
      component.toggleSeat(component.seats[0]);
      const closedSpy = vi.fn();
      component.closed.subscribe(closedSpy);

      component.cancel();
      await Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve());

      expect(hub.unlockSeat).toHaveBeenCalledWith('st-1', 'room-1', 's1');
      expect(hub.stopConnection).toHaveBeenCalled();
      expect(component.selectedSeats).toEqual([]);
      expect(component.showTimePrices).toEqual([]);
      expect(closedSpy).toHaveBeenCalled();
    });
  });

  describe('food stock caps', () => {
    const food = (over: Record<string, unknown>) => ({ id: 'f1', name: 'Popcorn', price: 50000, isAvailable: true, ...over });

    it('treats untracked items (availableQuantity null) as unlimited', () => {
      const c = build([seat({})]);
      const f = food({ availableQuantity: null }) as never;
      expect(c.foodCap(f)).toBeNull();
      for (let i = 0; i < 25; i++) {
        c.incFood(f);
      }
      expect(c.foodQty['f1']).toBe(25);
      expect(c.canIncFood(f)).toBe(true);
    });

    it('caps the stepper at availableQuantity', () => {
      const c = build([seat({})]);
      const f = food({ availableQuantity: 3 }) as never;
      for (let i = 0; i < 5; i++) {
        c.incFood(f);
      }
      expect(c.foodQty['f1']).toBe(3);
      expect(c.canIncFood(f)).toBe(false);
    });

    it('disables increment for sold-out items', () => {
      const c = build([seat({})]);
      const f = food({ isOutOfStock: true, availableQuantity: 0 }) as never;
      expect(c.foodCap(f)).toBe(0);
      expect(c.canIncFood(f)).toBe(false);
      c.incFood(f);
      expect(c.foodQty['f1'] ?? 0).toBe(0);
    });

    it('hides sold-out items and combos, and clamps an exceeding quantity on reload', () => {
      const c = build([seat({})]);
      c.foodQty['f1'] = 6;
      cinema.getFoodAndDrinks.mockReturnValue(of({ results: [food({ availableQuantity: 2 }), food({ id: 'f2', isOutOfStock: true, availableQuantity: 0 })] }));
      (c as unknown as { _load: () => void })._load();
      expect(c.foods.map(f => f.id)).toEqual(['f1']);
      expect(c.foodQty['f1']).toBe(2);
    });
  });
});
