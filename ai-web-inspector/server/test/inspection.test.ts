/**
 * 실제 브라우저로 테스트 페이지를 검수하는 통합 테스트.
 * 정상 페이지는 오탐이 없어야 하고, 오류 페이지는 심어 둔 문제가 검출되어야 한다.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { Inspection, RuleResult } from '../../shared/types.ts';

const PORT = 4117;
process.env.AWI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'awi-test-'));
process.env.AWI_ALLOW_PRIVATE_HOSTS = `127.0.0.1:${PORT}`;

const { startFixturesServer } = await import('../src/fixtures-server.ts');
const service = await import('../src/modules/inspection/service.ts');
const { toCsv, toHtml, toJson } = await import('../src/modules/report/report.ts');
const { screenshotDir } = await import('../src/modules/storage/db.ts');

const base = `http://127.0.0.1:${PORT}`;
let fixtures: Awaited<ReturnType<typeof startFixturesServer>>;
before(async () => {
  fixtures = await startFixturesServer(PORT);
});
after(() => {
  fixtures.close();
  fs.rmSync(process.env.AWI_DATA_DIR!, { recursive: true, force: true });
});

async function inspect(url: string, extra: Record<string, unknown> = {}): Promise<Inspection> {
  const { id } = await service.startInspection({ url, ...extra });
  for (;;) {
    const i = service.getInspection(id)!;
    if (i.status !== 'queued' && i.status !== 'running') return i;
    await new Promise((r) => setTimeout(r, 200));
  }
}

const byId = (i: Inspection, ruleId: string): RuleResult => {
  const r = i.results!.find((x) => x.ruleId === ruleId);
  assert.ok(r, `결과에 ${ruleId} 가 없습니다`);
  return r;
};

test('정상 페이지: 오류·주의·권장 없이 통과한다 (오탐 없음)', async () => {
  const i = await inspect(`${base}/good/`);
  assert.equal(i.status, 'completed', i.error);
  const issues = i.results!.filter((r) => ['error', 'warning', 'info'].includes(r.status));
  assert.deepEqual(issues.map((r) => `${r.ruleId}: ${r.occurrences[0]?.message ?? r.cause}`), []);
  assert.equal(i.summary!.score, 100);
  assert.equal(byId(i, 'script/performance').status, 'pass');
  assert.ok(i.page!.performance!.lcp !== null, 'LCP 를 측정해야 한다');
  // 수동 확인은 "항상 수동"인 키보드 항목뿐이어야 한다 (캐러셀·말줄임·숨김 모달이 의심 항목으로 잡히면 안 됨)
  assert.deepEqual(i.results!.filter((r) => r.status === 'manual').map((r) => r.ruleId), ['a11y/manual-keyboard-focus']);
  assert.equal(i.screenshots!.length, 6);
  for (const s of i.screenshots!) assert.ok(fs.statSync(path.join(screenshotDir(i.id), `${s.viewport}.jpg`)).size > 1000);
});

test('오류 페이지: 심어 둔 문제를 카테고리별로 검출한다', async () => {
  const i = await inspect(`${base}/bad/`);
  assert.equal(i.status, 'completed', i.error);

  const expectStatus: Record<string, RuleResult['status']> = {
    'html/doctype': 'error',
    'html/lang': 'error',
    'html/charset': 'warning',
    'html/duplicate-id': 'error',
    'html/unclosed-tag': 'error',
    'html/nesting': 'error',
    'html/invalid-attribute': 'warning',
    'html/heading-order': 'warning',
    'html/deprecated-tag': 'warning',
    'html/empty-link-button': 'error',
    'html/semantic': 'warning',
    'a11y/axe/image-alt': 'error',
    'a11y/axe/label': 'error',
    'a11y/axe/link-name': 'error',
    'a11y/axe/button-name': 'error',
    'a11y/axe/aria-roles': 'error',
    'a11y/axe/aria-valid-attr': 'error',
    'a11y/axe/frame-title': 'error',
    'a11y/axe/document-title': 'error',
    'a11y/axe/html-has-lang': 'error',
    'resource/broken-image': 'error',
    'resource/image-weight': 'warning',
    'resource/image-oversized': 'info',
    'resource/broken-link': 'error',
    'resource/link-unverified': 'manual',
    'resource/empty-href': 'warning',
    'resource/invalid-anchor': 'error',
    'resource/target-blank-rel': 'info',
    'resource/failed-resource': 'error',
    'responsive/viewport-meta': 'error',
    'responsive/horizontal-scroll': 'error',
    'responsive/clipped-content': 'manual',
    'responsive/overlap': 'manual',
    'responsive/small-tap-target': 'warning',
    'script/console-error': 'error',
    'script/runtime-error': 'error',
    'script/asset-load-failed': 'error',
    'script/api-error': 'error',
    'script/blocked-by-policy': 'info',
    'script/performance': 'warning',
    'seo/title': 'error',
    'seo/meta-description': 'warning',
    'seo/open-graph': 'info',
    'seo/canonical': 'warning',
    'seo/robots': 'manual',
    'seo/favicon': 'info',
  };
  for (const [ruleId, status] of Object.entries(expectStatus)) {
    assert.equal(byId(i, ruleId).status, status, ruleId);
  }
  // 명도 대비: 위반(error) 과 판정 보류(manual) 가 각각 있을 수 있다
  assert.ok(i.results!.some((r) => r.ruleId === 'a11y/axe/color-contrast' && r.status === 'error'));

  // 원본 줄 번호
  const dup = byId(i, 'html/duplicate-id');
  assert.deepEqual(dup.occurrences.map((o) => o.line), [22, 23]);
  assert.ok(byId(i, 'html/unclosed-tag').occurrences.some((o) => o.line === 36 && /span/.test(o.message!)));
  assert.equal(byId(i, 'html/nesting').occurrenceCount, 4);

  // 링크 상태
  const broken = byId(i, 'resource/broken-link').occurrences.map((o) => o.message);
  assert.ok(broken.some((m) => /404/.test(m!)) && broken.some((m) => /500/.test(m!)));

  // 해상도별 결과와 하이라이트 좌표
  const scroll = byId(i, 'responsive/horizontal-scroll').occurrences[0];
  assert.deepEqual(scroll.viewports, [320, 375, 390, 768, 1280]);
  assert.ok(scroll.rects!['320'].width >= 1400);
  const imgRects = byId(i, 'resource/broken-image').occurrences[0].rects!;
  assert.ok(imgRects['1280'], '기준 해상도 좌표가 있어야 한다');
  assert.ok(imgRects['320'] && imgRects['768'], '해상도별 검사가 아닌 규칙도 다른 해상도의 하이라이트 좌표가 있어야 한다');

  // 작은 터치 영역: 붙어 있는 아이콘 링크·닫기 버튼은 검출, 주변에 다른 대상이 없는 작은 링크는 간격 예외로 통과
  const tap = byId(i, 'responsive/small-tap-target').occurrences.map((o) => o.html ?? '');
  assert.ok(tap.some((h) => h.includes('btn-close')), '붙어 있는 작은 버튼은 검출해야 한다');
  assert.ok(!tap.some((h) => h.includes('tiny-link')), '간격이 충분한 작은 링크는 WCAG 2.5.8 간격 예외');

  // 상위 프록시를 쓰지 않으므로 실행 환경 차단은 없고, HTTP 페이지라 인증서 검사는 해당 없음
  assert.equal(byId(i, 'script/blocked-by-environment').status, 'pass');
  assert.equal(byId(i, 'script/tls-certificate').status, 'skipped');

  // 성능: 늦게 끼워 넣은 배너로 생긴 레이아웃 이동(CLS)을 측정한다
  const perf = i.page!.performance!;
  assert.ok(perf.cls! > 0.1, `CLS=${perf.cls}`);
  assert.ok(perf.fcp !== null && perf.ttfb !== null && perf.transferBytes > 0);
  assert.ok(byId(i, 'script/performance').occurrences.some((o) => /CLS/.test(o.message!)));

  // 내부망 주소 요청은 차단되어야 한다
  assert.ok(byId(i, 'script/blocked-by-policy').occurrences.some((o) => o.url!.includes('169.254.169.254')));

  // 저장 후 다시 읽어도 동일
  const stored = service.getInspection(i.id)!;
  assert.equal(stored.results!.length, i.results!.length);

  // 보고서
  const csv = toCsv(i);
  assert.ok(csv.startsWith('\uFEFF"카테고리"') && csv.includes('html/duplicate-id'));
  const html = toHtml(i);
  assert.ok(html.includes('웹 검수 보고서') && !/<script/i.test(html), '보고서에 실행 가능한 스크립트가 들어가면 안 된다');
});

test('검수 항목 선택: 선택한 카테고리의 규칙만 실행한다', async () => {
  const i = await inspect(`${base}/bad/`, { categories: ['seo'] });
  assert.equal(i.status, 'completed', i.error);
  assert.deepEqual([...new Set(i.results!.map((r) => r.category))], ['seo']);
  assert.equal(i.screenshots!.length, 1);
});

test('사용자 정의 규칙: 프로필에서 켠 JSON 규칙만 실행한다', async () => {
  const general = await inspect(`${base}/bad/`, { categories: ['html'] });
  assert.equal(general.results!.some((r) => r.ruleId.startsWith('custom/')), false, '예시 규칙은 기본으로 꺼져 있다');
  const finance = await inspect(`${base}/bad/`, { categories: ['html'], profileId: 'finance' });
  assert.equal(byId(finance, 'custom/privacy-policy-link').status, 'error');
  const ad = byId(finance, 'custom/ad-superlatives');
  assert.equal(ad.status, 'warning');
  assert.match(ad.occurrences[0].message!, /업계 최초/);
  assert.ok(ad.occurrences[0].line, '원본 줄 번호를 붙인다');
});

test('프로필: 설정 파일로 규칙을 끄고 심각도를 바꾼다', async () => {
  const i = await inspect(`${base}/bad/`, { categories: ['html', 'seo'], profileId: 'a11y-focus' });
  assert.equal(byId(i, 'html/heading-order').status, 'error');
  assert.equal(i.results!.some((r) => r.ruleId === 'seo/open-graph'), false);
});

test('리다이렉트 경로를 기록한다', async () => {
  const i = await inspect(`${base}/redirect`, { categories: ['script'] });
  assert.equal(i.status, 'completed', i.error);
  assert.equal(i.page!.finalUrl, `${base}/good/`);
  assert.deepEqual(i.page!.redirects.map((r) => r.status), [302, 302]);
  assert.equal(byId(i, 'script/redirects').status, 'info');
});

test('SSRF: 로컬·사설 주소는 접수 단계에서 거절한다', async () => {
  for (const url of ['http://localhost:4000/', 'http://127.0.0.1/', 'http://169.254.169.254/', 'http://192.168.1.1/', 'file:///etc/passwd']) {
    await assert.rejects(service.startInspection({ url }), service.RequestError, url);
  }
});

test('SSRF: 허용된 페이지가 내부 주소로 리다이렉트하면 차단한다', async () => {
  const i = await inspect(`${base}/redirect-internal`);
  assert.equal(i.status, 'failed');
  assert.match(i.error!, /차단된 주소로 이동/);
});

test('이전 검수와 비교: 같은 주소의 이전 결과를 찾아 비교한다', async () => {
  const first = await inspect(`${base}/good/`, { categories: ['html', 'seo'] });
  const second = await inspect(`${base}/good/`, { categories: ['html', 'seo'] });
  const cmp = service.getComparison(second.id)!;
  assert.equal(cmp.base?.id, first.id);
  assert.equal(cmp.scoreDelta, 0);
  assert.deepEqual(cmp.rules, [], '같은 페이지를 다시 검수하면 변화가 없어야 한다');
  assert.ok(cmp.unchangedCount > 0);
  // 보고서에 비교 결과를 담는다
  assert.ok(toHtml(second, cmp).includes('이전 검수와 비교'));
  assert.equal(JSON.parse(toJson(second, cmp)).comparison.base.id, first.id);
  assert.ok(!toHtml(second, null).includes('이전 검수와 비교'));
  // 첫 검수는 그보다 이전 기록이 없다 (다른 테스트의 /good/ 검수는 더 먼저일 수 있으므로 다른 주소로 확인)
  const other = await inspect(`${base}/good/sub.html`, { categories: ['seo'] });
  assert.equal(service.getComparison(other.id)!.base, null);
  assert.throws(() => service.getComparison(second.id, other.id), service.RequestError);
});

test('여러 URL 한 번에: 중복을 합치고, 거절된 URL 이 있어도 나머지는 검수한다', async () => {
  const r = await service.startBatch({ urls: [`${base}/good/?b=1`, ` ${base}/good/?b=1 `, 'http://localhost:9/', `${base}/bad/sub.html`], categories: ['seo'] });
  assert.equal(r.items.length, 3);
  assert.ok(r.items[0].id && r.items[2].id);
  assert.ok(r.items[1].error && !r.items[1].id, '로컬 주소는 거절');
  for (const it of [r.items[0], r.items[2]]) {
    for (;;) {
      const i = service.getInspection(it.id!)!;
      if (i.status !== 'queued' && i.status !== 'running') {
        assert.equal(i.status, 'completed', i.error);
        break;
      }
      await new Promise((res) => setTimeout(res, 200));
    }
  }
  await assert.rejects(service.startBatch({ urls: [] }), service.RequestError);
  await assert.rejects(service.startBatch({ urls: Array.from({ length: 11 }, (_, k) => `${base}/good/?n=${k}`) }), /최대/);
});

test('HTML 이 아닌 응답은 검수하지 않는다', async () => {
  const i = await inspect(`${base}/not-html`);
  assert.equal(i.status, 'failed');
  assert.match(i.error!, /HTML 문서가 아닙니다/);
});

test('HTML 이 아닌 오류 응답은 상태 코드로 설명', async () => {
  const i = await inspect(`${base}/gateway-error`);
  assert.equal(i.status, 'failed');
  assert.match(i.error!, /HTTP 502 오류/);
  assert.match(i.error!, /upstream request failed/);
});

test('잘못된 입력 거절', async () => {
  await assert.rejects(service.startInspection({ url: `${base}/good/`, categories: ['nope'] }), service.RequestError);
  await assert.rejects(service.startInspection({ url: `${base}/good/`, profileId: 'nope' }), service.RequestError);
  await assert.rejects(service.startInspection({ url: 123 }), service.RequestError);
});

test('검수 중지: 실행 중인 검수를 취소하고 자원을 정리한다', async () => {
  const { id } = await service.startInspection({ url: `${base}/bad/` });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(service.cancelInspection(id), true);
  for (;;) {
    const i = service.getInspection(id)!;
    if (i.status !== 'queued' && i.status !== 'running') {
      assert.equal(i.status, 'cancelled');
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(fs.existsSync(screenshotDir(id)), false);
});
