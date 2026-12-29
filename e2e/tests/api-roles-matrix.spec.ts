import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER, STAFF } from './helpers';
import { auth, call } from './data';
import type { APIResponse } from '@playwright/test';

// API: the role matrix for every action of the three controllers.
//
// Rules proved (docs/en/01-business/roles-permissions.md, api-spec.md conventions):
//   BR-AUTH-10  a role mismatch is 403, never 401; 401 means "no valid token" (the frontend logs out on every 401)
//   API-ROLES   anonymous => 401, Customer => 403, TheaterStaff vs Admin exactly as documented, public reads open to all
//
// Gate kinds (one per row below):
//   public  AllowAnonymous / no attribute            anonymous, Customer, Staff, Admin all get through
//   auth    plain [Authorize] (any signed-in user)   anonymous 401, every role gets through
//   staff   RoleNames.StaffApp/Sellers/GateKeepers   anonymous 401, Customer 403, TheaterStaff and Admin get through
//   admin   Admin literal / Approvers / Reporting    anonymous 401, Customer 403, TheaterStaff 403, Admin gets through
//
// "Gets through" means the request was NOT stopped by the authorization filter (status is neither 401 nor 403). So that
// a spec cannot change data, every allowed call is deliberately malformed: a body that is not JSON (`{`) and
// `id=not-a-guid`. Authorization runs before model binding, hence an authorised caller sees 400 (rejected input), an
// unauthorised one 401/403, and nothing is ever created, updated or deleted. Reads with no parameters (GetProfile,
// GetMovieLanguages, ...) answer 200 and are read-only.
//
// Deliberately NOT exercised (rate-limit protection, one call would burn the shared per-IP bucket the whole suite
// logs in with, and ForgotPassword/ResendVerification only allow 3 per 15 minutes): Login, Register, ForgotPassword,
// ResetPassword, ConfirmEmail, ResendVerification, GoogleLogin, FacebookLogin, VerifyTwoFactor. They are the
// "ratelimited" rows: they are anonymous by design (see ControllerAuthorizationCoverageTests.AnonymousAllowList) and
// are exercised with real credentials in api-identity-auth.spec.ts.
//
// Data: none created, nothing to clean up. A completeness test parses the controller sources, so a new endpoint with
// no row here fails the suite until its role is decided and documented.

test.use({ baseURL: API_URL });

type Kind = 'public' | 'auth' | 'staff' | 'admin' | 'ratelimited';
type Row = [controller: 'Cinema' | 'Identity' | 'Payment', action: string, verb: 'GET' | 'POST' | 'PUT' | 'DELETE', kind: Kind];

const ROWS: Row[] = [
  ['Cinema', 'UploadImage', 'POST', 'admin'],
  ['Cinema', 'GetRecommendedMovies', 'POST', 'public'],
  ['Cinema', 'GetMovies', 'POST', 'public'],
  ['Cinema', 'GetNowShowingMovies', 'POST', 'public'],
  ['Cinema', 'GetComingSoonMovies', 'POST', 'public'],
  ['Cinema', 'GetMovie', 'GET', 'public'],
  ['Cinema', 'GetMovieBySlug', 'GET', 'public'],
  ['Cinema', 'SearchImdbMatches', 'POST', 'admin'],
  ['Cinema', 'CreateMovie', 'POST', 'admin'],
  ['Cinema', 'UpdateMovie', 'PUT', 'admin'],
  ['Cinema', 'DeleteMovie', 'DELETE', 'admin'],
  ['Cinema', 'AddComment', 'POST', 'auth'],
  ['Cinema', 'RateMovie', 'POST', 'auth'],
  ['Cinema', 'GetMovieComments', 'POST', 'public'],
  ['Cinema', 'UpdateOwnComment', 'PUT', 'auth'],
  ['Cinema', 'DeleteOwnComment', 'DELETE', 'auth'],
  ['Cinema', 'SearchShowTimes', 'POST', 'public'],
  ['Cinema', 'GetMovieLanguages', 'GET', 'public'],
  ['Cinema', 'GetCommentsForModeration', 'POST', 'admin'],
  ['Cinema', 'ModerateComment', 'POST', 'admin'],
  ['Cinema', 'DeleteComment', 'POST', 'admin'],
  ['Cinema', 'GetTheaters', 'POST', 'public'],
  ['Cinema', 'GetTheater', 'GET', 'public'],
  ['Cinema', 'GetTheatersByMovie', 'POST', 'public'],
  ['Cinema', 'CreateTheater', 'POST', 'admin'],
  ['Cinema', 'UpdateTheater', 'PUT', 'admin'],
  ['Cinema', 'DeleteTheater', 'DELETE', 'admin'],
  ['Cinema', 'GetShowTimes', 'POST', 'public'],
  ['Cinema', 'GetAgeRestrictions', 'POST', 'public'],
  ['Cinema', 'GetAgeRestriction', 'GET', 'public'],
  ['Cinema', 'CreateAgeRestriction', 'POST', 'admin'],
  ['Cinema', 'UpdateAgeRestriction', 'PUT', 'admin'],
  ['Cinema', 'DeleteAgeRestriction', 'DELETE', 'admin'],
  ['Cinema', 'GetMovieTypes', 'POST', 'public'],
  ['Cinema', 'GetMovieType', 'GET', 'public'],
  ['Cinema', 'CreateMovieType', 'POST', 'admin'],
  ['Cinema', 'UpdateMovieType', 'PUT', 'admin'],
  ['Cinema', 'DeleteMovieType', 'DELETE', 'admin'],
  ['Cinema', 'GetTemplates', 'POST', 'admin'],
  ['Cinema', 'GetTemplate', 'GET', 'admin'],
  ['Cinema', 'CreateTemplate', 'POST', 'admin'],
  ['Cinema', 'UpdateTemplate', 'PUT', 'admin'],
  ['Cinema', 'DeleteTemplate', 'DELETE', 'admin'],
  ['Cinema', 'GetSeatTypes', 'POST', 'public'],
  ['Cinema', 'GetSeatType', 'GET', 'public'],
  ['Cinema', 'UpdateSeatType', 'PUT', 'admin'],
  ['Cinema', 'GetPatronCategories', 'POST', 'public'],
  ['Cinema', 'GetPatronCategoriesByTheater', 'GET', 'public'],
  ['Cinema', 'GetPatronCategory', 'GET', 'public'],
  ['Cinema', 'CreatePatronCategory', 'POST', 'admin'],
  ['Cinema', 'UpdatePatronCategory', 'PUT', 'admin'],
  ['Cinema', 'DeletePatronCategory', 'DELETE', 'admin'],
  ['Cinema', 'GetTimeSlots', 'POST', 'public'],
  ['Cinema', 'GetTimeSlot', 'GET', 'public'],
  ['Cinema', 'CreateTimeSlot', 'POST', 'admin'],
  ['Cinema', 'UpdateTimeSlot', 'PUT', 'admin'],
  ['Cinema', 'DeleteTimeSlot', 'DELETE', 'admin'],
  ['Cinema', 'GetTicketPrices', 'POST', 'public'],
  ['Cinema', 'GetTicketPrice', 'GET', 'public'],
  ['Cinema', 'CreateTicketPrice', 'POST', 'admin'],
  ['Cinema', 'UpdateTicketPrice', 'PUT', 'admin'],
  ['Cinema', 'DeleteTicketPrice', 'DELETE', 'admin'],
  ['Cinema', 'UpsertTicketPrices', 'POST', 'admin'],
  ['Cinema', 'GetUserTypes', 'POST', 'admin'],
  ['Cinema', 'GetUserType', 'GET', 'admin'],
  ['Cinema', 'CreateUserType', 'POST', 'admin'],
  ['Cinema', 'UpdateUserType', 'PUT', 'admin'],
  ['Cinema', 'DeleteUserType', 'DELETE', 'admin'],
  ['Cinema', 'GetMemberShips', 'POST', 'public'],
  ['Cinema', 'GetMemberShip', 'GET', 'public'],
  ['Cinema', 'CreateMemberShip', 'POST', 'admin'],
  ['Cinema', 'UpdateMemberShip', 'PUT', 'admin'],
  ['Cinema', 'DeleteMemberShip', 'DELETE', 'admin'],
  ['Cinema', 'GetHolidays', 'POST', 'public'],
  ['Cinema', 'GetHoliday', 'GET', 'public'],
  ['Cinema', 'CreateHoliday', 'POST', 'admin'],
  ['Cinema', 'UpdateHoliday', 'PUT', 'admin'],
  ['Cinema', 'DeleteHoliday', 'DELETE', 'admin'],
  ['Cinema', 'GetHolidayTimeSlotPrices', 'POST', 'admin'],
  ['Cinema', 'UpsertHolidayTimeSlotPrices', 'POST', 'admin'],
  ['Cinema', 'GetNewsList', 'POST', 'public'],
  ['Cinema', 'GetNews', 'GET', 'public'],
  ['Cinema', 'CreateNews', 'POST', 'admin'],
  ['Cinema', 'UpdateNews', 'PUT', 'admin'],
  ['Cinema', 'DeleteNews', 'DELETE', 'admin'],
  ['Cinema', 'GetPeople', 'POST', 'admin'],
  ['Cinema', 'GetPerson', 'GET', 'admin'],
  ['Cinema', 'CreatePerson', 'POST', 'admin'],
  ['Cinema', 'UpdatePerson', 'PUT', 'admin'],
  ['Cinema', 'DeletePerson', 'DELETE', 'admin'],
  ['Cinema', 'GetPeopleByNames', 'POST', 'public'],
  ['Cinema', 'GetPublishedPromotionPrograms', 'POST', 'public'],
  ['Cinema', 'GetPromotionPrograms', 'POST', 'admin'],
  ['Cinema', 'GetPromotionProgram', 'GET', 'admin'],
  ['Cinema', 'CreatePromotionProgram', 'POST', 'admin'],
  ['Cinema', 'UpdatePromotionProgram', 'PUT', 'admin'],
  ['Cinema', 'DeletePromotionProgram', 'DELETE', 'admin'],
  ['Cinema', 'GetPromotionCampaigns', 'POST', 'public'],
  ['Cinema', 'GetPromotionCampaign', 'GET', 'public'],
  ['Cinema', 'CreatePromotionCampaign', 'POST', 'admin'],
  ['Cinema', 'UpdatePromotionCampaign', 'PUT', 'admin'],
  ['Cinema', 'DeletePromotionCampaign', 'DELETE', 'admin'],
  ['Cinema', 'GetActiveSplashBanner', 'GET', 'public'],
  ['Cinema', 'GetSplashBanners', 'POST', 'admin'],
  ['Cinema', 'GetSplashBanner', 'GET', 'admin'],
  ['Cinema', 'CreateSplashBanner', 'POST', 'admin'],
  ['Cinema', 'UpdateSplashBanner', 'PUT', 'admin'],
  ['Cinema', 'DeleteSplashBanner', 'DELETE', 'admin'],
  ['Cinema', 'GetFoodAndDrinks', 'POST', 'public'],
  ['Cinema', 'GetFoodAndDrink', 'GET', 'public'],
  ['Cinema', 'CreateFoodAndDrink', 'POST', 'admin'],
  ['Cinema', 'UpdateFoodAndDrink', 'PUT', 'admin'],
  ['Cinema', 'DeleteFoodAndDrink', 'DELETE', 'admin'],
  // The exact quantity is Admin-only: the public FoodAndDrinkDTO only carries AvailableQuantity, capped at 10.
  ['Cinema', 'GetFoodStock', 'GET', 'admin'],
  ['Cinema', 'SetFoodStock', 'PUT', 'admin'],
  ['Cinema', 'GetRooms', 'POST', 'public'],
  ['Cinema', 'GetRoom', 'GET', 'public'],
  ['Cinema', 'CreateRoom', 'POST', 'admin'],
  ['Cinema', 'UpdateRoom', 'PUT', 'admin'],
  ['Cinema', 'DeleteRoom', 'DELETE', 'admin'],
  ['Cinema', 'GetRoomTypes', 'POST', 'public'],
  ['Cinema', 'GetRoomType', 'GET', 'public'],
  ['Cinema', 'CreateRoomType', 'POST', 'admin'],
  ['Cinema', 'UpdateRoomType', 'PUT', 'admin'],
  ['Cinema', 'DeleteRoomType', 'DELETE', 'admin'],
  ['Cinema', 'GetRoomTypePatronCategoryPrices', 'GET', 'admin'],
  ['Cinema', 'SaveRoomTypePatronCategoryPrices', 'POST', 'admin'],
  ['Cinema', 'GetShowTimeList', 'POST', 'public'],
  ['Cinema', 'GetShowTimeCalendar', 'POST', 'admin'],
  ['Cinema', 'GetShowTime', 'GET', 'public'],
  ['Cinema', 'CreateShowTime', 'POST', 'admin'],
  ['Cinema', 'UpdateShowTime', 'PUT', 'admin'],
  ['Cinema', 'DeleteShowTime', 'DELETE', 'admin'],
  ['Cinema', 'GetMovieTypeDetails', 'POST', 'public'],
  ['Cinema', 'CreateMovieTypeDetail', 'POST', 'admin'],
  ['Cinema', 'DeleteMovieTypeDetail', 'DELETE', 'admin'],
  ['Cinema', 'GetRoomSeatMap', 'GET', 'staff'],
  ['Cinema', 'SaveRoomSeatMap', 'POST', 'admin'],
  ['Cinema', 'ResizeRoomSeatGrid', 'POST', 'admin'],
  ['Cinema', 'RemoveRoomSeat', 'POST', 'admin'],
  ['Cinema', 'GetInvoices', 'POST', 'admin'],
  ['Cinema', 'UpdateInvoiceStatus', 'PUT', 'admin'],
  ['Cinema', 'DeleteInvoice', 'DELETE', 'admin'],
  ['Cinema', 'GetEffectiveLoyaltyRate', 'GET', 'public'],
  ['Cinema', 'SaveLoyaltySetting', 'POST', 'admin'],
  ['Cinema', 'ResetTheaterLoyaltyToDefault', 'DELETE', 'admin'],
  ['Cinema', 'GetComboComponents', 'GET', 'public'],
  ['Cinema', 'SaveComboComposition', 'POST', 'admin'],
  ['Cinema', 'Scan', 'POST', 'staff'],
  ['Cinema', 'Lookup', 'POST', 'staff'],
  ['Cinema', 'Quote', 'POST', 'staff'],
  ['Cinema', 'Sell', 'POST', 'staff'],
  ['Cinema', 'GetShowtimesToday', 'POST', 'staff'],
  ['Cinema', 'FindCustomer', 'POST', 'staff'],
  ['Cinema', 'GetAuditLog', 'POST', 'admin'],
  ['Cinema', 'GetSales', 'POST', 'admin'],
  ['Cinema', 'GetOccupancy', 'POST', 'admin'],
  ['Cinema', 'GetKpis', 'POST', 'admin'],
  ['Cinema', 'GetScheduleBoard', 'POST', 'staff'],
  ['Cinema', 'ReportIncident', 'POST', 'staff'],
  ['Cinema', 'GetIncidents', 'POST', 'staff'],
  ['Cinema', 'GetIncident', 'POST', 'staff'],
  ['Cinema', 'ResolveIncident', 'POST', 'staff'],
  ['Cinema', 'BlockSeat', 'POST', 'admin'],
  ['Cinema', 'BlockRoom', 'POST', 'admin'],
  ['Identity', 'Login', 'POST', 'ratelimited'],
  ['Identity', 'Register', 'POST', 'ratelimited'],
  ['Identity', 'ForgotPassword', 'POST', 'ratelimited'],
  ['Identity', 'ResetPassword', 'POST', 'ratelimited'],
  ['Identity', 'ConfirmEmail', 'POST', 'ratelimited'],
  ['Identity', 'ResendVerification', 'POST', 'ratelimited'],
  ['Identity', 'GoogleLogin', 'POST', 'ratelimited'],
  ['Identity', 'FacebookLogin', 'POST', 'ratelimited'],
  ['Identity', 'VerifyTwoFactor', 'POST', 'ratelimited'],
  ['Identity', 'GetProfile', 'GET', 'auth'],
  ['Identity', 'UpdateProfile', 'PUT', 'auth'],
  ['Identity', 'UpdateNotificationPreferences', 'POST', 'auth'],
  ['Identity', 'ChangePassword', 'POST', 'auth'],
  ['Identity', 'SetTwoFactor', 'POST', 'auth'],
  ['Identity', 'GetUsers', 'POST', 'admin'],
  ['Identity', 'CreateUser', 'POST', 'admin'],
  ['Identity', 'UpdateUser', 'POST', 'admin'],
  ['Identity', 'DeleteUser', 'POST', 'admin'],
  ['Payment', 'GetSeats', 'POST', 'public'],
  ['Payment', 'GetShowTimePrices', 'POST', 'public'],
  ['Payment', 'CreateBooking', 'POST', 'auth'],
  ['Payment', 'QuoteBooking', 'POST', 'auth'],
  ['Payment', 'ConfirmPayment', 'POST', 'auth'],
  ['Payment', 'InitiatePayment', 'POST', 'auth'],
  ['Payment', 'PaymentCallback', 'POST', 'public'],
  ['Payment', 'ValidateDiscountCode', 'POST', 'auth'],
  ['Payment', 'ValidateTicket', 'POST', 'admin'],
  ['Payment', 'GetMyInvoices', 'POST', 'auth'],
  ['Payment', 'GetInvoice', 'GET', 'auth'],
  ['Payment', 'GetInvoices', 'POST', 'admin'],
  ['Payment', 'GetRevenue', 'GET', 'admin'],
  ['Payment', 'GetRevenueByDay', 'GET', 'admin'],
  ['Payment', 'GetRevenueByMovie', 'GET', 'admin'],
  ['Payment', 'GetRevenueByTheater', 'GET', 'admin'],
];

const JSON_HEADERS = { 'content-type': 'application/json' };

async function hit(request: any, row: Row, headers?: Record<string, string>): Promise<APIResponse> {
  const [controller, action, verb] = row;
  const url = `/api/${controller}/${action}`;
  if (action === 'PaymentCallback') {
    // The gateway callback: unsigned on purpose, answered 200 {RspCode:97} for everyone.
    return call(request, 'GET', url, { headers, params: { provider: 'VNPay' } });
  }
  if (action === 'UploadImage') {
    // Multipart endpoint: a JSON body would be 415 before authorization even looks at the token.
    return request.post(API_URL + url, { headers, multipart: { file: { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') } } });
  }
  if (verb === 'POST' || verb === 'PUT') {
    return call(request, verb, url, { headers: { ...JSON_HEADERS, ...headers }, data: '{', params: { id: 'not-a-guid' } });
  }
  return call(request, verb, url, { headers, params: { id: 'not-a-guid' } });
}

let customer: Record<string, string>;
let admin: Record<string, string>;
let staff: Record<string, string> | null = null;

test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000); // logins wait out the shared per-IP rate limit
  customer = await auth(request, CUSTOMER);
  admin = await auth(request, ADMIN);
  try {
    staff = await auth(request, STAFF);
  } catch {
    staff = null; // staff@cinema.vn is not seeded on this database: the TheaterStaff columns are skipped with a reason
  }
});

function passes(status: number): boolean {
  return status !== 401 && status !== 403;
}

for (const controller of ['Cinema', 'Payment', 'Identity'] as const) {
  test.describe(`API: role matrix, ${controller}Controller`, () => {
    for (const row of ROWS.filter((r) => r[0] === controller)) {
      const [, action, verb, kind] = row;
      test(`${verb} ${action} is ${kind}`, { tag: ['@API-ROLES', '@BR-AUTH-10'] }, async ({ request }) => {
        test.skip(kind === 'ratelimited', 'anonymous by design; not called here to protect the shared auth rate limit (see api-identity-auth)');

        const anon = await hit(request, row);
        const asCustomer = await hit(request, row, customer);
        const asAdmin = await hit(request, row, admin);

        if (kind === 'public') {
          expect(passes(anon.status()), `anonymous may call ${action} (got ${anon.status()})`).toBe(true);
        } else {
          // Why: 401 = "no valid token" and the frontend force-logs-out on it, so an anonymous call must be 401 ...
          expect(anon.status(), `anonymous ${action}`).toBe(401);
        }
        if (kind === 'public' || kind === 'auth') {
          expect(passes(asCustomer.status()), `Customer may call ${action} (got ${asCustomer.status()})`).toBe(true);
        } else {
          // ... and a signed-in user without the role must be 403, never 401 (that would log them out of the app).
          expect(asCustomer.status(), `Customer on ${action}`).toBe(403);
        }
        expect(passes(asAdmin.status()), `Admin may call ${action} (got ${asAdmin.status()})`).toBe(true);

        if (staff) {
          const asStaff = await hit(request, row, staff);
          if (kind === 'admin') {
            expect(asStaff.status(), `TheaterStaff on the Admin-only ${action}`).toBe(403);
          } else {
            expect(passes(asStaff.status()), `TheaterStaff may call ${action} (got ${asStaff.status()})`).toBe(true);
          }
        }
      });
    }
  });
}

test.describe('API: role matrix, completeness', () => {
  test('every controller action has exactly one row, and every row is a real action', { tag: ['@API-ROLES'] }, async () => {
    const dir = path.resolve(__dirname, '../../cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Controllers');
    test.skip(!fs.existsSync(dir), 'backend sources are not checked out next to e2e/');
    const found: string[] = [];
    for (const controller of ['Cinema', 'Identity', 'Payment']) {
      const text = fs.readFileSync(path.join(dir, `${controller}Controller.cs`), 'utf8');
      for (const m of text.matchAll(/public (?:async )?Task<IActionResult> (\w+)\(/g)) {
        found.push(`${controller}.${m[1]}`);
      }
    }
    const rows = ROWS.map((r) => `${r[0]}.${r[1]}`);
    expect(rows.filter((r, i) => rows.indexOf(r) !== i), 'duplicate rows').toEqual([]);
    expect(found.filter((f) => !rows.includes(f)), 'actions without a role row: decide and document their gate').toEqual([]);
    expect(rows.filter((r) => !found.includes(r)), 'rows for actions that no longer exist').toEqual([]);
  });

  test('the Admin-only staff regions stay closed to TheaterStaff (Reporting, Approvers)', { tag: ['@BR-OPS-01', '@BR-OPS-02', '@API-ROLES'] }, async ({ request }) => {
    test.skip(!staff, 'staff@cinema.vn is not seeded on this database');
    // Why: roles-permissions.md section 3 — TheaterStaff cannot block seats/rooms nor run reports, "despite the staff-sounding name".
    for (const action of ['BlockSeat', 'BlockRoom', 'GetAuditLog', 'GetSales', 'GetOccupancy', 'GetKpis']) {
      const res = await hit(request, ['Cinema', action, 'POST', 'admin'], staff!);
      expect(res.status(), `TheaterStaff on ${action}`).toBe(403);
    }
    // Admin-only even though the gate and box office are open to staff: ValidateTicket (documented discrepancy).
    const validate = await hit(request, ['Payment', 'ValidateTicket', 'POST', 'admin'], staff!);
    expect(validate.status(), 'ValidateTicket is Admin-only while Gate.Scan is staff (roles-permissions section 5)').toBe(403);
  });
});
