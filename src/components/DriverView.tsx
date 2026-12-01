import { useNow, useTaxi } from '../hooks/useTaxi';
import { formatClock, formatKm, formatWon, kmBetween } from '../lib/geo';
import { telHref } from '../lib/profile';
import { DRIVER_LOCATION_PRESETS, DRIVER_QUICK_DISTANCES } from '../data/places';
import { MATCH_RADIUS_KM, OFFER_TIMEOUT_MS, type MeterStatus } from '../types/taxi';
import { Badge, Card, DRIVER_STATUS_LABEL, KeyValue, METER_STATUS_LABEL, StepBar } from './ui';
import { PassengerMemoCard, PassengerMemoEditor, PassengerMemoNote } from './PassengerMemo';
import { TaxiMap } from './TaxiMap';

const METER_BUTTONS: { status: MeterStatus; hint: string }[] = [
  { status: 'EMPTY', hint: '빈차' },
  { status: 'RESERVED', hint: '예약' },
  { status: 'DRIVING', hint: '주행' },
  { status: 'OFF_DUTY', hint: '휴무' },
];

export function DriverView() {
  const { state, store } = useTaxi();
  const now = useNow(200);
  const trip = state.trip;
  const offer = state.offer;

  const offerRemainingMs = offer ? offer.expiresAt - now : 0;
  const offerRatio = offer ? Math.max(0, Math.min(1, offerRemainingMs / OFFER_TIMEOUT_MS)) : 0;
  const busy = state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS';
  const driverKm = kmBetween(state.passengerLocation.location, state.driver.location.location);
  const withinRadius = driverKm <= MATCH_RADIUS_KM;
  const canMoveDriver = !busy;
  const offerSeconds = Math.min(
    OFFER_TIMEOUT_MS / 1000,
    Math.max(0, Math.ceil(offerRemainingMs / 1000)),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-base font-extrabold text-slate-900">내 단골 기사 화면</h2>
        <div className="flex items-center gap-1">
          <Badge tone="violet">DRIVER</Badge>
          <Badge tone="slate">1:1 프라이빗</Badge>
        </div>
      </div>

      {/* 기사 상태 */}
      <Card
        step="1"
        title="기사 상태"
        right={
          <Badge
            tone={
              state.driver.status === 'OFFLINE'
                ? 'slate'
                : state.driver.status === 'AVAILABLE'
                  ? 'green'
                  : state.driver.status === 'MATCHED'
                    ? 'amber'
                    : 'blue'
            }
          >
            {DRIVER_STATUS_LABEL[state.driver.status]} · {state.driver.status}
          </Badge>
        }
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-900 text-xl">
            🚖
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">{state.driver.name}</p>
            <p className="text-[11px] text-slate-500">
              {state.driver.vehicle.plate} · {state.driver.vehicle.model} · {state.driver.vehicle.color}
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => store.setDriverStatus('OFFLINE')}
            disabled={busy}
            className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
              state.driver.status === 'OFFLINE'
                ? 'bg-white text-slate-900 shadow'
                : 'text-slate-500 hover:text-slate-800'
            } disabled:opacity-40`}
          >
            휴식 (OFFLINE)
          </button>
          <button
            type="button"
            onClick={() => store.setDriverStatus('AVAILABLE')}
            disabled={busy}
            className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
              state.driver.status === 'AVAILABLE'
                ? 'bg-emerald-500 text-white shadow'
                : 'text-slate-500 hover:text-slate-800'
            } disabled:opacity-40`}
          >
            콜 대기 (AVAILABLE)
          </button>
        </div>
        <p className="mt-2 text-[10px] text-slate-400">
          단골 승객이 5km 이내에서 호출하면 내게만 전달됩니다. (현재 승객과{' '}
          {formatKm(kmBetween(state.passengerLocation.location, state.driver.location.location))} 거리)
        </p>
      </Card>

      {/* 내 현재 위치 설정 (데모 패널 없이도 조작) */}
      <Card
        title="내 현재 위치 설정"
        right={
          <Badge tone={withinRadius ? 'green' : 'rose'}>
            {withinRadius ? '반경 5km 이내' : '반경 5km 밖'}
          </Badge>
        }
      >
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-2xl font-black text-slate-900">
            {driverKm.toFixed(1)}
            <span className="ml-1 text-sm font-semibold text-slate-400">km</span>
          </p>
          <p className="truncate text-[11px] text-slate-500">승객과 직선거리</p>
        </div>
        <p className="mt-1 truncate text-[11px] text-slate-400">
          현재 위치: {state.driver.location.name}
          {state.driver.location.address ? ` · ${state.driver.location.address}` : ''}
        </p>

        <input
          type="range"
          min={0.5}
          max={10}
          step={0.1}
          value={Math.min(10, Math.max(0.5, Number(driverKm.toFixed(1))))}
          aria-label="기사 위치 거리 조절"
          disabled={!canMoveDriver}
          onChange={(event) => store.setDriverDistanceKm(Number(event.target.value))}
          className="mt-3 w-full accent-amber-500 disabled:opacity-40"
        />
        <div className="mt-1 flex justify-between text-[9px] text-slate-400">
          <span>0.5km</span>
          <span className="font-bold text-amber-600">5km 반경</span>
          <span>10km</span>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {DRIVER_QUICK_DISTANCES.map((km) => (
            <button
              key={km}
              type="button"
              disabled={!canMoveDriver}
              onClick={() => store.setDriverDistanceKm(km)}
              className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition disabled:opacity-40 ${
                Math.abs(driverKm - km) < 0.15
                  ? 'border-amber-500 bg-amber-50 text-amber-700'
                  : 'border-slate-200 text-slate-600 hover:border-slate-400'
              }`}
            >
              {km}km
            </button>
          ))}
        </div>

        <p className="mt-3 text-[10px] font-semibold text-slate-400">위치 프리셋</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {DRIVER_LOCATION_PRESETS.map((place) => (
            <button
              key={place.id}
              type="button"
              disabled={!canMoveDriver}
              onClick={() => store.setDriverLocation(place)}
              className={`chip text-[11px] disabled:opacity-40 ${
                state.driver.location.id === place.id ? 'chip-active' : ''
              }`}
              aria-pressed={state.driver.location.id === place.id}
            >
              {place.name}
            </button>
          ))}
        </div>

        <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
          거리·프리셋 변경은 승객 화면의 거리와 5km 판정, 호출 카드 도착까지 즉시 반영됩니다.
          {busy && ' (운행 중에는 위치를 바꿀 수 없습니다)'}
        </p>
      </Card>
      <Card
        title="한눈 지도"
        right={<Badge tone="slate">승객 출발/도착 + 내 차량</Badge>}
      >
        <TaxiMap
          origin={state.passengerLocation}
          destination={state.destination ?? state.trip?.destination ?? null}
          driver={state.driver.location}
          variant="driver"
          height={210}
          showDriverRadius={false}
          onPickDriver={canMoveDriver ? (coords) => store.setDriverLocationAt(coords) : undefined}
          pickHint="지도를 누르면 내 차량 위치가 그 지점으로 바뀝니다"
        />
        <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] text-slate-500">
          <p className="truncate rounded-lg bg-slate-50 px-2 py-1.5">
            <span className="font-bold text-amber-600">출발</span> {state.passengerLocation.name}
          </p>
          <p className="truncate rounded-lg bg-slate-50 px-2 py-1.5">
            <span className="font-bold text-emerald-600">도착</span>{' '}
            {state.destination?.name ?? state.trip?.destination.name ?? '미선택'}
          </p>
        </div>
      </Card>

      {/* T-600 미터기 */}
      <Card
        title="티머니 T-600 미터기 (데모 어댑터)"
        right={<Badge tone="violet">{state.meter.status}</Badge>}
      >
        <div className="grid grid-cols-4 gap-1.5">
          {METER_BUTTONS.map((button) => {
            const active = state.meter.status === button.status;
            return (
              <button
                key={button.status}
                type="button"
                disabled={!state.online}
                onClick={() => void store.setMeterStatus(button.status)}
                aria-pressed={active}
                className={`rounded-xl border px-2 py-2 text-center transition ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400'
                }`}
              >
                <span className="block text-[13px] font-bold">{METER_STATUS_LABEL[button.status]}</span>
                <span className={`block text-[9px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                  {button.status}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
          MeterAdapter 인터페이스 + MockTmoneyT600Adapter · 미터기 버튼이 기사 상태와 양방향으로
          연동됩니다. (4단계 실물 연동 시 구현체만 교체)
        </p>
      </Card>

      {/* 단골 승객 메모 (기사 전용) */}
      <PassengerMemoCard />

      {state.driverNotice && (
        <div className="animate-slideUp flex items-start justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2.5">
          <div>
            <p className="text-xs font-bold text-rose-700">알림</p>
            <p className="text-[11px] text-rose-600">{state.driverNotice}</p>
          </div>
          <button
            type="button"
            className="text-[11px] font-bold text-rose-400 hover:text-rose-600"
            onClick={() => store.dismissDriverNotice()}
            aria-label="알림 닫기"
          >
            ✕
          </button>
        </div>
      )}

      {/* 호출 카드 */}
      {offer && state.phase === 'REQUESTING' && (
        <Card className="animate-slideUp border-amber-400 bg-gradient-to-b from-amber-50 to-white shadow-lg">
          <div className="flex items-center justify-between">
            <Badge tone="amber">단골 승객 호출 · 15초 카운트다운</Badge>
            <span
              className={`text-2xl font-black tabular-nums ${
                offerSeconds <= 5 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {offerSeconds}초
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-amber-200">
            <div
              className="h-full bg-amber-500 transition-[width] duration-200"
              style={{ width: `${offerRatio * 100}%` }}
            />
          </div>

          <dl className="mt-3 divide-y divide-slate-100">
            <KeyValue
              label="호출 손님"
              value={<span className="font-bold text-slate-900">{state.trip?.passenger.name ?? '단골 승객'}</span>}
            />
            <KeyValue
              label="연락처"
              value={
                telHref(state.trip?.passenger.phone) ? (
                  <a
                    href={telHref(state.trip?.passenger.phone)!}
                    className="font-semibold text-amber-600 underline decoration-amber-300"
                  >
                    {state.trip?.passenger.phone}
                  </a>
                ) : (
                  <span className="text-slate-400">미등록</span>
                )
              }
            />
            <KeyValue label="출발지" value={offer.origin.name} />
            <KeyValue label="출발지 주소" value={offer.origin.address ?? '-'} />
            <KeyValue label="도착지" value={offer.destination.name} />
            <KeyValue label="기사→승객" value={`${offer.distanceKm.toFixed(1)}km (반경 5km 이내)`} />
            <KeyValue label="예상 거리" value={formatKm(offer.estimate.roadKm)} />
            <KeyValue label="예상 요금" value={formatWon(offer.estimate.totalFare)} strong />
          </dl>

          <p className="mt-2 rounded-lg bg-amber-100/70 px-2 py-1.5 text-[10px] leading-snug text-amber-800">
            내 단골 승객에게만 전달된 1:1 호출입니다. 다른 기사에게 공개되지 않습니다.
          </p>

          <PassengerMemoNote user={state.trip?.passenger} className="mt-2" />

          <div className="mt-3 grid grid-cols-[1fr_2fr] gap-1.5">
            <button type="button" className="btn-ghost py-3" onClick={() => store.rejectOffer()}>
              거절
            </button>
            <button type="button" className="btn-primary py-3" onClick={() => store.acceptOffer()}>
              수락
            </button>
          </div>
        </Card>
      )}

      {/* 대기 중이지만 호출이 없는 경우 안내 */}
      {state.phase === 'REQUESTING' && !offer && state.online && (
        <Card className="border-dashed">
          <p className="text-sm font-semibold text-slate-700">호출 대기 중</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {state.showMatchDelay
              ? '30초 동안 수락하지 않아 매칭이 지연되었습니다. 승객 화면에는 재호출 안내가 떠 있습니다.'
              : state.driver.status !== 'AVAILABLE'
                ? '기사 상태가 콜 대기(AVAILABLE)가 아니어서 호출을 받을 수 없습니다. 승객 화면에도 같은 사유가 바로 표시됩니다.'
                : driverKm > MATCH_RADIUS_KM
                  ? '승객과 5km 넘게 떨어져 있어 호출 카드가 닫혔습니다. 5km 안으로 들어오면 다시 도착합니다.'
                  : '호출 카드가 닫힌 상태입니다(거절 또는 15초 경과). 승객은 30초까지 기다린 뒤 재호출 여부를 묻습니다.'}
          </p>
          <div className="mt-2 flex gap-1.5">
            <button type="button" className="btn-ghost flex-1 py-2 text-xs" onClick={() => store.setDriverStatus('AVAILABLE')}>
              콜 대기로 전환
            </button>
            <button type="button" className="btn-ghost flex-1 py-2 text-xs" onClick={() => store.setDriverDistanceKm(3)}>
              3km로 이동
            </button>
          </div>
        </Card>
      )}

      {state.phase !== 'IDLE' && <StepBar phase={state.phase} />}

      {/* 운행 진행 (배차·운행·완료) */}
      {trip && (trip.status === 'MATCHED' || trip.status === 'IN_PROGRESS' || trip.status === 'COMPLETED') && (
        <Card
          title="진행 중인 운행"
          right={
            <Badge tone={trip.otherDriver ? 'rose' : 'blue'}>
              {trip.otherDriver ? '다른 기사 배정' : trip.status}
            </Badge>
          }
        >
          <dl className="divide-y divide-slate-100">
            <KeyValue label="호출 손님" value={trip.passenger.name} />
            <KeyValue
              label="연락처"
              value={
                telHref(trip.passenger.phone) ? (
                  <a
                    href={telHref(trip.passenger.phone)!}
                    className="font-semibold text-amber-600 underline decoration-amber-300"
                  >
                    {trip.passenger.phone}
                  </a>
                ) : (
                  <span className="text-slate-400">미등록</span>
                )
              }
            />
            <KeyValue label="출발" value={trip.origin.name} />
            <KeyValue label="도착지" value={trip.destination.name} />
            <KeyValue label="예상 거리" value={formatKm(trip.estimate.roadKm)} />
            <KeyValue label="요금" value={formatWon(trip.finalFare ?? trip.estimate.totalFare)} strong />
            <KeyValue label="배차 시각" value={trip.matchedAt ? formatClock(trip.matchedAt) : '-'} />
            {trip.boardedAt && <KeyValue label="탑승 시각" value={formatClock(trip.boardedAt)} />}
            {trip.completedAt && <KeyValue label="하차 시각" value={formatClock(trip.completedAt)} />}
          </dl>

          {state.phase !== 'COMPLETED' && (
            <PassengerMemoNote user={trip.passenger} className="mt-2" />
          )}

          <div className="mt-3 flex flex-col gap-1.5">
            {state.phase === 'MATCHED' && (
              <button
                type="button"
                className="btn-primary w-full py-3.5"
                disabled={trip.otherDriver}
                onClick={() => store.boardPassenger()}
              >
                승객 탑승 완료
              </button>
            )}
            {state.phase === 'IN_PROGRESS' && (
              <button
                type="button"
                className="btn-dark w-full py-3.5"
                disabled={trip.otherDriver}
                onClick={() => store.completeTrip()}
              >
                목적지 도착 및 하차 완료
              </button>
            )}
            {state.phase === 'COMPLETED' && (
              <>
                <div className="rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-semibold text-emerald-700">
                  결제 완료 · {formatWon(trip.finalFare ?? trip.estimate.totalFare)}
                </div>
                <PassengerMemoEditor
                  user={trip.passenger}
                  title="운행 완료 · 단골 메모"
                  hint="이번 운행에서 알게 된 점을 남겨 두면 다음 호출 때 호출 카드에 바로 보입니다. 입력하지 않고 [다시 콜 대기]를 눌러 건너뛸 수도 있어요."
                />
                <button type="button" className="btn-primary w-full py-3.5" onClick={() => store.resetToIdle()}>
                  다시 콜 대기
                </button>
              </>
            )}
            {(state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS') && trip.otherDriver && (
              <p className="text-center text-[11px] text-slate-400">
                다른 기사에게 배정된 호출이라 조작할 수 없습니다.
              </p>
            )}
          </div>
        </Card>
      )}

      {/* 오늘 실적 */}
      <Card title="오늘 운행 실적">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] text-slate-400">운행 건수</p>
            <p className="text-xl font-black text-slate-900">{state.today.trips}건</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] text-slate-400">예상 수익</p>
            <p className="text-xl font-black text-slate-900">{formatWon(state.today.earnings)}</p>
          </div>
        </div>
        <p className="mt-2 text-[10px] text-slate-400">
          하차 완료 시 건수·수익이 누적되고, 미터기는 빈차로 돌아갑니다.
        </p>
      </Card>
    </div>
  );
}
