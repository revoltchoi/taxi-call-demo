import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isValidPhone,
  normalizePhone,
  PROFILE_STORAGE_KEY,
  readStoredProfile,
  sanitizeProfile,
  telHref,
  writeStoredProfile,
} from './profile';

/** localStorage 대역 (node 환경에는 없다) */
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

describe('휴대폰 번호 정리·검증', () => {
  it('11자리는 010-1234-5678 형식으로 맞춘다', () => {
    expect(normalizePhone('01012345678')).toBe('010-1234-5678');
    expect(normalizePhone('010 1234 5678')).toBe('010-1234-5678');
    expect(normalizePhone('010-1234-5678')).toBe('010-1234-5678');
  });

  it('10자리는 3-3-4 로 맞춘다', () => {
    expect(normalizePhone('0212345678')).toBe('021-234-5678');
  });

  it('9~11자리 숫자면 유효하다', () => {
    expect(isValidPhone('010-2851-9869')).toBe(true);
    expect(isValidPhone('0101234567')).toBe(true);
    expect(isValidPhone('12345678')).toBe(false);
    expect(isValidPhone('전화없음')).toBe(false);
    expect(isValidPhone('123456789012')).toBe(false);
  });

  it('tel: 링크는 숫자와 + 만 남긴다', () => {
    expect(telHref('010-2851-9869')).toBe('tel:01028519869');
    expect(telHref('+82 10-2851-9869')).toBe('tel:+821028519869');
    expect(telHref('')).toBeNull();
    expect(telHref(null)).toBeNull();
  });
});

describe('승객 프로필 검증(sanitizeProfile)', () => {
  it('이름·번호를 다듬어 돌려준다', () => {
    expect(sanitizeProfile({ name: '  봉기  ', phone: '010 2851 9869' })).toEqual({
      name: '봉기',
      phone: '010-2851-9869',
    });
  });

  it('이름이 없거나 번호가 짧으면 null', () => {
    expect(sanitizeProfile({ name: '   ', phone: '010-2851-9869' })).toBeNull();
    expect(sanitizeProfile({ name: '봉기', phone: '1234' })).toBeNull();
    expect(sanitizeProfile(null)).toBeNull();
  });

  it('이름은 20자까지만 남긴다', () => {
    const longName = '가'.repeat(30);
    expect(sanitizeProfile({ name: longName, phone: '01028519869' })?.name).toHaveLength(20);
  });
});

describe('프로필 localStorage 저장', () => {
  it('저장한 프로필을 다시 읽어 온다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    expect(readStoredProfile()).toBeNull();

    writeStoredProfile({ name: '봉기', phone: '010-2851-9869' });
    expect(readStoredProfile()).toEqual({ name: '봉기', phone: '010-2851-9869' });
    expect(globalThis.localStorage.getItem(PROFILE_STORAGE_KEY)).toContain('봉기');
  });

  it('null 로 저장하면 지워진다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    writeStoredProfile({ name: '봉기', phone: '010-2851-9869' });
    writeStoredProfile(null);
    expect(readStoredProfile()).toBeNull();
  });

  it('깨진 값은 null 로 처리한다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    globalThis.localStorage.setItem(PROFILE_STORAGE_KEY, '{not-json');
    expect(readStoredProfile()).toBeNull();
    globalThis.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ name: '', phone: '1' }));
    expect(readStoredProfile()).toBeNull();
  });

  it('localStorage 가 없어도 안전하다', () => {
    expect(readStoredProfile()).toBeNull();
    expect(() => writeStoredProfile({ name: '봉기', phone: '010-2851-9869' })).not.toThrow();
  });
});
