import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertUrlAllowed, isPublicIp, normalizeInputUrl, UrlPolicyError } from '../src/modules/security/urlPolicy.ts';

test('입력 URL 정규화: view-source, 스킴 생략', () => {
  assert.equal(normalizeInputUrl('view-source:https://example.com/a?b=1#c').toString(), 'https://example.com/a?b=1');
  assert.equal(normalizeInputUrl('  example.com/path ').toString(), 'https://example.com/path');
  assert.equal(normalizeInputUrl('http://example.com').toString(), 'http://example.com/');
  assert.equal(normalizeInputUrl('example.com:8080/x').toString(), 'https://example.com:8080/x');
});

test('허용되지 않는 스킴·인증정보·빈 값 거절', () => {
  for (const bad of ['', 'file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.com', 'https://user:pw@example.com', 'data:text/html,hi', 'http://']) {
    assert.throws(() => normalizeInputUrl(bad), UrlPolicyError, bad);
  }
});

test('공인 IP 판별', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublicIp(ip), true, ip);
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.5.4', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '224.0.0.1', '255.255.255.255']) {
    assert.equal(isPublicIp(ip), false, ip);
  }
});

test('내부 주소로 향하는 URL 차단', async () => {
  const blocked = [
    'http://localhost/',
    'http://127.0.0.1:8080/',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.0.10/',
    'http://10.1.2.3/',
    'http://0.0.0.0/',
    'http://2130706433/', // 127.0.0.1 의 10진수 표기
    'http://0x7f.1/', // 16진수 표기
    'http://metadata.google.internal/',
    'http://intranet/',
    'http://service.internal/',
    'http://printer.local/',
    'http://[::ffff:127.0.0.1]/',
  ];
  for (const url of blocked) {
    await assert.rejects(assertUrlAllowed(new URL(url)), (e: unknown) => e instanceof UrlPolicyError && e.code === 'BLOCKED_ADDRESS', url);
  }
});

test('공인 IP 는 허용', async () => {
  const r = await assertUrlAllowed(new URL('https://8.8.8.8/'));
  assert.deepEqual(r.addresses, ['8.8.8.8']);
});
