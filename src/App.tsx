import { useEffect } from 'react';
import { useTaxi } from './hooks/useTaxi';
import { taxiStore } from './store/taxiStore';
import { TopBar } from './components/TopBar';
import { PassengerView } from './components/PassengerView';
import { DriverView } from './components/DriverView';
import { DemoPanel } from './components/DemoPanel';
import { Toasts } from './components/Toasts';
import { PushBanner } from './components/PushBanner';
import { MatchDelayModal } from './components/MatchDelayModal';
import { PassengerProfileModal } from './components/PassengerProfile';

function OfflineBanner() {
  const { store } = useTaxi();
  return (
    <div className="mb-3 flex items-center gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-3 py-2.5">
      <span className="text-sm">📵</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-rose-700">네트워크 끊김 (시뮬레이션)</p>
        <p className="text-[11px] text-rose-600">
          마지막으로 확정된 상태를 그대로 보여 주고 있습니다. 복구하면 최신 상태로 자동
          동기화됩니다.
        </p>
      </div>
      <button type="button" className="btn-dark shrink-0 px-3 py-1.5 text-[11px]" onClick={() => store.setNetworkOnline(true)}>
        복구
      </button>
    </div>
  );
}

export default function App() {
  const { state } = useTaxi();

  // 15초 호출 카드 / 30초 매칭 타임아웃 감시
  useEffect(() => {
    const id = window.setInterval(() => taxiStore.tick(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="min-h-screen bg-slate-100">
      <TopBar />

      <main className="mx-auto max-w-[1500px] px-3 pb-28 pt-3 sm:px-4">
        {!state.online && <OfflineBanner />}

        <div
          className={`grid items-start gap-3 ${
            state.viewMode === 'BOTH'
              ? 'lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_340px]'
              : 'lg:grid-cols-[minmax(0,1fr)_340px]'
          }`}
        >
          {state.viewMode !== 'DRIVER' && <PassengerView />}
          {state.viewMode !== 'PASSENGER' && <DriverView />}
          <DemoPanel />
        </div>

        <footer className="mt-6 space-y-1 px-1 text-center text-[10px] leading-relaxed text-slate-400">
          <p>
            Mock WebSocket + BroadcastChannel 상태 동기화 · 티머니 T-600 MeterAdapter(모의) · 지도
            Leaflet + OpenStreetMap · 주소 변환·장소 검색 Nominatim · 요금·거리 규칙은 데모용
            근사치입니다.
          </p>
          <p>개인적인 택시 파일럿 데모 · 1~3단계 (호출·배차·운행) + 실시간 지도</p>
        </footer>
      </main>

      <MatchDelayModal />
      {state.viewMode !== 'DRIVER' && <PassengerProfileModal />}
      <PushBanner />
      <Toasts />
    </div>
  );
}
