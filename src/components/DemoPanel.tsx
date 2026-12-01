import { kmBetween } from '../lib/geo';
import { formatKm } from '../lib/geo';
import { useTaxi } from '../hooks/useTaxi';
import { MATCH_RADIUS_KM } from '../types/taxi';
import { DRIVER_DISTANCE_PRESETS } from '../data/places';
import { Badge, Card, Switch } from './ui';

export function DemoPanel() {
  const { state, store } = useTaxi();
  const driverKm = kmBetween(state.passengerLocation.location, state.driver.location.location);
  const withinRadius = driverKm <= MATCH_RADIUS_KM;

  return (
    <aside className="flex flex-col gap-3 lg:sticky lg:top-[74px] lg:self-start">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-base font-extrabold text-slate-900">데모 컨트롤</h2>
        <Badge tone="slate">테스트용</Badge>
      </div>

      <Card title="기사 거리 (5km 반경 판정)">
        <div className="flex items-baseline justify-between">
          <p className="text-2xl font-black text-slate-900">{driverKm.toFixed(1)}<span className="ml-1 text-sm font-semibold text-slate-400">km</span></p>
          <Badge tone={withinRadius ? 'green' : 'rose'}>
            {withinRadius ? '반경 5km 이내' : '반경 5km 밖'}
          </Badge>
        </div>
        <input
          type="range"
          min={0.5}
          max={10}
          step={0.1}
          value={Math.min(10, Math.max(0.5, Number(driverKm.toFixed(1))))}
          aria-label="기사 거리 조절"
          onChange={(event) => store.setDriverDistanceKm(Number(event.target.value))}
          className="mt-3 w-full accent-amber-500"
        />
        <div className="mt-1 flex justify-between text-[9px] text-slate-400">
          <span>0.5km</span>
          <span className="font-bold text-amber-600">5km</span>
          <span>10km</span>
        </div>
        <div className="mt-2 grid grid-cols-5 gap-1">
          {DRIVER_DISTANCE_PRESETS.map((km) => (
            <button
              key={km}
              type="button"
              onClick={() => store.setDriverDistanceKm(km)}
              className={`rounded-lg border px-1 py-1.5 text-[10px] font-bold transition ${
                Math.abs(driverKm - km) < 0.15
                  ? 'border-amber-500 bg-amber-50 text-amber-700'
                  : 'border-slate-200 text-slate-500 hover:border-slate-400'
              }`}
            >
              {km}km
            </button>
          ))}
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
          빈차(AVAILABLE) + 5km 이내일 때만 호출 카드가 뜨고, 지도 위 기사 마커·5km 반경 원도 함께
          움직입니다. 호출 중 거리를 5km 밖으로 옮기면 호출 카드가 닫힙니다.
        </p>
      </Card>

      <Card title="예외 상황">
        <button
          type="button"
          className="btn-ghost w-full py-2.5 text-xs text-slate-500"
          disabled={state.phase !== 'REQUESTING'}
          onClick={() => store.simulateOtherDriverAccept()}
        >
          예외 시뮬: 이미 다른 운행 배정됨
        </button>
        <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
          1:1 프라이빗 호출에서는 나오지 않아야 하는 예외 케이스 검사용입니다. 실행하면 승객은 다른
          기사 배정 상태를, 내 화면은 조작 불가 상태를 보게 됩니다.
        </p>
        <div className="mt-3 space-y-3">
          <Switch
            label="네트워크 끊김 시뮬레이션"
            hint={
              state.online
                ? '켜면 조작이 막히고 마지막 확정 상태를 유지합니다'
                : '복구하면 최신 상태로 자동 동기화됩니다'
            }
            checked={!state.online}
            onChange={(next) => store.setNetworkOnline(!next)}
          />
          {state.pendingRemote && (
            <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-[10px] font-semibold text-amber-700">
              다른 화면에서 온 최신 상태 1건 대기 중 — 복구 시 반영됩니다.
            </p>
          )}
          <Switch
            label="푸시 알림"
            hint={`인앱 배너 + 브라우저 알림 · 권한: ${state.pushPermission}`}
            checked={state.pushEnabled}
            onChange={(next) => void store.setPushEnabled(next)}
          />
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
          매칭 타임아웃 30초 · 호출 카드 15초. 두 탭을 함께 열면 BroadcastChannel로 상태가
          동기화되므로, 한 탭은 승객 화면, 다른 탭은 기사 화면으로 테스트할 수 있습니다.
        </p>
      </Card>

      <Card title="시나리오 가이드">
        <ol className="list-inside list-decimal space-y-1 text-[11px] leading-relaxed text-slate-600">
          <li>도착지를 고르고 [내 단골 기사님 호출]</li>
          <li>기사 화면에서 15초 안에 [수락]</li>
          <li>[승객 탑승 완료] → [목적지 도착 및 하차 완료]</li>
          <li>영수증 확인 후 [다시 콜 대기]</li>
        </ol>
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            className="btn-ghost py-2 text-xs"
            onClick={() => {
              store.setDriverStatus('AVAILABLE');
              store.setDriverDistanceKm(3);
            }}
          >
            기사 준비 (빈차·3km)
          </button>
          <button
            type="button"
            className="btn-danger py-2 text-xs"
            onClick={() => store.reset()}
          >
            데모 초기화
          </button>
        </div>
        <p className="mt-2 text-[10px] text-slate-400">
          현재 기사 거리 {formatKm(driverKm)} · 기사 상태 {state.driver.status}
        </p>
      </Card>
    </aside>
  );
}
