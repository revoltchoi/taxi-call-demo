import type { LatLng, Place } from '../types/taxi';
import { DEFAULT_PASSENGER_LOCATION, PASSENGER_LOCATION_PRESETS } from '../data/places';
import { kmBetween } from './geo';

/**
 * 주소 변환(역지오코딩)·장소 검색 — OpenStreetMap Nominatim.
 *
 *  - Nominatim 이용 정책: 1초에 여러 번 호출하지 않기(스로틀), 결과 캐시, 식별 가능한 앱 이름.
 *  - 위경도 → 한국식 주소(시/도 · 시/군/구 · 동 · 도로명 · 번지) 조합은 formatKoreanAddress 가 담당합니다.
 *  - 실패/오프라인 시에는 좌표 + 근사 동네명으로 폴백합니다(approximateAddress).
 */

export const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org';
/** Nominatim 이용 정책상 최소 호출 간격 */
export const NOMINATIM_MIN_INTERVAL_MS = 1_100;
const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const DEFAULT_CACHE_SIZE = 120;
const DEFAULT_TIMEOUT_MS = 9_000;
/** 두 글자 미만은 검색하지 않습니다 */
export const MIN_SEARCH_LENGTH = 2;

/** Nominatim address 객체 (한국 결과는 province/borough/city_district/quarter 를 씁니다) */
export interface NominatimAddressFields {
  house_number?: string;
  road?: string;
  pedestrian?: string;
  residential?: string;
  quarter?: string;
  neighbourhood?: string;
  suburb?: string;
  city_district?: string;
  borough?: string;
  county?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  province?: string;
  state?: string;
  region?: string;
  postcode?: string;
  country?: string;
  [key: string]: string | undefined;
}

export interface KoreanAddress {
  /** 예: 경기도 하남시 위례동 위례순환로 */
  full: string;
  /** 예: 위례동 */
  short: string;
  /** 예: 경기도 하남시 */
  region: string;
  neighborhood: string;
  road: string;
  postcode: string | null;
  /** 장소 이름(코엑스처럼 POI 검색 결과일 때) */
  poi: string | null;
}

const clean = (value?: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim();

/** 도로명에 이미 붙은 번지 중복을 피하기 위해 도로명·번지 조합 */
function joinRoadNumber(road: string, houseNumber: string): string {
  const number = clean(houseNumber);
  if (!road) return number;
  if (!number) return road;
  if (road.includes(number)) return road;
  // 한국 도로명 주소는 "위례중앙로 123" 처럼 띄어 씁니다.
  return `${road} ${number}`;
}

/**
 * Nominatim address → 한국식 주소.
 * display_name 은 "도로, 동, 시, 도" 역순이라 그대로 쓰지 않고 필드를 조립합니다.
 */
export function formatKoreanAddress(
  address: NominatimAddressFields | null | undefined,
  options: { poi?: string | null; fallback?: string | null } = {},
): KoreanAddress {
  const addr = address ?? {};

  const province = clean(addr.province || addr.state || addr.region);
  const city = clean(addr.city || addr.town || addr.municipality);
  const primaryRegion = province || city;

  // 시/도와 시가 같은 값이면(서울특별시) 한 번만 표기
  const regionParts = [province, city].filter((part, index, arr) => part && arr.indexOf(part) === index);
  const region = regionParts.join(' ');

  const borough = clean(addr.borough || addr.county);
  const cityDistrict = clean(addr.city_district);
  // city_district 가 구/군이면 행정구역으로, 동이면 동으로 씁니다. (하남시 → city_district: 위례동)
  const district = borough || (/[구군]$/.test(cityDistrict) ? cityDistrict : '');
  const neighborhoodCandidates = [
    district === cityDistrict ? '' : cityDistrict,
    clean(addr.quarter),
    clean(addr.neighbourhood),
    clean(addr.suburb),
    clean(addr.village),
    clean(addr.town && addr.town !== city ? addr.town : ''),
  ];
  const neighborhood = neighborhoodCandidates.find((part) => part.length > 0) ?? '';

  const roadName = clean(addr.road || addr.pedestrian || addr.residential);
  const road = joinRoadNumber(roadName, addr.house_number ?? '');

  // 시/도 · 시 · 구 · 동 · 도로명 순서, 같은 값은 한 번만 (서울특별시 서울특별시 방지)
  const parts = [regionParts[0] ?? '', regionParts[1] ?? '', district, neighborhood, road].filter(
    Boolean,
  );
  const deduped = parts.filter((part, index) => parts.indexOf(part) === index);

  const fallback = clean(options.fallback);
  const full = deduped.length > 0 ? deduped.join(' ') : fallback;
  const poi = clean(options.poi) || null;

  return {
    full,
    short: neighborhood || district || road || city || primaryRegion || poi || fallback,
    region: region || primaryRegion,
    neighborhood,
    road,
    postcode: clean(addr.postcode) || null,
    poi,
  };
}

/** 좌표 표기: 37.47380, 127.15510 (약 1m 정밀도) */
export function formatCoordinate(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '좌표 없음';
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

const isFiniteCoord = (value: number, limit: number) => Number.isFinite(value) && Math.abs(value) <= limit;

export function isValidLatLng(lat: number, lng: number): boolean {
  return isFiniteCoord(lat, 90) && isFiniteCoord(lng, 180);
}

/** 프리셋 주소에서 "하남시 위례동" 같은 근사 동네명을 뽑아 둡니다. */
const PRESET_AREAS = PASSENGER_LOCATION_PRESETS.map((place) => {
  const tokens = (place.address ?? '')
    .replace(/\(.*?\)/g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  const city = tokens.find((token) => /(시|군|구)$/.test(token)) ?? '';
  const dong = tokens.find((token) => /(동|읍|면)$/.test(token)) ?? '';
  return {
    place,
    label: [city, dong].filter(Boolean).join(' ') || place.name,
  };
});

/**
 * 역지오코딩이 실패했을 때 쓰는 폴백 주소: "좌표 + 근사 동네명".
 * 예: "좌표 37.47380, 127.15510 · 하남시 위례동 인근"
 */
export function approximateAddress(lat: number, lng: number): string {
  const coordinate = formatCoordinate(lat, lng);
  if (!isValidLatLng(lat, lng)) return `좌표 ${coordinate}`;

  const target = { lat, lng };
  let nearest = PRESET_AREAS[0];
  let nearestKm = kmBetween(target, nearest.place.location);
  for (const area of PRESET_AREAS.slice(1)) {
    const km = kmBetween(target, area.place.location);
    if (km < nearestKm) {
      nearest = area;
      nearestKm = km;
    }
  }

  if (nearestKm <= 12) {
    return `좌표 ${coordinate} · ${nearest.label} 인근`;
  }
  const homeKm = kmBetween(target, DEFAULT_PASSENGER_LOCATION.location);
  if (homeKm <= 40) {
    return `좌표 ${coordinate} · 위례·하남권 인근`;
  }
  return `좌표 ${coordinate}`;
}

export function reverseUrl(lat: number, lng: number): string {
  return `${NOMINATIM_ENDPOINT}/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=ko&addressdetails=1&zoom=18`;
}

export function searchUrl(query: string, limit = 6): string {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    'accept-language': 'ko',
    countrycodes: 'kr',
    limit: String(limit),
  });
  return `${NOMINATIM_ENDPOINT}/search?${params.toString()}`;
}

export interface NominatimSearchItem {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  address?: NominatimAddressFields;
}

export interface ReverseLookup {
  lat: number;
  lng: number;
  address: KoreanAddress;
  displayName: string;
}

export type GeocodeErrorKind = 'invalid' | 'http' | 'rate-limit' | 'network' | 'timeout';

export class GeocodeError extends Error {
  readonly kind: GeocodeErrorKind;
  readonly status?: number;

  constructor(kind: GeocodeErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'GeocodeError';
    this.kind = kind;
    this.status = status;
  }
}

/** 검색 결과 한 건 → Place. 좌표가 없으면 null */
export function parseSearchItem(item: NominatimSearchItem): Place | null {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!isValidLatLng(lat, lng)) return null;

  const poiName = clean(item.name);
  const fallbackName = clean((item.display_name ?? '').split(',')[0]);
  const address = formatKoreanAddress(item.address, {
    poi: poiName || null,
    fallback: item.display_name,
  });
  const name = poiName || address.poi || address.short || fallbackName || '검색 결과';

  return {
    id: `osm-${item.place_id ?? `${lat.toFixed(5)}-${lng.toFixed(5)}`}`,
    name,
    address: address.full || fallbackName,
    location: { lat, lng },
    source: 'osm',
  };
}

export interface ReverseResponse {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: NominatimAddressFields;
  error?: string;
}

export function parseReverseResponse(payload: ReverseResponse, request: LatLng): ReverseLookup {
  const lat = Number(payload.lat);
  const lng = Number(payload.lon);
  const lat2 = isValidLatLng(lat, lng) ? lat : request.lat;
  const lng2 = isValidLatLng(lat, lng) ? lng : request.lng;

  const address = formatKoreanAddress(payload.address, {
    poi: clean(payload.name) || null,
    fallback: payload.display_name,
  });

  return {
    lat: lat2,
    lng: lng2,
    address,
    displayName: clean(payload.display_name) || address.full,
  };
}

export interface GeocodeClientOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Nominatim 최소 호출 간격 (기본 1.1초) */
  minIntervalMs?: number;
  cacheTtlMs?: number;
  cacheSize?: number;
  timeoutMs?: number;
  searchLimit?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class TtlCache<T> {
  private map = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxSize: number,
  ) {}

  get(key: string, now: number): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.map.delete(key);
      return undefined;
    }
    // LRU: 최근 사용을 뒤로 옮깁니다.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, now: number): void {
    if (this.maxSize <= 0) return;
    this.map.delete(key);
    this.map.set(key, { value, expiresAt: now + this.ttlMs });
    while (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 같은 좌표/검색어의 동시 요청은 하나로 합칩니다. */
export function createGeocodeClient(options: GeocodeClientOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? realSleep;
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  const minIntervalMs = options.minIntervalMs ?? NOMINATIM_MIN_INTERVAL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const searchLimit = options.searchLimit ?? 6;

  const reverseCache = new TtlCache<ReverseLookup>(options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS, options.cacheSize ?? DEFAULT_CACHE_SIZE);
  const searchCache = new TtlCache<Place[]>(options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS, options.cacheSize ?? DEFAULT_CACHE_SIZE);
  const inFlight = new Map<string, Promise<unknown>>();

  let lastRequestAt = Number.NEGATIVE_INFINITY;
  let queue: Promise<unknown> = Promise.resolve();

  const stats = { requests: 0, cacheHits: 0, failures: 0 };

  async function throttle<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const waitMs = lastRequestAt === Number.NEGATIVE_INFINITY ? 0 : minIntervalMs - (now() - lastRequestAt);
      if (waitMs > 0) await sleep(waitMs);
      lastRequestAt = now();
      stats.requests += 1;
      try {
        return await task();
      } finally {
        // 다음 요청은 이 요청이 끝난 시점부터 간격을 셉니다.
        lastRequestAt = now();
      }
    });
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function requestJson(url: string): Promise<unknown> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;

    try {
      const response = await fetchImpl(url, {
        signal: controller?.signal,
        headers: { Accept: 'application/json' },
        // Nominatim 은 Referer/식별 가능한 요청을 권장합니다.
        referrerPolicy: 'strict-origin-when-cross-origin',
      });

      if (response.status === 429 || response.status === 403) {
        throw new GeocodeError(
          'rate-limit',
          '주소 서비스 요청이 잠시 제한되었습니다',
          response.status,
        );
      }
      if (!response.ok) {
        throw new GeocodeError('http', `주소 서비스 응답 오류 (${response.status})`, response.status);
      }
      return (await response.json()) as unknown;
    } catch (error) {
      if (error instanceof GeocodeError) throw error;
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new GeocodeError('timeout', '주소 서비스 응답이 지연되었습니다');
      }
      const name = (error as { name?: string })?.name;
      if (name === 'AbortError') {
        throw new GeocodeError('timeout', '주소 서비스 응답이 지연되었습니다');
      }
      throw new GeocodeError('network', '주소 서비스를 사용할 수 없습니다 (오프라인일 수 있습니다)');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function shared<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = inFlight.get(key);
    if (existing) return existing as Promise<T>;
    const promise = task().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
    return promise;
  }

  return {
    stats,

    /** 위경도 → 한국식 주소. 4자리(약 11m) 단위로 캐시합니다. */
    async reverse(lat: number, lng: number): Promise<ReverseLookup> {
      if (!isValidLatLng(lat, lng)) {
        throw new GeocodeError('invalid', '좌표가 올바르지 않습니다');
      }
      const key = `r:${lat.toFixed(4)},${lng.toFixed(4)}`;
      const cached = reverseCache.get(key, now());
      if (cached) {
        stats.cacheHits += 1;
        return cached;
      }

      return shared(key, async () => {
        const cachedInside = reverseCache.get(key, now());
        if (cachedInside) {
          stats.cacheHits += 1;
          return cachedInside;
        }
        try {
          const payload = (await throttle(() => requestJson(reverseUrl(lat, lng)))) as ReverseResponse;
          if (!payload || typeof payload !== 'object' || payload.error) {
            throw new GeocodeError('invalid', '해당 좌표의 주소를 찾지 못했습니다');
          }
          const result = parseReverseResponse(payload, { lat, lng });
          reverseCache.set(key, result, now());
          return result;
        } catch (error) {
          stats.failures += 1;
          throw error;
        }
      });
    },

    /** 한국 장소·주소 검색. 2글자 미만은 호출하지 않습니다. */
    async search(query: string): Promise<Place[]> {
      const normalized = clean(query);
      if ([...normalized].length < MIN_SEARCH_LENGTH) return [];

      const key = `s:${normalized.toLowerCase()}`;
      const cached = searchCache.get(key, now());
      if (cached) {
        stats.cacheHits += 1;
        return cached;
      }

      return shared(key, async () => {
        const cachedInside = searchCache.get(key, now());
        if (cachedInside) {
          stats.cacheHits += 1;
          return cachedInside;
        }
        try {
          const payload = await throttle(() => requestJson(searchUrl(normalized, searchLimit)));
          if (!Array.isArray(payload)) {
            throw new GeocodeError('invalid', '검색 결과 형식이 올바르지 않습니다');
          }
          const seen = new Set<string>();
          const places: Place[] = [];
          for (const item of payload as NominatimSearchItem[]) {
            const place = parseSearchItem(item);
            if (!place) continue;
            const dedupeKey = `${place.name}@${place.location.lat.toFixed(3)},${place.location.lng.toFixed(3)}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            places.push(place);
          }
          searchCache.set(key, places, now());
          return places;
        } catch (error) {
          stats.failures += 1;
          throw error;
        }
      });
    },

    clearCache() {
      reverseCache.clear();
      searchCache.clear();
    },

    get cacheSize() {
      return reverseCache.size + searchCache.size;
    },
  };
}

export type GeocodeClient = ReturnType<typeof createGeocodeClient>;

/** 앱 공용 클라이언트 (브라우저) */
export const geocodeClient = createGeocodeClient();
