import type {
  CallBlock,
  CallOffer,
  DriverStatus,
  LatLng,
  MeterStatus,
  PassengerMemos,
  PassengerProfile,
  Place,
  PlaceSource,
  PassengerSlot,
  PushBanner,
  Toast,
  ToastKind,
  Trip,
  TripStatus,
  User,
  VehicleInfo,
  ViewMode,
} from '../types/taxi';
import { MATCH_RADIUS_KM, MATCH_TIMEOUT_MS, OFFER_TIMEOUT_MS } from '../types/taxi';
import { kmBetween, offsetLocation } from '../lib/geo';
import { approximateAddress } from '../lib/geocode';
import { estimateFare, estimatePickupMinutes } from '../lib/fare';
import {
  DEFAULT_DRIVER,
  DEFAULT_DRIVER_LOCATION,
  DEFAULT_PASSENGER_LOCATION,
  OTHER_DRIVER,
  PASSENGER,
  PASSENGER_B,
} from '../data/places';
import {
  getPushPermission,
  requestPushPermission,
  sendBrowserNotification,
  type PushPermission,
} from '../services/notifications';
import { driverStatusForMeter, meterStatusForDriver } from '../services/meterAdapter';
import { readStoredProfile, sanitizeProfile, writeStoredProfile } from '../lib/profile';
import { memoKeyFor, readStoredMemos, withMemo, writeStoredMemos } from '../lib/memo';
import { isBlockedPassenger, readStoredBlocks, withBlock, writeStoredBlocks } from '../lib/block';

/** 승객 프로필(이름·연락처)을 손님 A 사용자에 반영 */
export function passengerWithProfile(profile: PassengerProfile | null): User {
  if (!profile) return PASSENGER;
  return { ...PASSENGER, name: profile.name, phone: profile.phone };
}

export interface DriverSession extends User {
  status: DriverStatus;
  location: Place;
  vehicle: VehicleInfo;
}

export interface TaxiState {
  revision: number;
  updatedAt: number;
  viewMode: ViewMode;
  /** 네트워크 끊김 시뮬레이션 */
  online: boolean;
  offlineSince: number | null;
  /** 오프라인 동안 다른 화면에서 온 최신 상태를 대기 중 */
  pendingRemote: boolean;
  pushEnabled: boolean;
  pushPermission: PushPermission;
  pushBanner: PushBanner | null;

  passenger: User;
  /** 승객 본인 정보 (첫 실행 등록·설정에서 수정, localStorage 저장) */
  passengerProfile: PassengerProfile | null;
  /** 기사 전용 단골 승객 메모 (승객 ID 기준, localStorage 저장) */
  passengerMemos: PassengerMemos;
  /** 기사 전용 조용한 차단 목록 (승객 ID 기준, 승객에게는 비공개) */
  blockedPassengerKeys: string[];
  /** 첫 실행 등록 모달을 '나중에' 로 닫았는지 (탭 로컬 값) */
  profilePromptDismissed: boolean;
  /** 승객 화면 시점: A = 나(봉기 님), B = 다른 단골 손님 */
  activePassenger: PassengerSlot;
  passengerLocation: Place;
  destination: Place | null;

  phase: TripStatus;
  trip: Trip | null;
  matchDeadline: number | null;
  showMatchDelay: boolean;
  /** 마지막으로 호출이 막힌 사유 (호출 버튼을 눌렀을 때 즉시 안내) */
  callBlock: CallBlock | null;

  driver: DriverSession;
  offer: CallOffer | null;
  driverNotice: string | null;
  declinedTripIds: string[];
  otherDriverName: string | null;

  meter: { adapterId: string; status: MeterStatus; syncedAt: number | null };
  today: { trips: number; earnings: number };
  toasts: Toast[];
}

export interface TaxiStoreOptions {
  channelName?: string | null;
  now?: () => number;
  toastMs?: number;
  enableTimers?: boolean;
}

let idSeq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++idSeq}`;

export function createInitialState(now: number = Date.now()): TaxiState {
  return {
    revision: 0,
    updatedAt: now,
    viewMode: 'BOTH',
    online: true,
    offlineSince: null,
    pendingRemote: false,
    pushEnabled: false,
    pushPermission: 'default',
    pushBanner: null,

    passenger: PASSENGER,
    passengerProfile: null,
    passengerMemos: {},
    blockedPassengerKeys: [],
    profilePromptDismissed: false,
    activePassenger: 'A',
    passengerLocation: DEFAULT_PASSENGER_LOCATION,
    destination: null,

    phase: 'IDLE',
    trip: null,
    matchDeadline: null,
    showMatchDelay: false,
    callBlock: null,

    driver: { ...DEFAULT_DRIVER, status: 'AVAILABLE', location: DEFAULT_DRIVER_LOCATION },
    offer: null,
    driverNotice: null,
    declinedTripIds: [],
    otherDriverName: null,

    meter: { adapterId: 'mock-tmoney-t600', status: 'EMPTY', syncedAt: null },
    today: { trips: 0, earnings: 0 },
    toasts: [],
  };
}

/** 5km 반경 + 빈차 조건을 만족하면 기사에게 보낼 호출 카드를 만듭니다. */
export function buildOffer(state: TaxiState, now: number): CallOffer | null {
  const trip = state.trip;
  if (!trip) return null;
  if (state.phase !== 'REQUESTING') return null;
  if (!state.matchDeadline || now >= state.matchDeadline) return null;
  if (state.driver.status !== 'AVAILABLE') return null;
  // 조용히 차단한 승객의 호출은 호출 카드로 만들지 않습니다 (기사 알림도 없음).
  if (isBlockedPassenger(state.blockedPassengerKeys, trip.passenger)) return null;
  if (state.declinedTripIds.includes(trip.id)) return null;
  if (!state.online) return null;

  const distanceKm = kmBetween(state.passengerLocation.location, state.driver.location.location);
  if (distanceKm > MATCH_RADIUS_KM) return null;

  return {
    id: `offer-${trip.id}`,
    tripId: trip.id,
    expiresAt: now + OFFER_TIMEOUT_MS,
    origin: trip.origin,
    destination: trip.destination,
    estimate: trip.estimate,
    distanceKm: Number(distanceKm.toFixed(2)),
  };
}

/**
 * 기사님이 지금 호출을 받을 수 있는지 — 상태(DriverStatus)와 미터기(MeterStatus)를 함께 봅니다.
 * 미터기(T-600) 상태가 기사 상태와 다르면 미터기를 우선합니다.
 */
function effectiveDriverStatus(state: TaxiState): DriverStatus {
  if (state.driver.status === 'AVAILABLE' && state.meter.status !== 'EMPTY') {
    return driverStatusForMeter[state.meter.status];
  }
  return state.driver.status;
}

/**
 * 기사 상태·미터기·직선거리만 보고 호출 가능 여부를 판정합니다.
 * 받을 수 없으면 즉시 보여 줄 사유를, 받을 수 있으면 null 을 돌려줍니다.
 */
export function callBlockForDriverStatus(state: TaxiState): CallBlock | null {
  const status = effectiveDriverStatus(state);
  const distanceKm = kmBetween(state.passengerLocation.location, state.driver.location.location);

  if (status === 'OFFLINE') {
    return {
      code: 'DRIVER_OFF_DUTY',
      label: '기사님 휴무',
      message: '기사님이 현재 휴무(운행 종료) 중이에요',
      hint: '기사님이 운행을 재개하면 바로 호출할 수 있어요.',
    };
  }
  if (status === 'MATCHED') {
    return {
      code: 'DRIVER_RESERVED',
      label: '기사님 예약(픽업) 중',
      message: '기사님이 현재 다른 예약 손님 픽업 중이에요',
      hint: '픽업이 끝나고 빈차가 되면 호출할 수 있어요.',
    };
  }
  if (status === 'IN_PROGRESS') {
    return {
      code: 'DRIVER_DRIVING',
      label: '기사님 운행 중',
      message: '기사님이 현재 다른 손님과 운행 중이에요',
      hint: '운행이 끝나고 빈차가 되면 호출할 수 있어요.',
    };
  }
  if (distanceKm > MATCH_RADIUS_KM) {
    return {
      code: 'OUT_OF_RADIUS',
      label: '기사님 5km 밖',
      message: `기사님이 현재 반경 5km 밖에 계세요 (직선거리 ${distanceKm.toFixed(1)}km)`,
      hint: '기사님이 반경 5km 안으로 들어오면 호출할 수 있어요.',
      distanceKm,
    };
  }
  return null;
}

/**
 * 승객 화면 시점(A·B)에서 지금 호출이 되는지 판정합니다.
 * 호출 가능(빈차 + 5km 이내)이면 null, 아니면 즉시 안내할 사유를 돌려줍니다.
 */
export function resolveCallBlock(state: TaxiState): CallBlock | null {
  if (!state.online) {
    return {
      code: 'NETWORK_OFFLINE',
      label: '오프라인',
      message: '네트워크가 끊겨 있어요',
      hint: '연결이 복구되면 다시 호출해 주세요.',
    };
  }

  const activeUser = state.activePassenger === 'B' ? PASSENGER_B : state.passenger;

  // 기사 전용 '조용한 차단' — 차단 사실은 알리지 않고, 기사님이 빈차여도
  // 승객에게는 '휴무(부재중)'으로만 보이게 합니다.
  if (isBlockedPassenger(state.blockedPassengerKeys, activeUser)) {
    return {
      code: 'DRIVER_ABSENT',
      label: '기사님 부재중',
      message: '기사님이 현재 휴무(부재중) 중이에요',
      hint: '기사님이 운행을 재개하면 바로 호출할 수 있어요.',
    };
  }

  const tripRunning =
    state.phase === 'REQUESTING' || state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS';
  const mine = Boolean(state.trip) && state.trip!.passenger.id === activeUser.id;

  if (tripRunning && mine) {
    return {
      code: 'TRIP_RUNNING',
      label: '호출 진행 중',
      message: '이미 진행 중인 호출이 있어요',
      hint: '진행 중인 호출을 마치거나 취소한 뒤 다시 호출할 수 있어요.',
    };
  }

  // 기사님이 받을 수 없는 상태(휴무·예약·주행·5km 밖)가 가장 먼저입니다.
  const driverBlock = callBlockForDriverStatus(state);
  if (driverBlock) return driverBlock;

  if (tripRunning && state.trip && state.trip.passenger.id !== activeUser.id) {
    return {
      code: 'OTHER_TRIP',
      label: '다른 손님 호출 중',
      message: '기사님이 지금 다른 손님의 호출을 확인하고 있어요',
      hint: '그 호출이 끝나고 기사님이 빈차가 되면 다시 호출할 수 있어요.',
    };
  }

  return null;
}

export function createTaxiStore(options: TaxiStoreOptions = {}) {
  const clock = options.now ?? (() => Date.now());
  const toastMs = options.toastMs ?? 5_000;
  const timersOn = options.enableTimers !== false;

  let state: TaxiState = {
    ...createInitialState(clock()),
    pushPermission: getPushPermission(),
  };

  // 이전에 등록해 둔 승객 프로필·기사 메모가 있으면 바로 적용합니다.
  const storedProfile = readStoredProfile();
  if (storedProfile) {
    state = {
      ...state,
      passengerProfile: storedProfile,
      passenger: passengerWithProfile(storedProfile),
    };
  }
  state = { ...state, passengerMemos: readStoredMemos(), blockedPassengerKeys: readStoredBlocks() };

  let pendingRemoteState: TaxiState | null = null;

  const listeners = new Set<() => void>();
  const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

  let channel: BroadcastChannel | null = null;
  if (options.channelName && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(options.channelName);
      channel.onmessage = (event: MessageEvent) => receive(event.data);
    } catch {
      channel = null;
    }
  }

  function emit() {
    listeners.forEach((listener) => listener());
  }

  /** 화면 전환·토스트 같은 로컬 전용 값은 탭 간 동기화에서 제외합니다. */
  function broadcastPayload(snapshot: TaxiState): TaxiState {
    return {
      ...snapshot,
      toasts: [],
      viewMode: 'BOTH',
      pushPermission: 'default',
      profilePromptDismissed: false,
    };
  }

  /** 현재 탭 상태를 다른 탭에 그대로 알립니다 (화면 전환·토스트 제외) */
  function broadcast() {
    if (!channel || !state.online) return;
    try {
      channel.postMessage({ type: 'state', state: broadcastPayload(state) });
    } catch {
      /* 직렬화 실패는 무시 */
    }
  }

  function commit(patch: Partial<TaxiState>, opts: { broadcast?: boolean } = {}) {
    state = {
      ...state,
      ...patch,
      revision: state.revision + 1,
      updatedAt: clock(),
    };
    emit();

    if (opts.broadcast !== false && channel && state.online) {
      try {
        channel.postMessage({ type: 'state', state: broadcastPayload(state) });
      } catch {
        /* 직렬화 실패는 무시 */
      }
    }
  }

  function receive(message: unknown) {
    if (!message || typeof message !== 'object') return;
    const payload = message as { type?: string; state?: TaxiState };
    if (payload.type !== 'state' || !payload.state) return;

    const incoming = payload.state;
    if (!state.online) {
      // 오프라인: 마지막 확정 상태를 유지하고 최신 상태는 보관만 합니다.
      if (!pendingRemoteState || incoming.updatedAt >= pendingRemoteState.updatedAt) {
        pendingRemoteState = incoming;
      }
      if (!state.pendingRemote) {
        state = { ...state, pendingRemote: true, revision: state.revision + 1 };
        emit();
      }
      return;
    }

    if (incoming.updatedAt < state.updatedAt) return;

    state = {
      ...incoming,
      viewMode: state.viewMode,
      toasts: state.toasts,
      pushPermission: state.pushPermission,
      profilePromptDismissed: state.profilePromptDismissed,
      online: true,
      revision: state.revision + 1,
      updatedAt: clock(),
    };
    emit();
  }

  function toast(kind: ToastKind, title: string, message?: string) {
    const item: Toast = { id: nextId('toast'), kind, title, message, at: clock() };
    commit({ toasts: [...state.toasts, item].slice(-4) }, { broadcast: false });

    if (timersOn) {
      const timer = setTimeout(() => dismissToast(item.id), toastMs);
      // Node 테스트에서 프로세스를 붙잡지 않도록
      (timer as unknown as { unref?: () => void }).unref?.();
      toastTimers.set(item.id, timer);
    }
  }

  function dismissToast(id: string) {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    if (!state.toasts.some((t) => t.id === id)) return;
    commit({ toasts: state.toasts.filter((t) => t.id !== id) }, { broadcast: false });
  }

  /** 인앱 배너 + (권한 있으면) 시스템 알림 */
  function notify(title: string, body: string) {
    if (!state.pushEnabled) return;
    const banner: PushBanner = { title, body, at: clock() };
    commit({ pushBanner: banner }, { broadcast: false });
    sendBrowserNotification(title, body);
  }

  function blockedOffline(action: string): false {
    toast('error', '오프라인 상태입니다', `네트워크가 복구된 뒤 다시 시도해 주세요. (${action})`);
    return false;
  }

  function guardOnline(action: string): boolean {
    if (!state.online) return blockedOffline(action);
    return true;
  }

  function driverKm(): number {
    return kmBetween(state.passengerLocation.location, state.driver.location.location);
  }

  function withOfferPatch(now: number, base: Partial<TaxiState> = {}): Partial<TaxiState> {
    const probe: TaxiState = { ...state, ...base };
    const offer = buildOffer(probe, now);
    return { ...base, offer, ...(offer ? {} : {}) };
  }

  /**
   * 기사 위치 변경의 공통 처리 — 거리·5km 판정·호출 카드 생성/종료를 즉시 반영합니다.
   * (데모 패널 거리 슬라이더 · 기사 화면 프리셋 · 기사 미니 지도 탭이 모두 이 함수를 씁니다)
   */
  function applyDriverLocation(nextLocation: Place): boolean {
    if (!guardOnline('기사 위치 변경')) return false;
    // 배차·운행 중에는 차량이 이미 승객에게 묶여 있으므로 위치를 옮기지 않습니다.
    if (state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS') {
      toast('warn', '운행 중에는 기사 위치를 바꿀 수 없습니다', '탑승·하차 처리를 먼저 완료해 주세요.');
      return false;
    }

    const now = clock();
    const nextDriver: DriverSession = { ...state.driver, location: nextLocation };
    const distanceKm = kmBetween(state.passengerLocation.location, nextLocation.location);
    const patch: Partial<TaxiState> = { driver: nextDriver };

    if (state.phase === 'REQUESTING' && state.trip) {
      if (distanceKm > MATCH_RADIUS_KM) {
        if (state.offer) {
          patch.offer = null;
          toast('warn', '기사님이 5km 반경을 벗어났습니다', '호출 카드가 닫혔습니다.');
        }
      } else if (!state.offer && state.driver.status === 'AVAILABLE') {
        const candidate = buildOffer({ ...state, ...patch, driver: nextDriver }, now);
        if (candidate) {
          patch.offer = candidate;
          const seconds = Math.ceil((candidate.expiresAt - now) / 1000);
          toast(
            'info',
            '5km 이내로 들어와 호출 카드가 도착했습니다',
            `${candidate.origin.name} → ${candidate.destination.name} · ${seconds}초 안에 응답해 주세요.`,
          );
          notify(
            '단골 승객의 호출이 도착했습니다',
            `${candidate.origin.name} → ${candidate.destination.name} · ${candidate.estimate.totalFare.toLocaleString('ko-KR')}원`,
          );
        }
      }
    }

    commit(patch);
    return true;
  }

  function applyDriverStatus(status: DriverStatus, reason: string): boolean {
    if (!guardOnline('기사 상태 변경')) return false;

    if (
      (state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS') &&
      (status === 'OFFLINE' || status === 'AVAILABLE')
    ) {
      toast('warn', '운행 중에는 상태를 바꿀 수 없습니다', '탑승·하차 처리를 먼저 완료해 주세요.');
      return false;
    }

    const now = clock();
    const meterStatus = meterStatusForDriver[status];
    const nextDriver: DriverSession = { ...state.driver, status };
    const patch: Partial<TaxiState> = {
      driver: nextDriver,
      meter: { ...state.meter, status: meterStatus, syncedAt: now },
      driverNotice: status === 'AVAILABLE' ? null : state.driverNotice,
    };

    if (status === 'OFFLINE') {
      patch.offer = null;
    }

    // 기사님이 받을 수 없는 상태로 바뀌는 순간, 대기 중인 승객 호출이 있다면
    // 승객을 헛되게 기다리지 않도록 즉시 호출을 닫고 사유를 남깁니다.
    const blockedByStatus =
      status !== 'AVAILABLE'
        ? callBlockForDriverStatus({ ...state, ...patch })
        : null;
    let closedPendingCall = false;
    if (blockedByStatus && state.phase === 'REQUESTING' && state.trip) {
      closedPendingCall = true;
      patch.phase = 'CANCELED';
      patch.trip = {
        ...state.trip,
        status: 'CANCELED',
        canceledAt: now,
        cancelReason: `${blockedByStatus.message} · 기사님 사정으로 호출이 종료되었습니다`,
      };
      patch.matchDeadline = null;
      patch.showMatchDelay = false;
      patch.offer = null;
      patch.declinedTripIds = [...state.declinedTripIds, state.trip.id];
    }

    if (status === 'AVAILABLE' && state.phase === 'REQUESTING' && !state.offer) {
      const candidate = buildOffer({ ...state, ...patch, driver: nextDriver }, now);
      if (candidate) {
        patch.offer = candidate;
        toast('info', '대기 중인 호출을 받았습니다', `${candidate.destination.name} · ${Math.ceil(
          (candidate.expiresAt - now) / 1000,
        )}초 안에 응답해 주세요.`);
      }
    }

    commit(patch);

    if (closedPendingCall && blockedByStatus) {
      toast('warn', blockedByStatus.message, '대기 중이던 호출을 닫았습니다. 기사님이 빈차가 되면 다시 호출해 주세요.');
    }
    if (reason) toast('info', reason);
    return true;
  }

  const store = {
    getState(): TaxiState {
      return state;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** 250ms 간격으로 호출: 타이머 만료(15초 호출 카드 / 30초 매칭 지연) 처리 */
    tick(now: number = clock()) {
      if (!state.online) return;

      if (state.phase === 'REQUESTING') {
        const patch: Partial<TaxiState> = {};
        let changed = false;

        if (state.offer && now >= state.offer.expiresAt) {
          patch.offer = null;
          patch.declinedTripIds = [...state.declinedTripIds, state.offer.tripId];
          patch.driver = { ...state.driver, status: 'AVAILABLE' };
          changed = true;
          toast('warn', '호출 응답 시간이 지났습니다', '15초 안에 수락하지 않아 호출이 닫혔습니다.');
        }

        if (state.matchDeadline && now >= state.matchDeadline && !state.showMatchDelay) {
          patch.showMatchDelay = true;
          patch.offer = null;
          changed = true;
          toast('warn', '매칭이 지연되고 있습니다', '30초 동안 수락한 기사가 없습니다.');
          notify('배차 지연 안내', '주변에 배정 가능한 기사가 없습니다. 재호출하시겠어요?');
        }

        if (changed) commit(patch);
      }
    },

    setViewMode(mode: ViewMode) {
      commit({ viewMode: mode }, { broadcast: false });
    },

    /**
     * 출발지 변경 — 프리셋 선택 / GPS / 지도 탭.
     * 기사 위치는 데모 규칙상 새 출발지에서 3km(반경 안)로 함께 옮깁니다.
     */
    setPassengerLocation(
      place: Place,
      opts: { source?: PlaceSource; silent?: boolean; moveDriver?: boolean } = {},
    ) {
      if (!guardOnline('현재 위치 변경')) return;
      const now = clock();
      const nextPlace: Place = opts.source ? { ...place, source: opts.source } : place;
      const moveDriver = opts.moveDriver !== false;
      const driverLocation: Place = {
        ...state.driver.location,
        location: moveDriver ? offsetLocation(nextPlace.location, 3, 47) : state.driver.location.location,
        address: moveDriver ? '출발지 인근 3km 지점 (데모)' : state.driver.location.address,
      };
      const base: Partial<TaxiState> = {
        passengerLocation: nextPlace,
        driver: { ...state.driver, location: driverLocation },
      };
      const patch =
        state.phase === 'REQUESTING' && state.trip
          ? {
              ...base,
              trip: {
                ...state.trip,
                origin: nextPlace,
                estimate: estimateFare(nextPlace.location, state.trip.destination.location),
              },
              offer: state.offer
                ? {
                    ...state.offer,
                    origin: nextPlace,
                    estimate: estimateFare(nextPlace.location, state.trip.destination.location),
                  }
                : null,
            }
          : base;
      commit({ ...patch, updatedAt: now });
      if (!opts.silent) toast('info', '현재 위치를 변경했습니다', nextPlace.name);
    },

    /** GPS 로 잡은 현재 위치를 출발지로 반영 (주소는 역지오코딩 결과가 오면 갱신) */
    applyGpsLocation(
      coords: LatLng,
      opts: { accuracyM?: number | null; silent?: boolean } = {},
    ) {
      const place: Place = {
        id: `gps-${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`,
        name: '내 현재 위치 (GPS)',
        address: approximateAddress(coords.lat, coords.lng),
        location: { lat: coords.lat, lng: coords.lng },
        source: 'gps',
        accuracyM: opts.accuracyM ?? null,
      };
      store.setPassengerLocation(place, { silent: opts.silent ?? true, source: 'gps' });
    },

    /** 역지오코딩으로 찾은 한국식 주소를 출발지(카드·운행 원본)에 반영 */
    updatePassengerAddress(address: string, shortName?: string) {
      const current = state.passengerLocation;
      const canRename = current.source === 'gps' || current.source === 'map';
      const name = shortName && canRename ? shortName : current.name;
      if (current.address === address && current.name === name) return;

      const nextPlace: Place = { ...current, address, name };
      const patch: Partial<TaxiState> = { passengerLocation: nextPlace };
      if (state.trip && state.phase === 'REQUESTING') {
        patch.trip = { ...state.trip, origin: { ...state.trip.origin, address, name } };
      }
      if (state.offer) {
        patch.offer = { ...state.offer, origin: { ...state.offer.origin, address, name } };
      }
      commit(patch);
    },

    /**
     * 승객 프로필(이름·휴대폰) 저장 — 첫 실행 등록 모달과 승객 화면 설정에서 호출합니다.
     * localStorage 에도 저장해 다음 방문 때 바로 씁니다.
     */
    setPassengerProfile(profile: PassengerProfile, opts: { silent?: boolean } = {}): boolean {
      const clean = sanitizeProfile(profile);
      if (!clean) {
        toast(
          'warn',
          '이름과 휴대폰 번호를 확인해 주세요',
          '이름은 필수이고, 번호는 숫자 9~11자리면 됩니다.',
        );
        return false;
      }

      writeStoredProfile(clean);
      const nextUser = passengerWithProfile(clean);
      const patch: Partial<TaxiState> = {
        passengerProfile: clean,
        passenger: nextUser,
        profilePromptDismissed: true,
      };
      // 진행 중인 호출·운행에도 바뀔 이름·연락처를 바로 반영합니다.
      if (state.trip && state.trip.passenger.id === nextUser.id) {
        patch.trip = {
          ...state.trip,
          passenger: { ...state.trip.passenger, name: clean.name, phone: clean.phone },
        };
      }
      commit(patch);
      if (!opts.silent) toast('success', '내 정보를 저장했습니다', `${clean.name} · ${clean.phone}`);
      return true;
    },

    /** 데모 편의: 기본값(봉기 님)으로 바로 등록 */
    useDefaultPassengerProfile(): boolean {
      return store.setPassengerProfile({ name: PASSENGER.name, phone: PASSENGER.phone ?? '' });
    },

    /** 첫 실행 등록 모달을 이번 세션에서만 닫기 */
    dismissProfilePrompt() {
      commit({ profilePromptDismissed: true }, { broadcast: false });
    },

    /** 저장된 프로필 지우기 — 다음에 열면 다시 등록 모달이 뜨다 */
    clearPassengerProfile() {
      writeStoredProfile(null);
      const patch: Partial<TaxiState> = {
        passengerProfile: null,
        passenger: PASSENGER,
        profilePromptDismissed: false,
      };
      if (state.trip && state.trip.passenger.id === PASSENGER.id) {
        patch.trip = { ...state.trip, passenger: PASSENGER };
      }
      commit(patch);
      toast('info', '내 정보를 지웠습니다', '다음에 승객 화면을 열면 다시 등록할 수 있어요.');
    },

    /**
     * 기사 전용 단골 승객 메모 저장 (빈 문자열이면 삭제).
     * 승객 ID 기준으로 localStorage 에 보관되어, 그 손님이 다시 호출하면 바로 보입니다.
     */
    setPassengerMemo(user: User | null, text: string): boolean {
      const key = memoKeyFor(user);
      if (!key) {
        toast('warn', '메모를 저장할 승객을 찾지 못했습니다');
        return false;
      }
      const next = withMemo(state.passengerMemos, key, text);
      writeStoredMemos(next);
      commit({ passengerMemos: next });
      toast(
        'success',
        text.trim() ? '단골 메모를 저장했습니다' : '단골 메모를 지웠습니다',
        text.trim()
          ? `${user?.name ?? '승객'} · 이 승객이 다시 호출하면 카드에 바로 표시됩니다.`
          : undefined,
      );
      return true;
    },

    /**
     * 기사 전용 '조용한 차단' 설정/해제.
     * 차단된 승객에게는 차단 사실이 드러나지 않고, 호출 카드·근접 알림이 가지 않습니다.
     */
    setPassengerBlocked(user: User | null, blocked: boolean): boolean {
      const key = memoKeyFor(user);
      if (!key) {
        toast('warn', '차단할 승객을 찾지 못했습니다');
        return false;
      }
      const next = withBlock(state.blockedPassengerKeys, user, blocked);
      writeStoredBlocks(next);
      const patch: Partial<TaxiState> = { blockedPassengerKeys: next };

      // 대기 중인 호출이 차단된 승객의 것이면 알림 없이 조용히 닫습니다.
      if (blocked && state.phase === 'REQUESTING' && state.trip) {
        if (memoKeyFor(state.trip.passenger) === key) {
          const now = clock();
          patch.phase = 'CANCELED';
          patch.trip = {
            ...state.trip,
            status: 'CANCELED',
            canceledAt: now,
            cancelReason: '기사님이 현재 휴무(부재중) 중이에요',
          };
          patch.offer = null;
          patch.matchDeadline = null;
          patch.showMatchDelay = false;
          patch.declinedTripIds = [...state.declinedTripIds, state.trip.id];
        }
      }

      commit(patch);
      if (blocked) {
        toast(
          'info',
          '조용히 차단했습니다',
          `${user?.name ?? '승객'}에게는 차단 사실이 보이지 않고, 호출·근접 알림이 오지 않습니다.`,
        );
      } else {
        toast('info', '차단을 해제했습니다', `${user?.name ?? '승객'}의 호출을 다시 받을 수 있습니다.`);
      }
      return true;
    },

    setDestination(place: Place | null) {
      if (state.phase === 'REQUESTING' || state.phase === 'MATCHED' || state.phase === 'IN_PROGRESS') {
        toast('warn', '운행 중에는 도착지를 바꿀 수 없습니다');
        return;
      }
      commit({ destination: place });
    },

    requestTaxi(): boolean {
      if (!guardOnline('호출')) return false;
      if (!state.destination) {
        toast('warn', '도착지를 먼저 선택해 주세요');
        return false;
      }

      // 1:1 프라이빗 배차 — 기사님이 호출을 받을 수 없으면(휴무·예약·주행·5km 밖)
      // '기사를 찾는 중' 프로그레스바로 넘어가지 않고 사유를 즉시 알려 줍니다.
      const block = resolveCallBlock(state);
      if (block) {
        commit({ callBlock: { ...block, at: clock() } });
        toast('warn', block.message, block.hint);
        return false;
      }

      const caller = state.activePassenger === 'B' ? PASSENGER_B : state.passenger;
      const now = clock();
      const estimate = estimateFare(state.passengerLocation.location, state.destination.location);
      const trip: Trip = {
        id: nextId('trip'),
        passenger: caller,
        driver: null,
        origin: state.passengerLocation,
        destination: state.destination,
        status: 'REQUESTING',
        estimate,
        requestedAt: now,
        matchedAt: null,
        boardedAt: null,
        completedAt: null,
        canceledAt: null,
        cancelReason: null,
        etaMin: null,
        finalFare: null,
        otherDriver: false,
      };

      const base = {
        phase: 'REQUESTING' as TripStatus,
        trip,
        offer: null,
        callBlock: null,
        matchDeadline: now + MATCH_TIMEOUT_MS,
        showMatchDelay: false,
        otherDriverName: null,
        driverNotice: null,
        declinedTripIds: state.declinedTripIds,
        destination: state.destination,
      };

      const offer = buildOffer({ ...state, ...base }, now);
      commit({ ...base, offer });

      toast('info', '호출을 보냈습니다', `${trip.origin.name} → ${trip.destination.name}`);

      if (offer) {
        const seconds = Math.ceil((offer.expiresAt - now) / 1000);
        toast(
          'success',
          '빈차 기사님께 호출이 전달됐어요',
          `${seconds}초 안에 수락하면 배차가 확정됩니다.`,
        );
        notify('새 호출이 도착했습니다', `${trip.origin.name} → ${trip.destination.name} · ${trip.estimate.totalFare.toLocaleString('ko-KR')}원`);
      } else {
        // 빈차 + 5km 이내로 통과했는데도 호출 카드가 없으면 거절/무응답 이력 때문입니다.
        toast('warn', '이미 거절된 호출이에요', '기사님이 새 호출을 받을 수 있도록 데모 패널에서 상태를 확인해 주세요.');
      }
      return true;
    },

    cancelTrip(reason = '승객 요청'): boolean {
      if (!guardOnline('호출 취소')) return false;
      if (state.phase !== 'REQUESTING' && state.phase !== 'MATCHED') return false;

      const now = clock();
      const wasMatched = state.phase === 'MATCHED';
      const mine = state.trip?.driver?.id === state.driver.id && !state.trip?.otherDriver;

      commit({
        phase: 'CANCELED',
        trip: state.trip
          ? { ...state.trip, status: 'CANCELED', canceledAt: now, cancelReason: reason }
          : null,
        offer: null,
        matchDeadline: null,
        showMatchDelay: false,
        driver: wasMatched && mine ? { ...state.driver, status: 'AVAILABLE' } : state.driver,
        meter:
          wasMatched && mine
            ? { ...state.meter, status: 'EMPTY', syncedAt: now }
            : state.meter,
        driverNotice: wasMatched && mine ? '승객에 의해 호출이 취소되었습니다' : state.driverNotice,
        declinedTripIds: state.trip ? [...state.declinedTripIds, state.trip.id] : state.declinedTripIds,
      });

      toast('warn', '호출을 취소했습니다', wasMatched ? '배차된 기사에게 취소가 전달되었습니다.' : undefined);
      if (wasMatched) notify('호출이 취소되었습니다', '승객이 호출을 취소했습니다.');
      return true;
    },

    /** 매칭 지연 모달의 [재호출] */
    retryRequest(): boolean {
      if (state.phase !== 'REQUESTING') return false;
      const now = clock();
      const base: Partial<TaxiState> = {
        showMatchDelay: false,
        matchDeadline: now + MATCH_TIMEOUT_MS,
        declinedTripIds: state.trip ? [...state.declinedTripIds, state.trip.id] : state.declinedTripIds,
      };
      if (state.trip) {
        const newTrip: Trip = {
          ...state.trip,
          id: nextId('trip'),
          requestedAt: now,
          status: 'REQUESTING',
        };
        base.trip = newTrip;
        base.offer = buildOffer({ ...state, ...base, trip: newTrip }, now);
      }
      commit(base);
      toast('info', '단골 기사님께 다시 호출했습니다', '15초 안에 수락하면 배차가 확정됩니다.');
      return true;
    },

    /** 데모 전용: 기사님이 수락하지 않은 채 30초가 지난 상황을 즉시 재현 (매칭 지연 모달 확인) */
    simulateMatchTimeout(): boolean {
      if (state.phase !== 'REQUESTING' || !state.trip) {
        toast('warn', '호출 대기 중일 때만 지연을 재현할 수 있어요');
        return false;
      }
      const now = clock();
      commit({ matchDeadline: now, showMatchDelay: false });
      store.tick(now);
      return true;
    },

    acceptOffer(): boolean {
      if (!guardOnline('호출 수락')) return false;
      const offer = state.offer;
      if (!offer || state.phase !== 'REQUESTING' || !state.trip) return false;
      if (state.driver.status !== 'AVAILABLE') {
        toast('warn', '빈차 상태에서만 수락할 수 있습니다');
        return false;
      }
      if (clock() >= offer.expiresAt) {
        toast('warn', '응답 시간이 지났습니다');
        store.tick();
        return false;
      }
      if (offer.distanceKm > MATCH_RADIUS_KM) {
        toast('error', '5km 반경을 벗어나 수락할 수 없습니다', `현재 ${offer.distanceKm.toFixed(1)}km`);
        return false;
      }

      const now = clock();
      const driverUser: User = {
        id: state.driver.id,
        role: 'DRIVER',
        name: state.driver.name,
        phone: state.driver.phone,
        vehicle: state.driver.vehicle,
      };
      const etaMin = estimatePickupMinutes(offer.distanceKm);

      commit({
        phase: 'MATCHED',
        offer: null,
        matchDeadline: null,
        showMatchDelay: false,
        driver: { ...state.driver, status: 'MATCHED' },
        meter: { ...state.meter, status: 'RESERVED', syncedAt: now },
        trip: state.trip
          ? { ...state.trip, status: 'MATCHED', driver: driverUser, matchedAt: now, etaMin }
          : null,
      });

      toast('success', '호출을 수락했습니다', `도착까지 약 ${etaMin}분`);
      notify('기사 배정 완료', `${state.driver.vehicle.plate} · ${state.driver.vehicle.model} · 약 ${etaMin}분 후 도착`);
      return true;
    },

    rejectOffer() {
      if (!guardOnline('호출 거절')) return;
      const offer = state.offer;
      if (!offer) return;
      commit({
        offer: null,
        declinedTripIds: [...state.declinedTripIds, offer.tripId],
        driver: { ...state.driver, status: 'AVAILABLE' },
      });
      toast('info', '호출을 거절했습니다', '다음 호출을 기다립니다.');
    },

    /** 중복 수락 방지 테스트: 다른 기사가 먼저 수락 */
    simulateOtherDriverAccept() {
      if (!guardOnline('다른 기사 수락')) return;
      if (state.phase !== 'REQUESTING' || !state.trip) {
        toast('warn', '대기 중인 호출이 없습니다');
        return;
      }
      const now = clock();
      const otherUser: User = {
        id: OTHER_DRIVER.id,
        role: 'DRIVER',
        name: OTHER_DRIVER.name,
        phone: OTHER_DRIVER.phone,
        vehicle: OTHER_DRIVER.vehicle,
      };

      commit({
        phase: 'MATCHED',
        offer: null,
        matchDeadline: null,
        showMatchDelay: false,
        otherDriverName: OTHER_DRIVER.name,
        trip: {
          ...state.trip,
          status: 'MATCHED',
          driver: otherUser,
          matchedAt: now,
          etaMin: 4,
          otherDriver: true,
        },
      });

      toast('warn', '이미 다른 운행이 배정되었습니다', `${OTHER_DRIVER.name} · ${OTHER_DRIVER.vehicle.plate}`);
      notify('다른 기사가 배정되었습니다', `${OTHER_DRIVER.vehicle.plate} · 약 4분 후 도착`);
    },

    boardPassenger(): boolean {
      if (!guardOnline('탑승 처리')) return false;
      if (state.phase !== 'MATCHED' || !state.trip) return false;
      if (state.trip.otherDriver) {
        toast('warn', '다른 기사의 운행입니다');
        return false;
      }

      const now = clock();
      commit({
        phase: 'IN_PROGRESS',
        driver: { ...state.driver, status: 'IN_PROGRESS' },
        meter: { ...state.meter, status: 'DRIVING', syncedAt: now },
        trip: { ...state.trip, status: 'IN_PROGRESS', boardedAt: now },
      });
      toast('success', '승객 탑승 완료', `${state.trip.destination.name} 방면 운행을 시작합니다.`);
      return true;
    },

    completeTrip(): boolean {
      if (!guardOnline('하차 처리')) return false;
      if (state.phase !== 'IN_PROGRESS' || !state.trip) return false;

      const now = clock();
      const fare = state.trip.estimate.totalFare;
      const tripsToday = state.today.trips + 1;
      const earningsToday = state.today.earnings + fare;
      commit({
        phase: 'COMPLETED',
        driver: { ...state.driver, status: 'AVAILABLE' },
        meter: { ...state.meter, status: 'EMPTY', syncedAt: now },
        trip: { ...state.trip, status: 'COMPLETED', completedAt: now, finalFare: fare },
        today: { trips: tripsToday, earnings: earningsToday },
      });
      toast('success', '운행을 완료했습니다', `${fare.toLocaleString('ko-KR')}원 · 오늘 ${tripsToday}건`);
      notify('운행 완료', `결제 금액 ${fare.toLocaleString('ko-KR')}원`);
      return true;
    },

    /** [다시 콜 대기] — 영수증을 닫고 다음 호출을 받을 수 있는 초기 상태로 */
    resetToIdle() {
      if (!guardOnline('초기화')) return;
      commit({
        phase: 'IDLE',
        trip: null,
        offer: null,
        callBlock: null,
        matchDeadline: null,
        showMatchDelay: false,
        driverNotice: null,
        otherDriverName: null,
        destination: state.destination,
        driver: { ...state.driver, status: state.driver.status === 'OFFLINE' ? 'OFFLINE' : 'AVAILABLE' },
        meter: {
          ...state.meter,
          status: state.driver.status === 'OFFLINE' ? 'OFF_DUTY' : 'EMPTY',
          syncedAt: clock(),
        },
      });
      toast('info', '콜 대기 상태로 전환했습니다');
    },

    setDriverStatus(status: DriverStatus) {
      applyDriverStatus(status, '');
    },

    /** 데모: 기사와 승객 사이 거리(km)를 조절 */
    setDriverDistanceKm(km: number) {
      const location = offsetLocation(state.passengerLocation.location, km, 47);
      applyDriverLocation({
        id: 'drv-loc-demo',
        name: '기사 대기 위치',
        address: `승객 기준 ${km.toFixed(1)}km 지점 (데모 조절)`,
        location,
        source: 'preset',
      });
    },

    /** 기사 화면에서 위치 프리셋을 고를 때 */
    setDriverLocation(place: Place) {
      applyDriverLocation({ ...place, source: place.source ?? 'preset' });
    },

    /** 기사 화면 미니 지도에서 내 차량 위치를 직접 지정할 때 */
    setDriverLocationAt(coords: LatLng) {
      applyDriverLocation({
        id: `drv-map-${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`,
        name: '지도에서 지정한 기사 위치',
        address: approximateAddress(coords.lat, coords.lng),
        location: { lat: coords.lat, lng: coords.lng },
        source: 'map',
      });
    },

    /** 승객 화면 시점 전환 (A: 나 · B: 다른 단골 손님) — 탭별 로컬 설정 */
    setActivePassenger(slot: PassengerSlot) {
      if (state.activePassenger === slot) return;
      commit({ activePassenger: slot, callBlock: null }, { broadcast: false });
    },

    /** 티머니 T-600 미터기 버튼 → 기사 상태 연동 */
    async setMeterStatus(status: MeterStatus) {
      if (!guardOnline('미터기 상태 변경')) return;
      const driverStatus = driverStatusForMeter[status];

      if ((status === 'RESERVED' || status === 'DRIVING') && !state.trip) {
        toast('warn', '진행 중인 호출이 없습니다', '미터기를 예약/주행으로 바꾸려면 배차가 필요합니다.');
        return;
      }
      if (driverStatus === state.driver.status) {
        commit({ meter: { ...state.meter, status, syncedAt: clock() } });
        return;
      }
      applyDriverStatus(driverStatus, `T-600 미터기 → ${status}`);
    },

    setNetworkOnline(online: boolean) {
      const now = clock();

      if (!online) {
        commit({
          online: false,
          offlineSince: now,
          pendingRemote: false,
        });
        toast('error', '네트워크 끊김 시뮬레이션', '마지막 확정 상태를 유지합니다. 조작은 잠시 막힙니다.');
        return;
      }

      const paused = state.offlineSince ? now - state.offlineSince : 0;
      const shift = (ts: number | null) => (ts ? ts + paused : ts);

      if (pendingRemoteState) {
        const latest = pendingRemoteState;
        pendingRemoteState = null;
        state = {
          ...latest,
          online: true,
          offlineSince: null,
          pendingRemote: false,
          viewMode: state.viewMode,
          toasts: state.toasts,
          pushPermission: state.pushPermission,
          profilePromptDismissed: state.profilePromptDismissed,
          revision: state.revision + 1,
          updatedAt: now,
        };
        emit();
        if (channel) {
          try {
            channel.postMessage({ type: 'state', state: broadcastPayload(state) });
          } catch {
            /* noop */
          }
        }
        toast('success', '네트워크 복구', '다른 화면의 최신 상태로 자동 복구했습니다.');
        return;
      }

      commit({
        online: true,
        offlineSince: null,
        pendingRemote: false,
        matchDeadline: shift(state.matchDeadline),
        offer: state.offer ? { ...state.offer, expiresAt: shift(state.offer.expiresAt)! } : null,
      });
      toast('success', '네트워크 복구', '마지막 상태에서 이어서 진행합니다.');
    },

    async setPushEnabled(enabled: boolean) {
      if (!enabled) {
        commit({ pushEnabled: false, pushBanner: null }, { broadcast: false });
        toast('info', '푸시 알림을 껐습니다');
        return;
      }

      let permission = state.pushPermission;
      if (permission === 'default') {
        permission = await requestPushPermission();
      }
      commit({ pushEnabled: true, pushPermission: permission }, { broadcast: false });

      if (permission === 'granted') {
        toast('success', '푸시 알림을 켰습니다', '배차·취소·완료 알림을 받습니다.');
        sendBrowserNotification('알림이 켜졌습니다', '배차 상태 변화를 알려 드립니다.');
      } else if (permission === 'denied') {
        toast('warn', '브라우저 알림이 차단되었습니다', '인앱 배너로만 알려 드립니다.');
      } else if (permission === 'unsupported') {
        toast('warn', '이 환경에서는 시스템 알림을 쓸 수 없습니다', '인앱 배너로 알려 드립니다.');
      }
    },

    setPushPermission(permission: PushPermission) {
      commit({ pushPermission: permission }, { broadcast: false });
    },

    dismissPushBanner() {
      if (!state.pushBanner) return;
      commit({ pushBanner: null }, { broadcast: false });
    },

    dismissMatchDelay() {
      commit({ showMatchDelay: false });
    },

    dismissDriverNotice() {
      commit({ driverNotice: null });
    },

    dismissToast,

    toast(kind: ToastKind, title: string, message?: string) {
      toast(kind, title, message);
    },

    /**
     * 데모 초기화 — 운행 상태·오늘 실적·차단 목록을 기본값으로 돌립니다.
     * 차단 목록은 localStorage 에도 남아 있으므로 함께 지워, 차단 테스트 뒤 바로 정상 상태로
     * 복귀할 수 있게 합니다. 승객 프로필·기사 메모는 사용자 설정이라 유지합니다.
     */
    reset() {
      const keep = {
        viewMode: state.viewMode,
        pushEnabled: state.pushEnabled,
        pushPermission: state.pushPermission,
      };
      writeStoredBlocks([]);
      state = {
        ...createInitialState(clock()),
        ...keep,
        passengerProfile: state.passengerProfile,
        passenger: passengerWithProfile(state.passengerProfile),
        passengerMemos: state.passengerMemos,
        profilePromptDismissed: state.profilePromptDismissed,
        revision: state.revision + 1,
      };
      emit();
      broadcast();
      toast(
        'info',
        '데모를 초기화했어요',
        '운행 상태, 오늘 실적, 차단 목록을 기본값으로 돌렸습니다.',
      );
    },

    /**
     * 프로필·메모까지 전체 비우기 — 승객 프로필·단골 메모·차단 목록과 localStorage 저장값을
     * 모두 지워, 처음 실행한 것처럼 첫 실행 등록 모달부터 다시 테스트할 수 있게 합니다.
     */
    resetAll() {
      writeStoredProfile(null);
      writeStoredMemos({});
      writeStoredBlocks([]);
      const keep = {
        viewMode: state.viewMode,
        pushEnabled: state.pushEnabled,
        pushPermission: state.pushPermission,
      };
      state = {
        ...createInitialState(clock()),
        ...keep,
        revision: state.revision + 1,
      };
      emit();
      broadcast();
      toast(
        'info',
        '프로필·메모까지 모두 비웠어요',
        '처음 실행 상태로 돌아가 첫 실행 등록 모달부터 다시 테스트할 수 있습니다.',
      );
    },

    destroy() {
      channel?.close();
      channel = null;
      toastTimers.forEach((timer) => clearTimeout(timer));
      toastTimers.clear();
      listeners.clear();
    },
  };

  return store;
}

export type TaxiStore = ReturnType<typeof createTaxiStore>;

/** 브라우저 앱에서 사용하는 단일 스토어 (탭 간 BroadcastChannel 동기화) */
export const taxiStore = createTaxiStore({ channelName: 'taxi-call-demo' });
