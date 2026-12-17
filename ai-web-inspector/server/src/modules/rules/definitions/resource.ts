/** C. 이미지 및 링크 검수 규칙 */
import type { Occurrence } from '../../../../../shared/types.ts';
import type { LinkFact, NetworkEntry } from '../../collector/types.ts';
import { defineRule, occ, occFromRef, truncate } from '../helpers.ts';
import { found, manual, pass, skipped, type Rule, type RuleContext } from '../types.ts';

const BASE = 1280;

function networkByUrl(ctx: RuleContext): Map<string, NetworkEntry> {
  const map = new Map<string, NetworkEntry>();
  for (const e of ctx.snapshot.network) {
    // 같은 URL 이 여러 번 요청되면 성공한 기록을 우선한다
    const prev = map.get(e.url);
    if (!prev || (prev.status === null && e.status !== null) || ((prev.status ?? 0) >= 400 && e.status !== null && e.status < 400)) {
      map.set(e.url, e);
    }
  }
  return map;
}

const isIgnorableFailure = (e: NetworkEntry) => e.failure !== undefined && /ERR_ABORTED/.test(e.failure);
const isFailed = (e: NetworkEntry) => !e.blockedByPolicy && !e.blockedByEnvironment && ((e.status !== null && e.status >= 400) || (e.failure !== undefined && !isIgnorableFailure(e)));
const describe = (e: NetworkEntry) => (e.status !== null && e.status >= 400 ? `HTTP ${e.status}` : (e.failure ?? '실패'));
const kb = (bytes: number) => `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)}KB`;

const brokenImage = defineRule(
  {
    ruleId: 'resource/broken-image',
    category: 'resource',
    name: '깨진 이미지',
    description: '<img> 가 가리키는 이미지를 불러오지 못했거나(404, 네트워크 실패) src 가 비어 있는 경우를 검사합니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '렌더링 DOM 의 모든 <img> (지연 로딩 이미지는 페이지를 끝까지 스크롤한 뒤 확인)',
    exceptions: '의도적으로 차단된 요청(검수 보안 정책)은 별도 항목으로 보고합니다.',
    guide: {
      summary: '이미지 경로와 파일 존재 여부를 확인하고, 올바른 경로로 수정합니다.',
      before: '<img src="/images/banner_old.png" alt="이벤트 배너">',
      after: '<img src="/images/banner.png" alt="이벤트 배너">',
    },
    references: ['HTML Living Standard §4.8.3 The img element', 'WCAG 2.2 1.1.1 Non-text Content (A)'],
  },
  (ctx) => {
    const net = networkByUrl(ctx);
    const occurrences: Occurrence[] = [];
    for (const img of ctx.snapshot.dom.images) {
      const hasSource = (img.srcAttr ?? '').trim() !== '' || img.hasSrcset;
      if (!hasSource) {
        occurrences.push(occFromRef(img, { message: 'src 속성이 없거나 비어 있습니다.' }, BASE));
        continue;
      }
      const entry = img.currentSrc ? net.get(img.currentSrc) : undefined;
      if (entry?.blockedByPolicy || entry?.blockedByEnvironment) continue; // 차단 요청은 각각 별도 항목에서 보고
      if (entry && isFailed(entry)) {
        occurrences.push(occFromRef(img, { url: img.currentSrc, message: `이미지를 불러오지 못했습니다 (${describe(entry)}).` }, BASE));
      } else if (img.complete && img.naturalWidth === 0 && img.currentSrc && !img.currentSrc.startsWith('data:image/svg')) {
        // 요청은 성공했지만 디코딩에 실패했거나(손상/잘못된 형식) 응답 기록이 없는 경우
        if (!entry || entry.status === null || entry.status >= 400 || !/\.svg(\?|$)/i.test(img.currentSrc)) {
          occurrences.push(occFromRef(img, { url: truncate(img.currentSrc, 300), message: '이미지를 표시하지 못했습니다 (로딩 실패 또는 손상된 이미지).' }, BASE));
        }
      }
    }
    return found(occurrences);
  },
);

const imageWeight = defineRule(
  {
    ruleId: 'resource/image-weight',
    category: 'resource',
    name: '이미지 용량',
    description: '용량이 큰 이미지는 로딩 속도를 떨어뜨립니다. 기준 용량을 넘는 이미지를 보고합니다.',
    severity: 'warning',
    enabled: true,
    source: 'network',
    appliesTo: '렌더링 DOM 의 <img> 중 네트워크 응답 크기를 확인할 수 있는 이미지',
    exceptions: '기준 용량은 프로필 옵션 maxKb (기본 500KB) 로 조정할 수 있습니다.',
    guide: { summary: '이미지를 압축하거나 WebP/AVIF 로 변환하고, 표시 크기에 맞게 리사이즈합니다.' },
    references: ['web.dev — Optimize images', 'Lighthouse: Efficiently encode images'],
  },
  (ctx) => {
    const maxKb = Number(ctx.options.maxKb ?? 500);
    const net = networkByUrl(ctx);
    const occurrences: Occurrence[] = [];
    let measured = 0;
    for (const img of ctx.snapshot.dom.images) {
      const size = net.get(img.currentSrc)?.bodySize;
      if (!size || size <= 0) continue;
      measured++;
      if (size > maxKb * 1024) {
        occurrences.push(
          occFromRef(img, { url: img.currentSrc, message: `용량 ${kb(size)} (기준 ${maxKb}KB 초과), 원본 ${img.naturalWidth}×${img.naturalHeight}px` }, BASE),
        );
      }
    }
    if (measured === 0) return skipped('용량을 확인할 수 있는 이미지가 없습니다.');
    return found(occurrences, `${measured}개 이미지 중 ${occurrences.length}개가 ${maxKb}KB 를 초과합니다.`);
  },
);

const imageDimensions = defineRule(
  {
    ruleId: 'resource/image-oversized',
    category: 'resource',
    name: '이미지 실제 크기 대비 표시 크기',
    description: '화면에 표시되는 크기보다 원본 해상도가 지나치게 큰 이미지는 불필요한 전송량을 발생시킵니다.',
    severity: 'info',
    enabled: true,
    source: 'dom',
    appliesTo: '기준 해상도(1280px)에서 화면에 보이는 <img>',
    exceptions: '고해상도(2x) 디스플레이 대응을 고려해 표시 크기의 2.5배를 넘고 원본 너비가 1000px 이상인 경우만 보고합니다. SVG 는 제외합니다.',
    guide: {
      summary: '표시 크기의 2배 정도로 리사이즈하거나 srcset/sizes 로 해상도별 이미지를 제공합니다.',
      before: '<img src="hero_4000.jpg" width="400" alt="…">',
      after: '<img src="hero_800.jpg" srcset="hero_400.jpg 1x, hero_800.jpg 2x" width="400" alt="…">',
    },
    references: ['web.dev — Serve responsive images', 'Lighthouse: Properly size images'],
  },
  (ctx) => {
    const occurrences: Occurrence[] = [];
    for (const img of ctx.snapshot.dom.images) {
      if (!img.visible || img.renderedWidth < 1 || /\.svg(\?|$)/i.test(img.currentSrc)) continue;
      if (img.naturalWidth >= 1000 && img.naturalWidth > img.renderedWidth * 2.5) {
        occurrences.push(
          occFromRef(img, { url: truncate(img.currentSrc, 300), message: `원본 ${img.naturalWidth}×${img.naturalHeight}px → 표시 ${img.renderedWidth}×${img.renderedHeight}px (${(img.naturalWidth / img.renderedWidth).toFixed(1)}배)` }, BASE),
        );
      }
    }
    return found(occurrences);
  },
);

function linksByTarget(links: LinkFact[]): Map<string, LinkFact[]> {
  const map = new Map<string, LinkFact[]>();
  for (const l of links) {
    if (!l.resolved) continue;
    const key = l.resolved.split('#')[0];
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(l);
  }
  return map;
}

const brokenLink = defineRule(
  {
    ruleId: 'resource/broken-link',
    category: 'resource',
    name: '존재하지 않는 링크 (HTTP 4xx/5xx)',
    description: '링크 대상에 실제로 요청을 보내 404·410·500 등 오류 응답을 반환하는 링크를 찾습니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '렌더링 DOM 의 a[href] 중 http/https 링크 (중복 제거, 최대 개수 제한 적용)',
    exceptions: '401·403·429 응답과 타임아웃/연결 실패는 자동 검수 차단일 수 있어 "링크 확인 불가" 항목(수동 확인)으로 분리합니다.',
    guide: { summary: '링크 주소가 올바른지 확인하고, 삭제된 페이지라면 새 주소로 바꾸거나 링크를 제거합니다.', before: '<a href="/event/2023/detail">이벤트 보기</a>', after: '<a href="/event/detail">이벤트 보기</a>' },
    references: ['RFC 9110 §15.5 Client Error 4xx, §15.6 Server Error 5xx', 'WCAG 2.2 2.4.4 Link Purpose (A)'],
  },
  (ctx) => {
    const checks = ctx.snapshot.linkChecks;
    if (!checks) return skipped('링크 검사를 실행하지 않았습니다.');
    const byTarget = linksByTarget(ctx.snapshot.dom.links);
    const occurrences: Occurrence[] = [];
    for (const { url, result } of checks) {
      const s = result.status;
      if (s === null || s < 400 || [401, 403, 429].includes(s)) continue;
      for (const l of (byTarget.get(url) ?? []).slice(0, 5)) {
        occurrences.push(occFromRef(l, { url, message: `HTTP ${s} 응답${result.redirects.length ? ` (리다이렉트 ${result.redirects.length}회 후 ${result.finalUrl})` : ''}` }, BASE));
      }
    }
    const skippedNote = ctx.snapshot.linkCheckSkipped > 0 ? ` (개수 제한으로 ${ctx.snapshot.linkCheckSkipped}개는 검사하지 않음)` : '';
    if (occurrences.length === 0) return pass(`링크 ${checks.length}개를 확인했습니다${skippedNote}.`);
    return found(occurrences, `링크 ${checks.length}개 중 오류 응답을 반환하는 링크가 있습니다${skippedNote}.`);
  },
);

const linkUnverified = defineRule(
  {
    ruleId: 'resource/link-unverified',
    category: 'resource',
    name: '링크 확인 불가',
    description: '타임아웃, 연결 실패, 접근 거부(401/403/429) 등으로 링크 상태를 자동으로 확인하지 못한 경우입니다.',
    severity: 'warning',
    enabled: true,
    source: 'network',
    appliesTo: '링크 검사 대상 중 응답 상태를 확정하지 못한 링크',
    exceptions: '자동화된 요청을 차단하는 사이트(SNS, 로그인 필요 페이지 등)는 정상 링크여도 여기에 표시될 수 있습니다.',
    guide: { summary: '브라우저에서 직접 열어 링크가 정상인지 확인합니다.' },
    references: ['RFC 9110 §15.5.2 401, §15.5.4 403', 'RFC 6585 §4 429 Too Many Requests'],
  },
  (ctx) => {
    const checks = ctx.snapshot.linkChecks;
    if (!checks) return skipped('링크 검사를 실행하지 않았습니다.');
    const byTarget = linksByTarget(ctx.snapshot.dom.links);
    const reasons: Record<string, string> = {
      timeout: '응답 시간 초과',
      network: '연결 실패',
      blocked: '검수 보안 정책으로 요청하지 않음 (내부망/로컬 주소)',
      'too-many-redirects': '리다이렉트 횟수 초과',
      dns: '도메인을 찾을 수 없음 (DNS 해석 실패) — 주소 오타이거나 없어진 사이트일 수 있습니다',
    };
    const occurrences: Occurrence[] = [];
    for (const { url, result } of checks) {
      if (result.failure === 'environment') continue; // '실행 환경에서 차단되어 확인하지 못한 요청' 항목에서 보고
      let message: string | null = null;
      if (result.status !== null && [401, 403, 429].includes(result.status)) message = `HTTP ${result.status} (접근 거부 또는 요청 제한)`;
      else if (result.status === null) message = `${reasons[result.failure ?? 'network']}${result.error && result.failure === 'network' ? `: ${result.error}` : ''}`;
      if (!message) continue;
      const first = (byTarget.get(url) ?? [])[0];
      occurrences.push(first ? occFromRef(first, { url, message }, BASE) : { url, message });
    }
    return manual(occurrences, `${occurrences.length}개 링크의 상태를 자동으로 확인하지 못했습니다.`);
  },
);

const emptyHref = defineRule(
  {
    ruleId: 'resource/empty-href',
    category: 'resource',
    name: '빈 href',
    description: 'href 값이 비어 있거나 "#" 뿐인 링크는 클릭 시 페이지 상단으로 이동하거나 새로고침되어 사용자를 혼란스럽게 합니다.',
    severity: 'warning',
    enabled: true,
    source: 'dom',
    appliesTo: '렌더링 DOM 의 a[href]',
    exceptions: 'role="button" 등 역할을 명시한 경우에도 보고하되, 스크립트로 기본 동작을 막았는지는 확인할 수 없습니다.',
    guide: {
      summary: '실제 이동할 주소를 넣거나, 동작 실행용이면 <button type="button"> 으로 바꿉니다.',
      before: '<a href="#">더보기</a>\n<a href="">공지사항</a>',
      after: '<button type="button">더보기</button>\n<a href="/notice">공지사항</a>',
    },
    references: ['HTML Living Standard §4.6.2 Links created by a and area elements', 'WCAG 2.2 2.4.4 Link Purpose (A)'],
  },
  (ctx) => {
    const occurrences: Occurrence[] = [];
    for (const l of ctx.snapshot.dom.links) {
      if (l.hrefAttr === null) continue;
      const v = l.hrefAttr.trim();
      if (v === '') occurrences.push(occFromRef(l, { message: 'href 값이 비어 있습니다 (클릭 시 현재 페이지를 다시 불러옵니다).' }, BASE));
      else if (v === '#' || v === '#none' || v === '#;') occurrences.push(occFromRef(l, { message: `href="${v}" 는 이동 대상이 없는 링크입니다.` }, BASE));
    }
    return found(occurrences);
  },
);

const invalidAnchor = defineRule(
  {
    ruleId: 'resource/invalid-anchor',
    category: 'resource',
    name: '잘못된 내부 앵커',
    description: 'href="#id" 형태의 페이지 내 링크가 가리키는 id(또는 name)가 문서에 없는 경우입니다.',
    severity: 'error',
    enabled: true,
    source: 'dom',
    appliesTo: '렌더링 DOM 의 a[href^="#"] 및 현재 페이지 주소 + #fragment 링크',
    exceptions: '#top, 해시 라우팅(#/path, #!path)은 제외합니다. 스크립트가 나중에 만드는 대상(탭, 레이어)은 오탐일 수 있습니다.',
    guide: { summary: '대상 요소에 같은 id 를 부여하거나 링크의 #fragment 를 올바른 id 로 수정합니다.', before: '<a href="#section2">상세 안내</a>\n…\n<section id="sec2">', after: '<a href="#section2">상세 안내</a>\n…\n<section id="section2">' },
    references: ['HTML Living Standard §7.4.6.4 Scrolling to a fragment', 'WCAG 2.2 2.4.1 Bypass Blocks (A)'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const ids = new Set<string>();
    $('[id]').each((_, el) => void ids.add($(el).attr('id') ?? ''));
    $('a[name]').each((_, el) => void ids.add($(el).attr('name') ?? ''));
    const self = ctx.finalUrl.toString().split('#')[0];
    const occurrences: Occurrence[] = [];
    for (const l of ctx.snapshot.dom.links) {
      const href = (l.hrefAttr ?? '').trim();
      let fragment: string | null = null;
      if (href.startsWith('#')) fragment = href.slice(1);
      else if (l.resolved && l.resolved.includes('#') && l.resolved.split('#')[0] === self) fragment = l.resolved.split('#')[1];
      if (!fragment || ['top', 'none', ';'].includes(fragment) || /^[!/]/.test(fragment)) continue;
      let decoded = fragment;
      try {
        decoded = decodeURIComponent(fragment);
      } catch {
        /* 그대로 사용 */
      }
      if (!ids.has(fragment) && !ids.has(decoded)) {
        occurrences.push(occFromRef(l, { message: `id="${decoded}" 인 요소가 문서에 없습니다.` }, BASE));
      }
    }
    return found(occurrences);
  },
);

const MIXED_ATTRS: [string, string][] = [
  ['img[src]', 'src'],
  ['script[src]', 'src'],
  ['link[rel~="stylesheet"][href]', 'href'],
  ['iframe[src]', 'src'],
  ['video[src]', 'src'],
  ['audio[src]', 'src'],
  ['source[src]', 'src'],
  ['embed[src]', 'src'],
  ['object[data]', 'data'],
  ['form[action]', 'action'],
];

const mixedContent = defineRule(
  {
    ruleId: 'resource/mixed-content',
    category: 'resource',
    name: 'Mixed Content',
    description: 'HTTPS 페이지에서 HTTP 로 리소스를 불러오면 브라우저가 차단하거나 보안 경고를 표시합니다.',
    severity: 'error',
    enabled: true,
    source: 'dom',
    appliesTo: 'HTTPS 페이지의 img, script, link[rel=stylesheet], iframe, video, audio, source, embed, object, form[action] 및 실제 네트워크 요청',
    exceptions: 'a[href] 의 http 링크는 페이지 이동이므로 Mixed Content 가 아닙니다. HTTP 페이지는 검사 대상이 아닙니다.',
    guide: { summary: '리소스 주소를 https:// 로 변경합니다. 대상 서버가 HTTPS 를 지원하지 않으면 리소스를 자체 서버로 옮깁니다.', before: '<script src="http://cdn.example.com/lib.js"></script>', after: '<script src="https://cdn.example.com/lib.js"></script>' },
    references: ['W3C Mixed Content', 'MDN — Mixed content'],
  },
  (ctx) => {
    if (ctx.finalUrl.protocol !== 'https:') return skipped('HTTP 페이지이므로 Mixed Content 검사 대상이 아닙니다.');
    const $ = ctx.$dom;
    const occurrences: Occurrence[] = [];
    const seen = new Set<string>();
    for (const [selector, attr] of MIXED_ATTRS) {
      $(selector).each((_, el) => {
        const value = ($(el).attr(attr) ?? '').trim();
        if (/^http:\/\//i.test(value)) {
          seen.add(value);
          occurrences.push(occ($, el, { url: value, message: `HTTPS 페이지에서 HTTP 리소스를 참조합니다 (${attr}).` }));
        }
      });
    }
    for (const e of ctx.snapshot.network) {
      if (e.isNavigation || !/^http:\/\//i.test(e.url) || seen.has(e.url) || e.resourceType === 'document') continue;
      seen.add(e.url);
      occurrences.push({ url: e.url, message: `HTTP 로 요청된 ${e.resourceType} 리소스입니다 (CSS/스크립트에서 참조).` });
    }
    return found(occurrences);
  },
);

const targetBlank = defineRule(
  {
    ruleId: 'resource/target-blank-rel',
    category: 'resource',
    name: '새 창 링크의 rel 속성',
    description: 'target="_blank" 링크에 rel="noopener" 가 없으면 구형 브라우저에서 열린 페이지가 window.opener 로 원래 페이지를 조작할 수 있습니다.',
    severity: 'info',
    enabled: true,
    source: 'dom',
    appliesTo: '렌더링 DOM 의 a[target="_blank"] 중 외부 도메인으로 가는 링크',
    exceptions: '최신 브라우저는 target="_blank" 에 noopener 를 기본 적용하므로 권장사항으로 분류합니다. 같은 도메인 링크는 제외합니다.',
    guide: { summary: '외부로 나가는 새 창 링크에 rel="noopener noreferrer" 를 추가합니다.', before: '<a href="https://partner.example.com" target="_blank">제휴사</a>', after: '<a href="https://partner.example.com" target="_blank" rel="noopener noreferrer">제휴사</a>' },
    references: ['HTML Living Standard §4.6.7 Link type "noopener"', 'OWASP — Reverse Tabnabbing'],
  },
  (ctx) => {
    const occurrences: Occurrence[] = [];
    for (const l of ctx.snapshot.dom.links) {
      if ((l.target ?? '').toLowerCase() !== '_blank' || !l.resolved) continue;
      const rel = (l.rel ?? '').toLowerCase().split(/\s+/);
      if (rel.includes('noopener') || rel.includes('noreferrer')) continue;
      try {
        if (new URL(l.resolved).host === ctx.finalUrl.host) continue;
      } catch {
        continue;
      }
      occurrences.push(occFromRef(l, { url: l.resolved, message: 'rel="noopener" 가 없는 외부 새 창 링크입니다.' }, BASE));
    }
    return found(occurrences);
  },
);

const failedResource = defineRule(
  {
    ruleId: 'resource/failed-resource',
    category: 'resource',
    name: '리소스 로딩 실패',
    description: 'CSS 배경 이미지, 웹폰트, 미디어 등 <img> 외의 리소스를 불러오지 못한 경우입니다.',
    severity: 'error',
    enabled: true,
    source: 'network',
    appliesTo: '브라우저가 요청한 image(배경 등), font, media, manifest, 기타 리소스',
    exceptions: '<img> 는 "깨진 이미지", CSS·JS 파일과 API 요청은 JS·네트워크 카테고리에서 보고합니다. 페이지 이동으로 취소된 요청(ERR_ABORTED)은 제외합니다.',
    guide: { summary: '리소스 경로와 서버의 파일 존재 여부, CORS 설정(웹폰트)을 확인합니다.', before: '.hero { background: url(/img/bg_hero_old.jpg); }', after: '.hero { background: url(/img/bg_hero.jpg); }' },
    references: ['RFC 9110 §15 Status Codes'],
  },
  (ctx) => {
    const imgUrls = new Set(ctx.snapshot.dom.images.map((i) => i.currentSrc));
    const occurrences: Occurrence[] = [];
    const seen = new Set<string>();
    for (const e of ctx.snapshot.network) {
      if (!['image', 'font', 'media', 'manifest', 'other', 'texttrack'].includes(e.resourceType)) continue;
      if (!isFailed(e) || imgUrls.has(e.url) || seen.has(e.url)) continue;
      if (/\/favicon\.ico(\?|$)/i.test(e.url)) continue; // 파비콘은 SEO 항목에서 다룬다
      seen.add(e.url);
      occurrences.push({ url: e.url, message: `${e.resourceType} 리소스 로딩 실패 (${describe(e)})` });
    }
    return found(occurrences);
  },
);

export const resourceRules: Rule[] = [
  brokenImage,
  imageWeight,
  imageDimensions,
  brokenLink,
  linkUnverified,
  emptyHref,
  invalidAnchor,
  mixedContent,
  targetBlank,
  failedResource,
];

export { isFailed, isIgnorableFailure, describe as describeFailure };
