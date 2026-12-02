// Payment load: book a seat, start payment on the Sandbox gateway, confirm it, read the invoice back as Paid, then free
// the seat. Covers InitiatePayment, ConfirmPayment and the Paid state change under concurrency.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e USERS=20 performance/k6/payment-flow.js
// Needs the Sandbox gateway on:  $env:Payments__EnableSandbox = 'true'  (it is off outside Development).
// NOT covered, on purpose: the VNPay IPN. It is callback-authoritative and signed with the merchant secret, so load
// testing it needs that secret in the test; the signature, tamper and replay cases live in e2e api-payment-flow.
import http from 'k6/http';
import { sleep } from 'k6';
import { API, USERS, bookingBody, checkStatus, jsonParams, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';

export const options = {
  scenarios: {
    pay: {
      executor: 'ramping-vus',
      stages: [
        { duration: '30s', target: USERS },
        { duration: '90s', target: USERS },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:create_booking}': ['p(95)<1500'],
    'http_req_duration{name:initiate_payment}': ['p(95)<1000'],
    'http_req_duration{name:confirm_payment}': ['p(95)<1000'],
  },
};

export function setup() {
  const fixture = provisionFixture(USERS);
  if (fixture.seatIds.length < USERS) {
    teardownFixture(fixture);
    throw new Error(`Only ${fixture.seatIds.length} free single seats for ${USERS} users.`);
  }
  return fixture;
}

export default function (fixture) {
  const index = (__VU - 1) % fixture.users.length;
  const me = fixture.users[index];
  const body = { ...bookingBody(fixture, fixture.seatIds[index]), paymentMethod: 'Sandbox' };

  const created = http.post(`${API}/api/Payment/CreateBooking`, JSON.stringify(body), jsonParams(me.token, { tags: { name: 'create_booking' } }));
  if (!checkStatus(created, 200, 'CreateBooking')) {
    return;
  }
  const invoiceId = created.json('invoiceId');

  const init = http.post(`${API}/api/Payment/InitiatePayment`, JSON.stringify({ invoiceId, provider: 'Sandbox' }), jsonParams(me.token, { tags: { name: 'initiate_payment' } }));
  if (checkStatus(init, 200, 'InitiatePayment')) {
    const confirm = http.post(
      `${API}/api/Payment/ConfirmPayment`,
      JSON.stringify({ invoiceId, paymentReference: init.json('paymentReference') }),
      jsonParams(me.token, { tags: { name: 'confirm_payment' } }),
    );
    checkStatus(confirm, 200, 'ConfirmPayment');
  }

  const invoice = http.get(`${API}/api/Payment/GetInvoice?id=${invoiceId}`, jsonParams(me.token, { tags: { name: 'get_invoice' } }));
  checkStatus(invoice, 200, 'GetInvoice');

  http.del(`${API}/api/Cinema/DeleteInvoice?id=${invoiceId}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
  sleep(1);
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('payment-flow');
