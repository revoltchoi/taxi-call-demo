import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTaxiStore, resolveCallBlock } from './taxiStore';
import { DESTINATION_PRESETS, DEFAULT_PASSENGER_LOCATION, DRIVER_LOCATION_PRESETS } from '../data/places';
import { kmBetween } from '../lib/geo';
import { memoForUser, memoKeyFor, MEMO_STORAGE_KEY } from '../lib/memo';
import { BLOCK_STORAGE_KEY } from '../lib/block';
import { PROFILE_STORAGE_KEY } from '../lib/profile';
import { MATCH_TIMEOUT_MS, OFFER_TIMEOUT_MS } from '../types/taxi';

let clock: number;
let store: ReturnType<typeof createTaxiStore>;

/** localStorage 대역 (node 환경에는 없다) */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  get length() {
    return this.map.size;
  }
}

beforeEach(() => {
  clock = 1_000_000;
  store = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function callTaxi() {
  store.setDestination(DESTINATION_PRESETS[0]);
  return store.requestTaxi();
}

describe('초기 상태', () => {
  it('IDLE / 기사 콜 대기 / 미터기 빈차', () => {
    const state = store.getState();
    expect(state.phase).toBe('IDLE');
    expect(state.trip).toBeNull();
    expect(state.driver.status).toBe('AVAILABLE');
    expect(state.meter.status).toBe('EMPTY');
    expect(state.destination).toBeNull();
  });

  it('기본 기사 위치는 승객 기준 5km 이내', () => {
    const state = store.getState();
    const km = kmBetween(state.passengerLocation.location, state.driver.location.location);
    expect(km).toBeLessThan(5);
    expect(km).toBeGreaterThan(2);
  });
});

describe('호출 → 매칭 (5km 반경 + 빈차 조건)', () => {
  it('빈차이고 5km 이내면 호출 카드가 생성된다', () => {
    expect(callTaxi()).toBe(true);
    const state = store.getState();
    expect(state.phase).toBe('REQUESTING');
    expect(state.offer).not.toBeNull();
    expect(state.offer?.distanceKm).toBeLessThanOrEqual(5);
    expect(state.matchDeadline).toBe(clock + MATCH_TIMEOUT_MS);
    expect(state.trip?.estimate.totalFare).toBeGreaterThan(4_800);
  });

  it('기사가 휴식 중이면 호출이 시작되지 않고 사유를 바로 알려 준다', () => {
    store.setDriverStatus('OFFLINE');
    expect(callTaxi()).toBe(false);
    expect(store.getState().phase).toBe('IDLE');
    expect(store.getState().offer).toBeNull();
  });

  it('기사가 5km 밖이면 호출이 시작되지 않고 사유를 바로 알려 준다', () => {
    store.setDriverDistanceKm(6);
    expect(callTaxi()).toBe(false);
    expect(store.getState().phase).toBe('IDLE');
    expect(store.getState().offer).toBeNull();
  });

  it('호출 중 기사가 5km 안으로 들어오면 호출 카드가 새로 생긴다', () => {
    callTaxi();
    expect(store.getState().offer).not.toBeNull();

    store.setDriverDistanceKm(7);
    expect(store.getState().offer).toBeNull();

    store.setDriverDistanceKm(4);
    expect(store.getState().offer).not.toBeNull();
  });

  it('호출 중 기사가 반경 밖으로 나가면 호출 카드가 닫힌다', () => {
    callTaxi();
    expect(store.getState().offer).not.toBeNull();

    store.setDriverDistanceKm(6);
    expect(store.getState().offer).toBeNull();
    expect(store.acceptOffer()).toBe(false);
    expect(store.getState().phase).toBe('REQUESTING');
  });

  it('수락하면 MATCHED / 미터기 예약 / 차량·기사 정보가 배정된다', () => {
    callTaxi();
    expect(store.acceptOffer()).toBe(true);

    const state = store.getState();
    expect(state.phase).toBe('MATCHED');
    expect(state.trip?.status).toBe('MATCHED');
    expect(state.driver.status).toBe('MATCHED');
    expect(state.meter.status).toBe('RESERVED');
    expect(state.offer).toBeNull();
    expect(state.trip?.driver?.vehicle?.plate).toBe('경기 31바 7622');
    expect(state.trip?.etaMin).toBeGreaterThanOrEqual(2);
    expect(state.trip?.matchedAt).toBe(clock);
  });
});

describe('기사 상태별 즉시 안내 (헛대기 프로그레스바 방지)', () => {
  it('빈차 + 5km 이내일 때만 호출할 수 있다(null)', () => {
    expect(resolveCallBlock(store.getState())).toBeNull();
  });

  it('휴무(OFFLINE)면 REQUESTING으로 넘어가지 않고 사유를 바로 알려 준다', () => {
    store.setDriverStatus('OFFLINE');

    expect(callTaxi()).toBe(false);
    const state = store.getState();
    expect(state.phase).toBe('IDLE');
    expect(state.trip).toBeNull();
    expect(state.offer).toBeNull();
    expect(state.matchDeadline).toBeNull();
    expect(state.callBlock?.code).toBe('DRIVER_OFF_DUTY');
    expect(state.callBlock?.message).toBe('기사님이 현재 휴무(운행 종료) 중이에요');
    expect(state.toasts.at(-1)?.title).toBe('기사님이 현재 휴무(운행 종료) 중이에요');
  });

  it('미터기 휴무(OFF_DUTY)도 같은 안내로 막는다', async () => {
    await store.setMeterStatus('OFF_DUTY');
    expect(store.getState().driver.status).toBe('OFFLINE');

    expect(callTaxi()).toBe(false);
    expect(store.getState().phase).toBe('IDLE');
    expect(store.getState().callBlock?.code).toBe('DRIVER_OFF_DUTY');
  });

  it('예약(MATCHED)이면 픽업 중 사유로 막고 호출 상태를 바꾸지 않는다', () => {
    callTaxi();
    store.acceptOffer();
    expect(store.getState().driver.status).toBe('MATCHED');

    store.setActivePassenger('B');
    expect(store.requestTaxi()).toBe(false);
    const state = store.getState();
    expect(state.phase).toBe('MATCHED');
    expect(state.callBlock?.code).toBe('DRIVER_RESERVED');
    expect(state.callBlock?.message).toBe('기사님이 현재 다른 예약 손님 픽업 중이에요');
    expect(state.toasts.at(-1)?.title).toBe('기사님이 현재 다른 예약 손님 픽업 중이에요');
  });

  it('주행(IN_PROGRESS)이면 운행 중 사유로 막는다', () => {
    callTaxi();
    store.acceptOffer();
    store.boardPassenger();
    expect(store.getState().driver.status).toBe('IN_PROGRESS');

    store.setActivePassenger('B');
    expect(store.requestTaxi()).toBe(false);
    const state = store.getState();
    expect(state.phase).toBe('IN_PROGRESS');
    expect(state.callBlock?.code).toBe('DRIVER_DRIVING');
    expect(state.callBlock?.message).toBe('기사님이 현재 다른 손님과 운행 중이에요');
  });

  it('빈차지만 5km 밖이면 직선거리를 붙여 안내하고 막는다', () => {
    store.setDriverDistanceKm(6.4);

    expect(callTaxi()).toBe(false);
    const state = store.getState();
    expect(state.phase).toBe('IDLE');
    expect(state.callBlock?.code).toBe('OUT_OF_RADIUS');
    expect(state.callBlock?.distanceKm).toBeGreaterThan(5);
    expect(state.callBlock?.message).toContain('기사님이 현재 반경 5km 밖에 계세요');
    expect(state.callBlock?.message).toMatch(/직선거리 \d+\.\dkm/);
    expect(state.toasts.at(-1)?.message).toContain('반경 5km 안으로 들어오면');
  });

  it('5km 안으로 돌아오면 곧바로 다시 호출할 수 있다', () => {
    store.setDriverDistanceKm(6.4);
    expect(callTaxi()).toBe(false);

    store.setDriverDistanceKm(3);
    expect(callTaxi()).toBe(true);
    const state = store.getState();
    expect(state.phase).toBe('REQUESTING');
    expect(state.callBlock).toBeNull();
    expect(state.offer).not.toBeNull();
  });

  it('호출 대기 중 기사님이 휴무로 바뀌면 프로그레스를 멈추고 호출을 닫는다', () => {
    callTaxi();
    expect(store.getState().phase).toBe('REQUESTING');

    store.setDriverStatus('OFFLINE');
    const state = store.getState();
    expect(state.phase).toBe('CANCELED');
    expect(state.trip?.status).toBe('CANCELED');
    expect(state.trip?.cancelReason).toContain('기사님이 현재 휴무(운행 종료) 중이에요');
    expect(state.matchDeadline).toBeNull();
    expect(state.offer).toBeNull();
  });

  it('데모 예외 시뮬: 무응답 30초 지연을 즉시 재현한다', () => {
    callTaxi();
    expect(store.simulateMatchTimeout()).toBe(true);

    const state = store.getState();
    expect(state.phase).toBe('REQUESTING');
    expect(state.showMatchDelay).toBe(true);
    expect(state.offer).toBeNull();
  });
});

describe('운행 상태 전이', () => {
  it('탑승 완료 → IN_PROGRESS, 하차 완료 → COMPLETED + 누적 실적', () => {
    callTaxi();
    store.acceptOffer();
    const fare = store.getState().trip!.estimate.totalFare;

    expect(store.boardPassenger()).toBe(true);
    expect(store.getState().phase).toBe('IN_PROGRESS');
    expect(store.getState().driver.status).toBe('IN_PROGRESS');
    expect(store.getState().meter.status).toBe('DRIVING');

    clock += 60_000;
    expect(store.completeTrip()).toBe(true);
    const state = store.getState();
    expect(state.phase).toBe('COMPLETED');
    expect(state.trip?.finalFare).toBe(fare);
    expect(state.driver.status).toBe('AVAILABLE');
    expect(state.meter.status).toBe('EMPTY');
    expect(state.today.trips).toBe(1);
    expect(state.today.earnings).toBe(fare);
  });

  it('완료 후 [다시 콜 대기] 는 IDLE 로 돌린다', () => {
    callTaxi();
    store.acceptOffer();
    store.boardPassenger();
    store.completeTrip();

    store.resetToIdle();
    const state = store.getState();
    expect(state.phase).toBe('IDLE');
    expect(state.trip).toBeNull();
    expect(state.today.trips).toBe(1);
  });

  it('배차 전에는 탑승 완료를 할 수 없다', () => {
    callTaxi();
    expect(store.boardPassenger()).toBe(false);
    expect(store.completeTrip()).toBe(false);
  });
});

describe('예외 처리', () => {
  it('기사 거절 시 AVAILABLE 로 복귀하고 같은 호출은 다시 오지 않는다', () => {
    callTaxi();
    store.rejectOffer();
    let state = store.getState();
    expect(state.offer).toBeNull();
    expect(state.driver.status).toBe('AVAILABLE');
    expect(state.phase).toBe('REQUESTING');

    store.setDriverStatus('AVAILABLE');
    state = store.getState();
    expect(state.offer).toBeNull();
  });

  it('호출 카드 15초 시간 초과 시 닫히고 AVAILABLE 로 돌아간다', () => {
    callTaxi();
    expect(store.getState().offer).not.toBeNull();

    clock += OFFER_TIMEOUT_MS;
    store.tick(clock);

    const state = store.getState();
    expect(state.offer).toBeNull();
    expect(state.driver.status).toBe('AVAILABLE');
    expect(state.phase).toBe('REQUESTING');
  });

  it('30초 동안 수락이 없으면 매칭 지연 모달이 뜨고 재호출할 수 있다', () => {
    callTaxi();
    const firstTripId = store.getState().trip!.id;

    clock += MATCH_TIMEOUT_MS;
    store.tick(clock);
    expect(store.getState().showMatchDelay).toBe(true);
    expect(store.getState().offer).toBeNull();

    expect(store.retryRequest()).toBe(true);
    const state = store.getState();
    expect(state.showMatchDelay).toBe(false);
    expect(state.trip?.id).not.toBe(firstTripId);
    expect(state.matchDeadline).toBe(clock + MATCH_TIMEOUT_MS);
  });

  it('호출 중 승객 취소 → CANCELED, 기사 AVAILABLE', () => {
    callTaxi();
    expect(store.cancelTrip()).toBe(true);

    const state = store.getState();
    expect(state.phase).toBe('CANCELED');
    expect(state.trip?.status).toBe('CANCELED');
    expect(state.offer).toBeNull();
    expect(state.driver.status).toBe('AVAILABLE');
    expect(state.meter.status).toBe('EMPTY');
  });

  it('배차 후 승객 취소 → 기사에게 취소 알림 + AVAILABLE 복귀', () => {
    callTaxi();
    store.acceptOffer();
    expect(store.cancelTrip()).toBe(true);

    const state = store.getState();
    expect(state.phase).toBe('CANCELED');
    expect(state.driver.status).toBe('AVAILABLE');
    expect(state.meter.status).toBe('EMPTY');
    expect(state.driverNotice).toContain('승객에 의해 호출이 취소되었습니다');
  });

  it('중복 수락 방지: 다른 기사가 먼저 수락하면 내 수락/탑승이 막힌다', () => {
    callTaxi();
    store.simulateOtherDriverAccept();

    let state = store.getState();
    expect(state.phase).toBe('MATCHED');
    expect(state.trip?.otherDriver).toBe(true);
    expect(state.trip?.driver?.id).toBe('drv-other');
    expect(state.offer).toBeNull();

    expect(store.acceptOffer()).toBe(false);
    expect(store.boardPassenger()).toBe(false);

    state = store.getState();
    expect(state.phase).toBe('MATCHED');
    expect(state.trip?.driver?.id).toBe('drv-other');
    expect(state.driver.status).toBe('AVAILABLE');
  });

  it('운행 중에는 기사 상태를 휴식으로 바꿀 수 없다', () => {
    callTaxi();
    store.acceptOffer();
    store.setDriverStatus('OFFLINE');
    expect(store.getState().driver.status).toBe('MATCHED');
  });
});

describe('네트워크 끊김', () => {
  it('오프라인 동안 호출이 막히고 마지막 상태가 유지된다', () => {
    store.setNetworkOnline(false);
    callTaxi();

    const state = store.getState();
    expect(state.online).toBe(false);
    expect(state.phase).toBe('IDLE');
    expect(store.requestTaxi()).toBe(false);
    expect(store.getState().phase).toBe('IDLE');
  });

  it('오프line 동안 타이머가 멈추고 복구하면 남은 시간이 이어진다', () => {
    callTaxi();
    const deadline = store.getState().matchDeadline;
    expect(deadline).toBe(clock + MATCH_TIMEOUT_MS);

    clock += 10_000;
    store.setNetworkOnline(false);
    clock += 5_000;
    store.tick(clock); // 오프라인 중에는 만료 판정 없음
    expect(store.getState().showMatchDelay).toBe(false);

    clock += 10_000;
    store.setNetworkOnline(true);

    const state = store.getState();
    expect(state.online).toBe(true);
    // 15초 멈춰 있었으므로 데드라인도 15초 뒤로 밀린다
    expect(state.matchDeadline).toBe(deadline! + 15_000);
    expect(state.matchDeadline! - clock).toBe(MATCH_TIMEOUT_MS - 10_000);
  });
});

describe('미터기(T-600) 어댑터 연동', () => {
  it('미터기 휴무 → 기사 휴식, 다시 빈차 → 콜 대기', async () => {
    await store.setMeterStatus('OFF_DUTY');
    expect(store.getState().driver.status).toBe('OFFLINE');
    expect(store.getState().meter.status).toBe('OFF_DUTY');

    await store.setMeterStatus('EMPTY');
    expect(store.getState().driver.status).toBe('AVAILABLE');
    expect(store.getState().meter.status).toBe('EMPTY');
  });

  it('진행 중인 호출이 없으면 예약/주행으로 바꿀 수 없다', async () => {
    await store.setMeterStatus('RESERVED');
    expect(store.getState().meter.status).toBe('EMPTY');
    expect(store.getState().driver.status).toBe('AVAILABLE');
  });

  it('배차되면 미터기가 예약 상태가 된다', async () => {
    callTaxi();
    store.acceptOffer();
    expect(store.getState().meter.status).toBe('RESERVED');
    expect(store.getState().meter.adapterId).toBe('mock-tmoney-t600');
  });
});

describe('푸시 알림', () => {
  it('푸시를 켜면 호출·배차 시 인앱 배너가 뜬다', async () => {
    await store.setPushEnabled(true);
    expect(store.getState().pushEnabled).toBe(true);

    callTaxi();
    expect(store.getState().pushBanner?.title).toBe('새 호출이 도착했습니다');

    store.acceptOffer();
    expect(store.getState().pushBanner?.title).toBe('기사 배정 완료');
  });

  it('푸시를 끄면 배너가 뜨지 않는다', () => {
    callTaxi();
    expect(store.getState().pushBanner).toBeNull();
  });
});

describe('실제 GPS 위치 · 주소 반영', () => {
  const GPS = { lat: 37.47312, lng: 127.15678 };

  it('GPS 좌표를 출발지로 반영하고 기사는 3km 이내로 따라온다', () => {
    store.applyGpsLocation(GPS, { accuracyM: 12 });

    const state = store.getState();
    expect(state.passengerLocation.source).toBe('gps');
    expect(state.passengerLocation.location.lat).toBeCloseTo(GPS.lat, 5);
    expect(state.passengerLocation.location.lng).toBeCloseTo(GPS.lng, 5);
    expect(state.passengerLocation.accuracyM).toBe(12);
    // 역지오코딩 전에는 좌표 + 근사 동네명 폴백
    expect(state.passengerLocation.address).toContain('37.47312');
    expect(kmBetween(GPS, state.driver.location.location)).toBeLessThan(5);
  });

  it('역지오코딩 주소가 오면 출발지 카드와 진행 중 호출 원본에 함께 반영된다', () => {
    store.applyGpsLocation(GPS, { accuracyM: 8 });
    callTaxi();

    store.updatePassengerAddress('경기도 하남시 위례동 위례순환로', '위례동');

    const state = store.getState();
    expect(state.passengerLocation.address).toBe('경기도 하남시 위례동 위례순환로');
    expect(state.passengerLocation.name).toBe('위례동');
    expect(state.trip?.origin.address).toBe('경기도 하남시 위례동 위례순환로');
    expect(state.offer?.origin.address).toBe('경기도 하남시 위례동 위례순환로');
  });

  it('프리셋 출발지는 주소 갱신으로 이름이 바뀌지 않는다', () => {
    store.setPassengerLocation(DEFAULT_PASSENGER_LOCATION, { source: 'preset' });
    const before = store.getState().passengerLocation.name;
    store.updatePassengerAddress('경기도 하남시 위례동 위례순환로', '위례동');
    expect(store.getState().passengerLocation.name).toBe(before);
  });

  it('지도에서 고른 출발지는 source=map 으로 기록된다', () => {
    store.setPassengerLocation(
      { id: 'map-1', name: '지도에서 고른 위치', address: '주소 확인 중…', location: GPS },
      { source: 'map' },
    );
    const state = store.getState();
    expect(state.passengerLocation.source).toBe('map');
    expect(kmBetween(GPS, state.driver.location.location)).toBeLessThan(5);
  });
});

describe('기사 화면에서 내 위치 직접 설정', () => {
  it('위치 프리셋을 고르면 거리와 5km 판정이 즉시 바뀐다', () => {
    const jamsil = DRIVER_LOCATION_PRESETS.find((p) => p.id === 'drv-preset-jamsil')!;
    store.setDriverLocation(jamsil);

    const state = store.getState();
    expect(state.driver.location.id).toBe('drv-preset-jamsil');
    const km = kmBetween(state.passengerLocation.location, state.driver.location.location);
    expect(km).toBeGreaterThan(5);
  });

  it('빠른 거리(4.8km/6.5km)로 옮기면 호출 카드가 열리고 닫힌다', () => {
    callTaxi();
    expect(store.getState().offer).not.toBeNull();

    store.setDriverDistanceKm(6.5);
    expect(store.getState().offer).toBeNull();
    expect(store.getState().toasts.at(-1)?.title).toContain('5km 반경을 벗어났습니다');

    store.setDriverDistanceKm(4.8);
    expect(store.getState().offer).not.toBeNull();
    expect(store.getState().toasts.at(-1)?.title).toContain('호출 카드가 도착했습니다');
  });

  it('미니 지도에서 찍은 좌표로 기사 위치를 지정한다', () => {
    store.setDriverLocationAt({ lat: 37.5001, lng: 127.1601 });

    const state = store.getState();
    expect(state.driver.location.id).toContain('drv-map-');
    expect(state.driver.location.source).toBe('map');
    expect(state.driver.location.address).toContain('37.50010');
    expect(state.driver.location.location.lat).toBeCloseTo(37.5001, 4);
  });

  it('운행 중에는 기사 위치를 바꿀 수 없다', () => {
    callTaxi();
    store.acceptOffer();
    const before = store.getState().driver.location.location;
    store.setDriverDistanceKm(8);
    expect(store.getState().driver.location.location).toEqual(before);
  });
});

describe('다른 단골 손님 B 시점', () => {
  it('A가 배차/운행 중이면 B는 호출할 수 없다', () => {
    callTaxi();
    store.acceptOffer();
    expect(store.getState().phase).toBe('MATCHED');

    store.setActivePassenger('B');
    expect(store.getState().activePassenger).toBe('B');
    expect(store.requestTaxi()).toBe(false);
    expect(store.getState().toasts.at(-1)?.title).toBe('기사님이 현재 다른 예약 손님 픽업 중이에요');

    store.boardPassenger();
    expect(store.requestTaxi()).toBe(false);
    expect(store.getState().toasts.at(-1)?.title).toBe('기사님이 현재 다른 손님과 운행 중이에요');
  });

  it('기사가 운행을 마치고 빈차가 되면 B도 다시 호출할 수 있다', () => {
    callTaxi();
    store.acceptOffer();
    store.boardPassenger();
    store.completeTrip();
    expect(store.getState().driver.status).toBe('AVAILABLE');

    store.setActivePassenger('B');
    expect(store.requestTaxi()).toBe(true);
    const state = store.getState();
    expect(state.phase).toBe('REQUESTING');
    expect(state.trip?.passenger.id).toBe('usr-passenger-2');
    expect(state.trip?.passenger.name).toBe('단골 손님 B');
  });

  it('B의 호출이 진행 중이면 A 화면도 다른 손님 운행으로 보인다', () => {
    store.setActivePassenger('B');
    callTaxi();
    expect(store.getState().trip?.passenger.id).toBe('usr-passenger-2');

    store.setActivePassenger('A');
    expect(store.requestTaxi()).toBe(false);
    expect(store.getState().toasts.at(-1)?.title).toContain('다른 손님의 호출');
  });
});

describe('승객 프로필 (이름·연락처)', () => {
  it('프로필을 저장하면 손님 A 이름·연락처가 바뀌고 호출에 그대로 실린다', () => {
    expect(store.setPassengerProfile({ name: '홍길동', phone: '010-9876-5432' })).toBe(true);

    let state = store.getState();
    expect(state.passengerProfile).toEqual({ name: '홍길동', phone: '010-9876-5432' });
    expect(state.passenger.name).toBe('홍길동');
    expect(state.passenger.phone).toBe('010-9876-5432');

    callTaxi();
    state = store.getState();
    expect(state.trip?.passenger.name).toBe('홍길동');
    expect(state.trip?.passenger.phone).toBe('010-9876-5432');
    expect(state.offer).not.toBeNull();
  });

  it('하이픈 없이 넣어도 010-1234-5678 형식으로 저장한다', () => {
    store.setPassengerProfile({ name: '봉기', phone: '01012345678' });
    expect(store.getState().passenger.phone).toBe('010-1234-5678');
  });

  it('이름이 비었거나 번호가 짧으면 저장하지 않는다', () => {
    expect(store.setPassengerProfile({ name: '   ', phone: '010-2851-9869' })).toBe(false);
    expect(store.setPassengerProfile({ name: '봉기', phone: '12' })).toBe(false);
    expect(store.getState().passengerProfile).toBeNull();
    expect(store.getState().toasts.at(-1)?.title).toContain('확인해 주세요');
  });

  it('진행 중인 호출에도 바뀐 이름·연락처가 반영된다', () => {
    callTaxi();
    store.setPassengerProfile({ name: '봉기', phone: '010-1111-2222' });
    expect(store.getState().trip?.passenger.phone).toBe('010-1111-2222');
  });

  it('기본값으로 바로 체험하면 봉기 님 정보로 등록된다', () => {
    expect(store.useDefaultPassengerProfile()).toBe(true);
    expect(store.getState().passengerProfile).toEqual({ name: '봉기 님', phone: '010-2851-9869' });
  });

  it('프로필을 지우면 기본값으로 돌아가고 등록 모달이 다시 뜬다', () => {
    store.setPassengerProfile({ name: '봉기', phone: '010-2851-9869' });
    store.clearPassengerProfile();

    const state = store.getState();
    expect(state.passengerProfile).toBeNull();
    expect(state.profilePromptDismissed).toBe(false);
    expect(state.passenger.name).toBe('봉기 님');
  });

  it('등록 모달을 나중에로 닫으면 이번 세션에서는 다시 뜨지 않는다', () => {
    expect(store.getState().profilePromptDismissed).toBe(false);
    store.dismissProfilePrompt();
    expect(store.getState().profilePromptDismissed).toBe(true);
  });

  it('데모 초기화 후에도 프로필은 유지된다', () => {
    store.setPassengerProfile({ name: '봉기', phone: '010-2851-9869' });
    store.reset();
    expect(store.getState().passenger.name).toBe('봉기');
    expect(store.getState().passengerProfile?.phone).toBe('010-2851-9869');
  });

  it('저장해 둔 프로필은 새로 열어도 자동으로 채워진다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    const first = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    first.setPassengerProfile({ name: '봉기', phone: '01028519869' });

    const second = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    expect(second.getState().passengerProfile).toEqual({ name: '봉기', phone: '010-2851-9869' });
    expect(second.getState().passenger.name).toBe('봉기');
  });
});

describe('단골 승객 메모 (기사 전용)', () => {
  it('승객 ID 기준으로 메모를 저장·조회한다', () => {
    const passenger = store.getState().passenger;
    expect(store.setPassengerMemo(passenger, '위례 정문에서 타요')).toBe(true);

    const memos = store.getState().passengerMemos;
    expect(memos[memoKeyFor(passenger)!]).toBe('위례 정문에서 타요');
    expect(memoForUser(memos, passenger)).toBe('위례 정문에서 타요');
  });

  it('같은 승객이 다시 호출하면 호출 카드·운행 카드에 메모가 남아 있다', () => {
    const passenger = store.getState().passenger;
    store.setPassengerMemo(passenger, '짐이 많아 트렁크 필요');

    callTaxi();
    expect(store.getState().phase).toBe('REQUESTING');
    expect(memoForUser(store.getState().passengerMemos, store.getState().trip?.passenger)).toBe(
      '짐이 많아 트렁크 필요',
    );

    store.acceptOffer();
    expect(memoForUser(store.getState().passengerMemos, store.getState().trip?.passenger)).toBe(
      '짐이 많아 트렁크 필요',
    );

    store.boardPassenger();
    expect(memoForUser(store.getState().passengerMemos, store.getState().trip?.passenger)).toBe(
      '짐이 많아 트렁크 필요',
    );
  });

  it('빈 문자열을 저장하면 메모가 지워진다', () => {
    const passenger = store.getState().passenger;
    store.setPassengerMemo(passenger, '메모');
    store.setPassengerMemo(passenger, '   ');
    expect(store.getState().passengerMemos).toEqual({});
  });

  it('손님 A와 손님 B 메모는 서로 섞이지 않는다', () => {
    store.setActivePassenger('B');
    callTaxi();
    const bUser = store.getState().trip!.passenger;
    store.setPassengerMemo(bUser, 'B는 후문에서 타요');
    store.setPassengerMemo(store.getState().passenger, 'A는 정문에서 타요');

    const memos = store.getState().passengerMemos;
    expect(memoForUser(memos, bUser)).toBe('B는 후문에서 타요');
    expect(memoForUser(memos, store.getState().passenger)).toBe('A는 정문에서 타요');
  });

  it('프로필 이름을 바꿔도 같은 승객 ID라 메모가 유지된다', () => {
    const passenger = store.getState().passenger;
    store.setPassengerMemo(passenger, '단골 메모');
    store.setPassengerProfile({ name: '새이름', phone: '010-2222-3333' });

    expect(store.getState().passenger.id).toBe(passenger.id);
    expect(memoForUser(store.getState().passengerMemos, store.getState().passenger)).toBe('단골 메모');
  });

  it('데모 초기화 후에도 메모는 남는다', () => {
    store.setPassengerMemo(store.getState().passenger, '메모');
    store.reset();
    expect(Object.keys(store.getState().passengerMemos)).toHaveLength(1);
  });

  it('저장해 둔 메모는 새로 열어도 그대로 불러온다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    const first = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    first.setPassengerMemo(first.getState().passenger, '새벽 공항 콜');

    const second = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    expect(memoForUser(second.getState().passengerMemos, second.getState().passenger)).toBe('새벽 공항 콜');
  });
});

describe('운행 완료 화면에서 남기는 단골 메모', () => {
  it('완료 후 저장한 메모가 같은 승객의 다음 호출 카드에 그대로 보인다', () => {
    callTaxi();
    store.acceptOffer();
    store.boardPassenger();
    store.completeTrip();
    expect(store.getState().phase).toBe('COMPLETED');

    const passenger = store.getState().trip!.passenger;
    expect(store.setPassengerMemo(passenger, '강남역 10번 출구에서 내림')).toBe(true);

    // 다시 콜 대기 → 같은 승객이 재호출 → 호출 카드에 메모 유지
    store.resetToIdle();
    expect(store.requestTaxi()).toBe(true);
    const state = store.getState();
    expect(state.phase).toBe('REQUESTING');
    expect(memoForUser(state.passengerMemos, state.trip?.passenger)).toBe('강남역 10번 출구에서 내림');

    store.acceptOffer();
    expect(memoForUser(store.getState().passengerMemos, store.getState().trip?.passenger)).toBe(
      '강남역 10번 출구에서 내림',
    );
  });

  it('메모를 남기지 않고 [다시 콜 대기]만 눌러도 문제없이 다음 호출을 받는다', () => {
    callTaxi();
    store.acceptOffer();
    store.boardPassenger();
    store.completeTrip();
    store.resetToIdle();

    expect(store.getState().phase).toBe('IDLE');
    expect(store.getState().passengerMemos).toEqual({});
    expect(store.requestTaxi()).toBe(true);
  });
});

describe('기사 전용 조용한 차단 (shadow block)', () => {
  it('차단한 손님은 기사가 빈차여도 호출이 전달되지 않고 휴무(부재중)으로 안내된다', () => {
    const passenger = store.getState().passenger;
    expect(store.setPassengerBlocked(passenger, true)).toBe(true);

    expect(callTaxi()).toBe(false);
    const state = store.getState();
    expect(state.phase).toBe('IDLE');
    expect(state.trip).toBeNull();
    expect(state.offer).toBeNull();
    expect(state.callBlock?.code).toBe('DRIVER_ABSENT');
    expect(state.callBlock?.message).toBe('기사님이 현재 휴무(부재중) 중이에요');
    expect(state.toasts.at(-1)?.title).toBe('기사님이 현재 휴무(부재중) 중이에요');
  });

  it('승객 쪽 안내·토스트에는 차단이라는 표현이 나오지 않는다', () => {
    store.setPassengerBlocked(store.getState().passenger, true);
    callTaxi();

    const state = store.getState();
    const block = resolveCallBlock(state)!;
    expect(`${block.label} ${block.message} ${block.hint}`).not.toContain('차단');

    const last = state.toasts.at(-1);
    expect(`${last?.title} ${last?.message ?? ''}`).not.toContain('차단');
  });

  it('차단하면 대기 중이던 호출도 알림 없이 닫힌다', async () => {
    await store.setPushEnabled(true);
    callTaxi();
    expect(store.getState().phase).toBe('REQUESTING');
    expect(store.getState().offer).not.toBeNull();
    expect(store.getState().pushBanner?.title).toBe('새 호출이 도착했습니다');

    store.setPassengerBlocked(store.getState().passenger, true);
    const state = store.getState();
    expect(state.phase).toBe('CANCELED');
    expect(state.trip?.cancelReason).toContain('휴무(부재중)');
    expect(state.offer).toBeNull();
    expect(state.matchDeadline).toBeNull();
    // 차단 시점에는 새 알림을 보내지 않는다 (기존 호출 알림 배너도 그대로)
    expect(state.pushBanner?.title).toBe('새 호출이 도착했습니다');
  });

  it('차단된 손님에게는 호출 도착 푸시가 가지 않는다', async () => {
    await store.setPushEnabled(true);
    store.setPassengerBlocked(store.getState().passenger, true);

    callTaxi();
    expect(store.getState().pushBanner).toBeNull();
    expect(store.getState().offer).toBeNull();
  });

  it('차단을 해제하면 다시 호출할 수 있다', () => {
    const passenger = store.getState().passenger;
    store.setPassengerBlocked(passenger, true);
    expect(callTaxi()).toBe(false);

    store.setPassengerBlocked(passenger, false);
    expect(store.getState().blockedPassengerKeys).toEqual([]);
    expect(callTaxi()).toBe(true);
    expect(store.getState().phase).toBe('REQUESTING');
    expect(store.getState().offer).not.toBeNull();
  });

  it('손님 B 만 차단하면 손님 A 호출은 그대로 된다', () => {
    store.setPassengerBlocked(store.getState().passenger, false); // noop
    store.setActivePassenger('B');
    callTaxi();
    const bUser = store.getState().trip!.passenger;
    store.cancelTrip();

    store.setPassengerBlocked(bUser, true);
    store.setActivePassenger('A');
    expect(callTaxi()).toBe(true);
    expect(store.getState().phase).toBe('REQUESTING');
  });

  it('데모 초기화 시 차단 목록과 오늘 실적도 초기화된다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());

    // 오늘 실적 1건 만들기
    callTaxi();
    store.acceptOffer();
    store.boardPassenger();
    store.completeTrip();
    expect(store.getState().today.trips).toBe(1);

    store.setPassengerBlocked(store.getState().passenger, true);
    expect(store.getState().blockedPassengerKeys).toHaveLength(1);
    expect(localStorage.getItem(BLOCK_STORAGE_KEY)).not.toBeNull();

    store.reset();

    const state = store.getState();
    expect(state.phase).toBe('IDLE');
    expect(state.trip).toBeNull();
    expect(state.today).toEqual({ trips: 0, earnings: 0 });
    expect(state.blockedPassengerKeys).toEqual([]);
    // 저장된 차단 목록도 함께 지워, 새로 열어도 차단이 남지 않는다
    expect(localStorage.getItem(BLOCK_STORAGE_KEY)).toBeNull();

    expect(callTaxi()).toBe(true);
    expect(store.getState().offer).not.toBeNull();
  });

  it('데모 초기화를 누르면 완료 토스트로 알려 준다', () => {
    store.setPassengerBlocked(store.getState().passenger, true);
    store.reset();

    const last = store.getState().toasts.at(-1);
    expect(last?.kind).toBe('info');
    expect(last?.title).toBe('데모를 초기화했어요');
    expect(last?.message).toContain('차단 목록');
  });

  it('차단 목록은 새로 열어도 유지된다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    const first = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    first.setPassengerBlocked(first.getState().passenger, true);

    const second = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    second.setDestination(DESTINATION_PRESETS[0]);
    expect(second.requestTaxi()).toBe(false);
    expect(second.getState().callBlock?.code).toBe('DRIVER_ABSENT');
  });
});

describe('프로필·메모까지 전체 비우기 (resetAll)', () => {
  it('프로필·메모·차단 목록과 localStorage 저장값을 모두 지운다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());

    store.setPassengerProfile({ name: '봉기', phone: '010-2851-9869' });
    store.setPassengerMemo(store.getState().passenger, '위례 정문에서 타요');
    store.setPassengerBlocked(store.getState().passenger, true);
    expect(localStorage.getItem(PROFILE_STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem(MEMO_STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem(BLOCK_STORAGE_KEY)).not.toBeNull();

    store.resetAll();

    const state = store.getState();
    expect(state.passengerProfile).toBeNull();
    expect(state.passengerMemos).toEqual({});
    expect(state.blockedPassengerKeys).toEqual([]);
    expect(state.passenger.name).toBe('봉기 님');
    expect(state.today).toEqual({ trips: 0, earnings: 0 });
    expect(localStorage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(MEMO_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(BLOCK_STORAGE_KEY)).toBeNull();
  });

  it('첫 실행 등록 모달이 다시 뜨도록 되돌린다', () => {
    store.setPassengerProfile({ name: '봉기', phone: '010-2851-9869' });
    // 모달 노출 조건: 프로필이 없고 '나중에'로 닫지 않았을 때
    expect(Boolean(store.getState().passengerProfile) || store.getState().profilePromptDismissed).toBe(true);

    store.resetAll();

    const state = store.getState();
    expect(!state.passengerProfile && !state.profilePromptDismissed).toBe(true);
  });

  it('전체 비우기 뒤에는 새로 열어도 저장값이 되살아나지 않는다', () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    store.setPassengerProfile({ name: '봉기', phone: '010-2851-9869' });
    store.setPassengerMemo(store.getState().passenger, '메모');
    store.resetAll();

    const reopened = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
    const state = reopened.getState();
    expect(state.passengerProfile).toBeNull();
    expect(state.passengerMemos).toEqual({});
    expect(state.passenger.name).toBe('봉기 님');
  });

  it('전체 비우기도 완료 토스트를 띄운다', () => {
    store.resetAll();
    expect(store.getState().toasts.at(-1)?.title).toBe('프로필·메모까지 모두 비웠어요');
  });
});
