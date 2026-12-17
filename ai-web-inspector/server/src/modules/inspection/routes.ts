import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { CATEGORIES, VIEWPORTS, type ComparisonResponse, type MetaResponse } from '../../../../shared/types.ts';
import { toCsv, toHtml, toJson } from '../report/report.ts';
import { listProfiles } from '../rules/profiles.ts';
import { allRules, customRuleErrors } from '../rules/registry.ts';
import { screenshotDir } from '../storage/db.ts';
import { cancelInspection, deleteInspection, getComparison, getInspection, startBatch, listInspections, RequestError, startInspection } from './service.ts';

export const apiRouter = Router();
const ID = /^[0-9a-f-]{36}$/;

function withInspection(req: Request, res: Response) {
  const id = String(req.params.id);
  const inspection = ID.test(id) ? getInspection(id) : null;
  if (!inspection) res.status(404).json({ error: '검수 기록을 찾을 수 없습니다.' });
  return inspection;
}

apiRouter.get('/meta', (_req, res) => {
  const meta: MetaResponse = {
    categories: CATEGORIES,
    viewports: VIEWPORTS,
    profiles: listProfiles(),
    rules: allRules.map((r) => r.meta),
    customRuleErrors,
  };
  res.json(meta);
});

apiRouter.get('/inspections', (_req, res) => {
  res.json(listInspections());
});

apiRouter.post('/inspections', async (req, res) => {
  const inspection = await startInspection(req.body ?? {});
  res.status(202).json(inspection);
});

apiRouter.post('/inspections/batch', async (req, res) => {
  res.status(202).json(await startBatch(req.body ?? {}));
});

apiRouter.get('/inspections/:id', (req, res) => {
  const inspection = withInspection(req, res);
  if (inspection) res.json(inspection);
});

apiRouter.get('/inspections/:id/compare', (req, res) => {
  const id = String(req.params.id);
  const baseId = typeof req.query.base === 'string' && req.query.base ? req.query.base : undefined;
  if (!ID.test(id) || (baseId !== undefined && !ID.test(baseId))) return void res.status(404).json({ error: '검수 기록을 찾을 수 없습니다.' });
  const result = getComparison(id, baseId);
  if (!result) return void res.status(404).json({ error: '검수 기록을 찾을 수 없습니다.' });
  res.json(result);
});

apiRouter.post('/inspections/:id/cancel', (req, res) => {
  const inspection = withInspection(req, res);
  if (!inspection) return;
  res.json({ cancelled: cancelInspection(inspection.id) });
});

apiRouter.delete('/inspections/:id', async (req, res) => {
  const inspection = withInspection(req, res);
  if (!inspection) return;
  await deleteInspection(inspection.id);
  res.status(204).end();
});

apiRouter.get('/inspections/:id/screenshots/:width', (req, res) => {
  const inspection = withInspection(req, res);
  if (!inspection) return;
  const width = Number(req.params.width);
  if (!inspection.screenshots?.some((s) => s.viewport === width)) return void res.status(404).json({ error: '스크린샷이 없습니다.' });
  const file = path.join(screenshotDir(inspection.id), `${width}.jpg`);
  if (!fs.existsSync(file)) return void res.status(404).json({ error: '스크린샷 파일이 없습니다.' });
  res.set('Cache-Control', 'private, max-age=86400').type('jpeg').sendFile(file);
});

apiRouter.get('/inspections/:id/report.:format', (req, res) => {
  const inspection = withInspection(req, res);
  if (!inspection) return;
  const name = `inspection-${inspection.createdAt.slice(0, 19).replace(/[:T]/g, '-')}`;
  const download = req.query.download !== '0';
  // 같은 주소의 이전 검수가 있으면 비교 결과를 함께 담는다 (?base=<id> 로 비교 대상 지정)
  const baseId = typeof req.query.base === 'string' && ID.test(req.query.base) ? req.query.base : undefined;
  let comparison: ComparisonResponse | null = null;
  if (inspection.status === 'completed') {
    try {
      comparison = getComparison(inspection.id, baseId);
    } catch {
      comparison = null;
    }
  }
  switch (req.params.format) {
    case 'json':
      res.set('Content-Disposition', `attachment; filename="${name}.json"`).type('application/json').send(toJson(inspection, comparison));
      break;
    case 'csv':
      res.set('Content-Disposition', `attachment; filename="${name}.csv"`).type('text/csv; charset=utf-8').send(toCsv(inspection));
      break;
    case 'html':
      // 보고서에는 검수 대상에서 가져온 문자열이 들어가므로 스크립트 실행을 막는다
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      if (download) res.set('Content-Disposition', `attachment; filename="${name}.html"`);
      res.type('html').send(toHtml(inspection, comparison));
      break;
    default:
      res.status(404).json({ error: '지원하지 않는 보고서 형식입니다.' });
  }
});

export function apiErrorHandler(err: unknown, _req: Request, res: Response, _next: unknown): void {
  if (err instanceof RequestError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if ((err as any)?.type === 'entity.parse.failed' || (err as any)?.type === 'entity.too.large') {
    res.status(400).json({ error: '요청 본문이 올바르지 않습니다.' });
    return;
  }
  console.error('[api]', err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
}
