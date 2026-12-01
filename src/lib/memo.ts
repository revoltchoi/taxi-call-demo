import type { PassengerMemos, User } from '../types/taxi';

/** 기사 전용 단골 승객 메모 저장 키 (기사 브라우저 localStorage) */
export const MEMO_STORAGE_KEY = 'taxi-call-demo:driver-memos';

/** 메모 길이 상한 */
export const MEMO_MAX_LENGTH = 300;

/** 승객을 구분하는 키 — 승객 ID 우선, 없으면 연락처 숫자 */
export function memoKeyFor(user?: User | null): string | null {
  if (!user) return null;
  const id = (user.id ?? '').trim();
  if (id) return `id:${id}`;
  const digits = (user.phone ?? '').replace(/\D/g, '');
  return digits ? `tel:${digits}` : null;
}

/** 해당 승객의 메모 (없으면 빈 문자열) */
export function memoForUser(memos: PassengerMemos, user?: User | null): string {
  const key = memoKeyFor(user);
  if (!key) return '';
  return memos[key] ?? '';
}

/** 메모 기록·삭제 (빈 문자열이면 키 삭제) */
export function withMemo(memos: PassengerMemos, key: string, text: string): PassengerMemos {
  const next = { ...memos };
  const trimmed = text.trim().slice(0, MEMO_MAX_LENGTH);
  if (trimmed) next[key] = trimmed;
  else delete next[key];
  return next;
}

/** localStorage 에 저장된 기사 메모 (없거나 깨졌으면 {}) */
export function readStoredMemos(): PassengerMemos {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(MEMO_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: PassengerMemos = {};
    Object.entries(parsed as Record<string, unknown>).forEach(([key, value]) => {
      if (typeof value === 'string' && value.trim()) {
        result[key] = value.trim().slice(0, MEMO_MAX_LENGTH);
      }
    });
    return result;
  } catch {
    return {};
  }
}

/** 기사 메모 저장 */
export function writeStoredMemos(memos: PassengerMemos): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (Object.keys(memos).length === 0) {
      localStorage.removeItem(MEMO_STORAGE_KEY);
      return;
    }
    localStorage.setItem(MEMO_STORAGE_KEY, JSON.stringify(memos));
  } catch {
    /* 저장 실패(사생활 보호 모드 등)는 무시 — 이번 세션에서만 유지 */
  }
}
