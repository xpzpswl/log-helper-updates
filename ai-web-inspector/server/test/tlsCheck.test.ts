import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { checkTls, describeTlsProblems } from '../src/modules/security/tlsCheck.ts';
import type { UrlPolicyCache } from '../src/modules/security/urlPolicy.ts';

// 정책 검사는 urlPolicy 테스트에서 따로 다루므로 여기서는 로컬 주소를 허용하는 대역을 쓴다
const localPolicy = { check: async () => ({ addresses: ['127.0.0.1'] }) } as unknown as UrlPolicyCache;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awi-tls-'));
const ossl = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });

function serve(key: string, cert: string): Promise<{ port: number; close: () => void }> {
  const server = https.createServer({ key: fs.readFileSync(path.join(dir, key)), cert: fs.readFileSync(path.join(dir, cert)) }, (_q, r) => r.end('ok'));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as AddressInfo).port, close: () => server.close() })));
}

test.before(() => {
  // 루트 CA → 중간 CA → leaf(site.test). 서버는 leaf 만 보낸다.
  ossl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Test Root');
  ossl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'int.key', '-out', 'int.csr', '-subj', '/CN=Test Intermediate');
  fs.writeFileSync(path.join(dir, 'int.ext'), 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
  ossl('x509', '-req', '-in', 'int.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'int.crt', '-days', '2', '-extfile', 'int.ext');
  ossl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', '/CN=site.test');
  fs.writeFileSync(path.join(dir, 'leaf.ext'), 'subjectAltName=DNS:site.test\n');
  ossl('x509', '-req', '-in', 'leaf.csr', '-CA', 'int.crt', '-CAkey', 'int.key', '-CAcreateserial', '-out', 'leaf.crt', '-days', '2', '-extfile', 'leaf.ext');
  // 자체 서명 인증서(다른 이름)
  ossl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'self.key', '-out', 'self.crt', '-days', '2', '-subj', '/CN=other.test', '-addext', 'subjectAltName=DNS:other.test');
});
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('중간 인증서를 보내지 않는 서버 → 체인 불완전', async () => {
  const s = await serve('leaf.key', 'leaf.crt');
  try {
    const f = await checkTls(new URL(`https://site.test:${s.port}/`), localPolicy);
    assert.equal(f.connected, true);
    assert.equal(f.problem, 'incomplete-chain');
    assert.equal(f.chainLength, 1);
    assert.equal(f.nameMismatch, false);
    assert.match(describeTlsProblems(f).join(' '), /중간 인증서/);
  } finally {
    s.close();
  }
});

test('이름이 다른 인증서 → 체인 문제와 이름 불일치를 함께 보고', async () => {
  const s = await serve('leaf.key', 'leaf.crt');
  try {
    const f = await checkTls(new URL(`https://www.site.test:${s.port}/`), localPolicy);
    assert.equal(f.nameMismatch, true);
    const text = describeTlsProblems(f).join(' ');
    assert.match(text, /중간 인증서/);
    assert.match(text, /이름 불일치.*site\.test/);
  } finally {
    s.close();
  }
});

test('자체 서명 인증서', async () => {
  const s = await serve('self.key', 'self.crt');
  try {
    const f = await checkTls(new URL(`https://site.test:${s.port}/`), localPolicy);
    assert.equal(f.problem, 'self-signed');
    assert.equal(f.nameMismatch, true);
  } finally {
    s.close();
  }
});

test('접속할 수 없으면 진단하지 않음', async () => {
  const f = await checkTls(new URL('https://site.test:1/'), localPolicy, 2000);
  assert.equal(f.connected, false);
  assert.ok(f.error);
  assert.deepEqual(describeTlsProblems(f), []);
});
