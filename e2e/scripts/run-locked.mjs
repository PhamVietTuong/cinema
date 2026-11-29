#!/usr/bin/env node
// Runs `npx playwright test <args>` while holding a machine-wide lock, so several people (or agents) can write specs
// in parallel but only ONE suite run touches the shared dev DB / login rate limit at a time.
//   node scripts/run-locked.mjs tests/user-booking-checkout.spec.ts
// The lock is a directory (mkdir is atomic) holding an `owner` file with the holder's pid. It is stale only when that
// process is gone; a live holder refreshes the directory timestamp every minute, and a lock whose owner file is missing
// for more than 2 minutes is also treated as left over by a crash.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = path.join(root, '.run.lock');
// Run another checkout's specs (e.g. a git worktree with a fix) while still sharing THIS checkout's lock.
const testRoot = process.env.E2E_TEST_ROOT ? path.resolve(process.env.E2E_TEST_ROOT) : root;
const STALE_MS = 2 * 60 * 1000;

function ownerAlive() {
  try {
    const pid = Number(fs.readFileSync(path.join(lock, 'owner'), 'utf8').split(' ')[0]);
    if (!pid) {
      return false;
    }
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Local VNPay IPN specs need the API's own HashSecret. Read it from the (git-ignored) dev config instead of asking
// everyone to copy a secret around; it is never printed or written anywhere.
function loadVnPaySecret() {
  if (process.env.E2E_VNPAY_HASH_SECRET) {
    return;
  }
  const file = path.join(root, '..', 'cinemabe', 'Cinema', '1-Service', 'Cinema.Service.WebApiHost', 'appsettings.Development.json');
  try {
    const secret = JSON.parse(fs.readFileSync(file, 'utf8'))?.Payments?.VnPay?.HashSecret;
    if (secret) {
      process.env.E2E_VNPAY_HASH_SECRET = secret;
    }
  } catch {
    // no dev config: the VNPay specs skip locally, which is the documented behaviour
  }
}

async function acquire() {
  for (;;) {
    try {
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner'), `${process.pid} ${new Date().toISOString()} ${process.argv.slice(2).join(' ')}`);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error;
      }
      try {
        if (!ownerAlive() && Date.now() - fs.statSync(lock).mtimeMs > STALE_MS) {
          fs.rmSync(lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      process.stderr.write('[run-locked] another run holds the lock, waiting...\n');
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

const release = () => {
  clearInterval(globalThis.__heartbeat);
  fs.rmSync(lock, { recursive: true, force: true });
};

await acquire();
const heartbeat = globalThis.__heartbeat = setInterval(() => {
  try {
    const now = new Date();
    fs.utimesSync(lock, now, now);
  } catch {
    // lock removed by release()
  }
}, 60_000);
loadVnPaySecret();
process.on('SIGINT', () => { release(); process.exit(130); });
const child = spawn('npx', ['playwright', 'test', ...process.argv.slice(2)], { cwd: testRoot, stdio: 'inherit', shell: true });
child.on('exit', (code) => { release(); process.exit(code ?? 1); });
