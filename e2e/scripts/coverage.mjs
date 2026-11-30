#!/usr/bin/env node
// Lists what the e2e suite has NOT touched: API actions (from the three controllers) and app routes (from the route
// tables) that no recorded run or spec reached. Input: `.coverage/hits-*.ndjson` written by tests/fixtures.ts during
// runs, plus `/api/<Controller>/<Action>` literals found in tests/*.ts. Output: console summary + coverage-report.md.
// Run the suite first (npm test), then `npm run coverage`.  Hand-tracked rules/features live in coverage/*.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '..');
const controllersDir = path.join(repo, 'cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Controllers');
const APPS = { CinemaUser: '4202', CinemaAdmin: '4201', CinemaStaff: '4203' };

// ── 1. API actions declared by the controllers ────────────────────────────────────────────────────────────────
const actions = [];
for (const file of fs.readdirSync(controllersDir).filter((f) => f.endsWith('Controller.cs') && f !== 'ApiControllerBase.cs')) {
  const controller = file.replace('Controller.cs', '');
  const lines = fs.readFileSync(path.join(controllersDir, file), 'utf8').split(/\r?\n/);
  let verb = null;
  for (const line of lines) {
    const attr = line.match(/^\s*\[Http(Get|Post|Put|Delete|Patch)/);
    if (attr) {
      verb = attr[1].toUpperCase();
      continue;
    }
    const method = line.match(/^\s*public\s+(?:async\s+)?[\w<>\[\],.? ]+?\s+(\w+)\s*\(/);
    if (method && verb) {
      actions.push({ controller, action: method[1], verb });
      verb = null;
    }
  }
}

// ── 2. What the runs and specs touched ────────────────────────────────────────────────────────────────────────
const hitApi = new Set();
const hitNav = { 4201: new Set(), 4202: new Set(), 4203: new Set() };
const dir = path.join(root, '.coverage');
if (fs.existsSync(dir)) {
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ndjson'))) {
    for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split('\n').filter(Boolean)) {
      for (const hit of JSON.parse(line).hits) {
        const [kind, a, b] = hit.split(' ');
        if (kind === 'API') {
          hitApi.add(b.toLowerCase());
        } else if (hitNav[a]) {
          hitNav[a].add(b);
        }
      }
    }
  }
}
const specText = fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.ts')).map((f) => fs.readFileSync(path.join(root, 'tests', f), 'utf8')).join('\n');
for (const m of specText.matchAll(/\/api\/(\w+)\/(\w+)/g)) {
  hitApi.add(`/api/${m[1]}/${m[2]}`.toLowerCase());
}

const uncoveredApi = actions.filter((a) => !hitApi.has(`/api/${a.controller}/${a.action}`.toLowerCase()));

// ── 3. App routes ─────────────────────────────────────────────────────────────────────────────────────────────
const uncoveredRoutes = [];
let routeTotal = 0;
for (const [app, port] of Object.entries(APPS)) {
  const src = path.join(repo, 'cinemafe/projects', app, 'src/app');
  const stack = [src];
  const found = new Set();
  while (stack.length) {
    const d = stack.pop();
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/routes?\.ts$|routing\.ts$/.test(entry.name)) {
        for (const m of fs.readFileSync(full, 'utf8').matchAll(/path:\s*'([^']*)'/g)) {
          if (m[1] && m[1] !== '**' && !m[1].includes(':')) {
            found.add(m[1]);
          }
        }
      }
    }
  }
  for (const route of found) {
    routeTotal++;
    const visited = [...hitNav[port]].some((p) => p === `/${route}` || p.startsWith(`/${route}/`) || p.includes(`/${route}`));
    if (!visited) {
      uncoveredRoutes.push({ app, route: `/${route}` });
    }
  }
}

// ── 4. Report ─────────────────────────────────────────────────────────────────────────────────────────────────
const out = [];
out.push(`# e2e coverage gaps (generated ${new Date().toISOString()})`, '');
out.push(`API actions: ${actions.length - uncoveredApi.length}/${actions.length} touched. Routes (static, no :params): ${routeTotal - uncoveredRoutes.length}/${routeTotal} visited.`, '');
out.push('## API actions never called', '');
for (const a of uncoveredApi) {
  out.push(`- ${a.verb} /api/${a.controller}/${a.action}`);
}
out.push('', '## Routes never visited', '');
for (const r of uncoveredRoutes) {
  out.push(`- ${r.app} ${r.route}`);
}
fs.writeFileSync(path.join(root, 'coverage-report.md'), out.join('\n') + '\n');
console.log(out.slice(0, 3).join('\n'));
console.log(`Full list: ${path.join('e2e', 'coverage-report.md')}`);
