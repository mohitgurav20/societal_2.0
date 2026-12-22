import L from 'leaflet';
import { useEffect, useMemo, useRef } from 'react';
import type { CallResult, Coordinates, RankedOption } from '../types';

interface RouteMapProps {
  origin?: Coordinates;
  locationLabel?: string;
  calls: CallResult[];
  rankedOptions: RankedOption[];
  selectedFacilityId?: string;
  onSelectFacility?: (facilityId: string) => void;
}

const DEFAULT_CENTER: [number, number] = [13.065, 77.595];

/**
 * Real interactive OpenStreetMap view powered by Leaflet.
 * Plots actual Bengaluru roads/landmarks, the patient's live GPS or locality
 * pin, ranked confirmed facilities, and the A* shortest-time route polyline.
 */
export function RouteMap({
  origin,
  locationLabel,
  rankedOptions,
  selectedFacilityId,
  onSelectFacility,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const activeOption = useMemo(() => {
    if (selectedFacilityId) {
      return rankedOptions.find((o) => o.facilityId === selectedFacilityId) ?? rankedOptions[0];
    }
    return rankedOptions[0];
  }, [rankedOptions, selectedFacilityId]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    // Patient origin marker
    if (origin) {
      const originPos: [number, number] = [origin.lat, origin.lng];
      boundsPoints.push(originPos);

      const originIcon = L.divIcon({
        className: '',
        html: `<div style="position:relative;width:18px;height:18px;">
          <span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(225,29,72,0.25);"></span>
          <span style="position:absolute;inset:0;border-radius:9999px;background:#e11d48;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.28);"></span>
        </div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });

      L.marker(originPos, { icon: originIcon })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Patient Origin</strong><br/>${
            locationLabel ?? 'Origin'
          }<br/><span style="color:#64748b;">${origin.lat.toFixed(4)}, ${origin.lng.toFixed(
            4,
          )}</span></div>`,
        )
        .addTo(group);
    }

    // Active A* route polyline
    if (activeOption && activeOption.routePath.length >= 2) {
      const latLngs: [number, number][] = activeOption.routePath.map((wp) => [wp.lat, wp.lng]);
      L.polyline(latLngs, {
        color: '#064e3b',
        weight: 8,
        opacity: 0.22,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      L.polyline(latLngs, {
        color: '#059669',
        weight: 4.5,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      boundsPoints.push(...latLngs);
    }

    // Ranked facility markers
    for (const opt of rankedOptions) {
      const pos: [number, number] = [opt.coordinates.lat, opt.coordinates.lng];
      const isSelected = activeOption?.facilityId === opt.facilityId;
      boundsPoints.push(pos);

      const badgeColor = isSelected ? '#064e3b' : '#059669';
      const size = isSelected ? 28 : 22;
      const facilityIcon = L.divIcon({
        className: '',
        html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${badgeColor};color:#fff;font-weight:700;font-size:${
          isSelected ? 12 : 10
        }px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(6,78,59,0.38);">${
          opt.rank
        }</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker(pos, { icon: facilityIcon, zIndexOffset: isSelected ? 500 : 100 });
      marker.bindPopup(
        `<div style="font-size:12px;min-width:170px;">
          <strong style="color:#064e3b;">#${opt.rank} ${opt.facilityName}</strong><br/>
          <span style="color:#475569;">${opt.area}</span><br/>
          <span style="color:#059669;font-weight:600;">${opt.distanceKm} km · ${opt.etaMinutes} min ETA</span><br/>
          <span>${opt.summary}</span><br/>
          <span style="color:#64748b;">${opt.phone}</span>
        </div>`,
      );
      marker.on('click', () => onSelectFacility?.(opt.facilityId));
      marker.addTo(group);
    }

    if (boundsPoints.length >= 2) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    }
  }, [origin, locationLabel, rankedOptions, activeOption, onSelectFacility]);

  return (
    <div className="card-elevated relative overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-950/8 bg-white px-5 py-3 text-xs">
        <div className="flex items-center gap-2 font-semibold uppercase tracking-[0.06em] text-slate-700">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20" />
          Live Map &amp; A* Route — OpenStreetMap
        </div>
        {activeOption && (
          <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200">
            #{activeOption.rank} {activeOption.facilityName} · {activeOption.distanceKm} km ·{' '}
            {activeOption.etaMinutes} min
          </span>
        )}
      </div>

      <div ref={containerRef} className="h-[340px] w-full bg-slate-100" />
    </div>
  );
}
