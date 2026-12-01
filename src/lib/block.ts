import type { User } from '../types/taxi';
import { memoKeyFor } from './memo';

/**
 * 기사 전용 '조용한 차단' 목록 저장 키.
 * 차단된 승객에게는 차단 사실을 알리지 않고, 호출·근접 알림이 가지 않습니다.
 */
export const BLOCK_STORAGE_KEY = 'taxi-call-demo:shadow-blocks';

/** 승객이 차단 목록에 있는지 (승객 ID 우선, 없으면 연락처 기준) */
export function isBlockedPassenger(keys: string[], user?: User | null): boolean {
  const key = memoKeyFor(user ?? null);
  return Boolean(key) && keys.includes(key!);
}

/** 차단 추가/해제한 새 목록 */
export function withBlock(keys: string[], user: User | null | undefined, blocked: boolean): string[] {
  const key = memoKeyFor(user ?? null);
  if (!key) return keys;
  const has = keys.includes(key);
  if (blocked === has) return keys;
  return blocked ? [...keys, key] : keys.filter((item) => item !== key);
}

/** localStorage 에 저장된 차단 목록 */
export function readStoredBlocks(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(BLOCK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

/** 차단 목록 저장 (빈 목록이면 키 삭제) */
export function writeStoredBlocks(keys: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (keys.length === 0) {
      localStorage.removeItem(BLOCK_STORAGE_KEY);
      return;
    }
    localStorage.setItem(BLOCK_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    /* 저장 실패는 무시 — 이번 세션에서만 유지 */
  }
}
