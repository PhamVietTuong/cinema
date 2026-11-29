import { API_URL } from './helpers';

/**
 * A minimal SignalR client (JSON protocol over the global Node 22 WebSocket) so the suite can talk to `/hubs/booking`
 * without adding `@microsoft/signalr` to the e2e package. It does exactly what the CinemaUser app does: negotiate with
 * the JWT in the `access_token` query string (hubs do NOT read the Authorization header), open the socket, handshake,
 * then invoke hub methods and collect server events.
 *
 * `invoke` resolves when the server completes the call (hub methods here return Task), rejects with the hub error.
 * Events are kept in `events` and waited for with `waitForEvent`.
 */

const SEP = '\u001e';

export interface HubEvent {
  target: string;
  args: unknown[];
}

export class HubClient {
  readonly events: HubEvent[] = [];
  connectionId = '';
  private socket!: WebSocket;
  private nextId = 1;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private waiters: Array<() => void> = [];
  closed = false;

  private constructor(private readonly hubPath: string) {}

  /** Opens an authenticated connection. `token` is the raw JWT (without `Bearer `). Rejects when the server refuses. */
  static async connect(hubPath: string, token: string | null): Promise<HubClient> {
    const client = new HubClient(hubPath);
    await client.open(token);
    return client;
  }

  /** The negotiate request alone: used to assert that an anonymous or Authorization-header-only caller is refused. */
  static async negotiate(hubPath: string, token: string | null, viaHeader = false): Promise<Response> {
    const qs = token && !viaHeader ? `&access_token=${encodeURIComponent(token)}` : '';
    return fetch(`${API_URL}${hubPath}/negotiate?negotiateVersion=1${qs}`, {
      method: 'POST',
      headers: token && viaHeader ? { Authorization: `Bearer ${token}` } : {},
    });
  }

  private async open(token: string | null): Promise<void> {
    const qs = token ? `&access_token=${encodeURIComponent(token)}` : '';
    const res = await fetch(`${API_URL}${this.hubPath}/negotiate?negotiateVersion=1${qs}`, { method: 'POST' });
    if (!res.ok) {
      throw new Error(`negotiate ${this.hubPath} -> ${res.status}`);
    }
    const body = (await res.json()) as { connectionToken?: string; connectionId: string };
    this.connectionId = body.connectionId;
    const id = body.connectionToken ?? body.connectionId;
    const wsUrl = API_URL.replace(/^http/, 'ws') + `${this.hubPath}?id=${encodeURIComponent(id)}${qs}`;
    this.socket = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      this.socket.addEventListener('open', () => resolve(), { once: true });
      this.socket.addEventListener('error', () => reject(new Error('websocket error')), { once: true });
    });
    this.socket.addEventListener('message', (m) => this.onMessage(String(m.data)));
    this.socket.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        p.reject(new Error('connection closed'));
      }
      this.pending.clear();
      this.wake();
    });
    // Handshake: the server answers `{}` when the JSON protocol is accepted.
    const handshake = new Promise<void>((resolve, reject) => {
      this.handshakeDone = resolve;
      setTimeout(() => reject(new Error('handshake timeout')), 10_000);
    });
    this.socket.send(JSON.stringify({ protocol: 'json', version: 1 }) + SEP);
    await handshake;
  }

  private handshakeDone: (() => void) | null = null;

  private wake(): void {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((fn) => fn());
  }

  private onMessage(data: string): void {
    for (const frame of data.split(SEP).filter(Boolean)) {
      const msg = JSON.parse(frame);
      if (this.handshakeDone && msg.type === undefined) {
        this.handshakeDone();
        this.handshakeDone = null;
        continue;
      }
      if (msg.type === 1) {
        this.events.push({ target: msg.target, args: msg.arguments });
        this.wake();
      } else if (msg.type === 3) {
        const p = this.pending.get(msg.invocationId);
        this.pending.delete(msg.invocationId);
        if (msg.error) {
          p?.reject(new Error(msg.error));
        } else {
          p?.resolve(msg.result);
        }
      } else if (msg.type === 6) {
        this.socket.send(JSON.stringify({ type: 6 }) + SEP);
      } else if (msg.type === 7) {
        this.closed = true;
      }
    }
  }

  /** Calls a hub method and waits for its completion. */
  invoke(target: string, ...args: unknown[]): Promise<unknown> {
    const invocationId = String(this.nextId++);
    return new Promise((resolve, reject) => {
      this.pending.set(invocationId, { resolve, reject });
      this.socket.send(JSON.stringify({ type: 1, invocationId, target, arguments: args }) + SEP);
    });
  }

  /** Events of one kind received so far. */
  received(target: string): HubEvent[] {
    return this.events.filter((e) => e.target === target);
  }

  /** Waits until at least `count` events of `target` have arrived (default 1), then returns them. */
  async waitForEvent(target: string, count = 1, timeoutMs = 8_000): Promise<HubEvent[]> {
    const deadline = Date.now() + timeoutMs;
    while (this.received(target).length < count) {
      const left = deadline - Date.now();
      if (left <= 0) {
        throw new Error(`timed out waiting for ${count} '${target}' event(s); got ${JSON.stringify(this.events)}`);
      }
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, Math.min(left, 250));
      });
    }
    return this.received(target);
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    const done = new Promise<void>((resolve) => {
      this.socket.addEventListener('close', () => resolve(), { once: true });
      setTimeout(resolve, 3_000);
    });
    this.socket.close();
    await done;
  }
}

/** Strips `Bearer ` off an `auth()` header to get the raw JWT. */
export function rawToken(headers: Record<string, string>): string {
  return headers.Authorization.replace(/^Bearer /, '');
}
