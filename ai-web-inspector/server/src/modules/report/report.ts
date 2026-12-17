/** 검수 결과 보고서: JSON / CSV / 인쇄용 HTML */
import { CATEGORIES, COMPARISON_CHANGE_LABEL, RULE_SOURCE_LABEL, STATUS_LABEL, type ComparisonResponse, type Inspection, type RuleResult } from '../../../../shared/types.ts';

const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

/** comparison 을 주면 이전 검수와의 비교 결과를 함께 담는다 */
export function toJson(inspection: Inspection, comparison: ComparisonResponse | null = null): string {
  return JSON.stringify(comparison?.base ? { ...inspection, comparison } : inspection, null, 2);
}

function comparisonHtml(c: ComparisonResponse | null): string {
  if (!c?.base) return '';
  const st = (s: RuleResult['status'] | null, n: number) => (s ? `${STATUS_LABEL[s]}${n > 0 ? ` ${n}건` : ''}` : '없음');
  const delta = c.scoreDelta === null ? '' : ` (${c.scoreDelta > 0 ? '+' : ''}${c.scoreDelta})`;
  const rows = c.rules
    .map(
      (r) => `<tr><td>${esc(COMPARISON_CHANGE_LABEL[r.change])}</td><td>${esc(r.name)} <span class="meta">${esc(r.ruleId)}</span></td><td>${esc(st(r.before, r.beforeCount))} → ${esc(st(r.after, r.afterCount))}</td></tr>`,
    )
    .join('');
  return `<h2>이전 검수와 비교 <small>${esc(new Date(c.base.createdAt).toLocaleString('ko-KR'))} 검수 대비</small></h2>
<p>점수 ${esc(c.base.summary?.score ?? '-')} → ${esc(c.target.summary?.score ?? '-')}${esc(delta)} · 변화 없는 항목 ${c.unchangedCount}개</p>
${c.notes.map((n) => `<p class="meta">※ ${esc(n)}</p>`).join('')}
${rows ? `<table><tr><th>변화</th><th style="width:auto">항목</th><th>이전 → 이번</th></tr>${rows}</table>` : '<p class="meta">이전 검수와 결과가 같습니다.</p>'}`;
}

function csvCell(value: unknown): string {
  let text = value === undefined || value === null ? '' : String(value);
  // 스프레드시트 수식 주입 방지
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(inspection: Inspection): string {
  const header = ['카테고리', '등급', '규칙 ID', '제목', '판정 사유', '메시지', 'CSS Selector', '줄', '해상도', 'URL', '대상 HTML', '수정 방법', '관련 기준'];
  const rows: string[] = [header.map(csvCell).join(',')];
  for (const r of inspection.results ?? []) {
    const base = [categoryLabel(r.category), STATUS_LABEL[r.status], r.ruleId, r.name, r.cause];
    const tail = [r.guide.summary, r.references.join(' / ')];
    if (r.occurrences.length === 0) {
      rows.push([...base, '', '', '', '', '', '', ...tail].map(csvCell).join(','));
      continue;
    }
    for (const o of r.occurrences) {
      rows.push([...base, o.message, o.selector, o.line, (o.viewports ?? []).join(' '), o.url, o.html, ...tail].map(csvCell).join(','));
    }
  }
  return '\uFEFF' + rows.join('\r\n') + '\r\n'; // BOM: Excel 한글 깨짐 방지
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function resultHtml(r: RuleResult): string {
  const occ = r.occurrences
    .map(
      (o) => `<li>
        ${o.message ? `<div>${esc(o.message)}</div>` : ''}
        <div class="meta">${[o.line ? `원본 ${o.line}번째 줄` : '', o.viewports?.length ? `해상도 ${o.viewports.join(', ')}px` : '', o.selector ? `selector: ${esc(o.selector)}` : ''].filter(Boolean).join(' · ')}</div>
        ${o.url ? `<div class="meta url">${esc(o.url)}</div>` : ''}
        ${o.html ? `<pre>${esc(o.html)}</pre>` : ''}
      </li>`,
    )
    .join('');
  const more = r.occurrenceCount > r.occurrences.length ? `<p class="meta">외 ${r.occurrenceCount - r.occurrences.length}건 생략</p>` : '';
  return `<section class="result">
    <h3><span class="badge ${r.status}">${STATUS_LABEL[r.status]}</span> ${esc(r.name)} <small>${esc(r.ruleId)} · ${RULE_SOURCE_LABEL[r.source]}</small></h3>
    <p>${esc(r.cause)}</p>
    ${occ ? `<ol>${occ}</ol>${more}` : ''}
    <p><strong>권장 수정 방법</strong> ${esc(r.guide.summary)}</p>
    ${r.guide.before ? `<div class="fix"><div><em>수정 전</em><pre>${esc(r.guide.before)}</pre></div>${r.guide.after ? `<div><em>수정 후</em><pre>${esc(r.guide.after)}</pre></div>` : ''}</div>` : r.guide.after ? `<div class="fix"><div><em>예시</em><pre>${esc(r.guide.after)}</pre></div></div>` : ''}
    <p class="meta">관련 기준: ${esc(r.references.join(' / '))}</p>
  </section>`;
}

export function toHtml(inspection: Inspection, comparison: ComparisonResponse | null = null): string {
  const s = inspection.summary;
  const results = inspection.results ?? [];
  const issues = results.filter((r) => ['error', 'warning', 'info', 'manual'].includes(r.status));
  const order = { error: 0, warning: 1, manual: 2, info: 3, pass: 4, skipped: 5 } as const;
  const sections = CATEGORIES.filter((c) => inspection.categories.includes(c.id))
    .map((c) => {
      const list = issues.filter((r) => r.category === c.id).sort((a, b) => order[a.status] - order[b.status]);
      const passed = results.filter((r) => r.category === c.id && r.status === 'pass');
      return `<h2>${esc(c.label)} <small>문제 ${list.length}건 · 통과 ${passed.length}건</small></h2>
        ${list.map(resultHtml).join('') || '<p class="meta">발견된 문제가 없습니다.</p>'}
        ${passed.length ? `<details><summary>통과 항목 ${passed.length}건</summary><ul>${passed.map((p) => `<li>${esc(p.name)} <span class="meta">${esc(p.ruleId)}</span></li>`).join('')}</ul></details>` : ''}`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>웹 검수 보고서 - ${esc(inspection.url)}</title>
<style>
  body { font-family: -apple-system, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color: #1f2937; margin: 0 auto; max-width: 960px; padding: 32px 24px; line-height: 1.55; font-size: 14px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 32px 0 8px; padding-bottom: 6px; border-bottom: 2px solid #1f2937; }
  h3 { font-size: 14px; margin: 0 0 6px; } small { font-weight: 400; color: #6b7280; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; } th, td { border: 1px solid #d1d5db; padding: 6px 10px; text-align: left; } th { background: #f3f4f6; width: 150px; }
  .summary { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; } .summary div { border: 1px solid #d1d5db; padding: 8px 14px; min-width: 90px; }
  .summary b { display: block; font-size: 20px; }
  .result { border: 1px solid #d1d5db; padding: 12px 14px; margin: 10px 0; break-inside: avoid; }
  .badge { display: inline-block; padding: 1px 8px; border-radius: 3px; font-size: 12px; color: #fff; background: #6b7280; }
  .badge.error { background: #b91c1c; } .badge.warning { background: #b45309; } .badge.info { background: #1d4ed8; } .badge.manual { background: #6d28d9; } .badge.pass { background: #15803d; }
  pre { background: #f3f4f6; padding: 8px; overflow-x: auto; white-space: pre-wrap; word-break: break-all; font-size: 12px; margin: 4px 0; }
  .meta { color: #6b7280; font-size: 12px; } .url { word-break: break-all; }
  .fix { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } ol { padding-left: 20px; } li { margin-bottom: 8px; }
  @media print { body { padding: 0; } details { display: none; } a { color: inherit; } }
</style>
</head>
<body>
<h1>웹 검수 보고서</h1>
<p class="meta">AI Web Inspector · 규칙 기반 자동 검수 결과입니다. "수동 확인" 항목은 사람이 직접 확인해야 합니다.</p>
<table>
  <tr><th>검수 대상 URL</th><td class="url">${esc(inspection.url)}</td></tr>
  ${inspection.page ? `<tr><th>최종 URL</th><td class="url">${esc(inspection.page.finalUrl)} (HTTP ${esc(inspection.page.httpStatus ?? '-')})</td></tr><tr><th>페이지 제목</th><td>${esc(inspection.page.title)}</td></tr>` : ''}
  <tr><th>검수 일시</th><td>${esc(new Date(inspection.createdAt).toLocaleString('ko-KR'))}</td></tr>
  <tr><th>검수 프로필</th><td>${esc(inspection.profileId)}</td></tr>
  <tr><th>검수 항목</th><td>${esc(inspection.categories.map(categoryLabel).join(', '))}</td></tr>
  ${perfRow(inspection)}
</table>
${
  s
    ? `<div class="summary">
  <div><b>${s.score ?? '-'}</b>종합 점수</div><div><b>${s.total}</b>전체 항목</div><div><b>${s.error}</b>오류</div><div><b>${s.warning}</b>주의</div>
  <div><b>${s.pass}</b>통과</div><div><b>${s.manual}</b>수동 확인</div><div><b>${s.info}</b>권장</div><div><b>${(s.durationMs / 1000).toFixed(1)}초</b>소요 시간</div>
</div>`
    : `<p>검수가 완료되지 않았습니다: ${esc(inspection.error ?? inspection.status)}</p>`
}
${(inspection.notices ?? []).map((n) => `<p class="meta">※ ${esc(n)}</p>`).join('')}
${comparisonHtml(comparison)}
${sections}
</body>
</html>`;
}

function perfRow(inspection: Inspection): string {
  const m = inspection.page?.performance;
  if (!m) return '';
  const sec = (v: number) => `${(v / 1000).toFixed(2)}초`;
  const parts = [
    m.lcp !== null && `LCP ${sec(m.lcp)}`,
    m.cls !== null && `CLS ${m.cls.toFixed(3)}`,
    m.fcp !== null && `FCP ${sec(m.fcp)}`,
    m.ttfb !== null && `TTFB ${sec(m.ttfb)}`,
    `전송량 ${Math.round(m.transferBytes / 1024).toLocaleString()}KB`,
  ].filter(Boolean);
  return `<tr><th>로딩 성능</th><td>${esc(parts.join(' · '))} <span class="meta">(검수 서버 측정값)</span></td></tr>`;
}
