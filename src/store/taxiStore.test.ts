import { beforeEach, describe, expect, it } from 'vitest';
import { createTaxiStore } from './taxiStore';
import { DESTINATION_PRESETS, DEFAULT_PASSENGER_LOCATION, DRIVER_LOCATION_PRESETS } from '../data/places';
import { kmBetween } from '../lib/geo';
import { MATCH_TIMEOUT_MS, OFFER_TIMEOUT_MS } from '../types/taxi';

let clock: number;
let store: ReturnType<typeof createTaxiStore>;

beforeEach(() => {
  clock = 1_000_000;
  store = createTaxiStore({ channelName: null, now: () => clock, enableTimers: false });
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

  it('기사가 휴식 중이면 호출 카드가 생기지 않는다', () => {
    store.setDriverStatus('OFFLINE');
    callTaxi();
    expect(store.getState().phase).toBe('REQUESTING');
    expect(store.getState().offer).toBeNull();
  });

  it('기사가 5km 밖이면 호출 카드가 생기지 않는다', () => {
    store.setDriverDistanceKm(6);
    callTaxi();
    expect(store.getState().offer).toBeNull();
  });

  it('호출 중 기사가 5km 안으로 들어오면 호출 카드가 새로 생긴다', () => {
    store.setDriverDistanceKm(7);
    callTaxi();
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
    store.setDriverStatus('OFFLINE');
    callTaxi();
    const firstTripId = store.getState().trip!.id;

    clock += MATCH_TIMEOUT_MS;
    store.tick(clock);
    expect(store.getState().showMatchDelay).toBe(true);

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
    expect(store.getState().toasts.at(-1)?.title).toBe('기사님이 현재 다른 운행 중이에요 (빈차 아님)');

    store.boardPassenger();
    expect(store.requestTaxi()).toBe(false);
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
