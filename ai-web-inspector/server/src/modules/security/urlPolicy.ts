/**
 * SSRF 방어 정책.
 *
 * - http/https 만 허용
 * - URL 내 인증정보(user:pass@) 금지
 * - localhost, 사설 IP, 링크 로컬, 클라우드 메타데이터 등 비공인 주소 차단
 * - 호스트명은 DNS 해석 결과(모든 A/AAAA 레코드)를 검증
 *
 * 이 모듈은 "주소를 허용할지"만 판단한다. 실제 요청 경로(브라우저 route, safeFetch)는
 * 모든 요청/리다이렉트마다 이 정책을 다시 호출해야 한다.
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { config } from '../../config.ts';

export class UrlPolicyError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'INVALID_URL'
      | 'SCHEME_NOT_ALLOWED'
      | 'CREDENTIALS_NOT_ALLOWED'
      | 'BLOCKED_ADDRESS'
      | 'DNS_FAILED',
  ) {
    super(message);
    this.name = 'UrlPolicyError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'kubernetes.default.svc',
]);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.svc.cluster.local'];

/** 사용자가 입력한 문자열을 검수 대상 URL로 정규화한다. */
export function normalizeInputUrl(input: string): URL {
  let text = (input ?? '').trim();
  if (!text) throw new UrlPolicyError('URL을 입력해 주세요.', 'INVALID_URL');
  if (text.length > 2048) throw new UrlPolicyError('URL이 너무 깁니다 (최대 2048자).', 'INVALID_URL');
  // view-source:https://example.com 형태 지원
  text = text.replace(/^view-source:/i, '').trim();
  // 스킴이 없으면 https 로 간주 (example.com/path)
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[^/:]+:\d+(\/|$)/.test(text)) {
    text = `https://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new UrlPolicyError('올바른 URL 형식이 아닙니다.', 'INVALID_URL');
  }
  assertSyntax(url);
  url.hash = '';
  return url;
}

function assertSyntax(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlPolicyError(`허용되지 않는 프로토콜입니다: ${url.protocol} (http, https만 허용)`, 'SCHEME_NOT_ALLOWED');
  }
  if (url.username || url.password) {
    throw new UrlPolicyError('인증정보(user:password@)가 포함된 URL은 허용되지 않습니다.', 'CREDENTIALS_NOT_ALLOWED');
  }
  if (!url.hostname) throw new UrlPolicyError('호스트가 없는 URL입니다.', 'INVALID_URL');
}

function effectivePort(url: URL): string {
  return url.port || (url.protocol === 'https:' ? '443' : '80');
}

/** 개발/테스트용 명시적 허용 목록 (host:port 정확히 일치). 기본값은 비어 있다. */
function isExplicitlyAllowed(url: URL): boolean {
  const key = `${url.hostname.toLowerCase()}:${effectivePort(url)}`;
  return config.allowPrivateHosts.includes(key);
}

/** IP 주소가 공인(unicast) 대역인지 검사 */
export function isPublicIp(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  let ip = ipaddr.parse(address);
  if (ip.kind() === 'ipv6') {
    const v6 = ip as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) ip = v6.toIPv4Address();
  }
  // unicast 가 아닌 모든 범위(private, loopback, linkLocal, uniqueLocal, carrierGradeNat,
  // reserved, multicast, unspecified, broadcast, 6to4, teredo ...)를 차단한다.
  return ip.range() === 'unicast';
}

export interface ResolvedTarget {
  /** 검증을 통과한 IP 목록. 프록시 위임 모드에서 로컬 해석이 불가하면 빈 배열 */
  addresses: string[];
  explicitlyAllowed: boolean;
}

/**
 * URL 이 요청 가능한 대상인지 검증한다. 실패 시 UrlPolicyError.
 * 반환된 addresses 는 safeFetch 가 연결 IP 를 고정(pinning)하는 데 사용한다.
 */
export async function assertUrlAllowed(url: URL): Promise<ResolvedTarget> {
  assertSyntax(url);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');

  if (isExplicitlyAllowed(url)) {
    const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
    return { addresses, explicitlyAllowed: true };
  }

  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw new UrlPolicyError(`차단된 주소입니다: ${host} (사설/로컬/예약 대역)`, 'BLOCKED_ADDRESS');
    return { addresses: [host], explicitlyAllowed: false };
  }

  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s)) || !host.includes('.')) {
    throw new UrlPolicyError(`차단된 호스트입니다: ${host} (내부망/로컬 이름)`, 'BLOCKED_ADDRESS');
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    if (config.outboundProxy) {
      // 프록시 전용 환경: 로컬 DNS 가 외부 이름을 해석하지 못한다. 이름 기반 검사는 위에서 통과했고
      // 실제 연결은 프록시가 수행하므로 대상 주소 정책은 프록시에 위임한다.
      return { addresses: [], explicitlyAllowed: false };
    }
    throw new UrlPolicyError(`DNS 해석에 실패했습니다: ${host}`, 'DNS_FAILED');
  }
  if (records.length === 0) throw new UrlPolicyError(`DNS 해석 결과가 없습니다: ${host}`, 'DNS_FAILED');
  const blocked = records.find((r) => !isPublicIp(r.address));
  if (blocked) {
    throw new UrlPolicyError(
      `차단된 주소로 해석되는 호스트입니다: ${host} → ${blocked.address}`,
      'BLOCKED_ADDRESS',
    );
  }
  return { addresses: records.map((r) => r.address), explicitlyAllowed: false };
}

/** 같은 검수 작업 안에서 호스트별 판정 결과를 재사용하기 위한 캐시 */
export class UrlPolicyCache {
  private cache = new Map<string, Promise<ResolvedTarget>>();

  check(url: URL): Promise<ResolvedTarget> {
    const key = `${url.protocol}//${url.hostname.toLowerCase()}:${effectivePort(url)}`;
    let hit = this.cache.get(key);
    if (!hit) {
      hit = assertUrlAllowed(url);
      this.cache.set(key, hit);
      hit.catch(() => undefined);
    }
    return hit;
  }
}
