import { useMemo, useState } from 'react';
import { useNow, useTaxi } from '../hooks/useTaxi';
import { formatClock, formatKm, formatWon, kmBetween } from '../lib/geo';
import { searchDestinations, DESTINATION_PRESETS, PASSENGER_LOCATION_PRESETS } from '../data/places';
import { MATCH_RADIUS_KM } from '../types/taxi';
import { Badge, Card, KeyValue, Spinner, StepBar } from './ui';

export function PassengerView() {
  const { state, store } = useTaxi();
  const now = useNow(200);
  const [query, setQuery] = useState('');

  const results = useMemo(() => searchDestinations(query), [query]);
  const trip = state.trip;
  const estimate = trip?.estimate ?? null;

  const driverKm = useMemo(
    () => kmBetween(state.passengerLocation.location, state.driver.location.location),
    [state.passengerLocation, state.driver.location],
  );

  const remainingMatchMs = state.matchDeadline ? state.matchDeadline - now : 0;
  const canRequest =
    Boolean(state.destination) &&
    (state.phase === 'IDLE' || state.phase === 'COMPLETED' || state.phase === 'CANCELED');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-base font-extrabold text-slate-900">승객 화면</h2>
        <Badge tone="blue">PASSENGER</Badge>
      </div>

      {/* 1. 현재 위치 */}
      <Card
        step="1"
        title="현재 위치"
        right={
          <button
            type="button"
            className="text-[11px] font-semibold text-amber-600 hover:text-amber-700"
            onClick={() => store.setPassengerLocation(PASSENGER_LOCATION_PRESETS[0])}
          >
            자동 설정
          </button>
        }
      >
        <select
          aria-label="현재 위치 선택"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-amber-400"
          value={state.passengerLocation.id}
          onChange={(event) => {
            const place = PASSENGER_LOCATION_PRESETS.find((p) => p.id === event.target.value);
            if (place) store.setPassengerLocation(place);
          }}
        >
          {PASSENGER_LOCATION_PRESETS.map((place) => (
            <option key={place.id} value={place.id}>
              {place.name}
            </option>
          ))}
        </select>
        <p className="mt-2 text-[11px] text-slate-400">
          {state.passengerLocation.address} · {state.passengerLocation.location.lat.toFixed(4)},{' '}
          {state.passengerLocation.location.lng.toFixed(4)}
        </p>
      </Card>

      {/* 2. 도착지 */}
      <Card step="2" title="어디로 가시나요?" right={<Badge tone="slate">프리셋 + 직접 입력</Badge>}>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {DESTINATION_PRESETS.map((place) => {
            const active = state.destination?.id === place.id;
            return (
              <button
                key={place.id}
                type="button"
                onClick={() => store.setDestination(place)}
                className={`chip ${active ? 'chip-active' : ''}`}
                aria-pressed={active}
              >
                {place.name}
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex gap-1.5">
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results[0]) {
                store.setDestination(results[0]);
                setQuery('');
              }
            }}
            placeholder="도착지 직접 입력 (예: 코엑스)"
            aria-label="도착지 검색"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-amber-400"
          />
          <button
            type="button"
            className="btn-ghost px-3 py-2 text-xs"
            disabled={!results[0]}
            onClick={() => {
              if (results[0]) {
                store.setDestination(results[0]);
                setQuery('');
              }
            }}
          >
            선택
          </button>
        </div>

        {query.trim() && (
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {results.map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  onClick={() => {
                    store.setDestination(place);
                    setQuery('');
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="text-sm font-medium text-slate-800">{place.name}</span>
                  <span className="text-[11px] text-slate-400">{place.address}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {state.destination && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-white">
            <div className="min-w-0">
              <p className="text-[10px] text-slate-400">도착지</p>
              <p className="truncate text-sm font-bold">{state.destination.name}</p>
            </div>
            <button
              type="button"
              className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold hover:bg-white/20"
              onClick={() => store.setDestination(null)}
            >
              변경
            </button>
          </div>
        )}
      </Card>

      {/* 3. 예상 요금 */}
      {state.destination && estimate && (
        <Card step="3" title="예상 요금" right={<Badge tone="amber">데모 요금 규칙</Badge>}>
          <dl className="divide-y divide-slate-100">
            <KeyValue label="직선 거리" value={formatKm(estimate.straightKm)} />
            <KeyValue label="도로 거리(추정)" value={formatKm(estimate.roadKm)} />
            <KeyValue label="예상 소요" value={`약 ${estimate.durationMin}분`} />
            <KeyValue label="기본요금" value={formatWon(estimate.baseFare)} />
            <KeyValue label="거리요금" value={formatWon(estimate.distanceFare)} />
            <KeyValue label="예상 총액" value={formatWon(estimate.totalFare)} strong />
          </dl>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
            기본 4,800원 / 1.6km 포함 · 이후 131m당 100원 · 도로 거리는 직선거리 × 1.35 ·
            심야할증 미적용 (데모)
          </p>
        </Card>
      )}

      {/* 진행 상황 */}
      {state.phase !== 'IDLE' && <StepBar phase={state.phase} />}

      {(state.phase === 'IDLE' || state.phase === 'COMPLETED' || state.phase === 'CANCELED') && (
        <button
          type="button"
          className="btn-primary w-full animate-none py-4 text-base disabled:animate-none"
          disabled={!canRequest}
          onClick={() => store.requestTaxi()}
        >
          {state.phase === 'COMPLETED' || state.phase === 'CANCELED' ? '다시 호출하기' : '호출하기'}
        </button>
      )}

      {!state.destination && (
        <p className="text-center text-[11px] text-slate-400">도착지를 선택하면 호출할 수 있습니다.</p>
      )}

      {state.phase === 'REQUESTING' && (
        <Card className="border-amber-300 bg-amber-50">
          <div className="flex items-center gap-3">
            <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-amber-400 text-lg animate-pulseRing">
              🚕
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">주변 기사를 찾고 있습니다</p>
              <p className="text-[11px] text-slate-500">
                남은 시간 {Math.min(30, Math.max(0, Math.ceil(remainingMatchMs / 1000)))}초 / 30초
              </p>
            </div>
            <Spinner />
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-amber-200">
            <div
              className="h-full bg-amber-500 transition-[width] duration-200"
              style={{ width: `${Math.min(100, Math.max(0, (remainingMatchMs / 30_000) * 100))}%` }}
            />
          </div>

          <div className="mt-3 rounded-xl bg-white/70 px-3 py-2 text-[11px] text-slate-600">
            <span className="font-semibold text-slate-700">데모 힌트</span> · 기사 상태{' '}
            {state.driver.status === 'AVAILABLE' ? '콜 대기' : state.driver.status === 'OFFLINE' ? '휴식 중' : state.driver.status} ·
            거리 {driverKm.toFixed(1)}km{' '}
            {driverKm <= MATCH_RADIUS_KM ? (
              <span className="font-semibold text-emerald-600">반경 5km 이내</span>
            ) : (
              <span className="font-semibold text-rose-600">반경 5km 밖</span>
            )}
          </div>

          <button type="button" className="btn-danger mt-3 w-full" onClick={() => store.cancelTrip()}>
            호출 취소
          </button>
        </Card>
      )}

      {state.phase === 'MATCHED' && trip?.driver && (
        <Card className="border-emerald-300 bg-emerald-50">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-emerald-800">기사님이 배정되었습니다</p>
            <Badge tone="green">약 {trip.etaMin ?? 2}분 후 도착</Badge>
          </div>
          <div className="mt-3 rounded-xl border border-emerald-200 bg-white px-3 py-3">
            <p className="text-2xl font-black tracking-tight text-slate-900">{trip.driver.vehicle?.plate}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {trip.driver.vehicle?.model} · {trip.driver.vehicle?.color}
            </p>
            <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
              <div>
                <p className="text-[10px] text-slate-400">기사</p>
                <p className="text-sm font-semibold text-slate-800">{trip.driver.name}</p>
              </div>
              <a
                href={`tel:${trip.driver.phone ?? ''}`}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white"
              >
                전화하기
              </a>
            </div>
          </div>
          {trip.otherDriver && (
            <p className="mt-2 text-[11px] text-amber-700">
              데모: 다른 기사가 먼저 수락한 건입니다. 내 기사 화면에서는 수락할 수 없습니다.
            </p>
          )}
          <button type="button" className="btn-danger mt-3 w-full" onClick={() => store.cancelTrip()}>
            호출 취소
          </button>
        </Card>
      )}

      {state.phase === 'IN_PROGRESS' && trip && (
        <Card className="border-sky-300 bg-sky-50">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-sky-900">운행 중</p>
            <Badge tone="blue">{trip.destination.name} 방면</Badge>
          </div>
          <dl className="mt-2 divide-y divide-sky-100">
            <KeyValue label="출발" value={trip.origin.name} />
            <KeyValue label="도착지" value={trip.destination.name} />
            <KeyValue
              label="탑승 시각"
              value={trip.boardedAt ? formatClock(trip.boardedAt) : '-'}
            />
            <KeyValue label="예상 요금" value={formatWon(trip.estimate.totalFare)} strong />
          </dl>
          <p className="mt-2 text-[11px] text-sky-700">
            기사 화면에서 [목적지 도착 및 하차 완료]를 누르면 영수증이 표시됩니다.
          </p>
        </Card>
      )}

      {state.phase === 'COMPLETED' && trip && (
        <Card className="border-slate-900 bg-slate-900 text-white">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold">운행 영수증</p>
            <Badge tone="amber">결제 완료</Badge>
          </div>
          <p className="mt-2 text-3xl font-black tracking-tight">
            {formatWon(trip.finalFare ?? trip.estimate.totalFare)}
          </p>
          <dl className="mt-3 divide-y divide-white/10 text-[13px]">
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">출발</dt>
              <dd className="text-right">{trip.origin.name}</dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">도착</dt>
              <dd className="text-right">{trip.destination.name}</dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">거리</dt>
              <dd>{formatKm(trip.estimate.roadKm)} (직선 {formatKm(trip.estimate.straightKm)})</dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">소요</dt>
              <dd>약 {trip.estimate.durationMin}분</dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">차량</dt>
              <dd>
                {trip.driver?.vehicle?.plate} · {trip.driver?.name}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">결제</dt>
              <dd>등록 카드 (데모)</dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">완료 시각</dt>
              <dd>{trip.completedAt ? formatClock(trip.completedAt) : '-'}</dd>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <dt className="text-slate-400">영수증 번호</dt>
              <dd className="font-mono text-[11px]">{trip.id}</dd>
            </div>
          </dl>
        </Card>
      )}

      {state.phase === 'CANCELED' && (
        <Card className="border-rose-200 bg-rose-50">
          <p className="text-sm font-bold text-rose-700">호출이 취소되었습니다</p>
          <p className="mt-1 text-[11px] text-rose-600">
            {trip?.cancelReason ?? '사용자 요청'} · {trip?.canceledAt ? formatClock(trip.canceledAt) : ''}
          </p>
        </Card>
      )}
    </div>
  );
}
