import { useEffect, useMemo, useState } from 'react';
import { useTaxi } from '../hooks/useTaxi';
import { memoForUser, memoKeyFor, MEMO_MAX_LENGTH } from '../lib/memo';
import { isBlockedPassenger } from '../lib/block';
import { PASSENGER_B } from '../data/places';
import type { User } from '../types/taxi';
import { Badge, Card } from './ui';

/**
 * 호출 카드·운행 카드에 붙는 단골 메모 (기사 전용).
 * 저장된 메모가 없으면 아무것도 그리지 않습니다.
 */
export function PassengerMemoNote({
  user,
  className = '',
}: {
  user?: User | null;
  className?: string;
}) {
  const { state } = useTaxi();
  const memo = memoForUser(state.passengerMemos, user);
  if (!memo) return null;

  return (
    <div className={`rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 ${className}`}>
      <p className="text-[10px] font-bold text-amber-700">📝 단골 메모 (기사 전용)</p>
      <p className="mt-0.5 whitespace-pre-line text-[12px] leading-snug text-amber-900">{memo}</p>
    </div>
  );
}

/**
 * 승객 한 명의 단골 메모 입력란 (기사 전용).
 * 운행 완료 요약 화면과 기사 설정 카드에서 함께 씁니다.
 */
export function PassengerMemoEditor({
  user,
  title = '이 승객 단골 메모',
  hint,
  className = '',
}: {
  user?: User | null;
  title?: string;
  hint?: string;
  className?: string;
}) {
  const { state, store } = useTaxi();
  const key = memoKeyFor(user ?? null);
  const saved = memoForUser(state.passengerMemos, user);
  const [draft, setDraft] = useState(saved);

  useEffect(() => {
    setDraft(saved);
  }, [key, saved]);

  if (!user || !key) return null;
  const dirty = draft.trim() !== saved;
  const blocked = isBlockedPassenger(state.blockedPassengerKeys, user);

  return (
    <div className={`rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold text-amber-800">📝 {title}</p>
        <span className="truncate text-[10px] font-semibold text-amber-700">
          {user.name} · {user.phone ?? '연락처 미등록'}
        </span>
      </div>
      <textarea
        value={draft}
        maxLength={MEMO_MAX_LENGTH}
        onChange={(event) => setDraft(event.target.value)}
        rows={2}
        placeholder="예: 위례 스타필드 정문 쪽에서 타요 · 짐이 많아 트렁크 필요"
        aria-label={`${user.name} 단골 메모 입력`}
        className="mt-1 w-full resize-y rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-[12px] leading-snug outline-none focus:border-amber-400"
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-[10px] text-amber-700/80">
          {draft.length}/{MEMO_MAX_LENGTH}자 · 이 브라우저에만 저장
        </span>
        <div className="flex gap-1.5">
          <button
            type="button"
            className="btn-ghost px-2.5 py-1.5 text-[11px] text-slate-500 disabled:opacity-40"
            disabled={!saved || dirty}
            onClick={() => store.setPassengerMemo(user, '')}
          >
            메모 지우기
          </button>
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-[11px] disabled:opacity-40"
            disabled={!dirty}
            onClick={() => {
              if (store.setPassengerMemo(user, draft)) setDraft(draft.trim());
            }}
          >
            메모 저장
          </button>
        </div>
      </div>
      {hint && <p className="mt-1.5 text-[10px] leading-relaxed text-amber-800/90">{hint}</p>}

      {/* 기사 전용 조용한 차단 — 승객 화면에는 차단 사실이 드러나지 않습니다. */}
      <div className="mt-2 flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-slate-700">
            {blocked ? '🚫 조용히 차단됨' : '조용히 차단'}
          </p>
          <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">
            차단하면 이 승객의 호출과 근접 알림이 오지 않고, 승객 화면에는 ‘휴무(부재중)’으로만
            보입니다. 승객에게 차단 사실은 표시되지 않습니다.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={blocked}
          aria-label={`${user.name} 조용히 차단`}
          onClick={() => store.setPassengerBlocked(user, !blocked)}
          className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
            blocked
              ? 'bg-slate-900 text-white hover:bg-slate-800'
              : 'border border-slate-300 bg-white text-slate-600 hover:border-slate-400'
          }`}
        >
          {blocked ? '차단 해제' : '조용히 차단'}
        </button>
      </div>
    </div>
  );
}

/** 기사 화면 — 단골 승객별 메모 작성·수정 */
export function PassengerMemoCard() {
  const { state, store } = useTaxi();

  const candidates = useMemo(() => {
    const list: User[] = [];
    const seen = new Set<string>();
    [state.trip?.passenger, state.passenger, PASSENGER_B].forEach((user) => {
      if (!user) return;
      const key = memoKeyFor(user);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push(user);
    });
    return list;
  }, [state.trip?.passenger, state.passenger]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  // 운행/호출 중인 승객이 있으면 그 승객을 먼저 보여 줍니다.
  const activeKey = useMemo(() => {
    const tripKey = memoKeyFor(state.trip?.passenger ?? null);
    if (tripKey && candidates.some((user) => memoKeyFor(user) === tripKey)) return tripKey;
    if (selectedKey && candidates.some((user) => memoKeyFor(user) === selectedKey)) return selectedKey;
    return memoKeyFor(candidates[0] ?? null);
  }, [state.trip?.passenger, candidates, selectedKey]);

  const selected = candidates.find((user) => memoKeyFor(user) === activeKey) ?? null;

  return (
    <Card
      title="단골 승객 메모 (기사 전용)"
      right={<Badge tone="amber">승객 화면에는 안 보임</Badge>}
    >
      <div className="flex flex-wrap gap-1.5">
        {candidates.map((user) => {
          const key = memoKeyFor(user)!;
          const active = key === activeKey;
          const hasMemo = Boolean(memoForUser(state.passengerMemos, user));
          const blocked = isBlockedPassenger(state.blockedPassengerKeys, user);
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedKey(key)}
              aria-pressed={active}
              className={`chip text-[11px] ${active ? 'chip-active' : ''}`}
            >
              {user.name}
              {hasMemo && <span className="ml-1 text-amber-500">📝</span>}
              {blocked && <span className="ml-1">🚫</span>}
            </button>
          );
        })}
      </div>

      {selected ? (
        <>
          <p className="mt-2 text-[10px] text-slate-400">승객 ID {selected.id}</p>
          <PassengerMemoEditor
            user={selected}
            className="mt-1"
            hint="운행을 마친 뒤 요약 화면에서도 바로 남길 수 있어요. 저장한 메모는 이 승객이 다시 호출할 때 호출 카드·배차·운행 화면 위에 표시됩니다."
          />
        </>
      ) : (
        <p className="mt-2 text-[11px] text-slate-400">메모를 남길 승객이 없습니다.</p>
      )}
    </Card>
  );
}
