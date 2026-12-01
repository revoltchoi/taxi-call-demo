import { useEffect, useState } from 'react';
import { useTaxi } from '../hooks/useTaxi';
import { isValidPhone, normalizePhone, PROFILE_NAME_MAX, telHref } from '../lib/profile';
import { Badge, Card } from './ui';

/** 입력값 검증 → 오류 문구 (문제 없으면 null) */
function validate(name: string, phone: string): string | null {
  if (!name.trim()) return '이름(닉네임)을 입력해 주세요.';
  if (!isValidPhone(phone)) return '휴대폰 번호를 숫자 9~11자리로 입력해 주세요. (예: 010-1234-5678)';
  return null;
}

/**
 * 승객 첫 실행 등록 모달 — 저장된 프로필이 없으면 한 번만 뜹니다.
 * (데모 편의를 위해 [기본값으로 바로 체험] 버튼 제공)
 */
export function PassengerProfileModal() {
  const { state, store } = useTaxi();
  const open = !state.passengerProfile && !state.profilePromptDismissed;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setPhone('');
    setError(null);
  }, [open]);

  if (!open) return null;

  const save = () => {
    const message = validate(name, phone);
    if (message) {
      setError(message);
      return;
    }
    if (!store.setPassengerProfile({ name, phone })) {
      setError('저장하지 못했습니다. 입력값을 다시 확인해 주세요.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center">
      <div className="animate-slideUp w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-lg">
            👤
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">단골 승객 정보 등록</p>
            <p className="text-[11px] text-slate-500">이름과 연락처를 한 번만 등록하면 됩니다.</p>
          </div>
          <Badge tone="amber" className="ml-auto">
            처음 1회
          </Badge>
        </div>

        <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
          등록한 이름과 휴대폰 번호는 호출할 때 단골 기사님(최봉기)의 호출 카드와 배차 화면에
          표시됩니다. 이 브라우저에만 저장되고 언제든 설정에서 고칠 수 있습니다.
        </p>

        <div className="mt-3 space-y-2">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-500">이름 (닉네임)</span>
            <input
              type="text"
              value={name}
              maxLength={PROFILE_NAME_MAX}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              placeholder="예: 봉기"
              aria-label="승객 이름"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-500">휴대폰 번호</span>
            <input
              type="tel"
              value={phone}
              inputMode="tel"
              autoComplete="tel"
              onChange={(event) => {
                setPhone(event.target.value);
                setError(null);
              }}
              onBlur={() => phone && setPhone(normalizePhone(phone))}
              placeholder="010-1234-5678"
              aria-label="승객 휴대폰 번호"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400"
            />
          </label>
          {error && (
            <p className="rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] font-semibold text-rose-600">
              {error}
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-1.5">
          <button type="button" className="btn-primary w-full py-3" onClick={save}>
            등록하고 시작
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              className="btn-ghost py-2.5 text-xs"
              onClick={() => store.useDefaultPassengerProfile()}
            >
              기본값으로 바로 체험
            </button>
            <button
              type="button"
              className="btn-ghost py-2.5 text-xs text-slate-400"
              onClick={() => store.dismissProfilePrompt()}
            >
              나중에
            </button>
          </div>
        </div>
        <p className="mt-2 text-center text-[10px] text-slate-400">
          [기본값으로 바로 체험]은 봉기 님 정보(봉기 님 · 010-2851-9869)로 바로 등록합니다.
        </p>
      </div>
    </div>
  );
}

/** 승객 화면 설정 — 내 정보(이름·연락처) 보기·수정 */
export function PassengerProfileCard() {
  const { state, store } = useTaxi();
  const profile = state.passengerProfile;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile?.name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.name ?? '');
    setPhone(profile?.phone ?? '');
  }, [profile?.name, profile?.phone]);

  const startEdit = () => {
    setName(profile?.name ?? state.passenger.name);
    setPhone(profile?.phone ?? state.passenger.phone ?? '');
    setError(null);
    setEditing(true);
  };

  const save = () => {
    const message = validate(name, phone);
    if (message) {
      setError(message);
      return;
    }
    if (store.setPassengerProfile({ name, phone })) {
      setEditing(false);
      setError(null);
    }
  };

  const href = telHref(profile?.phone);
  const displayName = profile?.name ?? state.passenger.name;
  const displayPhone = profile?.phone ?? state.passenger.phone ?? '';

  return (
    <Card
      title="내 정보 (승객 프로필)"
      right={
        profile ? (
          <Badge tone="green">등록됨</Badge>
        ) : (
          <Badge tone="rose">미등록</Badge>
        )
      }
    >
      {editing ? (
        <div className="space-y-2">
          <input
            type="text"
            value={name}
            maxLength={PROFILE_NAME_MAX}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            placeholder="이름 (닉네임)"
            aria-label="내 이름 수정"
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400"
          />
          <input
            type="tel"
            value={phone}
            inputMode="tel"
            onChange={(event) => {
              setPhone(event.target.value);
              setError(null);
            }}
            onBlur={() => phone && setPhone(normalizePhone(phone))}
            placeholder="010-1234-5678"
            aria-label="내 휴대폰 번호 수정"
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-400"
          />
          {error && (
            <p className="rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] font-semibold text-rose-600">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className="btn-ghost py-2.5 text-xs" onClick={() => setEditing(false)}>
              취소
            </button>
            <button type="button" className="btn-primary py-2.5 text-xs" onClick={save}>
              저장
            </button>
          </div>
        </div>
      ) : (
        <>
          <dl className="divide-y divide-slate-100">
            <div className="flex items-baseline justify-between gap-3 py-1">
              <dt className="text-xs text-slate-500">이름</dt>
              <dd className="text-sm font-bold text-slate-900">{displayName}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 py-1">
              <dt className="text-xs text-slate-500">휴대폰</dt>
              <dd className="text-sm font-semibold text-slate-800">
                {href ? (
                  <a href={href} className="text-amber-600 underline decoration-amber-300">
                    {displayPhone}
                  </a>
                ) : (
                  displayPhone || '미등록'
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button type="button" className="btn-ghost py-2.5 text-xs" onClick={startEdit}>
              내 정보 수정
            </button>
            <button
              type="button"
              className="btn-ghost py-2.5 text-xs text-slate-400"
              onClick={() => store.clearPassengerProfile()}
            >
              등록 정보 지우기
            </button>
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
            이름·연락처는 호출 카드와 배차 화면에 기사님께 표시됩니다. 이 브라우저(localStorage)에만
            저장됩니다.
          </p>
        </>
      )}
    </Card>
  );
}
