import { useEffect, useMemo, useState } from 'react';
import { useTaxi } from '../hooks/useTaxi';
import { memoForUser, memoKeyFor, MEMO_MAX_LENGTH } from '../lib/memo';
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
  const savedMemo = memoForUser(state.passengerMemos, selected);
  const [draft, setDraft] = useState(savedMemo);

  useEffect(() => {
    setDraft(savedMemo);
  }, [activeKey, savedMemo]);

  const dirty = draft.trim() !== savedMemo;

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
            </button>
          );
        })}
      </div>

      {selected ? (
        <>
          <p className="mt-2 text-[10px] text-slate-400">
            {selected.name} · {selected.phone ?? '연락처 미등록'} · 승객 ID {selected.id}
          </p>
          <textarea
            value={draft}
            maxLength={MEMO_MAX_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            rows={3}
            placeholder="예: 위례 스타필드 정문 쪽에서 타요 · 짐이 많아 트렁크 필요"
            aria-label={`${selected.name} 단골 메모`}
            className="mt-1 w-full resize-y rounded-xl border border-slate-200 px-3 py-2 text-[12px] leading-snug outline-none focus:border-amber-400"
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              {draft.length}/{MEMO_MAX_LENGTH}자 · 이 브라우저에만 저장
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                className="btn-ghost px-3 py-1.5 text-[11px] text-slate-400 disabled:opacity-40"
                disabled={!savedMemo || dirty}
                onClick={() => store.setPassengerMemo(selected, '')}
              >
                메모 지우기
              </button>
              <button
                type="button"
                className="btn-primary px-3 py-1.5 text-[11px] disabled:opacity-40"
                disabled={!dirty}
                onClick={() => {
                  if (store.setPassengerMemo(selected, draft)) setDraft(draft.trim());
                }}
              >
                메모 저장
              </button>
            </div>
          </div>
          <p className="mt-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] leading-relaxed text-slate-500">
            저장한 메모는 이 승객이 다시 호출할 때 <b>호출 카드</b>와 <b>배차·운행 화면</b> 위에
            바로 표시됩니다.
          </p>
        </>
      ) : (
        <p className="mt-2 text-[11px] text-slate-400">메모를 남길 승객이 없습니다.</p>
      )}
    </Card>
  );
}
