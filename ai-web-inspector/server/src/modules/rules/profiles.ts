/**
 * 검수 프로필: 규칙의 활성화 여부·심각도·옵션을 JSON 설정 파일로 덮어쓴다.
 * server/src/profiles/*.json 을 읽으며, extends 로 다른 프로필을 상속할 수 있다.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ProfileInfo, Severity } from '../../../../shared/types.ts';
import { config } from '../../config.ts';
import { allRules } from './registry.ts';
import type { ProfileConfig } from './types.ts';

export const DEFAULT_PROFILE_ID = 'general';
const SEVERITIES: Severity[] = ['error', 'warning', 'info'];

function loadAll(): Map<string, ProfileConfig> {
  const map = new Map<string, ProfileConfig>();
  const known = new Set(allRules.map((r) => r.meta.ruleId));
  for (const file of fs.readdirSync(config.profilesDir).filter((f) => f.endsWith('.json')).sort()) {
    const full = path.join(config.profilesDir, file);
    try {
      const data = JSON.parse(fs.readFileSync(full, 'utf8')) as ProfileConfig;
      if (!data.id || !/^[a-z0-9-]+$/.test(data.id) || !data.name) throw new Error('id(영소문자·숫자·-) 와 name 은 필수입니다.');
      for (const [ruleId, setting] of Object.entries(data.rules ?? {})) {
        if (!known.has(ruleId)) console.warn(`[profile:${data.id}] 알 수 없는 ruleId 를 무시합니다: ${ruleId}`);
        if (setting.severity && !SEVERITIES.includes(setting.severity)) throw new Error(`${ruleId}: 잘못된 severity "${setting.severity}"`);
      }
      map.set(data.id, data);
    } catch (err) {
      console.error(`[profile] ${file} 을(를) 불러오지 못했습니다: ${(err as Error).message}`);
    }
  }
  if (!map.has(DEFAULT_PROFILE_ID)) {
    map.set(DEFAULT_PROFILE_ID, { id: DEFAULT_PROFILE_ID, name: '범용 웹사이트 검수', description: '모든 기본 규칙을 사용합니다.' });
  }
  return map;
}

const profiles = loadAll();

export function listProfiles(): ProfileInfo[] {
  return Array.from(profiles.values())
    .sort((a, b) => (a.id === DEFAULT_PROFILE_ID ? -1 : b.id === DEFAULT_PROFILE_ID ? 1 : a.name.localeCompare(b.name, 'ko')))
    .map(({ id, name, description }) => ({ id, name, description: description ?? '' }));
}

export function hasProfile(id: string): boolean {
  return profiles.has(id);
}

export interface ResolvedRuleSetting {
  enabled?: boolean;
  severity?: Severity;
  options: Record<string, unknown>;
}

/** extends 체인을 따라 규칙별 설정을 병합한다 (자식이 부모를 덮어씀) */
export function resolveProfile(id: string): Map<string, ResolvedRuleSetting> {
  const chain: ProfileConfig[] = [];
  const visited = new Set<string>();
  let cur = profiles.get(id);
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.unshift(cur);
    cur = cur.extends ? profiles.get(cur.extends) : undefined;
  }
  const merged = new Map<string, ResolvedRuleSetting>();
  for (const profile of chain) {
    for (const [ruleId, setting] of Object.entries(profile.rules ?? {})) {
      const prev = merged.get(ruleId) ?? { options: {} };
      merged.set(ruleId, {
        enabled: setting.enabled ?? prev.enabled,
        severity: setting.severity ?? prev.severity,
        options: { ...prev.options, ...(setting.options ?? {}) },
      });
    }
  }
  return merged;
}
