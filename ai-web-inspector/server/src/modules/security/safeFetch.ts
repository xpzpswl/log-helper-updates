/**
 * SSRF 정책을 적용한 서버측 HTTP 요청기 (링크/리소스 상태 확인용).
 *
 * - 리다이렉트를 자동으로 따라가지 않고 hop 마다 정책을 재검증한다.
 * - 직접 연결 시 DNS lookup 단계에서 해석된 IP 를 다시 검증한다 (DNS rebinding 방어).
 * - 응답 본문은 읽지 않고 버린다.
 */
import dns from 'node:dns';
import { Agent, ProxyAgent, request, type Dispatcher } from 'undici';
import { config } from '../../config.ts';
import { isPublicIp, UrlPolicyCache, UrlPolicyError } from './urlPolicy.ts';

const allowedPrivateHostnames = new Set(config.allowPrivateHosts.map((h) => h.replace(/:\d+$/, '')));

function guardedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: any, family?: number) => void,
): void {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, undefined);
    const list = addresses as dns.LookupAddress[];
    if (!allowedPrivateHostnames.has(hostname.toLowerCase())) {
      const bad = list.find((a) => !isPublicIp(a.address));
      if (bad) {
        const e: NodeJS.ErrnoException = new Error(`blocked address ${bad.address} for ${hostname}`);
        e.code = 'EBLOCKED';
        return callback(e, undefined);
      }
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

let dispatcher: Dispatcher | undefined;
function getDispatcher(): Dispatcher {
  if (!dispatcher) {
    dispatcher = config.outboundProxy
      ? new ProxyAgent({ uri: config.outboundProxy })
      : new Agent({ connect: { lookup: guardedLookup as any }, connections: 4 });
  }
  return dispatcher;
}

export interface SafeFetchResult {
  ok: boolean;
  /** 최종 HTTP 상태. 네트워크 오류/차단이면 null */
  status: number | null;
  finalUrl: string;
  redirects: { url: string; status: number }[];
  /** 실패 사유 분류 */
  /** environment: 상위 프록시(실행 환경)가 거절 — 사이트 문제가 아님 */
  failure?: 'blocked' | 'dns' | 'timeout' | 'network' | 'too-many-redirects' | 'environment';
  error?: string;
}

export interface SafeFetchOptions {
  method?: 'HEAD' | 'GET';
  timeoutMs: number;
  maxRedirects: number;
  policy: UrlPolicyCache;
  signal?: AbortSignal;
}

const USER_AGENT = 'Mozilla/5.0 (compatible; AIWebInspector/0.1; link-check)';

export async function safeFetch(target: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const redirects: { url: string; status: number }[] = [];
  let current = target;
  const method = opts.method ?? 'HEAD';

  for (let hop = 0; hop <= opts.maxRedirects; hop++) {
    let url: URL;
    try {
      url = new URL(current);
      await opts.policy.check(url);
    } catch (err) {
      const dnsFailed = err instanceof UrlPolicyError && err.code === 'DNS_FAILED';
      return {
        ok: false,
        status: null,
        finalUrl: current,
        redirects,
        failure: dnsFailed ? 'dns' : 'blocked',
        error: err instanceof UrlPolicyError ? err.message : '올바르지 않은 URL',
      };
    }

    const timeout = AbortSignal.timeout(opts.timeoutMs);
    const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
    try {
      const res = await request(url, {
        method,
        dispatcher: getDispatcher(),
        signal,
        headers: { 'user-agent': USER_AGENT, accept: '*/*' },
        headersTimeout: opts.timeoutMs,
        bodyTimeout: opts.timeoutMs,
      });
      // 본문은 필요 없다. 연결을 바로 정리한다.
      res.body.destroy();
      res.body.on('error', () => undefined);

      const location = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && typeof location === 'string') {
        redirects.push({ url: current, status: res.statusCode });
        current = new URL(location, url).toString();
        continue;
      }
      return { ok: res.statusCode < 400, status: res.statusCode, finalUrl: current, redirects };
    } catch (err: any) {
      if (opts.signal?.aborted) throw err;
      const code = err?.code ?? err?.cause?.code;
      if (code === 'EBLOCKED') {
        return { ok: false, status: null, finalUrl: current, redirects, failure: 'blocked', error: String(err.message) };
      }
      // 상위 프록시(AWI_OUTBOUND_PROXY)가 터널을 거절: undici 는 AbortError 로 던지므로 시간 초과보다 먼저 판별한다
      const proxyRefused = /Proxy response \((\d+)\)/.exec(String(err?.message ?? ''));
      if (proxyRefused) {
        return {
          ok: false,
          status: null,
          finalUrl: current,
          redirects,
          failure: 'environment',
          error: `상위 프록시가 연결을 거절했습니다 (HTTP ${proxyRefused[1]})`,
        };
      }
      const isTimeout = err?.name === 'TimeoutError' || (err?.name === 'AbortError' && timeout.aborted) || /timeout/i.test(String(code));
      return {
        ok: false,
        status: null,
        finalUrl: current,
        redirects,
        failure: isTimeout ? 'timeout' : 'network',
        error: String(code ?? err?.message ?? err),
      };
    }
  }
  return { ok: false, status: null, finalUrl: current, redirects, failure: 'too-many-redirects', error: '리다이렉트 횟수 초과' };
}
