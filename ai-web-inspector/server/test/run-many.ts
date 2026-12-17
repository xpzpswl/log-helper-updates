// 수동 확인용: 여러 URL 을 차례로 검수해 문제 항목을 요약 출력한다.
// npx tsx test/run-many.ts <url> <url> ...   (자세히: --full)
import { getInspection, startInspection } from '../src/modules/inspection/service.ts';

const urls = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const full = process.argv.includes('--full');
for (const url of urls) {
  const { id } = await startInspection({ url });
  let i = getInspection(id)!;
  while (['queued', 'running'].includes(i.status)) {
    await new Promise((r) => setTimeout(r, 500));
    i = getInspection(id)!;
  }
  console.log(`\n===== ${url} → ${i.status} ${i.error ?? ''} score=${i.summary?.score} ${JSON.stringify(i.summary)}`);
  console.log('notices:', i.notices, 'final:', i.page?.finalUrl, 'requests:', i.page?.requestCount);
  for (const r of i.results ?? []) {
    if (r.status === 'pass' || r.status === 'skipped') continue;
    console.log(`[${r.status}] ${r.ruleId} (${r.occurrenceCount}) ${r.cause.slice(0, 120)}`);
    for (const o of r.occurrences.slice(0, full ? 8 : 3)) {
      console.log('    -', [o.viewports?.join('/'), o.message, o.selector, o.url].filter(Boolean).join(' | ').slice(0, 240));
    }
  }
}
process.exit(0);
