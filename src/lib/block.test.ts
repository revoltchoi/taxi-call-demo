import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BLOCK_STORAGE_KEY,
  isBlockedPassenger,
  readStoredBlocks,
  withBlock,
  writeStoredBlocks,
} from './block';
import { memoKeyFor } from './memo';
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

describe('조용한 차단 목록', () => {
  it('승객 ID 기준으로 차단/해제한다', () => {
    let keys = withBlock([], PASSENGER, true);
    expect(keys).toEqual([memoKeyFor(PASSENGER)]);
    expect(isBlockedPassenger(keys, PASSENGER)).toBe(true);
    expect(isBlockedPassenger(keys, PASSENGER_B)).toBe(false);

    keys = withBlock(keys, PASSENGER, true); // 중복 추가 없음
    expect(keys).toHaveLength(1);

    keys = withBlock(keys, PASSENGER, false);
    expect(keys).toEqual([]);
    expect(isBlockedPassenger(keys, PASSENGER)).toBe(false);
  });

  it('ID 가 없는 승객은 연락처로 구분한다', () => {
    const guest = { id: '', role: 'PASSENGER' as const, name: '손님', phone: '010-1111-2222' };
    const keys = withBlock([], guest, true);
    expect(keys).toEqual(['tel:01011112222']);
    expect(isBlockedPassenger(keys, guest)).toBe(true);
    expect(isBlockedPassenger(keys, null)).toBe(false);
  });

  it('저장 → 다시 읽기', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    const keys = withBlock([], PASSENGER, true);
    writeStoredBlocks(keys);

    expect(readStoredBlocks()).toEqual(keys);
    expect(globalThis.localStorage.getItem(BLOCK_STORAGE_KEY)).toContain(PASSENGER.id);
  });

  it('빈 목록이면 저장 키를 지운다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    writeStoredBlocks([memoKeyFor(PASSENGER)!]);
    writeStoredBlocks([]);
    expect(globalThis.localStorage.getItem(BLOCK_STORAGE_KEY)).toBeNull();
  });

  it('깨진 값은 빈 목록으로 처리한다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    globalThis.localStorage.setItem(BLOCK_STORAGE_KEY, '{oops');
    expect(readStoredBlocks()).toEqual([]);

    globalThis.localStorage.setItem(BLOCK_STORAGE_KEY, JSON.stringify(['id:a', 3, '']));
    expect(readStoredBlocks()).toEqual(['id:a']);
  });

  it('localStorage 가 없어도 안전하다', () => {
    expect(readStoredBlocks()).toEqual([]);
    expect(() => writeStoredBlocks(['id:a'])).not.toThrow();
  });
});
