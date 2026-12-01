/** 택시 호출·배차 데모의 공통 도메인 타입 */

export interface LatLng {
  lat: number;
  lng: number;
}

/** 지도 위의 한 지점 (출발지/도착지/기사 위치) */
export type PlaceSource = 'preset' | 'gps' | 'map' | 'osm' | 'custom';

export interface Place {
  id: string;
  name: string;
  address?: string;
  location: LatLng;
  /** 위치를 어떻게 정했는지 (프리셋 · GPS · 지도 탭 · 장소 검색) */
  source?: PlaceSource;
  /** GPS 정확도 (m) — GPS 로 잡은 위치만 */
  accuracyM?: number | null;
}

export interface VehicleInfo {
  plate: string;
  model: string;
  color: string;
}

export type UserRole = 'PASSENGER' | 'DRIVER';

/** 데모 승객 슬롯 — 'A'는 나(봉기 님), 'B'는 다른 단골 손님 */
export type PassengerSlot = 'A' | 'B';

export interface User {
  id: string;
  role: UserRole;
  name: string;
  phone?: string;
  vehicle?: VehicleInfo;
}

/** 기사 상태 */
export type DriverStatus = 'OFFLINE' | 'AVAILABLE' | 'MATCHED' | 'IN_PROGRESS';

/** 호출(운행) 상태 */
export type TripStatus = 'IDLE' | 'REQUESTING' | 'MATCHED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELED';

/** 티머니 T-600 미터기 상태 (4단계 실물 연동 대비) */
export type MeterStatus = 'EMPTY' | 'RESERVED' | 'DRIVING' | 'OFF_DUTY';

export type ViewMode = 'BOTH' | 'PASSENGER' | 'DRIVER';

export interface FareEstimate {
  /** 직선 거리 (km) */
  straightKm: number;
  /** 도로 거리 추정 (km) */
  roadKm: number;
  /** 예상 소요 시간 (분) */
  durationMin: number;
  /** 기본요금 */
  baseFare: number;
  /** 거리 요금 */
  distanceFare: number;
  /** 합계 (원) */
  totalFare: number;
}

export interface Trip {
  id: string;
  passenger: User;
  driver: User | null;
  origin: Place;
  destination: Place;
  status: TripStatus;
  estimate: FareEstimate;
  requestedAt: number;
  matchedAt: number | null;
  boardedAt: number | null;
  completedAt: number | null;
  canceledAt: number | null;
  cancelReason: string | null;
  /** 기사 도착 예상 시간 (분) */
  etaMin: number | null;
  finalFare: number | null;
  /** 데모: 다른 기사가 먼저 수락한 건인지 */
  otherDriver: boolean;
}

/** 기사 화면에 뜨는 호출 카드 (15초 카운트다운) */
export interface CallOffer {
  id: string;
  tripId: string;
  expiresAt: number;
  origin: Place;
  destination: Place;
  estimate: FareEstimate;
  /** 기사→승객 직선 거리 (km) */
  distanceKm: number;
}

export type ToastKind = 'info' | 'success' | 'warn' | 'error';

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  at: number;
}

export interface PushBanner {
  title: string;
  body: string;
  at: number;
}

/** 매칭 반경 5km (직선거리) */
export const MATCH_RADIUS_KM = 5;
/** 매칭 타임아웃 30초 */
export const MATCH_TIMEOUT_MS = 30_000;
/** 기사 호출 카드 카운트다운 15초 */
export const OFFER_TIMEOUT_MS = 15_000;
