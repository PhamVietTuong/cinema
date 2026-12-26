import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BookingPageComponent } from './booking-page.component';

/** The component injects its dependencies with `inject()`, so it is built inside an injection context. */
const make = (route: unknown): BookingPageComponent => {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: ActivatedRoute, useValue: route }] });
  return TestBed.runInInjectionContext(() => new BookingPageComponent());
};

describe('BookingPageComponent', () => {
  it('reads showTimeId and roomId off the query params', () => {
    const route = { snapshot: { queryParams: { showTimeId: 'st-1', roomId: 'room-1' } } };

    const c = make(route);
    c.ngOnInit();

    expect(c.showTimeId).toBe('st-1');
    expect(c.roomId).toBe('room-1');
  });

  it('defaults to empty strings when the query params are missing', () => {
    const route = { snapshot: { queryParams: {} } };

    const c = make(route);
    c.ngOnInit();

    expect(c.showTimeId).toBe('');
    expect(c.roomId).toBe('');
  });
});
