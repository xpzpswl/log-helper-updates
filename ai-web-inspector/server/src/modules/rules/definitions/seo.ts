/** F. SEO 및 기본 메타 정보 검수 규칙 */
import type { Occurrence } from '../../../../../shared/types.ts';
import { defineRule, occ, truncate } from '../helpers.ts';
import { found, pass, type Rule } from '../types.ts';

const title = defineRule(
  {
    ruleId: 'seo/title',
    category: 'seo',
    name: 'title 제공',
    description: '<title> 은 브라우저 탭, 검색 결과, 화면낭독기의 페이지 안내에 사용됩니다.',
    severity: 'error',
    enabled: true,
    source: 'dom',
    appliesTo: '<head> 의 <title>',
    guide: { summary: '페이지 내용을 구분할 수 있는 고유한 제목을 작성합니다.', before: '<title></title>', after: '<title>카드 신청 | 회사명</title>' },
    references: ['WCAG 2.2 2.4.2 Page Titled (A)', 'KWCAG 2.2 6.4.2 제목 제공', 'Google 검색 센터 — 제목 링크'],
  },
  (ctx) => {
    const text = ctx.snapshot.dom.title.trim();
    if (!text) return found([{ message: '<title> 이 없거나 비어 있습니다.' }]);
    const count = ctx.$dom('head > title').length;
    if (count > 1) return found([{ message: `<title> 이 ${count}개 선언되어 있습니다. 하나만 남기세요.` }]);
    return pass(`title: "${truncate(text, 80)}"`);
  },
);

const description = defineRule(
  {
    ruleId: 'seo/meta-description',
    category: 'seo',
    name: 'meta description',
    description: '검색 결과에 표시되는 페이지 요약문입니다.',
    severity: 'warning',
    enabled: true,
    source: 'dom',
    appliesTo: '<head> 의 meta[name="description"]',
    exceptions: '검색 노출이 필요 없는 페이지(관리자, 이벤트 내부 페이지)에서는 필수가 아닙니다.',
    guide: { summary: '페이지 내용을 80~160자 정도로 요약해 작성합니다.', after: '<meta name="description" content="연회비, 혜택, 신청 방법을 한눈에 확인하세요.">' },
    references: ['Google 검색 센터 — 메타 설명'],
  },
  (ctx) => {
    const metas = ctx.$dom('meta[name="description" i]');
    if (metas.length === 0) return found([{ message: 'meta description 이 없습니다.' }]);
    if (!(metas.first().attr('content') ?? '').trim()) return found([occ(ctx.$dom, metas.get(0), { message: 'meta description 의 content 가 비어 있습니다.' })]);
    return pass();
  },
);

const OG_REQUIRED = ['og:title', 'og:description', 'og:image', 'og:url'];

const openGraph = defineRule(
  {
    ruleId: 'seo/open-graph',
    category: 'seo',
    name: 'Open Graph 설정',
    description: 'SNS·메신저에 링크를 공유할 때 표시되는 제목, 설명, 이미지 정보입니다.',
    severity: 'info',
    enabled: true,
    source: 'dom',
    appliesTo: `<head> 의 meta[property] 중 ${OG_REQUIRED.join(', ')}`,
    exceptions: '공유될 일이 없는 페이지에서는 필수가 아니므로 권장사항으로 분류합니다.',
    guide: {
      summary: '공유 미리보기에 필요한 기본 Open Graph 태그를 추가합니다.',
      after: '<meta property="og:title" content="페이지 제목">\n<meta property="og:description" content="페이지 설명">\n<meta property="og:image" content="https://example.com/og.png">\n<meta property="og:url" content="https://example.com/page">',
    },
    references: ['The Open Graph protocol (ogp.me)'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const occurrences: Occurrence[] = [];
    for (const prop of OG_REQUIRED) {
      const el = $(`meta[property="${prop}"], meta[name="${prop}"]`).first();
      if (el.length === 0) occurrences.push({ message: `${prop} 이 없습니다.` });
      else if (!(el.attr('content') ?? '').trim()) occurrences.push(occ($, el.get(0), { message: `${prop} 의 content 가 비어 있습니다.` }));
      else if (prop === 'og:image' && !/^https?:\/\//i.test(el.attr('content')!.trim())) {
        occurrences.push(occ($, el.get(0), { message: 'og:image 는 절대 경로(https://…)여야 합니다.' }));
      }
    }
    return found(occurrences);
  },
);

const canonical = defineRule(
  {
    ruleId: 'seo/canonical',
    category: 'seo',
    name: 'canonical 설정',
    description: '같은 내용이 여러 주소로 접근될 때 대표 주소를 검색엔진에 알려 줍니다.',
    severity: 'info',
    enabled: true,
    source: 'dom',
    appliesTo: '<head> 의 link[rel="canonical"]',
    exceptions: '누락은 권장사항이지만, 여러 개 선언되었거나 값이 비어 있으면 주의로 표시합니다.',
    guide: { summary: '대표 주소를 절대 경로로 한 번만 선언합니다.', after: '<link rel="canonical" href="https://example.com/page">' },
    references: ['Google 검색 센터 — 표준 URL 지정', 'RFC 6596 The Canonical Link Relation'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const links = $('link[rel="canonical" i]');
    if (links.length === 0) return found([{ message: 'canonical 링크가 없습니다.' }]);
    if (links.length > 1) {
      return { occurrences: links.toArray().map((el) => occ($, el, { message: `canonical 이 ${links.length}개 선언되어 있습니다.` })), override: { severity: 'warning' } };
    }
    const href = (links.attr('href') ?? '').trim();
    if (!href) return { occurrences: [occ($, links.get(0), { message: 'canonical 의 href 가 비어 있습니다.' })], override: { severity: 'warning' } };
    return pass(`canonical: ${truncate(href, 120)}`);
  },
);

const robots = defineRule(
  {
    ruleId: 'seo/robots',
    category: 'seo',
    name: 'robots 설정',
    description: 'meta robots 의 noindex/nofollow/none 설정은 검색 노출을 막습니다. 의도된 설정인지 확인이 필요합니다.',
    severity: 'warning',
    enabled: true,
    source: 'dom',
    appliesTo: '<head> 의 meta[name="robots"], meta[name="googlebot"]',
    exceptions: 'robots 메타가 없으면 기본값(index, follow)이므로 통과입니다. 의도 여부는 자동으로 알 수 없어 "수동 확인"으로 표시합니다. robots.txt 와 X-Robots-Tag 헤더는 검사하지 않습니다.',
    guide: { summary: '검색 노출이 필요한 페이지라면 noindex 를 제거합니다.', before: '<meta name="robots" content="noindex, nofollow">', after: '<meta name="robots" content="index, follow">' },
    references: ['Google 검색 센터 — robots 메타 태그'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const occurrences: Occurrence[] = [];
    $('meta[name="robots" i], meta[name="googlebot" i]').each((_, el) => {
      const content = ($(el).attr('content') ?? '').toLowerCase();
      if (/noindex|nofollow|none/.test(content)) occurrences.push(occ($, el, { message: `검색 노출을 제한하는 설정입니다: "${content}"` }));
    });
    if (occurrences.length === 0) return pass();
    return { status: 'manual', occurrences, cause: '검색 노출 제한 설정이 있습니다. 운영 페이지에 의도된 설정인지 확인하세요.' };
  },
);

const favicon = defineRule(
  {
    ruleId: 'seo/favicon',
    category: 'seo',
    name: 'favicon 설정',
    description: '브라우저 탭과 즐겨찾기, 검색 결과에 표시되는 아이콘입니다.',
    severity: 'info',
    enabled: true,
    source: 'dom',
    appliesTo: '<head> 의 link[rel~="icon"] 및 /favicon.ico 요청 결과',
    exceptions: '<link rel="icon"> 이 없어도 /favicon.ico 가 정상 응답하면 통과합니다.',
    guide: { summary: '<head> 에 favicon 링크를 선언합니다.', after: '<link rel="icon" href="/favicon.ico" sizes="32x32">\n<link rel="icon" href="/icon.svg" type="image/svg+xml">' },
    references: ['HTML Living Standard §4.6.7.8 Link type "icon"', 'Google 검색 센터 — 파비콘'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const icons = $('link[rel~="icon" i], link[rel="shortcut icon" i], link[rel="apple-touch-icon" i]');
    const net = ctx.snapshot.network;
    if (icons.length > 0) {
      const failed: Occurrence[] = [];
      icons.each((_, el) => {
        const href = ($(el).attr('href') ?? '').trim();
        if (!href) return void failed.push(occ($, el, { message: 'favicon 링크의 href 가 비어 있습니다.' }));
        try {
          const abs = new URL(href, ctx.finalUrl).toString();
          const entry = net.find((e) => e.url === abs);
          if (entry && entry.status !== null && entry.status >= 400) failed.push(occ($, el, { url: abs, message: `favicon 파일을 불러오지 못했습니다 (HTTP ${entry.status}).` }));
        } catch {
          /* data: 등 */
        }
      });
      return found(failed);
    }
    const fallback = net.find((e) => /\/favicon\.ico(\?|$)/i.test(e.url));
    if (fallback && fallback.status !== null && fallback.status < 400) return pass('<link rel="icon"> 은 없지만 /favicon.ico 가 제공됩니다.');
    return found([{ message: '<link rel="icon"> 선언이 없습니다.' + (fallback ? ` /favicon.ico 도 응답하지 않습니다 (HTTP ${fallback.status ?? '실패'}).` : '') }]);
  },
);

const h1 = defineRule(
  {
    ruleId: 'seo/h1',
    category: 'seo',
    name: 'h1 제목 구조',
    description: '페이지의 주제를 나타내는 <h1> 이 하나 있어야 검색엔진과 보조기기가 문서 구조를 이해하기 쉽습니다.',
    severity: 'warning',
    enabled: true,
    source: 'dom',
    appliesTo: '렌더링 DOM 의 <h1>',
    exceptions: '<h1> 이 여러 개인 경우는 HTML 표준상 허용되므로 권장사항으로 표시합니다. 단계 건너뜀은 HTML 구조의 "heading 계층 구조" 항목에서 검사합니다.',
    guide: { summary: '페이지의 대표 제목 하나를 <h1> 으로 마크업합니다.', before: '<div class="page-title">이용 안내</div>', after: '<h1 class="page-title">이용 안내</h1>' },
    references: ['Google 검색 센터 — 제목 태그 사용', 'WCAG 2.2 2.4.6 Headings and Labels (AA)'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const list = $('h1').filter((_, el) => $(el).closest('[hidden], template').length === 0);
    if (list.length === 0) return found([{ message: '<h1> 이 없습니다.' }]);
    if (list.length > 1) {
      return { occurrences: list.toArray().map((el) => occ($, el, { message: `<h1> 이 ${list.length}개 있습니다.` })), override: { severity: 'info' } };
    }
    if (!list.text().trim() && list.find('img[alt]').length === 0) return found([occ($, list.get(0), { message: '<h1> 의 내용이 비어 있습니다.' })]);
    return pass();
  },
);

export const seoRules: Rule[] = [title, description, openGraph, canonical, robots, favicon, h1];
