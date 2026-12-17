/** E. JavaScript 및 네트워크 검수 규칙 */
import type { Occurrence } from '../../../../../shared/types.ts';
import type { NetworkEntry } from '../../collector/types.ts';
import { defineRule, truncate } from '../helpers.ts';
import { found, manual, pass, skipped, type Rule } from '../types.ts';
import { describeTlsProblems } from '../../security/tlsCheck.ts';
import { describeFailure, isFailed } from './resource.ts';

/** 응답이 잘못된 MIME 으로 오면 브라우저가 리소스 유형을 다르게 보고하므로 확장자도 함께 본다 */
function assetKind(e: NetworkEntry): 'stylesheet' | 'script' | null {
  if (e.resourceType === 'stylesheet' || e.resourceType === 'script') return e.resourceType;
  if (e.method !== 'GET' || e.resourceType === 'xhr') return null;
  try {
    const path = new URL(e.url).pathname.toLowerCase();
    if (path.endsWith('.css')) return 'stylesheet';
    if (path.endsWith('.js') || path.endsWith('.mjs')) return 'script';
  } catch {
    /* 무시 */
  }
  return null;
}

const consoleError = defineRule(
  {
    ruleId: 'script/console-error',
    category: 'script',
    name: '브라우저 콘솔 오류',
    description: '페이지 로딩 중 브라우저 콘솔에 출력된 error 메시지입니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '페이지 로딩부터 검수 종료까지의 console.error 및 브라우저 오류 메시지',
    exceptions: '"Failed to load resource" 메시지는 네트워크 항목과 중복되므로 제외합니다.',
    guide: { summary: '메시지와 발생 위치(파일:줄)를 확인해 원인 스크립트를 수정합니다.' },
    references: ['Chrome DevTools — Console'],
  },
  (ctx) => {
    const map = new Map<string, Occurrence & { count: number }>();
    for (const c of ctx.snapshot.console) {
      if (c.type !== 'error' || /^Failed to load resource/i.test(c.text)) continue;
      const key = `${c.text}|${c.url}|${c.line}`;
      const hit = map.get(key);
      if (hit) hit.count++;
      else map.set(key, { message: truncate(c.text, 500), url: c.url ? `${c.url}${c.line ? `:${c.line}` : ''}` : undefined, count: 1 });
    }
    return found(Array.from(map.values()).map(({ count, ...o }) => ({ ...o, message: count > 1 ? `${o.message} (${count}회)` : o.message })));
  },
);

const consoleWarning = defineRule(
  {
    ruleId: 'script/console-warning',
    category: 'script',
    name: '브라우저 콘솔 경고',
    description: '브라우저 콘솔에 출력된 warning 메시지입니다. 폐기 예정 API 사용, 잘못된 설정 등을 알려 줍니다.',
    severity: 'info',
    enabled: true,
    source: 'network',
    appliesTo: '페이지 로딩부터 검수 종료까지의 console.warn 및 브라우저 경고 메시지',
    guide: { summary: '경고 내용을 확인하고 필요한 경우 조치합니다.' },
    references: ['Chrome DevTools — Console'],
  },
  (ctx) => {
    const seen = new Set<string>();
    const occurrences: Occurrence[] = [];
    for (const c of ctx.snapshot.console) {
      if (c.type !== 'warning' || seen.has(c.text)) continue;
      seen.add(c.text);
      occurrences.push({ message: truncate(c.text, 500), url: c.url ? `${c.url}${c.line ? `:${c.line}` : ''}` : undefined });
    }
    return found(occurrences);
  },
);

const NETWORK_ERROR_MESSAGE = /Failed to fetch|NetworkError when attempting to fetch|Load failed|Network Error/i;

/**
 * 실행 환경(상위 프록시)이 XHR/fetch 를 거절한 검수에서 생긴 네트워크 오류 메시지인가.
 * 오류 객체에는 요청 URL 이 없으므로, 환경 차단된 XHR/fetch 가 있었고 메시지가 네트워크 실패 형태일 때만 그렇게 본다.
 */
function isLikelyEnvironmentFetchError(message: string, network: NetworkEntry[]): boolean {
  if (!NETWORK_ERROR_MESSAGE.test(message)) return false;
  return network.some((e) => e.blockedByEnvironment && ['xhr', 'fetch'].includes(e.resourceType));
}

const runtimeError = defineRule(
  {
    ruleId: 'script/runtime-error',
    category: 'script',
    name: 'JavaScript 런타임 오류',
    description: '처리되지 않은 예외(Uncaught Error)와 Promise rejection 입니다. 이후 스크립트가 실행되지 않아 기능이 동작하지 않을 수 있습니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '페이지에서 발생한 uncaught exception',
    guide: {
      summary: '스택 트레이스의 첫 줄에서 오류 위치를 확인합니다. 존재하지 않는 요소 접근이 가장 흔한 원인입니다.',
      before: "document.querySelector('.tab').addEventListener('click', onTab);",
      after: "const tab = document.querySelector('.tab');\nif (tab) tab.addEventListener('click', onTab);",
    },
    references: ['MDN — JavaScript error reference'],
  },
  (ctx) =>
    found(
      ctx.snapshot.pageErrors
        .filter((e) => !isLikelyEnvironmentFetchError(e.message, ctx.snapshot.network))
        .map((e) => ({
          message: truncate(e.message, 500),
          html: e.stack ? truncate(e.stack.split('\n').slice(0, 4).join('\n'), 400) : undefined,
        })),
    ),
);

const assetFailed = defineRule(
  {
    ruleId: 'script/asset-load-failed',
    category: 'script',
    name: 'CSS 및 JavaScript 파일 로딩 실패',
    description: '스타일시트 또는 스크립트 파일을 불러오지 못했습니다. 화면이 깨지거나 기능이 동작하지 않습니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '브라우저가 요청한 stylesheet, script 리소스',
    exceptions: '페이지 이동으로 취소된 요청(ERR_ABORTED)은 제외합니다.',
    guide: { summary: '파일 경로와 배포 여부를 확인합니다.', before: '<link rel="stylesheet" href="/css/main.v1.css">', after: '<link rel="stylesheet" href="/css/main.v2.css">' },
    references: ['RFC 9110 §15 Status Codes'],
  },
  (ctx) => {
    const seen = new Set<string>();
    const occurrences: Occurrence[] = [];
    for (const e of ctx.snapshot.network) {
      const kind = assetKind(e);
      if (!kind || !isFailed(e) || seen.has(e.url)) continue;
      seen.add(e.url);
      occurrences.push({ url: e.url, message: `${kind === 'script' ? 'JavaScript' : 'CSS'} 파일 로딩 실패 (${describeFailure(e)})` });
    }
    return found(occurrences);
  },
);

const apiError = defineRule(
  {
    ruleId: 'script/api-error',
    category: 'script',
    name: 'API 요청 오류',
    description: 'XHR/fetch 요청이 4xx·5xx 응답을 받았거나 실패했습니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '페이지가 보낸 XHR, fetch 요청',
    exceptions: '로그인이 필요한 API 는 비로그인 상태의 검수에서 401/403 을 반환할 수 있습니다. 취소된 요청(ERR_ABORTED)은 제외합니다.',
    guide: { summary: '요청 주소·파라미터와 서버 상태를 확인합니다. 비로그인 상태에서 호출되는 인증 필요 API 라면 호출 조건을 점검합니다.' },
    references: ['RFC 9110 §15 Status Codes'],
  },
  (ctx) => {
    const occurrences: Occurrence[] = [];
    const seen = new Set<string>();
    for (const e of ctx.snapshot.network) {
      if (!['xhr', 'fetch'].includes(e.resourceType) || assetKind(e) || !isFailed(e)) continue;
      const key = `${e.method} ${e.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      occurrences.push({ url: e.url, message: `${e.method} 요청 실패 (${describeFailure(e)})` });
    }
    return found(occurrences);
  },
);

const requestFailed = defineRule(
  {
    ruleId: 'script/request-failed',
    category: 'script',
    name: '기타 네트워크 요청 실패',
    description: 'iframe 문서, WebSocket, EventSource 등 다른 항목에 속하지 않는 요청이 실패했습니다.',
    severity: 'warning',
    enabled: true,
    source: 'network',
    appliesTo: '브라우저가 보낸 요청 중 하위 문서(iframe), websocket, eventsource 등',
    exceptions: '이미지·폰트·미디어, CSS·JS, XHR/fetch, 통계용 beacon(ping) 은 다른 항목에서 다루거나 제외합니다.',
    guide: { summary: '요청 주소와 대상 서버 상태를 확인합니다.' },
    references: ['RFC 9110 §15 Status Codes'],
  },
  (ctx) => {
    const handled = ['image', 'font', 'media', 'manifest', 'other', 'texttrack', 'stylesheet', 'script', 'xhr', 'fetch', 'ping', 'cspviolationreport'];
    const occurrences: Occurrence[] = [];
    const seen = new Set<string>();
    for (const e of ctx.snapshot.network) {
      if (handled.includes(e.resourceType) || e.isNavigation || !isFailed(e) || seen.has(e.url)) continue;
      seen.add(e.url);
      occurrences.push({ url: e.url, message: `${e.resourceType} 요청 실패 (${describeFailure(e)})` });
    }
    return found(occurrences);
  },
);

const redirects = defineRule(
  {
    ruleId: 'script/redirects',
    category: 'script',
    name: '리다이렉트 정보',
    description: '입력한 URL 에서 최종 페이지까지 거친 리다이렉트 경로입니다. 불필요한 다단계 리다이렉트는 로딩을 지연시킵니다.',
    severity: 'info',
    enabled: true,
    source: 'network',
    appliesTo: '메인 문서의 이동 경로 (HTTP 3xx 및 클라이언트 측 이동)',
    exceptions: '리다이렉트 1회는 정보로만 표시합니다. 3회 이상이면 주의로 표시합니다.',
    guide: { summary: '링크와 설정을 최종 주소로 직접 연결해 리다이렉트 단계를 줄입니다.' },
    references: ['RFC 9110 §15.4 Redirection 3xx', 'Lighthouse: Avoid multiple page redirects'],
  },
  (ctx) => {
    const { redirects: hops, finalUrl, requestedUrl } = ctx.snapshot.page;
    if (hops.length === 0) return pass('리다이렉트 없이 요청한 주소에서 바로 응답했습니다.');
    const occurrences: Occurrence[] = hops.map((h, i) => ({
      url: h.url,
      message: `${i + 1}단계: HTTP ${h.status}${h.status < 300 ? ' (응답 후 스크립트/meta refresh 로 이동)' : ''}`,
    }));
    occurrences.push({ url: finalUrl, message: '최종 도착 주소' });
    return {
      occurrences,
      cause: `${requestedUrl} → ${finalUrl} (${hops.length}회 이동)`,
      override: hops.length >= 3 ? { severity: 'warning' } : undefined,
    };
  },
);

const loadTimeout = defineRule(
  {
    ruleId: 'script/load-timeout',
    category: 'script',
    name: '페이지 로딩 타임아웃',
    description: '제한 시간 안에 페이지의 load 이벤트가 발생하지 않았습니다. 응답하지 않는 리소스가 로딩을 막고 있을 수 있습니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '메인 문서의 load 이벤트',
    exceptions: '타임아웃이 발생해도 받은 범위까지는 검수를 계속 진행합니다.',
    guide: { summary: '응답이 느리거나 멈춘 리소스(외부 스크립트, 큰 이미지)를 찾아 지연 로딩하거나 제거합니다.' },
    references: ['web.dev — Largest Contentful Paint', 'HTML Living Standard — load event'],
  },
  (ctx) => {
    const { loadTimedOut, loadMs } = ctx.snapshot.page;
    if (!loadTimedOut) return pass(`load 이벤트까지 ${(loadMs / 1000).toFixed(1)}초 걸렸습니다.`);
    const pending = ctx.snapshot.network.filter((e) => e.status === null && !e.failure).slice(0, 10);
    return found(
      pending.length > 0
        ? pending.map((e) => ({ url: e.url, message: `응답을 받지 못한 ${e.resourceType} 요청` }))
        : [{ message: `load 이벤트가 ${(loadMs / 1000).toFixed(0)}초 안에 발생하지 않았습니다.` }],
      'load 이벤트 대기 중 제한 시간을 초과했습니다. 일부 검수 결과가 불완전할 수 있습니다.',
    );
  },
);

const blockedByPolicy = defineRule(
  {
    ruleId: 'script/blocked-by-policy',
    category: 'script',
    name: '검수 보안 정책으로 차단된 요청',
    description: '검수 서버의 SSRF 방어 정책에 따라 내부망·로컬 주소로 향하는 요청을 차단했습니다. 실제 사용자 환경과 결과가 다를 수 있습니다.',
    severity: 'info',
    enabled: true,
    source: 'network',
    appliesTo: '페이지가 localhost, 사설 IP, 링크 로컬, 메타데이터 주소 등으로 보낸 모든 요청',
    guide: { summary: '공개 페이지가 내부 주소의 리소스를 참조하고 있다면 공개 주소로 변경해야 합니다.', before: '<script src="http://192.168.0.10/dev/app.js"></script>', after: '<script src="https://static.example.com/app.js"></script>' },
    references: ['OWASP — Server-Side Request Forgery Prevention Cheat Sheet'],
  },
  (ctx) => found(ctx.snapshot.blockedRequests.map((b) => ({ url: b.target, message: b.reason }))),
);

const blockedByEnvironment = defineRule(
  {
    ruleId: 'script/blocked-by-environment',
    category: 'script',
    name: '실행 환경에서 차단되어 확인하지 못한 요청',
    description:
      '검수 서버가 쓰는 상위 프록시(AWI_OUTBOUND_PROXY)가 연결을 거절해 확인하지 못한 요청입니다. 사이트 오류가 아니라 검수 환경의 제한이므로 깨진 이미지·리소스 로드 실패로 집계하지 않습니다.',
    severity: 'info',
    enabled: true,
    source: 'network',
    appliesTo: '상위 프록시가 CONNECT 를 200 이외의 응답으로 거절한 호스트로 보낸 요청과 링크 검사, 그 때문에 생긴 것으로 보이는 네트워크 오류(Failed to fetch 등)',
    exceptions: '상위 프록시를 쓰지 않으면 해당 없음(통과)으로 표시됩니다.',
    guide: {
      summary: '검수 환경의 네트워크 허용 목록에 해당 호스트를 추가한 뒤 다시 검수하거나, 실제 브라우저에서 직접 확인합니다.',
    },
    references: [],
  },
  (ctx) => {
    const blocked = ctx.snapshot.environmentBlockedRequests;
    const affected = ctx.snapshot.network.filter((e) => e.blockedByEnvironment);
    const links = (ctx.snapshot.linkChecks ?? []).filter((c) => c.result.failure === 'environment');
    const errors = ctx.snapshot.pageErrors.filter((e) => isLikelyEnvironmentFetchError(e.message, ctx.snapshot.network));
    const extra: Occurrence[] = [
      ...links.map((c) => ({ url: c.url, message: `링크 상태 확인 불가 — ${c.result.error ?? '상위 프록시가 연결을 거절했습니다'}` })),
      ...errors.map((e) => ({
        message: `차단된 요청 때문에 생긴 것으로 보이는 JavaScript 오류: ${truncate(e.message, 300)}`,
        html: e.stack ? truncate(e.stack.split('\n').slice(0, 4).join('\n'), 400) : undefined,
      })),
    ];
    return manual(
      [...blocked.map((b) => {
        const n = affected.filter((e) => {
          try {
            const u = new URL(e.url);
            return `${u.hostname}:${u.port || 443}` === b.target;
          } catch {
            return false;
          }
        }).length;
        return { url: b.target, message: `${b.reason}${n > 0 ? ` — 영향받은 요청 ${n}건` : ''}` } as Occurrence;
      }), ...extra],
      '검수 환경이 접근을 허용하지 않아 결과를 확인할 수 없습니다. 실제 사용자 환경에서는 정상일 수 있습니다.',
    );
  },
);

const tlsCertificate = defineRule(
  {
    ruleId: 'script/tls-certificate',
    category: 'script',
    name: 'HTTPS 인증서 설정',
    description:
      '검수한 페이지 주소의 인증서가 신뢰할 수 있는 체인으로 제공되는지, 도메인 이름과 일치하는지, 유효 기간 안인지 확인합니다. 중간 인증서가 빠지면 일부 브라우저에서는 열려도 앱·검색 봇·프록시·일부 기기에서 접속이 실패합니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '최종 페이지 주소가 HTTPS 인 경우 그 호스트의 TLS 인증서',
    exceptions: 'HTTP 페이지는 해당 없음입니다. 검수 환경에서 TLS 연결 자체를 하지 못하면 확인하지 못함으로 표시합니다. 만료 임박 기준은 프로필 옵션 expiryWarnDays(기본 14일)로 조정합니다.',
    guide: {
      summary: '서버에 leaf 인증서만이 아니라 중간 인증서를 포함한 전체 체인(fullchain)을 설정하고, 사용하는 모든 도메인(www 포함)을 인증서에 넣습니다.',
      before: 'ssl_certificate /etc/letsencrypt/live/example.com/cert.pem;',
      after: 'ssl_certificate /etc/letsencrypt/live/example.com/fullchain.pem;\n# www 도 쓰면: certbot -d example.com -d www.example.com',
    },
    references: ['RFC 5246 §7.4.2 Server Certificate (certificate_list)', 'RFC 6125 Service Identity'],
  },
  (ctx) => {
    const tls = ctx.snapshot.tls;
    if (!tls) return skipped('HTTPS 페이지가 아니거나 인증서를 진단하지 못했습니다.');
    if (!tls.connected) return skipped(`인증서를 확인하지 못했습니다: ${tls.error ?? '알 수 없는 오류'}`);
    const problems = describeTlsProblems(tls);
    const warnDays = Number(ctx.options.expiryWarnDays ?? 14);
    if (tls.problem !== 'expired' && tls.daysLeft !== undefined && tls.daysLeft <= warnDays) {
      problems.push(`인증서 만료가 ${tls.daysLeft}일 남았습니다 (만료: ${tls.validTo}). 자동 갱신이 동작하는지 확인하세요.`);
    }
    if (problems.length === 0) {
      return pass(`${tls.host} 인증서 정상 (발급자: ${tls.issuer ?? '-'}, 만료까지 ${tls.daysLeft ?? '?'}일, ${tls.protocol ?? ''})`);
    }
    return found(
      problems.map((message) => ({ url: `https://${tls.host}${tls.port === 443 ? '' : `:${tls.port}`}/`, message })),
      `인증서: ${tls.subject ?? '-'} / 발급자: ${tls.issuer ?? '-'} / 서버가 보낸 인증서 ${tls.chainLength ?? '?'}개`,
    );
  },
);

const performanceRule = defineRule(
  {
    ruleId: 'script/performance',
    category: 'script',
    name: '페이지 로딩 성능',
    description:
      '첫 화면 로딩 지표(LCP, CLS, FCP, TTFB)와 전체 전송량을 Core Web Vitals 의 "좋음" 기준과 비교합니다. 검수 서버의 브라우저(데스크톱 1280px, 네트워크·CPU 제한 없음)에서 한 번 측정한 실험실 값이라 실제 사용자, 특히 모바일 환경보다 좋게 나오는 경향이 있습니다.',
    severity: 'warning',
    enabled: true,
    source: 'network',
    appliesTo: '기준 해상도(1280px)에서 스크롤하기 전 첫 화면 로딩',
    exceptions:
      '기준: LCP 2.5초, CLS 0.1, FCP 1.8초, TTFB 0.8초 이하가 "좋음"(web.dev). 전송량 기준은 프로필 옵션 maxPageKb(기본 4000KB). 지표를 측정하지 못한 항목은 판정하지 않습니다.',
    guide: {
      summary: 'LCP 요소(주로 첫 화면 대표 이미지)를 우선 로드하고, 이미지·폰트 크기를 지정해 레이아웃 이동을 막고, 서버 응답과 큰 리소스를 줄입니다.',
      before: '<img src="hero.jpg" loading="lazy">',
      after: '<img src="hero.webp" width="1200" height="600" fetchpriority="high" alt="…">',
    },
    references: ['web.dev — Core Web Vitals (LCP, CLS, INP)', 'web.dev — First Contentful Paint, Time to First Byte'],
  },
  (ctx) => {
    const m = ctx.snapshot.page.performance;
    if (!m) return skipped('성능 지표를 측정하지 못했습니다.');
    const maxPageKb = Number(ctx.options.maxPageKb ?? 4000);
    const sec = (ms: number) => `${(ms / 1000).toFixed(2)}초`;
    const out: Occurrence[] = [];
    const check = (key: string, value: number | null, good: number, poor: number, label: string, fmt: (v: number) => string, extra: Partial<Occurrence> = {}) => {
      if (value === null || value <= good) return;
      out.push({ ...extra, key: `perf:${key}`, message: `${label} ${fmt(value)} — ${value > poor ? '나쁨' : '개선 필요'} (좋음: ${fmt(good)} 이하)` });
    };
    check('lcp', m.lcp, 2500, 4000, 'LCP(가장 큰 콘텐츠 표시)', sec, m.lcpElement ? { selector: m.lcpElement } : {});
    check('cls', m.cls, 0.1, 0.25, 'CLS(누적 레이아웃 이동)', (v) => v.toFixed(3));
    check('fcp', m.fcp, 1800, 3000, 'FCP(첫 콘텐츠 표시)', sec);
    check('ttfb', m.ttfb, 800, 1800, 'TTFB(첫 바이트)', sec);
    const kb = Math.round(m.transferBytes / 1024);
    if (kb > maxPageKb) out.push({ key: 'perf:weight', message: `전체 전송량 ${kb.toLocaleString()}KB (기준 ${maxPageKb.toLocaleString()}KB 이하)` });
    const summary = [
      m.lcp !== null && `LCP ${sec(m.lcp)}`,
      m.cls !== null && `CLS ${m.cls.toFixed(3)}`,
      m.fcp !== null && `FCP ${sec(m.fcp)}`,
      m.ttfb !== null && `TTFB ${sec(m.ttfb)}`,
      `전송량 ${kb.toLocaleString()}KB`,
    ]
      .filter(Boolean)
      .join(', ');
    if (out.length === 0) return pass(`${summary} (검수 서버 측정값)`);
    return found(out, `${summary} (검수 서버 측정값). 실제 사용자 환경에서는 더 느릴 수 있습니다.`);
  },
);

export const scriptRules: Rule[] = [tlsCertificate, performanceRule, consoleError, consoleWarning, runtimeError, assetFailed, apiError, requestFailed, redirects, loadTimeout, blockedByPolicy, blockedByEnvironment];
