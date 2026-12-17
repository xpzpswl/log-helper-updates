/** D. CSS 및 반응형 검수 규칙 */
import type { Occurrence } from '../../../../../shared/types.ts';
import type { ElementRef } from '../../collector/types.ts';
import { defineRule, mergeAcrossViewports, occ } from '../helpers.ts';
import { found, manual, pass, skipped, type Rule, type RuleContext } from '../types.ts';

const NO_VIEWPORTS = '해상도별 수집 결과가 없습니다.';
type Item = { viewport: number; ref: ElementRef; message?: string };

function widthsLabel(o: Occurrence): Occurrence {
  return o;
}

const viewportMeta = defineRule(
  {
    ruleId: 'responsive/viewport-meta',
    category: 'responsive',
    name: 'viewport 설정',
    description: '<meta name="viewport"> 가 없으면 모바일 브라우저가 데스크톱 너비(약 980px)로 렌더링한 뒤 축소해 보여 줍니다.',
    severity: 'error',
    enabled: true,
    source: 'dom',
    appliesTo: '<head> 의 meta[name="viewport"]',
    exceptions: '확대 제한(user-scalable=no, maximum-scale)은 접근성(axe-core meta-viewport) 항목에서 보고합니다.',
    guide: { summary: '<head> 에 viewport 메타 태그를 추가합니다.', after: '<meta name="viewport" content="width=device-width, initial-scale=1">' },
    references: ['CSS Viewport Module', 'MDN — Viewport meta tag', 'WCAG 2.2 1.4.10 Reflow (AA)'],
  },
  (ctx) => {
    const $ = ctx.$dom;
    const meta = $('meta[name="viewport" i]').first();
    if (meta.length === 0) return found([{ message: '<meta name="viewport"> 가 없습니다.' }]);
    const content = (meta.attr('content') ?? '').toLowerCase();
    if (!/width\s*=\s*device-width/.test(content) && !/initial-scale/.test(content)) {
      return found([occ($, meta.get(0), { message: `viewport 에 width=device-width 설정이 없습니다 (content="${content}").` })]);
    }
    return pass();
  },
);

function collect(ctx: RuleContext, pick: (v: RuleContext['snapshot']['viewports'][number]) => Item[]): Item[] {
  return ctx.snapshot.viewports.flatMap(pick);
}

const horizontalScroll = defineRule(
  {
    ruleId: 'responsive/horizontal-scroll',
    category: 'responsive',
    name: '가로 스크롤 발생',
    description: '문서 너비가 화면 너비보다 커서 페이지 전체에 가로 스크롤이 생기는 해상도를 찾고, 원인이 되는 요소를 표시합니다.',
    severity: 'error',
    enabled: true,
    source: 'viewport',
    appliesTo: '320 / 375 / 390 / 768 / 1280 / 1920px 각 해상도의 문서 전체',
    exceptions: '캐러셀·탭 메뉴처럼 overflow 가 hidden/auto/scroll 인 컨테이너 내부 요소, 숨김 요소, aria-hidden 영역은 원인에서 제외합니다.',
    guide: {
      summary: '원인 요소의 고정 너비를 max-width: 100% 등 유동 값으로 바꾸거나, 미디어쿼리로 해당 해상도의 레이아웃을 조정합니다.',
      before: '.banner { width: 1200px; }',
      after: '.banner { width: 100%; max-width: 1200px; }',
    },
    references: ['WCAG 2.2 1.4.10 Reflow (AA)', 'KWCAG 2.2 — 반응형 웹 콘텐츠'],
  },
  (ctx) => {
    if (ctx.snapshot.viewports.length === 0) return skipped(NO_VIEWPORTS);
    const bad = ctx.snapshot.viewports.filter((v) => v.horizontalScroll);
    if (bad.length === 0) return pass('모든 해상도에서 가로 스크롤이 발생하지 않았습니다.');
    const occurrences = mergeAcrossViewports(
      bad.flatMap((v) => v.overflowing.map((ref) => ({ viewport: v.width, ref, message: `화면 오른쪽으로 ${ref.overflowRight}px 넘칩니다 (${v.width}px 기준).` }))),
    );
    for (const v of bad) {
      if (v.overflowing.length === 0) {
        occurrences.push({ viewports: [v.width], message: `문서 너비 ${v.scrollWidth}px 가 화면 너비 ${v.clientWidth}px 보다 큽니다. 원인 요소를 특정하지 못했습니다 (margin, 음수 위치, 의사 요소일 수 있음).` });
      }
    }
    return found(occurrences.map(widthsLabel), `${bad.map((v) => `${v.width}px`).join(', ')} 해상도에서 가로 스크롤이 발생합니다.`);
  },
);

const offscreen = defineRule(
  {
    ruleId: 'responsive/offscreen-element',
    category: 'responsive',
    name: '화면 영역을 벗어난 요소',
    description: '요소의 일부가 화면 좌우 바깥으로 나가 잘려 보이는 경우입니다 (가로 스크롤은 생기지 않지만 내용이 보이지 않음).',
    severity: 'warning',
    enabled: true,
    source: 'viewport',
    appliesTo: '각 해상도에서 화면에 보이는 요소',
    exceptions: '완전히 화면 밖에 있는 요소(오프캔버스 메뉴, 숨김 텍스트), overflow 컨테이너 내부 요소(캐러셀)는 제외합니다.',
    guide: { summary: '요소의 위치/너비를 화면 안으로 조정합니다. body 의 overflow-x: hidden 으로 넘침을 가리고 있지 않은지 확인합니다.', before: 'body { overflow-x: hidden; }\n.title { width: 420px; }', after: '.title { max-width: 100%; }' },
    references: ['WCAG 2.2 1.4.10 Reflow (AA)'],
  },
  (ctx) => {
    if (ctx.snapshot.viewports.length === 0) return skipped(NO_VIEWPORTS);
    const items = collect(ctx, (v) =>
      v.offscreen.map((ref) => ({
        viewport: v.width,
        ref,
        message: ref.overflowLeft > 0 ? `화면 왼쪽으로 ${ref.overflowLeft}px 벗어났습니다.` : `화면 오른쪽으로 ${ref.overflowRight}px 벗어나 잘립니다.`,
      })),
    );
    return found(mergeAcrossViewports(items));
  },
);

const clipped = defineRule(
  {
    ruleId: 'responsive/clipped-content',
    category: 'responsive',
    name: '콘텐츠 잘림 의심',
    description: 'overflow: hidden 인 요소 안의 텍스트가 영역보다 커서 일부가 보이지 않을 가능성이 있습니다.',
    severity: 'warning',
    enabled: true,
    source: 'viewport',
    appliesTo: '각 해상도에서 텍스트를 직접 포함하고 overflow 가 hidden/clip 인 요소',
    exceptions: 'text-overflow: ellipsis, line-clamp 로 의도한 말줄임과 스크롤 영역(auto/scroll)은 제외합니다. 4px 이하의 차이는 무시합니다. 의도된 디자인일 수 있어 "수동 확인"으로 표시합니다.',
    guide: { summary: '고정 높이를 min-height 로 바꾸거나, 말줄임이 의도라면 text-overflow: ellipsis 를 명시합니다.', before: '.card-title { height: 40px; overflow: hidden; }', after: '.card-title { min-height: 40px; }' },
    references: ['WCAG 2.2 1.4.4 Resize Text (AA)', 'WCAG 2.2 1.4.12 Text Spacing (AA)'],
  },
  (ctx) => {
    if (ctx.snapshot.viewports.length === 0) return skipped(NO_VIEWPORTS);
    const items = collect(ctx, (v) =>
      v.clipped.map((ref) => ({
        viewport: v.width,
        ref,
        message: `내용이 영역보다 ${[ref.hiddenX ? `가로 ${ref.hiddenX}px` : '', ref.hiddenY ? `세로 ${ref.hiddenY}px` : ''].filter(Boolean).join(', ')} 더 큽니다.`,
      })),
    );
    return manual(mergeAcrossViewports(items), '텍스트가 잘렸을 가능성이 있는 요소입니다. 스크린샷에서 실제로 잘렸는지 확인하세요.');
  },
);

const overlap = defineRule(
  {
    ruleId: 'responsive/overlap',
    category: 'responsive',
    name: '요소 간 겹침 의심',
    description: '텍스트 또는 조작 요소끼리 화면에서 30% 이상 겹쳐 있어 내용이 가려지거나 클릭이 어려울 수 있습니다.',
    severity: 'warning',
    enabled: true,
    source: 'viewport',
    appliesTo: '각 해상도에서 화면에 보이는 텍스트 요소와 링크·버튼·입력 요소',
    exceptions: '부모-자식 관계, 고정(fixed/sticky) 요소, label 과 입력 요소의 겹침은 제외합니다. 배지·오버레이처럼 의도된 겹침일 수 있어 "수동 확인"으로 표시합니다.',
    guide: { summary: '고정 높이/절대 위치 대신 문서 흐름에 맞는 레이아웃(flex, grid)을 사용해 내용이 늘어나도 겹치지 않게 합니다.', before: '.price { position: absolute; top: 20px; }', after: '.info { display: flex; flex-direction: column; gap: 8px; }' },
    references: ['WCAG 2.2 1.4.10 Reflow (AA)', 'WCAG 2.2 1.4.12 Text Spacing (AA)'],
  },
  (ctx) => {
    if (ctx.snapshot.viewports.length === 0) return skipped(NO_VIEWPORTS);
    const items = collect(ctx, (v) =>
      v.overlaps.map(({ a, b }) => ({ viewport: v.width, ref: a, message: `다음 요소와 겹칩니다: ${b.selector}` })),
    );
    return manual(mergeAcrossViewports(items), '서로 겹쳐 보이는 요소입니다. 스크린샷에서 실제로 가려지는지 확인하세요.');
  },
);

const smallTarget = defineRule(
  {
    ruleId: 'responsive/small-tap-target',
    category: 'responsive',
    name: '지나치게 작은 클릭 영역',
    description: '모바일·태블릿 해상도에서 링크·버튼의 크기가 24×24px 보다 작으면 터치로 정확히 누르기 어렵습니다.',
    severity: 'warning',
    enabled: true,
    source: 'viewport',
    appliesTo: '768px 이하 해상도에서 화면에 보이는 링크, 버튼, 입력 요소',
    exceptions: 'WCAG 2.5.8 예외를 따릅니다. 문장·코드 블록 안의 인라인 대상, label 이 연결된 체크박스·라디오, 그리고 간격 예외(대상 중심의 지름 24px 원이 다른 대상이나 다른 작은 대상의 원과 겹치지 않음)는 제외합니다. 프로필 옵션 minSize 로 기준을 24보다 낮출 수 있습니다(수집 기준이 24px 이라 더 높게는 설정되지 않습니다).',
    guide: { summary: 'padding 또는 min-width/min-height 로 터치 영역을 24px 이상(권장 44px)으로 넓힙니다.', before: '.btn-close { width: 16px; height: 16px; }', after: '.btn-close { width: 16px; height: 16px; padding: 14px; box-sizing: content-box; }' },
    references: ['WCAG 2.2 2.5.8 Target Size (Minimum) (AA)', 'WCAG 2.2 2.5.5 Target Size (Enhanced) (AAA)'],
  },
  (ctx) => {
    const vps = ctx.snapshot.viewports.filter((v) => v.width <= 768);
    if (vps.length === 0) return skipped(NO_VIEWPORTS);
    const min = Number(ctx.options.minSize ?? 24);
    const items = vps.flatMap((v) =>
      v.smallTargets
        .filter((t) => t.width < min || t.height < min)
        .map((ref) => ({ viewport: v.width, ref, message: `터치 영역 ${ref.width}×${ref.height}px (최소 ${min}×${min}px 필요). 주변 대상과 간격도 부족합니다${ref.near ? `: ${ref.near}` : ''}` })),
    );
    return found(mergeAcrossViewports(items));
  },
);

export const responsiveRules: Rule[] = [viewportMeta, horizontalScroll, offscreen, clipped, overlap, smallTarget];
