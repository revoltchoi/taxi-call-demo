import type { Place, User } from '../types/taxi';
import { offsetLocation } from '../lib/geo';

/** 데모 기본 현재 위치: 위례 스타필드시티 앞 */
export const DEFAULT_PASSENGER_LOCATION: Place = {
  id: 'loc-wirye-starfield',
  name: '위례 스타필드시티 앞',
  address: '경기 하남시 위례동 (데모 기본 위치)',
  location: { lat: 37.4738, lng: 127.1551 },
};

export const PASSENGER_LOCATION_PRESETS: Place[] = [
  DEFAULT_PASSENGER_LOCATION,
  {
    id: 'loc-wirye-lake',
    name: '위례 호수공원',
    address: '서울 송파구 장지동',
    location: { lat: 37.4789, lng: 127.1425 },
  },
  {
    id: 'loc-bokjeong',
    name: '복정역 1번 출구',
    address: '경기 성남시 수정구 복정동',
    location: { lat: 37.4701, lng: 127.1267 },
  },
  {
    id: 'loc-gangnam',
    name: '강남역 9번 출구',
    address: '서울 강남구 서초대로',
    location: { lat: 37.498, lng: 127.0277 },
  },
  {
    id: 'loc-jamsil',
    name: '잠실역 2번 출구',
    address: '서울 송파구 올림픽로',
    location: { lat: 37.5133, lng: 127.1002 },
  },
];

export const DESTINATION_PRESETS: Place[] = [
  {
    id: 'dest-gangnam',
    name: '강남역',
    address: '서울 강남구 강남대로',
    location: { lat: 37.4979, lng: 127.0276 },
  },
  {
    id: 'dest-jamsil',
    name: '잠실역',
    address: '서울 송파구 올림픽로',
    location: { lat: 37.5133, lng: 127.1001 },
  },
  {
    id: 'dest-pangyo',
    name: '판교역',
    address: '경기 성남시 분당구 판교역로',
    location: { lat: 37.3947, lng: 127.1112 },
  },
  {
    id: 'dest-hanam-cityhall',
    name: '하남시청',
    address: '경기 하남시 대청로',
    location: { lat: 37.5393, lng: 127.2148 },
  },
  {
    id: 'dest-seoul-station',
    name: '서울역',
    address: '서울 중구 한강대로',
    location: { lat: 37.5547, lng: 126.9707 },
  },
  {
    id: 'dest-moran',
    name: '모란역',
    address: '경기 성남시 중원구',
    location: { lat: 37.4323, lng: 127.1296 },
  },
  {
    id: 'dest-suseo',
    name: '수서역',
    address: '서울 강남구 수서동',
    location: { lat: 37.4874, lng: 127.101 },
  },
  {
    id: 'dest-gwanghwamun',
    name: '광화문',
    address: '서울 종로구 세종대로',
    location: { lat: 37.5716, lng: 126.9768 },
  },
];

export const PASSENGER: User = {
  id: 'usr-passenger-1',
  role: 'PASSENGER',
  name: '봉기 님',
  phone: '010-2851-9869',
};

/** 데모용 다른 단골 손님 B — 기사님이 A와 운행 중일 때 B 화면이 어떻게 보이는지 확인용 */
export const PASSENGER_B: User = {
  id: 'usr-passenger-2',
  role: 'PASSENGER',
  name: '단골 손님 B',
};

/** 기사 데모 프로필 — 봉기 님의 실제 차량 설정을 그대로 사용 */
export const DEFAULT_DRIVER: User & { vehicle: NonNullable<User['vehicle']> } = {
  id: 'drv-me',
  role: 'DRIVER',
  name: '최봉기 기사',
  phone: '010-2851-9869',
  vehicle: {
    plate: '경기 31바 7622',
    model: 'KGM 토레스 EVX',
    color: '화이트',
  },
};

/** 데모용 '다른 기사' (중복 수락 테스트) */
export const OTHER_DRIVER: User & { vehicle: NonNullable<User['vehicle']> } = {
  id: 'drv-other',
  role: 'DRIVER',
  name: '김성호 기사',
  phone: '010-0000-0000',
  vehicle: {
    plate: '서울 32바 1048',
    model: '현대 쏘나타 DN8',
    color: '은색',
  },
};

/** 기사 기본 위치: 승객 위치에서 3km 떨어진 곳 (5km 반경 안) */
export const DEFAULT_DRIVER_LOCATION: Place = {
  id: 'drv-loc-default',
  name: '기사 대기 위치',
  address: '위례 인근 (3km)',
  location: offsetLocation(DEFAULT_PASSENGER_LOCATION.location, 3, 47),
};

export const DRIVER_DISTANCE_PRESETS = [1, 3, 4.9, 5.2, 8] as const;

/** 기사 화면에서 바로 고를 수 있는 빠른 거리 (5km 경계 안팎 테스트) */
export const DRIVER_QUICK_DISTANCES = [1.2, 4.8, 6.5] as const;

/** 기사 현재 위치 프리셋 — 기사 화면에서 바로 선택 */
export const DRIVER_LOCATION_PRESETS: Place[] = [
  {
    id: 'drv-preset-wirye',
    name: '위례 스타필드 인근',
    address: '경기 하남시 위례동',
    location: { lat: 37.4746, lng: 127.1498 },
    source: 'preset',
  },
  {
    id: 'drv-preset-bokjeong',
    name: '복정역 인근',
    address: '경기 성남시 수정구 복정동',
    location: { lat: 37.4701, lng: 127.1267 },
    source: 'preset',
  },
  {
    id: 'drv-preset-jamsil',
    name: '잠실역 인근',
    address: '서울 송파구 올림픽로',
    location: { lat: 37.5133, lng: 127.1002 },
    source: 'preset',
  },
  {
    id: 'drv-preset-gangnam',
    name: '강남역 인근',
    address: '서울 강남구 서초대로',
    location: { lat: 37.498, lng: 127.0277 },
    source: 'preset',
  },
  {
    id: 'drv-preset-pangyo',
    name: '판교역 인근',
    address: '경기 성남시 분당구 판교역로',
    location: { lat: 37.3947, lng: 127.1112 },
    source: 'preset',
  },
];

/** 검색어 → 도착지 후보. 프리셋에 없으면 직접 입력 좌표를 만들어 줍니다. */
export function searchDestinations(query: string): Place[] {
  const q = query.trim();
  if (!q) return [];

  const matched = DESTINATION_PRESETS.filter(
    (p) => p.name.includes(q) || (p.address ?? '').includes(q),
  );
  if (matched.length > 0) return matched;

  return [makeCustomDestination(q)];
}

/** 직접 입력한 도착지: 검색어 해시로 결정적인 데모 좌표를 만듭니다. */
export function makeCustomDestination(query: string): Place {
  const hash = [...query].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 100_003, 7);
  const distanceKm = 2 + (hash % 140) / 10; // 2 ~ 16km
  const bearing = (hash * 37) % 360;

  return {
    id: `dest-custom-${hash}`,
    name: query,
    address: '직접 입력 (데모 좌표)',
    location: offsetLocation(DEFAULT_PASSENGER_LOCATION.location, distanceKm, bearing),
  };
}
