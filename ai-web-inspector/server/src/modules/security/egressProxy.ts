/**
 * 검수용 브라우저 전용 로컬 egress 프록시.
 *
 * Chromium 의 모든 요청(메인 문서, 하위 리소스, 리다이렉트 목적지, WebSocket)을 이 프록시로 보내고,
 * 프록시가 요청마다 URL 정책(urlPolicy)을 적용한 뒤 "검증에 사용한 바로 그 IP"로 연결한다.
 * 브라우저가 직접 DNS 를 해석하지 않으므로 리다이렉트/DNS rebinding 을 통한 내부망 접근을 막을 수 있다.
 *
 * 검수 1건마다 인스턴스를 하나씩 만들고, 검수가 끝나면 close() 한다.
 */
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { config } from '../../config.ts';
import { UrlPolicyCache, UrlPolicyError } from './urlPolicy.ts';

export interface BlockedRequest {
  target: string;
  reason: string;
}

export class EgressProxy {
  private server: http.Server;
  private sockets = new Set<Duplex>();
  readonly blocked: BlockedRequest[] = [];
  /** 상위 프록시(AWI_OUTBOUND_PROXY)가 거절한 연결. 검수 대상 사이트가 아니라 실행 환경의 제한이다. */
  readonly environmentBlocked: BlockedRequest[] = [];
  private upstream: URL | null = config.outboundProxy ? new URL(config.outboundProxy) : null;

  constructor(private readonly policy: UrlPolicyCache) {
    this.server = http.createServer((req, res) => void this.onRequest(req, res));
    this.server.on('connect', (req, socket, head) => void this.onConnect(req, socket, head));
    this.server.on('connection', (s) => this.track(s));
    this.server.on('clientError', (_e, s) => s.destroy());
  }

  private track(s: Duplex): void {
    this.sockets.add(s);
    s.on('close', () => this.sockets.delete(s));
    s.on('error', () => undefined);
  }

  async listen(): Promise<string> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = this.server.address() as net.AddressInfo;
    return `http://127.0.0.1:${addr.port}`;
  }

  async close(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private noteEnvironmentBlocked(target: string, reason: string): void {
    if (this.environmentBlocked.length < 200 && !this.environmentBlocked.some((b) => b.target === target)) {
      this.environmentBlocked.push({ target, reason });
    }
  }

  private noteBlocked(target: string, err: unknown): void {
    const reason = err instanceof UrlPolicyError ? err.message : String((err as Error)?.message ?? err);
    if (this.blocked.length < 200 && !this.blocked.some((b) => b.target === target)) {
      this.blocked.push({ target, reason });
    }
  }

  /** 평문 HTTP (absolute-URI) 요청 */
  private async onRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let url: URL;
    let addresses: string[];
    try {
      url = new URL(req.url ?? '');
      if (url.protocol !== 'http:') throw new UrlPolicyError('프록시는 http/https 만 지원합니다.', 'SCHEME_NOT_ALLOWED');
      ({ addresses } = await this.policy.check(url));
    } catch (err) {
      this.noteBlocked(req.url ?? '', err);
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
      res.end('AI Web Inspector: 접근 정책에 의해 차단된 요청입니다.');
      return;
    }

    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];

    // 상위 프록시가 설정되어 있으면 모든 요청을 상위 프록시로 보낸다 (정책 검사는 이미 통과)
    const viaUpstream = this.upstream !== null;
    if (addresses.length === 0 && !viaUpstream) {
      res.writeHead(502).end();
      return;
    }
    const options: http.RequestOptions = viaUpstream
      ? {
          host: this.upstream!.hostname,
          port: this.upstream!.port || 80,
          method: req.method,
          path: url.toString(),
          headers,
        }
      : {
          host: addresses[0],
          port: url.port || 80,
          method: req.method,
          path: url.pathname + url.search,
          headers: { ...headers, host: url.host },
        };

    const out = http.request(options, (upRes) => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.pipe(res);
    });
    out.on('socket', (s) => this.track(s));
    out.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(out);
  }

  /** HTTPS / WebSocket 터널 (CONNECT host:port) */
  private async onConnect(req: http.IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
    this.track(client);
    const target = req.url ?? '';
    const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(target);
    const fail = (code: number, text: string) => {
      client.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
    };
    if (!m) return fail(400, 'Bad Request');
    const [, host, port] = m;

    let addresses: string[];
    try {
      // CONNECT 는 스킴을 알 수 없으므로 https 기준으로 host:port 정책을 검사한다.
      ({ addresses } = await this.policy.check(new URL(`https://${host}:${port}`)));
    } catch (err) {
      this.noteBlocked(target, err);
      return fail(403, 'Forbidden');
    }

    let upstreamSocket: net.Socket;
    if (!this.upstream && addresses.length > 0) {
      upstreamSocket = net.connect({ host: addresses[0], port: Number(port) });
      upstreamSocket.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstreamSocket.write(head);
        upstreamSocket.pipe(client);
        client.pipe(upstreamSocket);
      });
    } else if (this.upstream) {
      // 상위 프록시로 CONNECT 를 전달한다 (이름 기반 정책은 이미 통과).
      // 상위 프록시의 응답 상태를 확인해, 거절이면 '실행 환경 차단'으로 기록한다.
      upstreamSocket = net.connect({ host: this.upstream.hostname, port: Number(this.upstream.port || 80) });
      upstreamSocket.once('connect', () => {
        upstreamSocket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
        let buf = Buffer.alloc(0);
        const onData = (chunk: Buffer) => {
          buf = Buffer.concat([buf, chunk]);
          const end = buf.indexOf('\r\n\r\n');
          if (end === -1) {
            if (buf.length > 16_384) upstreamSocket.destroy();
            return;
          }
          upstreamSocket.off('data', onData);
          const statusLine = buf.subarray(0, buf.indexOf('\r\n')).toString('latin1');
          const code = Number(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(statusLine)?.[1] ?? 0);
          if (code !== 200) {
            this.noteEnvironmentBlocked(target, `상위 프록시가 연결을 거절했습니다 (${statusLine.slice(0, 80) || '응답 없음'})`);
            upstreamSocket.destroy();
            return fail(502, 'Bad Gateway');
          }
          client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          const rest = buf.subarray(end + 4);
          if (rest.length) client.write(rest);
          if (head.length) upstreamSocket.write(head);
          upstreamSocket.pipe(client);
          client.pipe(upstreamSocket);
        };
        upstreamSocket.on('data', onData);
      });
    } else {
      return fail(502, 'Bad Gateway');
    }
    this.track(upstreamSocket);
    upstreamSocket.setTimeout(60_000, () => upstreamSocket.destroy());
    upstreamSocket.on('error', () => {
      if (client.writable) fail(502, 'Bad Gateway');
    });
    upstreamSocket.on('close', () => client.destroy());
    client.on('close', () => upstreamSocket.destroy());
  }
}
