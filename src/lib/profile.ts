import type { PassengerProfile } from '../types/taxi';

/** 승객 프로필 저장 키 (브라우저 localStorage) */
export const PROFILE_STORAGE_KEY = 'taxi-call-demo:passenger-profile';

/** 이름 길이 상한 */
export const PROFILE_NAME_MAX = 20;

/** 010-1234-5678 형식으로 정리 (10~11자리는 자동 하이픈, 그 외는 입력 그대로) */
export function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 11) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return input.trim();
}

/** 휴대폰 번호로 쓸 수 있는지 (숫자 9~11자리) */
export function isValidPhone(input: string): boolean {
  const digits = input.replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 11;
}

/** tel: 링크용 — 숫자와 + 만 남깁니다 */
export function telHref(phone?: string | null): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : null;
}

/** 이름·연락처를 다듬고 검증합니다. 쓸 수 없으면 null */
export function sanitizeProfile(profile: Partial<PassengerProfile> | null): PassengerProfile | null {
  if (!profile) return null;
  const name = (profile.name ?? '').trim().slice(0, PROFILE_NAME_MAX);
  const phoneRaw = (profile.phone ?? '').trim();
  if (!name || !isValidPhone(phoneRaw)) return null;
  return { name, phone: normalizePhone(phoneRaw) };
}

/** localStorage 에 저장된 승객 프로필 (없거나 깨졌으면 null) */
export function readStoredProfile(): PassengerProfile | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeProfile(JSON.parse(raw) as Partial<PassengerProfile>);
  } catch {
    return null;
  }
}

/** 승객 프로필 저장 (null 이면 삭제) */
export function writeStoredProfile(profile: PassengerProfile | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!profile) {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
      return;
    }
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    /* 저장 실패(사생활 보호 모드 등)는 무시 — 이번 세션에서만 유지 */
  }
}
