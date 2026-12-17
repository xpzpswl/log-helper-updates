// 수동 확인용: npx tsx test/run-once.ts <url>  (결과 요약을 콘솔에 출력)
import { startFixturesServer } from '../src/fixtures-server.ts';
import { getInspection, startInspection } from '../src/modules/inspection/service.ts';

const url = process.argv[2] ?? 'http://127.0.0.1:4100/bad/';
const fixtures = url.includes('127.0.0.1:4100') ? await startFixturesServer(4100) : null;
const { id } = await startInspection({ url });
for (;;) {
  const i = getInspection(id)!;
  if (!['queued', 'running'].includes(i.status)) {
    console.log(i.status, i.error ?? '', JSON.stringify(i.summary), JSON.stringify(i.page), i.notices);
    for (const r of i.results ?? []) {
      if (r.status === 'pass' && !process.argv.includes('--all')) continue;
      console.log(`\n[${r.status}] ${r.ruleId} — ${r.name} (${r.occurrenceCount}) :: ${r.cause}`);
      for (const o of r.occurrences.slice(0, process.argv.includes('--full') ? 50 : 4)) {
        console.log('   -', [o.line ? `L${o.line}` : '', o.viewports?.join('/') ?? '', o.message ?? '', o.selector ?? '', o.url ?? ''].filter(Boolean).join(' | ').slice(0, 260));
      }
    }
    break;
  }
  await new Promise((r) => setTimeout(r, 300));
}
fixtures?.close();
process.exit(0);
