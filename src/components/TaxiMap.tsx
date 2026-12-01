import { useEffect, useRef } from 'react';
import * as L from 'leaflet';
import type { LatLng, Place } from '../types/taxi';
import { MATCH_RADIUS_KM } from '../types/taxi';

/**
 * Leaflet 기반 실시간 지도 — 승객 출발지 / 도착지 / 내 단골 기사 마커와 5km 반경.
 *
 *  - 지도 인스턴스는 한 번만 만들고, 위치가 바뀌면 마커만 옮깁니다(데모 슬라이더를 움직여도 부드럽게).
 *  - 승객 화면에서는 지도를 탭해 출발지를 바꿀 수 있습니다(onPickOrigin).
 *  - 마커 아이콘은 divIcon(HTML/CSS)이라 이미지 경로 문제 없이 단일 HTML 빌드에서도 동작합니다.
 */

export type TaxiMapVariant = 'passenger' | 'driver';

export interface TaxiMapProps {
  origin: Place;
  destination?: Place | null;
  driver?: Place | null;
  /** passenger: 크게, 지도 탭 가능 · driver: 미니 지도 */
  variant?: TaxiMapVariant;
  height?: number;
  /** 매칭 반경 (기본 5km) */
  radiusKm?: number;
  showOriginRadius?: boolean;
  showDriverRadius?: boolean;
  onPickOrigin?: (coords: LatLng) => void;
  /** 기사 미니 지도에서 내 차량 위치를 직접 지정할 때 */
  onPickDriver?: (coords: LatLng) => void;
  /** 지도 아래 안내 문구 (기본: 출발지/기사 위치) */
  pickHint?: string;
  className?: string;
}

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자';

const PIN_LABEL: Record<'origin' | 'destination' | 'driver', string> = {
  origin: '출',
  destination: '도',
  driver: '🚖',
};

function pinIcon(kind: 'origin' | 'destination' | 'driver') {
  return L.divIcon({
    className: 'taxi-map-icon',
    html: `<span class="taxi-pin taxi-pin--${kind}">${PIN_LABEL[kind]}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function tooltipText(place: Place): string {
  const address = place.address ? `<span class="taxi-tip-sub">${escapeHtml(place.address)}</span>` : '';
  return `<span class="taxi-tip-title">${escapeHtml(place.name)}</span>${address}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const toLatLng = (place: Place): L.LatLngExpression => [place.location.lat, place.location.lng];

export function TaxiMap({
  origin,
  destination = null,
  driver = null,
  variant = 'passenger',
  height = 280,
  radiusKm = MATCH_RADIUS_KM,
  showOriginRadius = true,
  showDriverRadius = true,
  onPickOrigin,
  onPickDriver,
  pickHint,
  className = '',
}: TaxiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markers = useRef<{
    origin: L.Marker | null;
    destination: L.Marker | null;
    driver: L.Marker | null;
  }>({ origin: null, destination: null, driver: null });
  const circles = useRef<{ origin: L.Circle | null; driver: L.Circle | null }>({
    origin: null,
    driver: null,
  });
  const routeLine = useRef<L.Polyline | null>(null);
  const fitKey = useRef('');
  const onPickRef = useRef(onPickOrigin);
  onPickRef.current = onPickOrigin;
  const onPickDriverRef = useRef(onPickDriver);
  onPickDriverRef.current = onPickDriver;

  // 1) 지도 초기화 (한 번)
  useEffect(() => {
    const element = containerRef.current;
    if (!element || mapRef.current) return;

    const map = L.map(element, {
      center: [origin.location.lat, origin.location.lng],
      zoom: 14,
      // 범례(좌상단)와 겹치지 않도록 확대/축소는 우상단에 둕니다.
      zoomControl: false,
      scrollWheelZoom: variant === 'passenger',
      dragging: true,
      attributionControl: true,
    });

    if (variant === 'passenger') {
      L.control.zoom({ position: 'topright' }).addTo(map);
    }

    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      minZoom: 6,
      attribution: TILE_ATTRIBUTION,
      crossOrigin: true,
    }).addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      const pick = onPickRef.current ?? onPickDriverRef.current;
      if (!pick) return;
      pick({ lat: event.latlng.lat, lng: event.latlng.lng });
    });

    mapRef.current = map;
    // 카드 안에서 크기가 정해진 뒤 한 번 더 계산 (0 높이로 그려지는 것 방지)
    const raf = requestAnimationFrame(() => map.invalidateSize());

    return () => {
      cancelAnimationFrame(raf);
      map.remove();
      mapRef.current = null;
      markers.current = { origin: null, destination: null, driver: null };
      circles.current = { origin: null, driver: null };
      routeLine.current = null;
      fitKey.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  // 2) 마커 · 반경 · 경로선 갱신
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const upsert = (
      slot: 'origin' | 'destination' | 'driver',
      place: Place | null,
      kind: 'origin' | 'destination' | 'driver',
    ) => {
      const current = markers.current[slot];
      if (!place) {
        if (current) {
          current.remove();
          markers.current[slot] = null;
        }
        return;
      }
      if (current) {
        current.setLatLng(toLatLng(place));
        current.setIcon(pinIcon(kind));
        current.setTooltipContent(tooltipText(place));
        return;
      }
      const marker = L.marker(toLatLng(place), {
        icon: pinIcon(kind),
        keyboard: false,
        zIndexOffset: kind === 'origin' ? 300 : kind === 'destination' ? 200 : 100,
      })
        .addTo(map)
        .bindTooltip(tooltipText(place), {
          direction: 'top',
          offset: [0, -16],
          className: 'taxi-tip',
          opacity: 1,
        });
      markers.current[slot] = marker;
    };

    upsert('origin', origin, 'origin');
    upsert('destination', destination, 'destination');
    upsert('driver', driver, 'driver');

    // 5km 반경 원 (승객 기준 · 기사 기준)
    const upsertCircle = (slot: 'origin' | 'driver', center: Place | null, show: boolean, tone: 'amber' | 'sky') => {
      const current = circles.current[slot];
      if (!center || !show) {
        if (current) {
          current.remove();
          circles.current[slot] = null;
        }
        return;
      }
      if (current) {
        current.setLatLng(toLatLng(center));
        current.setRadius(radiusKm * 1000);
        return;
      }
      circles.current[slot] = L.circle(toLatLng(center), {
        radius: radiusKm * 1000,
        color: tone === 'amber' ? '#f59e0b' : '#0ea5e9',
        weight: 1.5,
        opacity: 0.7,
        dashArray: tone === 'amber' ? '6 6' : '3 6',
        fillColor: tone === 'amber' ? '#fbbf24' : '#38bdf8',
        fillOpacity: 0.05,
        interactive: false,
      }).addTo(map);
    };

    upsertCircle('origin', origin, showOriginRadius, 'amber');
    upsertCircle('driver', driver, showDriverRadius && Boolean(driver) && variant === 'passenger', 'sky');

    // 출발 ↔ 도착 안내선
    if (destination) {
      const points: L.LatLngExpression[] = [toLatLng(origin), toLatLng(destination)];
      if (routeLine.current) {
        routeLine.current.setLatLngs(points);
      } else {
        routeLine.current = L.polyline(points, {
          color: '#334155',
          weight: 3,
          opacity: 0.75,
          dashArray: '9 7',
          interactive: false,
        }).addTo(map);
      }
    } else if (routeLine.current) {
      routeLine.current.remove();
      routeLine.current = null;
    }

    // 화면 맞춤: 출발지/도착지가 바뀔 때만 (기사 거리 슬라이더 이동 시에는 고정)
    const key = `${variant}|${origin.id}|${destination?.id ?? ''}`;
    if (fitKey.current !== key) {
      fitKey.current = key;
      const points: L.LatLngExpression[] = [toLatLng(origin)];
      if (destination) points.push(toLatLng(destination));
      if (driver) points.push(toLatLng(driver));
      if (points.length === 1) {
        map.setView(toLatLng(origin), variant === 'driver' ? 13 : 14, { animate: false });
      } else {
        const bounds = L.latLngBounds(points).pad(0.18);
        map.fitBounds(bounds, { maxZoom: destination ? 15 : 14, animate: false });
      }
    }

    // 기사 마커는 배차 후 화면 중앙에서 볼 수 있게 유지
    map.invalidateSize();
  }, [origin, destination, driver, radiusKm, showOriginRadius, showDriverRadius, variant]);

  return (
    <div className={`taxi-map relative isolate z-0 overflow-hidden rounded-xl border border-slate-200 ${className}`}>
      <div
        ref={containerRef}
        role="application"
        aria-label={
          variant === 'passenger'
            ? '출발지·도착지·내 단골 기사 위치 지도 (지도를 누르면 출발지가 바뀝니다)'
            : '승객 출발지·도착지·내 차량 위치 미니 지도'
        }
        style={{ height }}
        className="w-full bg-slate-200"
      />

      <div className="pointer-events-none absolute left-2 top-2 z-[500] flex flex-col gap-1 rounded-lg bg-white/90 px-2 py-1.5 text-[10px] font-semibold text-slate-600 shadow-sm backdrop-blur">
        <span className="flex items-center gap-1">
          <i className="h-2.5 w-2.5 rounded-full bg-amber-400 ring-1 ring-amber-500" /> 출발지
        </span>
        {destination && (
          <span className="flex items-center gap-1">
            <i className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-1 ring-emerald-600" /> 도착지
          </span>
        )}
        {driver && (
          <span className="flex items-center gap-1">
            <i className="h-2.5 w-2.5 rounded-full bg-slate-900 ring-1 ring-slate-700" /> 내 단골 기사
          </span>
        )}
        <span className="flex items-center gap-1 text-slate-500">
          <i className="h-2.5 w-2.5 rounded-full border border-dashed border-amber-500" /> {radiusKm}km 반경
        </span>
      </div>

      {(onPickOrigin || onPickDriver) && (
        <p className="pointer-events-none absolute bottom-1.5 right-2 z-[500] rounded-md bg-slate-900/80 px-2 py-1 text-[10px] font-semibold text-white">
          {pickHint ??
            (onPickOrigin
              ? '지도를 누르면 출발지가 그 지점으로 바뀝니다'
              : '지도를 누르면 내 차량 위치가 그 지점으로 바뀝니다')}
        </p>
      )}
    </div>
  );
}
