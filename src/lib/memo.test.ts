import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  memoForUser,
  memoKeyFor,
  MEMO_MAX_LENGTH,
  MEMO_STORAGE_KEY,
  readStoredMemos,
  withMemo,
  writeStoredMemos,
} from './memo';
import { PASSENGER, PASSENGER_B } from '../data/places';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  get length() {
    return this.map.size;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('단골 승객 메모 키', () => {
  it('승객 ID 로 구분한다', () => {
    expect(memoKeyFor(PASSENGER)).toBe(`id:${PASSENGER.id}`);
    expect(memoKeyFor(PASSENGER_B)).toBe(`id:${PASSENGER_B.id}`);
  });

  it('ID 가 없으면 연락처 숫자로 구분한다', () => {
    expect(memoKeyFor({ id: '', role: 'PASSENGER', name: '손님', phone: '010-1111-2222' })).toBe(
      'tel:01011112222',
    );
    expect(memoKeyFor(null)).toBeNull();
  });
});

describe('메모 조회·저장', () => {
  it('승객별로 따로 보관한다', () => {
    let memos = withMemo({}, memoKeyFor(PASSENGER)!, '정문에서 타요');
    memos = withMemo(memos, memoKeyFor(PASSENGER_B)!, '짐이 많아요');

    expect(memoForUser(memos, PASSENGER)).toBe('정문에서 타요');
    expect(memoForUser(memos, PASSENGER_B)).toBe('짐이 많아요');
    expect(memoForUser(memos, null)).toBe('');
  });

  it('빈 문자열을 저장하면 삭제된다', () => {
    const key = memoKeyFor(PASSENGER)!;
    const memos = withMemo(withMemo({}, key, '메모'), key, '   ');
    expect(memos[key]).toBeUndefined();
    expect(memoForUser(memos, PASSENGER)).toBe('');
  });

  it('앞뒤 공백을 지우고 길이를 제한한다', () => {
    const key = memoKeyFor(PASSENGER)!;
    const memos = withMemo({}, key, `  ${'가'.repeat(MEMO_MAX_LENGTH + 20)}  `);
    expect(memos[key]).toHaveLength(MEMO_MAX_LENGTH);
  });
});

describe('메모 localStorage 저장', () => {
  it('저장 → 다시 읽기', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    const memos = withMemo({}, memoKeyFor(PASSENGER)!, '위례 정문');
    writeStoredMemos(memos);

    expect(readStoredMemos()).toEqual(memos);
    expect(globalThis.localStorage.getItem(MEMO_STORAGE_KEY)).toContain('위례 정문');
  });

  it('빈 기록이면 저장 키를 지운다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    writeStoredMemos({});
    expect(globalThis.localStorage.getItem(MEMO_STORAGE_KEY)).toBeNull();
  });

  it('깨진 값·문자열이 아닌 값은 건너뛴다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    globalThis.localStorage.setItem(MEMO_STORAGE_KEY, '{oops');
    expect(readStoredMemos()).toEqual({});

    globalThis.localStorage.setItem(
      MEMO_STORAGE_KEY,
      JSON.stringify({ 'id:a': '메모', 'id:b': 3, 'id:c': '   ' }),
    );
    expect(readStoredMemos()).toEqual({ 'id:a': '메모' });
  });

  it('localStorage 가 없어도 안전하다', () => {
    expect(readStoredMemos()).toEqual({});
    expect(() => writeStoredMemos({ 'id:a': '메모' })).not.toThrow();
  });
});
