// Minimal WebSocket server side (RFC 6455) on node:http's `upgrade` event, without dependencies: handshake, text
// frames, ping/pong, close. Taken from Ideen-Brutkasten.
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 64 * 1024;


export class Socket {
  private sock: Duplex;
  private buf = Buffer.alloc(0);
  private parts: Buffer[] = [];
  open = true;
  onMessage: (text: string) => void = () => undefined;
  onClose: () => void = () => undefined;
  private alive = true;
  private pinger: ReturnType<typeof setInterval>;
  private max: number;

  constructor(sock: Duplex, max = MAX_MESSAGE) {
    this.sock = sock;
    this.max = max;
    sock.on('data', (d: Buffer) => this.read(d));
    sock.on('close', () => this.closed());
    sock.on('error', () => this.closed());
    // keep proxies from dropping idle connections and notice dead clients
    this.pinger = setInterval(() => {
      if (!this.alive) return this.destroy();
      this.alive = false;
      this.frame(0x9, Buffer.alloc(0));
    }, 25000);
  }

  send(text: string): void {
    if (!this.open) return;
    // drop frames for clients that cannot keep up instead of buffering without limit
    if (this.sock.writableLength > 8 * 1024 * 1024) return;
    this.frame(0x1, Buffer.from(text, 'utf8'));
  }

  close(code = 1000): void {
    if (!this.open) return;
    const b = Buffer.alloc(2);
    b.writeUInt16BE(code);
    this.frame(0x8, b);
    this.sock.end();
    this.closed();
  }

  private destroy(): void {
    this.sock.destroy();
    this.closed();
  }

  private closed(): void {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.pinger);
    this.onClose();
  }

  private frame(op: number, payload: Buffer): void {
    const n = payload.length;
    let head: Buffer;
    if (n < 126) head = Buffer.from([0x80 | op, n]);
    else if (n < 65536) {
      head = Buffer.alloc(4);
      head[0] = 0x80 | op;
      head[1] = 126;
      head.writeUInt16BE(n, 2);
    } else {
      head = Buffer.alloc(10);
      head[0] = 0x80 | op;
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(n), 2);
    }
    this.sock.write(Buffer.concat([head, payload]));
  }

  private read(d: Buffer): void {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const op = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let pos = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        pos = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(this.max)) return this.close(1009);
        len = Number(big);
        pos = 10;
      }
      if (!masked) return this.close(1002); // clients must mask
      if (len > this.max) return this.close(1009);
      if (this.buf.length < pos + 4 + len) return;
      const mask = this.buf.subarray(pos, pos + 4);
      const payload = Buffer.from(this.buf.subarray(pos + 4, pos + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(pos + 4 + len);
      this.alive = true;
      if (op === 0x8) return this.close();
      if (op === 0x9) {
        this.frame(0xa, payload);
        continue;
      }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x0) {
        this.parts.push(payload);
        if (this.parts.reduce((s, p) => s + p.length, 0) > this.max) return this.close(1009);
        if (fin) {
          const text = Buffer.concat(this.parts).toString('utf8');
          this.parts = [];
          try {
            this.onMessage(text);
          } catch (err) {
            console.error('ws message failed', err);
          }
        }
        continue;
      }
      return this.close(1003); // binary frames are not used
    }
  }
}

/** completes the handshake; returns null (and answers with an HTTP error) if the request is not a valid upgrade */
export function accept(req: IncomingMessage, sock: Duplex, max?: number): Socket | null {
  const key = String(req.headers['sec-websocket-key'] || '');
  if (String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
    reject(sock, 400, 'Bad Request');
    return null;
  }
  const acceptKey = createHash('sha1').update(key + GUID).digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey}\r\n\r\n`);
  return new Socket(sock, max);
}

export function reject(sock: Duplex, status: number, text: string): void {
  sock.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  sock.destroy();
}
