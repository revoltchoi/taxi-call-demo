import { describe, expect, it, vi } from 'vitest';
import {
  approximateAddress,
  createGeocodeClient,
  formatCoordinate,
  formatKoreanAddress,
  GeocodeError,
  isValidLatLng,
  parseReverseResponse,
  parseSearchItem,
  reverseUrl,
  searchUrl,
  type NominatimSearchItem,
} from './geocode';

/** 실제 Nominatim 응답(2026-12-01 조회)을 줄인 픽스처 */
const WIRYE_ADDRESS = {
  road: '위례순환로',
  quarter: '학암동',
  city_district: '위례동',
  city: '하남시',
  province: '경기도',
  postcode: '13013',
  country: '대한민국',
};

const COEX_ADDRESS = {
  amenity: '코엑스',
  road: '삼성로100길',
  quarter: '삼성동',
  suburb: '삼성1동',
  borough: '강남구',
  city: '서울특별시',
  postcode: '06167',
  country: '대한민국',
};

describe('formatKoreanAddress', () => {
  it('하남시 위례동: 시/도 → 시 → 동 → 도로명 순서로 조립한다', () => {
    const address = formatKoreanAddress(WIRYE_ADDRESS);
    expect(address.full).toBe('경기도 하남시 위례동 위례순환로');
    expect(address.short).toBe('위례동');
    expect(address.region).toBe('경기도 하남시');
    expect(address.road).toBe('위례순환로');
    expect(address.postcode).toBe('13013');
  });

  it('서울특별시: 시/도와 시가 같으면 한 번만 쓰고 borough 를 구로 쓴다', () => {
    const address = formatKoreanAddress(COEX_ADDRESS, { poi: '코엑스' });
    expect(address.full).toBe('서울특별시 강남구 삼성동 삼성로100길');
    expect(address.region).toBe('서울특별시');
    expect(address.neighborhood).toBe('삼성동');
    expect(address.poi).toBe('코엑스');
  });

  it('번지(house_number)가 있으면 도로명 뒤에 붙인다', () => {
    const address = formatKoreanAddress({
      road: '위례중앙로',
      house_number: '12',
      city_district: '위례동',
      city: '하남시',
      province: '경기도',
    });
    expect(address.full).toBe('경기도 하남시 위례동 위례중앙로 12');
  });

  it('도로명에 이미 번지가 들어 있으면 중복해서 붙이지 않는다', () => {
    const address = formatKoreanAddress({
      road: '삼성로100길',
      house_number: '100',
      borough: '강남구',
      city: '서울특별시',
    });
    expect(address.full).toBe('서울특별시 강남구 삼성로100길');
  });

  it('address 가 비면 fallback 문자열을 쓴다', () => {
    const address = formatKoreanAddress(null, { fallback: '위례순환로, 학암동, 하남시' });
    expect(address.full).toBe('위례순환로, 학암동, 하남시');
    expect(address.short).toBe('위례순환로, 학암동, 하남시');
  });

  it('구/군이 city_district 로 와도 구로 인식한다', () => {
    const address = formatKoreanAddress({
      city_district: '분당구',
      city: '성남시',
      province: '경기도',
      road: '판교역로',
    });
    expect(address.full).toBe('경기도 성남시 분당구 판교역로');
  });
});

describe('좌표 유효성 · 표기', () => {
  it('범위를 벗어난 좌표를 걸러 낸다', () => {
    expect(isValidLatLng(37.4738, 127.1551)).toBe(true);
    expect(isValidLatLng(91, 127)).toBe(false);
    expect(isValidLatLng(37, 181)).toBe(false);
    expect(isValidLatLng(Number.NaN, 127)).toBe(false);
  });

  it('좌표는 소수점 5자리로 표기한다', () => {
    expect(formatCoordinate(37.4738012, 127.1551123)).toBe('37.47380, 127.15511');
    expect(formatCoordinate(Number.NaN, 1)).toBe('좌표 없음');
  });
});

describe('approximateAddress (오프라인 폴백)', () => {
  it('위례 좌표는 하남시 위례동 인근으로 폴백한다', () => {
    const text = approximateAddress(37.4738, 127.1551);
    expect(text).toContain('37.47380, 127.15510');
    expect(text).toContain('하남시 위례동 인근');
  });

  it('멀리 떨어진 좌표는 동네명 없이 좌표만 남긴다', () => {
    const text = approximateAddress(35.1796, 129.0756); // 부산
    expect(text).toBe('좌표 35.17960, 129.07560');
  });
});

describe('요청 URL', () => {
  it('역지오코딩은 한국어·상세주소 파라미터를 붙인다', () => {
    const url = reverseUrl(37.4738, 127.1551);
    expect(url).toContain('/reverse?format=jsonv2');
    expect(url).toContain('lat=37.4738');
    expect(url).toContain('lon=127.1551');
    expect(url).toContain('accept-language=ko');
    expect(url).toContain('addressdetails=1');
  });

  it('장소 검색은 countrycodes=kr 로 한국만 조회한다', () => {
    const url = searchUrl('코엑스');
    expect(url).toContain('/search?');
    expect(url).toContain('countrycodes=kr');
    expect(url).toContain('accept-language=ko');
    expect(url).toContain(encodeURIComponent('코엑스').replace(/%20/g, '+'));
  });
});

describe('응답 파싱', () => {
  it('역지오코딩 응답 → 주소·표시 이름', () => {
    const result = parseReverseResponse(
      {
        lat: '37.4742299',
        lon: '127.1549904',
        display_name: '위례순환로, 학암동, 위례동, 하남시, 경기도, 13013, 대한민국',
        address: WIRYE_ADDRESS,
      },
      { lat: 37.4738, lng: 127.1551 },
    );
    expect(result.address.full).toBe('경기도 하남시 위례동 위례순환로');
    expect(result.displayName).toContain('위례순환로');
    expect(result.lat).toBeCloseTo(37.4742, 3);
  });

  it('응답에 좌표가 없으면 요청 좌표를 그대로 쓴다', () => {
    const result = parseReverseResponse({ address: WIRYE_ADDRESS }, { lat: 37.4738, lng: 127.1551 });
    expect(result.lat).toBe(37.4738);
    expect(result.lng).toBe(127.1551);
  });

  it('검색 결과 → Place (장소명 우선, 한국식 주소 부착)', () => {
    const item: NominatimSearchItem = {
      place_id: 219908327,
      lat: '37.5118733',
      lon: '127.0591105',
      name: '코엑스',
      display_name: '코엑스, 삼성로100길, 삼성동, 삼성1동, 강남구, 서울특별시, 06167, 대한민국',
      address: COEX_ADDRESS,
    };
    const place = parseSearchItem(item);
    expect(place).not.toBeNull();
    expect(place?.id).toBe('osm-219908327');
    expect(place?.name).toBe('코엑스');
    expect(place?.address).toBe('서울특별시 강남구 삼성동 삼성로100길');
    expect(place?.source).toBe('osm');
  });

  it('좌표가 없는 검색 결과는 버린다', () => {
    expect(parseSearchItem({ place_id: 1, display_name: '어딘가' })).toBeNull();
    expect(parseSearchItem({ place_id: 2, lat: '999', lon: '127', display_name: '이상한 좌표' })).toBeNull();
  });
});

/** 테스트용 fetch: 호출 URL 을 기록하고 응답을 돌려줍니다. */
function fakeFetch(handler: (url: string) => unknown) {
  const calls: string[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const body = handler(url);
    return {
      ok: true,
      status: 200,
      json: async () => body,
    } as unknown as Response;
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const reverseBody = {
  lat: '37.4742299',
  lon: '127.1549904',
  display_name: '위례순환로, 학암동, 위례동, 하남시, 경기도',
  address: WIRYE_ADDRESS,
};

describe('GeocodeClient — 캐시 · 스로틀 · 폴백', () => {
  it('같은 좌표를 다시 조회하면 캐시를 쓰고 요청하지 않는다', async () => {
    const { impl, calls } = fakeFetch(() => reverseBody);
    const client = createGeocodeClient({ fetchImpl: impl, now: () => 1_000 });

    const first = await client.reverse(37.4738, 127.1551);
    const second = await client.reverse(37.47381, 127.15512); // 4자리 반올림 시 같은 키
    expect(calls).toHaveLength(1);
    expect(second.address.full).toBe(first.address.full);
    expect(client.stats.cacheHits).toBe(1);
  });

  it('동시에 같은 좌표를 요청해도 fetch 는 한 번만 나간다', async () => {
    const { impl, calls } = fakeFetch(() => reverseBody);
    const client = createGeocodeClient({ fetchImpl: impl, now: () => 0 });

    const [a, b] = await Promise.all([client.reverse(37.4738, 127.1551), client.reverse(37.4738, 127.1551)]);
    expect(calls).toHaveLength(1);
    expect(a.address.full).toBe(b.address.full);
  });

  it('다른 좌표는 최소 간격(1.1초)만큼 기다린 뒤 요청한다', async () => {
    const { impl } = fakeFetch(() => reverseBody);
    const waits: number[] = [];
    let clock = 0;
    const now = () => clock;
    const client = createGeocodeClient({
      fetchImpl: impl,
      now,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    });

    await client.reverse(37.4738, 127.1551);
    await client.reverse(37.5, 127.1);
    expect(waits).toEqual([1_100]);
    expect(client.stats.requests).toBe(2);
  });

  it('2글자 미만 검색어는 요청하지 않는다', async () => {
    const { impl, calls } = fakeFetch(() => []);
    const client = createGeocodeClient({ fetchImpl: impl, now: () => 0 });
    expect(await client.search('')).toEqual([]);
    expect(await client.search(' 강 ')).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('검색 결과는 Place 배열로 변환하고 중복을 제거한다', async () => {
    const item = {
      place_id: 219908327,
      lat: '37.5118733',
      lon: '127.0591105',
      name: '코엑스',
      display_name: '코엑스, 삼성로100길, 삼성동, 강남구, 서울특별시',
      address: COEX_ADDRESS,
    };
    const { impl } = fakeFetch(() => [item, item]);
    const client = createGeocodeClient({ fetchImpl: impl, now: () => 0 });
    const places = await client.search('코엑스');
    expect(places).toHaveLength(1);
    expect(places[0].name).toBe('코엑스');
  });

  it('네트워크 실패는 GeocodeError(network) 로 알리고 캐시를 오염시키지 않는다', async () => {
    let first = true;
    const failingFetch = vi.fn(async () => {
      if (first) {
        first = false;
        throw new TypeError('Failed to fetch');
      }
      return { ok: true, status: 200, json: async () => reverseBody } as unknown as Response;
    }) as unknown as typeof fetch;

    const client = createGeocodeClient({ fetchImpl: failingFetch, now: () => 0, sleep: async () => {} });
    await expect(client.reverse(37.4738, 127.1551)).rejects.toBeInstanceOf(GeocodeError);
    const retry = await client.reverse(37.4738, 127.1551);
    expect(retry.address.full).toBe('경기도 하남시 위례동 위례순환로');
  });

  it('429 응답은 rate-limit 오류로 구분한다', async () => {
    const limited = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) })) as unknown as typeof fetch;
    const client = createGeocodeClient({ fetchImpl: limited, now: () => 0 });
    await expect(client.reverse(37.4738, 127.1551)).rejects.toMatchObject({ kind: 'rate-limit' });
  });

  it('주소를 못 찾은 응답은 invalid 오류', async () => {
    const { impl } = fakeFetch(() => ({ error: 'Unable to geocode' }));
    const client = createGeocodeClient({ fetchImpl: impl, now: () => 0 });
    await expect(client.reverse(37.4738, 127.1551)).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('잘못된 좌표는 요청 없이 거절한다', async () => {
    const { impl, calls } = fakeFetch(() => reverseBody);
    const client = createGeocodeClient({ fetchImpl: impl, now: () => 0 });
    await expect(client.reverse(120, 300)).rejects.toMatchObject({ kind: 'invalid' });
    expect(calls).toHaveLength(0);
  });
});
