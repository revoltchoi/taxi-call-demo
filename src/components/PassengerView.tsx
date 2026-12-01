import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNow, useTaxi } from '../hooks/useTaxi';
import { useGeolocation } from '../hooks/useGeolocation';
import {
  approximateAddress,
  formatCoordinate,
  geocodeClient,
  MIN_SEARCH_LENGTH,
} from '../lib/geocode';
import { formatClock, formatKm, formatWon, kmBetween } from '../lib/geo';
import { estimateFare } from '../lib/fare';
import {
  DESTINATION_PRESETS,
  PASSENGER_B,
  PASSENGER_LOCATION_PRESETS,
  makeCustomDestination,
} from '../data/places';
import { MATCH_RADIUS_KM, type Place } from '../types/taxi';
import { resolveCallBlock } from '../store/taxiStore';
import { Badge, Card, DRIVER_STATUS_LABEL, KeyValue, METER_STATUS_LABEL, Spinner, StepBar } from './ui';
import { TaxiMap } from './TaxiMap';
import { PassengerProfileCard } from './PassengerProfile';

type AddressStatus = 'idle' | 'loading' | 'ready' | 'error';
type SearchStatus = 'idle' | 'loading' | 'ready' | 'error';

const SOURCE_LABEL: Record<string, string> = {
  gps: 'GPS 현재 위치',
  map: '지도에서 선택',
  preset: '프리셋',
  osm: '장소 검색',
  custom: '직접 입력',
};

const GEO_LABEL: Record<string, { tone: 'slate' | 'amber' | 'green' | 'rose' | 'blue'; text: string }> = {
  idle: { tone: 'slate', text: 'GPS 대기' },
  locating: { tone: 'amber', text: 'GPS 확인 중' },
  granted: { tone: 'green', text: 'GPS 확인됨' },
  denied: { tone: 'rose', text: 'GPS 권한 거부' },
  unsupported: { tone: 'slate', text: 'GPS 미지원' },
  insecure: { tone: 'rose', text: 'HTTPS 아님' },
  timeout: { tone: 'amber', text: 'GPS 시간 초과' },
  error: { tone: 'rose', text: 'GPS 오류' },
};

export function PassengerView() {
  const { state, store } = useTaxi();
  const now = useNow(200);
  const geo = useGeolocation();
  const [query, setQuery] = useState('');
  const [osmResults, setOsmResults] = useState<Place[]>([]);
  const [searchStatus, setSearchStatus] = useState<SearchStatus>('idle');
  const [addressStatus, setAddressStatus] = useState<AddressStatus>('idle');
  const [addressMessage, setAddressMessage] = useState<string | null>(null);

  const trip = state.trip;
  const location = state.passengerLocation;
  const estimate = useMemo(() => {
    if (!state.destination) return null;
    const active =
      state.phase === 'REQUESTING' || state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS';
    if (active && trip?.estimate) return trip.estimate;
    // GPS·지도로 출발지가 바뀌면 요금도 바로 다시 계산합니다.
    return estimateFare(location.location, state.destination.location);
  }, [state.destination, state.phase, trip, location]);
  const lastFixRef = useRef<number | null>(null);
  const lastLookupRef = useRef<string>('');
  const manualOverrideRef = useRef(false);

  const driverKm = useMemo(
    () => kmBetween(location.location, state.driver.location.location),
    [location, state.driver.location],
  );

  const remainingMatchMs = state.matchDeadline ? state.matchDeadline - now : 0;
  const canRequest =
    Boolean(state.destination) &&
    (state.phase === 'IDLE' || state.phase === 'COMPLETED' || state.phase === 'CANCELED');

  /** 역지오코딩으로 한국식 주소를 찾아 출발지 카드에 반영 */
  const lookupAddress = useCallback(
    async (place: Place) => {
      if (place.source !== 'gps' && place.source !== 'map') return;
      setAddressStatus('loading');
      setAddressMessage(null);
      try {
        const result = await geocodeClient.reverse(place.location.lat, place.location.lng);
        store.updatePassengerAddress(result.address.full, result.address.short);
        setAddressStatus('ready');
        setAddressMessage(result.address.full);
      } catch (error) {
        const kind = (error as { kind?: string })?.kind;
        setAddressStatus('error');
        setAddressMessage(
          kind === 'rate-limit'
            ? '주소 서비스 요청이 잠시 제한되었습니다. 조금 뒤 [현재 위치 새로고침]을 눌러 주세요.'
            : '주소를 확인하지 못해 좌표와 근사 동네명으로 표시합니다.',
        );
      }
    },
    [store],
  );

  // GPS 측위 성공 → 출발지 반영 (사용자가 직접 위치를 고른 뒤에는 덮어쓰지 않음)
  useEffect(() => {
    if (geo.status !== 'granted' || !geo.coords || !geo.at) return;
    if (lastFixRef.current === geo.at) return;
    lastFixRef.current = geo.at;
    if (manualOverrideRef.current) return;
    store.applyGpsLocation(geo.coords, { accuracyM: geo.accuracyM, silent: true });
  }, [geo.status, geo.coords, geo.at, geo.accuracyM, store]);

  // 출발지가 GPS/지도 지점이면 주소를 한 번 조회 (같은 좌표는 캐시)
  useEffect(() => {
    const key = `${location.location.lat.toFixed(4)},${location.location.lng.toFixed(4)}`;
    if (location.source !== 'gps' && location.source !== 'map') {
      lastLookupRef.current = '';
      setAddressStatus('idle');
      setAddressMessage(null);
      return;
    }
    if (lastLookupRef.current === key) return;
    lastLookupRef.current = key;
    void lookupAddress(location);
  }, [location, lookupAddress]);

  // 도착지 검색: 프리셋 즉시 매칭 + Nominatim 한국 장소 검색(450ms 디바운스)
  const presetMatches = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    return DESTINATION_PRESETS.filter((p) => p.name.includes(q) || (p.address ?? '').includes(q));
  }, [query]);

  useEffect(() => {
    const q = query.trim();
    if ([...q].length < MIN_SEARCH_LENGTH) {
      setOsmResults([]);
      setSearchStatus('idle');
      return;
    }

    let cancelled = false;
    setSearchStatus('loading');
    const timer = window.setTimeout(() => {
      geocodeClient
        .search(q)
        .then((places) => {
          if (cancelled) return;
          setOsmResults(places);
          setSearchStatus('ready');
        })
        .catch(() => {
          if (cancelled) return;
          setOsmResults([]);
          setSearchStatus('error');
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const suggestions = useMemo(() => {
    const seen = new Set(presetMatches.map((place) => place.id));
    return [...presetMatches, ...osmResults.filter((place) => !seen.has(place.id))].slice(0, 7);
  }, [presetMatches, osmResults]);

  const handleLocate = () => {
    manualOverrideRef.current = false;
    geo.locate();
  };

  const handlePreset = (place: Place) => {
    manualOverrideRef.current = true;
    store.setPassengerLocation(place, { source: 'preset' });
  };

  const handleMapPick = (coords: { lat: number; lng: number }) => {
    manualOverrideRef.current = true;
    store.setPassengerLocation(
      {
        id: `map-${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`,
        name: '지도에서 고른 위치',
        address: '주소 확인 중…',
        location: coords,
        source: 'map',
      },
      { source: 'map' },
    );
  };

  const handleRefreshAddress = () => {
    lastLookupRef.current = '';
    if (location.source === 'gps') {
      manualOverrideRef.current = false;
      geo.locate();
    }
    void lookupAddress(location);
  };

  const selectDestination = (place: Place) => {
    store.setDestination(place);
    setQuery('');
    setOsmResults([]);
  };

  const geoLabel = GEO_LABEL[geo.status] ?? GEO_LABEL.idle;
  const isB = state.activePassenger === 'B';
  const activeUser = isB ? PASSENGER_B : state.passenger;
  const tripIsMine = !trip || trip.passenger.id === activeUser.id;

  // 기사님이 지금 호출을 받을 수 있는지 미리 판정 — 받을 수 없으면
  // '기사를 찾는 중' 프로그레스바(REQUESTING)로 넘어가지 않고 사유를 즉시 보여 줍니다.
  const callBlock = useMemo(() => resolveCallBlock(state), [state]);
  const blockTone: 'slate' | 'amber' | 'green' | 'blue' | 'rose' =
    callBlock?.code === 'DRIVER_DRIVING'
      ? 'blue'
      : callBlock?.code === 'OUT_OF_RADIUS'
        ? 'rose'
        : callBlock
          ? 'amber'
          : 'green';
  const blockIcon =
    callBlock?.code === 'TRIP_RUNNING' ? '🚕' : callBlock?.code === 'OTHER_TRIP' ? '⏳' : '🚫';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5 px-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900">
            {isB ? '다른 단골 손님 B 화면' : '단골 승객 화면'}
          </h2>
          <div
            className="flex rounded-lg bg-slate-200 p-0.5 text-[11px] font-bold"
            role="group"
            aria-label="승객 시점 전환"
          >
            <button
              type="button"
              onClick={() => store.setActivePassenger('A')}
              aria-pressed={!isB}
              className={`rounded-md px-2.5 py-1.5 transition ${
                !isB ? 'bg-white text-slate-900 shadow' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              단골 손님 A (나)
            </button>
            <button
              type="button"
              onClick={() => store.setActivePassenger('B')}
              aria-pressed={isB}
              className={`rounded-md px-2.5 py-1.5 transition ${
                isB ? 'bg-white text-slate-900 shadow' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              다른 단골 손님 B
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Badge tone="blue">PASSENGER · {activeUser.name}</Badge>
          <Badge tone="slate">1:1 프라이빗</Badge>
          <Badge tone={callBlock ? blockTone : 'green'}>
            {callBlock ? callBlock.label : '기사님 빈차 · 호출 가능'}
          </Badge>
        </div>
      </div>

      {/* 기사님 상태 사전 안내 — 호출 전에 받을 수 있는지 먼저 알려 줍니다 */}
      <Card
        className={
          callBlock ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50'
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={`text-sm font-bold ${
                callBlock ? 'text-amber-900' : 'text-emerald-800'
              }`}
            >
              {callBlock ? `${blockIcon} ${callBlock.message}` : '✅ 지금 호출하면 바로 배차돼요'}
            </p>
            <p
              className={`mt-1 text-[11px] leading-snug ${
                callBlock ? 'text-amber-800' : 'text-emerald-700'
              }`}
            >
              {callBlock
                ? callBlock.hint
                : `기사님이 빈차이고 직선거리 ${driverKm.toFixed(1)}km (반경 5km 이내)예요.`}
            </p>
          </div>
          <Badge tone={callBlock ? blockTone : 'green'}>
            {callBlock ? callBlock.label : '빈차'}
          </Badge>
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
          <span>기사님 상태 {DRIVER_STATUS_LABEL[state.driver.status]}</span>
          <span>·</span>
          <span>미터기 {METER_STATUS_LABEL[state.meter.status]}</span>
          <span>·</span>
          <span>직선거리 {formatKm(driverKm)}</span>
          <span>·</span>
          <span>기사님이 수락하면 배차 완료</span>
        </p>
      </Card>

      {/* 내 정보(승객 프로필) — 언제든 수정 */}
      {!isB && <PassengerProfileCard />}

      {isB && (
        <Card className="border-violet-200 bg-violet-50">
          <p className="text-sm font-bold text-violet-900">다른 단골 손님 B 시점</p>
          <p className="mt-1 text-[11px] leading-snug text-violet-800">
            같은 단골 기사(최봉기)에게 호출하는 두 번째 손님 화면입니다. 데모에서는 출발지·도착지를
            손님 A와 함께 사용합니다.
          </p>
          {callBlock ? (
            <p className="mt-2 rounded-lg bg-white/80 px-2.5 py-2 text-xs font-bold text-rose-600">
              {callBlock.message} · {callBlock.hint}
            </p>
          ) : (
            <p className="mt-2 rounded-lg bg-white/80 px-2.5 py-2 text-xs font-bold text-emerald-700">
              기사님이 빈차입니다. 지금 호출하면 바로 배차됩니다.
            </p>
          )}
        </Card>
      )}

      {/* 실시간 지도 */}
      <Card
        title="실시간 지도"
        right={
          <button
            type="button"
            className="text-[11px] font-semibold text-amber-600 hover:text-amber-700"
            onClick={handleRefreshAddress}
          >
            현재 위치 새로고침
          </button>
        }
      >
        <TaxiMap
          origin={location}
          destination={state.destination}
          driver={state.driver.location}
          variant="passenger"
          height={280}
          onPickOrigin={handleMapPick}
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
          <Badge tone={geoLabel.tone}>{geoLabel.text}</Badge>
          <span>
            출발 ↔ 도착 {state.destination ? formatKm(kmBetween(location.location, state.destination.location)) : '—'}
          </span>
          <span>·</span>
          <span>
            내 단골 기사 {formatKm(driverKm)} {driverKm <= MATCH_RADIUS_KM ? '이내' : '밖'}
          </span>
          <span className="ml-auto text-slate-400">
            지도 © OpenStreetMap 기여자 · 주소 Nominatim
          </span>
        </div>
      </Card>

      {/* 1. 현재 위치 */}
      <Card
        step="1"
        title="출발지 (내 현재 위치)"
        right={<Badge tone="amber">{SOURCE_LABEL[location.source ?? 'preset'] ?? '프리셋'}</Badge>}
      >
        <div className="flex items-start gap-2">
          <span className="mt-0.5 text-base leading-none">📍</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900">{location.name}</p>
            <p className="mt-0.5 text-[12px] leading-snug text-slate-600">
              {addressStatus === 'loading' && location.source !== 'preset' ? (
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Spinner className="h-3 w-3" /> 주소 확인 중…
                </span>
              ) : (
                location.address
              )}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
              <span className="font-mono">{formatCoordinate(location.location.lat, location.location.lng)}</span>
              {typeof location.accuracyM === 'number' && <span>정확도 ±{Math.round(location.accuracyM)}m</span>}
              {addressStatus === 'error' && addressMessage && (
                <span className="text-rose-500">{addressMessage}</span>
              )}
            </p>
          </div>
        </div>

        {geo.status !== 'granted' && (
          <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-800">
            <span className="font-bold">위치 안내</span> · {geo.message}
            {geo.status !== 'locating' && (
              <>
                {' '}
                지도를 눌러 출발지를 직접 지정하거나 아래 [내 위치 다시 잡기]를 눌러 주세요.
                {location.source === 'preset' && ` 현재는 ‘${location.name}’ 기준입니다.`}
              </>
            )}
          </p>
        )}

        <div className="mt-3 flex gap-1.5">
          <button type="button" className="btn-dark flex-1 py-2.5 text-xs" onClick={handleLocate}>
            📡 내 위치 다시 잡기
          </button>
          <button type="button" className="btn-ghost px-3 py-2.5 text-xs" onClick={handleRefreshAddress}>
            현재 위치 새로고침
          </button>
        </div>

        <div className="mt-3">
          <label className="text-[10px] font-semibold text-slate-400" htmlFor="origin-preset">
            프리셋에서 고르기
          </label>
          <select
            id="origin-preset"
            aria-label="현재 위치 선택"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-amber-400"
            value={PASSENGER_LOCATION_PRESETS.some((p) => p.id === location.id) ? location.id : ''}
            onChange={(event) => {
              const place = PASSENGER_LOCATION_PRESETS.find((p) => p.id === event.target.value);
              if (place) handlePreset(place);
            }}
          >
            {!PASSENGER_LOCATION_PRESETS.some((p) => p.id === location.id) && (
              <option value="">{location.source === 'gps' ? 'GPS 현재 위치' : '지도에서 고른 위치'}</option>
            )}
            {PASSENGER_LOCATION_PRESETS.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[10px] text-slate-400">
            실패 시 폴백: {approximateAddress(location.location.lat, location.location.lng)}
          </p>
        </div>
      </Card>

      {/* 2. 도착지 */}
      <Card
        step="2"
        title="어디로 가시나요?"
        right={<Badge tone="slate">프리셋 + 실제 장소 검색</Badge>}
      >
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
              if (event.key === 'Enter' && suggestions[0]) {
                selectDestination(suggestions[0]);
              }
            }}
            placeholder="도착지 검색 (예: 코엑스, 위례중앙로)"
            aria-label="도착지 검색"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-amber-400"
          />
          <button
            type="button"
            className="btn-ghost px-3 py-2 text-xs"
            disabled={!suggestions[0]}
            onClick={() => suggestions[0] && selectDestination(suggestions[0])}
          >
            선택
          </button>
        </div>

        {query.trim() && (
          <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
            {suggestions.map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  onClick={() => selectDestination(place)}
                  className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-800">{place.name}</span>
                    <span className="block truncate text-[11px] text-slate-400">{place.address}</span>
                  </span>
                  {place.source === 'osm' && <Badge tone="green">OSM</Badge>}
                </button>
              </li>
            ))}

            {suggestions.length === 0 && searchStatus === 'loading' && (
              <li className="flex items-center gap-2 px-3 py-2.5 text-[11px] text-slate-400">
                <Spinner className="h-3 w-3" /> 장소를 검색하고 있습니다…
              </li>
            )}
            {suggestions.length === 0 && searchStatus !== 'loading' && (
              <li className="px-3 py-2.5 text-[11px] text-slate-500">
                {searchStatus === 'error'
                  ? '주소 서비스를 사용할 수 없어 직접 입력으로 대체합니다.'
                  : '검색 결과가 없습니다.'}{' '}
                <button
                  type="button"
                  className="font-semibold text-amber-600 hover:text-amber-700"
                  onClick={() => selectDestination(makeCustomDestination(query.trim()))}
                >
                  ‘{query.trim()}’ 직접 입력으로 선택
                </button>
              </li>
            )}
          </ul>
        )}

        {searchStatus === 'loading' && suggestions.length > 0 && (
          <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
            <Spinner className="h-3 w-3" /> 실제 장소 검색 중…
          </p>
        )}

        {state.destination && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-white">
            <div className="min-w-0">
              <p className="text-[10px] text-slate-400">도착지</p>
              <p className="truncate text-sm font-bold">{state.destination.name}</p>
              {state.destination.address && (
                <p className="truncate text-[10px] text-slate-400">{state.destination.address}</p>
              )}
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
      {tripIsMine && state.phase !== 'IDLE' && <StepBar phase={state.phase} />}

      {/* 다른 손님의 운행이 진행 중인 경우 (손님 B 시점 등) */}
      {!tripIsMine &&
        trip &&
        (state.phase === 'REQUESTING' ||
          state.phase === 'MATCHED' ||
          state.phase === 'IN_PROGRESS') && (
        <Card className="border-rose-200 bg-rose-50">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-rose-700">기사님이 다른 손님 운행 중이에요</p>
            <Badge tone="rose">{state.driver.status === 'AVAILABLE' ? '호출 대기' : '빈차 아님'}</Badge>
          </div>
          <dl className="mt-2 divide-y divide-rose-100">
            <KeyValue label="호출 손님" value={trip.passenger.name} />
            <KeyValue label="출발" value={trip.origin.name} />
            <KeyValue label="도착지" value={trip.destination.name} />
            <KeyValue label="상태" value={state.driver.status === 'AVAILABLE' ? '기사님 확인 중' : '운행 중'} />
          </dl>
          <p className="mt-2 text-[11px] leading-snug text-rose-600">
            {callBlock?.message ?? '기사님이 빈차가 되면 바로 호출할 수 있습니다.'}
          </p>
        </Card>
      )}

      {(!tripIsMine || state.phase === 'IDLE' || state.phase === 'COMPLETED' || state.phase === 'CANCELED') && (
        <div className="flex flex-col gap-1.5">
          {/* 호출 직전에 사유를 먼저 알려 주고, 눌렀을 때도 토스트로 같은 사유를 보여 줍니다. */}
          {callBlock && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-center">
              <p className="text-xs font-bold leading-snug text-amber-900">{callBlock.message}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-amber-800">{callBlock.hint}</p>
            </div>
          )}
          <button
            type="button"
            className={`w-full animate-none py-4 text-base disabled:animate-none ${
              callBlock ? 'btn-ghost text-slate-500' : 'btn-primary'
            }`}
            disabled={!canRequest}
            onClick={() => store.requestTaxi()}
          >
            {callBlock
              ? `호출 불가 · ${callBlock.label}`
              : tripIsMine && (state.phase === 'COMPLETED' || state.phase === 'CANCELED')
                ? '내 단골 기사님께 다시 호출'
                : '내 단골 기사님 호출'}
          </button>
          {callBlock ? (
            <p className="text-center text-[10px] text-slate-400">
              기사님이 받을 수 있는 상태가 되면 [호출] 버튼이 파랗게 바뀝니다.
            </p>
          ) : (
            <p className="text-center text-[10px] text-slate-400">
              최봉기 기사님에게만 전달되는 1:1 프라이빗 호출입니다 (오픈 배차 아님)
            </p>
          )}
        </div>
      )}

      {tripIsMine && !state.destination && (
        <p className="text-center text-[11px] text-slate-400">도착지를 선택하면 호출할 수 있습니다.</p>
      )}

      {tripIsMine && state.phase === 'REQUESTING' && (
        <Card className="border-amber-300 bg-amber-50">
          <div className="flex items-center gap-3">
            <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-amber-400 text-lg animate-pulseRing">
              🚕
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">최봉기 기사님께 호출을 보냈습니다</p>
              <p className="text-[11px] text-slate-500">
                1:1 프라이빗 호출 · 남은 시간 {Math.min(30, Math.max(0, Math.ceil(remainingMatchMs / 1000)))}초 / 30초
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
            <span className="font-semibold text-slate-700">호출 상태</span> · 기사님 빈차 · 거리{' '}
            {driverKm.toFixed(1)}km{' '}
            {driverKm <= MATCH_RADIUS_KM ? (
              <span className="font-semibold text-emerald-600">반경 5km 이내</span>
            ) : (
              <span className="font-semibold text-rose-600">반경 5km 밖</span>
            )}
          </div>

          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
            15초 안에 수락하지 않으면 호출 카드가 닫히고, 30초가 지나면 매칭 지연 안내가 뜹니다.
          </p>

          <button type="button" className="btn-danger mt-3 w-full" onClick={() => store.cancelTrip()}>
            호출 취소
          </button>
        </Card>
      )}

      {tripIsMine && state.phase === 'MATCHED' && trip?.driver && (
        <Card className="border-emerald-300 bg-emerald-50">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-emerald-800">내 단골 기사님이 출발지로 오고 있습니다</p>
            <Badge tone="green">약 {trip.etaMin ?? 2}분 후 도착</Badge>
          </div>
          <div className="mt-3 rounded-xl border border-emerald-200 bg-white px-3 py-3">
            <p className="text-2xl font-black tracking-tight text-slate-900">{trip.driver.vehicle?.plate}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {trip.driver.vehicle?.model} · {trip.driver.vehicle?.color}
            </p>
            <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
              <div>
                <p className="text-[10px] text-slate-400">단골 기사</p>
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
              예외 시뮬레이션: 이 운행은 이미 다른 기사에게 배정된 상태입니다.
            </p>
          )}
          <button type="button" className="btn-danger mt-3 w-full" onClick={() => store.cancelTrip()}>
            호출 취소
          </button>
        </Card>
      )}

      {tripIsMine && state.phase === 'IN_PROGRESS' && trip && (
        <Card className="border-sky-300 bg-sky-50">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-sky-900">운행 중</p>
            <Badge tone="blue">{trip.destination.name} 방면</Badge>
          </div>
          <dl className="mt-2 divide-y divide-sky-100">
            <KeyValue label="출발" value={trip.origin.name} />
            <KeyValue label="도착지" value={trip.destination.name} />
            <KeyValue label="탑승 시각" value={trip.boardedAt ? formatClock(trip.boardedAt) : '-'} />
            <KeyValue label="예상 요금" value={formatWon(trip.estimate.totalFare)} strong />
          </dl>
          <p className="mt-2 text-[11px] text-sky-700">
            기사 화면에서 [목적지 도착 및 하차 완료]를 누르면 영수증이 표시됩니다.
          </p>
        </Card>
      )}

      {tripIsMine && state.phase === 'COMPLETED' && trip && (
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
              <dd>
                {formatKm(trip.estimate.roadKm)} (직선 {formatKm(trip.estimate.straightKm)})
              </dd>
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

      {tripIsMine && state.phase === 'CANCELED' && (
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
