// Breakpoint test: raise the request RATE (open model) until the API breaks, then stop. The last rate that stayed inside
// the thresholds is the capacity of this machine. Unlike stress.js (fixed VUs), an arrival-rate executor keeps pushing
// even when responses slow down, so it finds the real ceiling.
//   k6 run performance/k6/breakpoint.js        (Release build, dev DB only, expect it to end with a failed threshold)
import { browseCatalog } from './lib.js';
import { summaryTo } from './booking-lib.js';

export const options = {
  scenarios: {
    breakpoint: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 1000,
      stages: [{ duration: '10m', target: 300 }],
    },
  },
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '30s' }],
    http_req_duration: [{ threshold: 'p(95)<1500', abortOnFail: true, delayAbortEval: '30s' }],
  },
};

export default function () {
  browseCatalog();
}

export const handleSummary = summaryTo('breakpoint');
