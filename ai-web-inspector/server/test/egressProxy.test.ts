import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { config } from '../src/config.ts';
import { EgressProxy } from '../src/modules/security/egressProxy.ts';
import type { UrlPolicyCache } from '../src/modules/security/urlPolicy.ts';

const allowAll = { check: async () => ({ addresses: [] }) } as unknown as UrlPolicyCache;

/** host 이름이 denied 로 시작하면 403, 아니면 200 으로 답하는 가짜 상위 프록시 */
function fakeUpstream(): Promise<net.Server> {
  const server = net.createServer((sock) => {
    sock.once('data', (d) => {
      const target = /^CONNECT (\S+)/.exec(d.toString())?.[1] ?? '';
      if (target.startsWith('denied')) sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      else sock.write('HTTP/1.1 200 Connection established\r\n\r\n');
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

function connectVia(proxyUrl: string, target: string): Promise<string> {
  const u = new URL(proxyUrl);
  return new Promise((resolve, reject) => {
    const s = net.connect({ host: u.hostname, port: Number(u.port) }, () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    s.once('data', (d) => {
      resolve(d.toString().split('\r\n')[0]);
      s.destroy();
    });
    s.once('error', reject);
  });
}

test('상위 프록시가 거절한 CONNECT 는 실행 환경 차단으로 기록한다', async () => {
  const upstream = await fakeUpstream();
  const saved = config.outboundProxy;
  (config as { outboundProxy: string }).outboundProxy = `http://127.0.0.1:${(upstream.address() as net.AddressInfo).port}`;
  const proxy = new EgressProxy(allowAll);
  try {
    const url = await proxy.listen();
    assert.match(await connectVia(url, 'denied.example:443'), /^HTTP\/1\.1 502/);
    assert.match(await connectVia(url, 'ok.example:443'), /^HTTP\/1\.1 200/);
    assert.deepEqual(proxy.environmentBlocked.map((b) => b.target), ['denied.example:443']);
    assert.match(proxy.environmentBlocked[0].reason, /403/);
    assert.equal(proxy.blocked.length, 0, '검수 보안 정책 차단과는 구분한다');
  } finally {
    (config as { outboundProxy: string }).outboundProxy = saved;
    await proxy.close();
    upstream.close();
  }
});

test('링크 검사: 상위 프록시가 거절하면 시간 초과가 아니라 실행 환경 차단으로 분류한다', async () => {
  const { safeFetch } = await import('../src/modules/security/safeFetch.ts');
  const upstream = await fakeUpstream();
  const saved = config.outboundProxy;
  // safeFetch 는 첫 요청 때 디스패처를 만들므로 이 파일(별도 프로세스)에서 처음 호출하기 전에 설정한다
  (config as { outboundProxy: string }).outboundProxy = `http://127.0.0.1:${(upstream.address() as net.AddressInfo).port}`;
  try {
    const r = await safeFetch('https://denied.example/', { policy: allowAll, timeoutMs: 5000, maxRedirects: 2 });
    assert.equal(r.status, null);
    assert.equal(r.failure, 'environment');
    assert.match(r.error!, /403/);
  } finally {
    (config as { outboundProxy: string }).outboundProxy = saved;
    upstream.close();
  }
});
