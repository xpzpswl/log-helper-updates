/**
 * HTTPS 인증서 진단.
 *
 * 대상 서버와 TLS 핸드셰이크만 하고 바로 끊는다(요청은 보내지 않는다). 검증 결과를 읽기 위해
 * rejectUnauthorized 를 끄지만 이 연결로 데이터를 주고받지 않으므로 신뢰하지 않은 연결을 사용하는 것은 아니다.
 * 접속 대상은 urlPolicy 를 통과해야 하며, 직접 연결할 때는 검증에 사용한 IP 로 연결한다.
 */
import net from 'node:net';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { config } from '../../config.ts';
import type { UrlPolicyCache } from './urlPolicy.ts';

export type TlsProblem = 'incomplete-chain' | 'untrusted' | 'self-signed' | 'expired' | 'not-yet-valid' | 'name-mismatch' | 'other';

export interface TlsFacts {
  host: string;
  port: number;
  /** 핸드셰이크 자체가 실패했으면 false */
  connected: boolean;
  /** 신뢰할 수 있는 인증서인지 (체인, 이름, 기간 모두 포함) */
  authorized: boolean;
  /** Node/OpenSSL 의 오류 코드 (예: UNABLE_TO_VERIFY_LEAF_SIGNATURE) */
  errorCode?: string;
  problem?: TlsProblem;
  /** 인증서의 이름(SAN)에 접속한 호스트가 없음 */
  nameMismatch?: boolean;
  /** 서버가 보낸 인증서 개수 (leaf 포함) */
  chainLength?: number;
  subject?: string;
  issuer?: string;
  altNames?: string[];
  validTo?: string;
  daysLeft?: number;
  protocol?: string;
  /** 연결 실패 등으로 진단하지 못한 이유 */
  error?: string;
}

function classify(code: string | undefined, chainLength: number): TlsProblem | undefined {
  if (!code) return undefined;
  if (code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' || code === 'UNABLE_TO_GET_ISSUER_CERT') {
    return chainLength <= 1 ? 'incomplete-chain' : 'untrusted';
  }
  if (code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || code === 'SELF_SIGNED_CERT_IN_CHAIN') return 'self-signed';
  if (code === 'CERT_HAS_EXPIRED') return 'expired';
  if (code === 'CERT_NOT_YET_VALID') return 'not-yet-valid';
  if (code === 'ERR_TLS_CERT_ALTNAME_INVALID' || /Hostname\/IP does not match/i.test(code)) return 'name-mismatch';
  return 'other';
}

/** 상위 프록시를 통해 host:port 로 가는 터널을 연다 */
function tunnel(proxy: URL, host: string, port: number, timeoutMs: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host: proxy.hostname, port: Number(proxy.port || 80) });
    const timer = setTimeout(() => {
      s.destroy();
      reject(new Error('프록시 연결 시간 초과'));
    }, timeoutMs);
    s.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    s.once('connect', () => s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`));
    let buf = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      const end = buf.indexOf('\r\n\r\n');
      if (end === -1) return;
      s.off('data', onData);
      clearTimeout(timer);
      const line = buf.subarray(0, buf.indexOf('\r\n')).toString('latin1');
      if (!/^HTTP\/\d(?:\.\d)?\s+200/.test(line)) {
        s.destroy();
        reject(new Error(`상위 프록시가 연결을 거절했습니다 (${line.slice(0, 80)})`));
        return;
      }
      resolve(s);
    };
    s.on('data', onData);
  });
}

export async function checkTls(url: URL, policy: UrlPolicyCache, timeoutMs = 8_000): Promise<TlsFacts> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = Number(url.port || 443);
  const base: TlsFacts = { host, port, connected: false, authorized: false };
  let socket: net.Socket | undefined;
  try {
    const { addresses } = await policy.check(url);
    const upstream = config.outboundProxy ? new URL(config.outboundProxy) : null;
    if (upstream) socket = await tunnel(upstream, host, port, timeoutMs);
    else if (addresses.length === 0) return { ...base, error: '주소를 확인하지 못했습니다.' };

    const servername = net.isIP(host) ? undefined : host;
    const t = tls.connect({
      ...(socket ? { socket } : { host: addresses[0], port }),
      servername,
      rejectUnauthorized: false,
      ALPNProtocols: ['http/1.1'],
    });
    return await new Promise<TlsFacts>((resolve) => {
      const timer = setTimeout(() => {
        t.destroy();
        resolve({ ...base, error: 'TLS 핸드셰이크 시간 초과' });
      }, timeoutMs);
      t.once('error', (e) => {
        clearTimeout(timer);
        resolve({ ...base, error: `TLS 연결 실패: ${(e as NodeJS.ErrnoException).code ?? e.message}` });
      });
      t.once('secureConnect', () => {
        clearTimeout(timer);
        // getPeerX509Certificate() 를 먼저 호출하면 getPeerCertificate() 가 빈 객체를 돌려주는 경우가 있어 한 번만 읽는다
        const detailed = t.getPeerCertificate(true);
        const cert = detailed.raw ? new X509Certificate(detailed.raw) : undefined;
        // 서버가 보낸 체인 길이. 검증에 실패한 연결에서는 Node 가 서버가 보낸 인증서만 이어 준다.
        let chainLength = 0;
        const seen = new Set<string>();
        for (let c: tls.DetailedPeerCertificate | undefined = detailed; c && c.fingerprint256 && !seen.has(c.fingerprint256); c = c.issuerCertificate) {
          seen.add(c.fingerprint256);
          chainLength++;
        }
        const errorCode = t.authorizationError ? String((t.authorizationError as unknown as { code?: string }).code ?? t.authorizationError) : undefined;
        // 이름 검사는 체인 검증과 별도로 한다 (체인 오류가 있으면 이름 불일치가 가려지기 때문)
        const nameMismatch = Boolean(servername && cert && !cert.checkHost(servername));
        const validTo = cert?.validTo;
        const daysLeft = validTo ? Math.floor((Date.parse(validTo) - Date.now()) / 86_400_000) : undefined;
        const facts: TlsFacts = {
          ...base,
          connected: true,
          authorized: !errorCode && !nameMismatch,
          errorCode,
          problem: classify(errorCode, chainLength),
          nameMismatch,
          chainLength,
          subject: cert?.subject.replace(/\n/g, ', '),
          issuer: cert?.issuer.replace(/\n/g, ', '),
          altNames: cert?.subjectAltName?.split(/,\s*/).map((s) => s.replace(/^DNS:/, '')).slice(0, 20),
          validTo,
          daysLeft,
          protocol: t.getProtocol() ?? undefined,
        };
        t.destroy();
        resolve(facts);
      });
    });
  } catch (err) {
    socket?.destroy();
    return { ...base, error: (err as Error).message };
  }
}

const PROBLEM_TEXT: Record<TlsProblem, string> = {
  'incomplete-chain': '서버가 중간 인증서를 보내지 않습니다(인증서 체인 불완전). 일부 브라우저는 열리지만 앱·봇·프록시·일부 기기에서 연결이 실패할 수 있습니다.',
  untrusted: '신뢰할 수 있는 루트까지 인증서 체인을 확인할 수 없습니다.',
  'self-signed': '자체 서명 인증서입니다.',
  expired: '인증서가 만료되었습니다.',
  'not-yet-valid': '인증서가 아직 유효 기간이 아닙니다.',
  'name-mismatch': '인증서에 이 도메인 이름이 없습니다(이름 불일치).',
  other: '인증서를 검증하지 못했습니다.',
};

/** 진단된 문제를 문장 목록으로 (문제가 없으면 빈 배열) */
export function describeTlsProblems(f: TlsFacts): string[] {
  if (!f.connected) return [];
  const out: string[] = [];
  if (f.problem && !(f.problem === 'name-mismatch' && f.nameMismatch)) out.push(`${PROBLEM_TEXT[f.problem]} (${f.errorCode})`);
  if (f.nameMismatch) out.push(`${PROBLEM_TEXT['name-mismatch']} 인증서 이름: ${(f.altNames ?? []).join(', ') || f.subject || '없음'}`);
  return out;
}
