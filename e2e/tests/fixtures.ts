import fs from 'node:fs';
import path from 'node:path';
import { test as base } from '@playwright/test';

// Every spec imports `test` / `expect` from here (not from '@playwright/test') so that each run also records
// which API endpoints and which app routes the browser really touched. `npm run coverage` (scripts/coverage.mjs)
// diffs that record against the controllers' actions and the apps' route tables, so an endpoint or a screen
// nobody tests shows up as a gap instead of being silently forgotten.
export * from '@playwright/test';

const OUT_DIR = path.resolve(__dirname, '../.coverage');

export const test = base.extend<{ coverageTrace: void }>({
  coverageTrace: [
    async ({ context }, use, testInfo) => {
      const hits = new Set<string>();
      context.on('request', (request) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith('/api/')) {
          hits.add(`API ${request.method()} ${url.pathname}`);
        }
      });
      context.on('page', (page) => {
        page.on('framenavigated', (frame) => {
          if (frame === page.mainFrame()) {
            const url = new URL(frame.url());
            if (url.protocol.startsWith('http')) {
              hits.add(`NAV ${url.port} ${url.pathname}`);
            }
          }
        });
      });
      await use();
      if (hits.size > 0) {
        fs.mkdirSync(OUT_DIR, { recursive: true });
        const file = path.join(OUT_DIR, `hits-${process.pid}.ndjson`);
        fs.appendFileSync(file, JSON.stringify({ test: testInfo.titlePath.join(' > '), hits: [...hits] }) + '\n');
      }
    },
    { auto: true },
  ],
});
