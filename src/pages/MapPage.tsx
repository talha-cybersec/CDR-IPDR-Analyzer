import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  Search,
  RotateCcw,
  Loader2,
  Layers,
  Crosshair,
  Square,
  Route,
  Play,
  Pause,
  Users,
  Home,
  Radar,
  AlertTriangle,
  Download,
} from 'lucide-react';
import { exportMapToGeoJson, exportMapToKml } from '@/lib/dfirInteroperability';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  computeEntityStats,
  formatDuration,
  haversineDistanceKm,
  isValidCoordinate,
} from '@/lib/cdrAnalytics';
import {
  analyzeCrimeSceneWindow,
  computeRouteSteps,
  detectCoLocations,
  inferHomeWorkProfiles,
} from '@/lib/geoForensics';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';
import type { CDRRecord } from '@/types/records';

type MapMode = 'clustered' | 'markers' | 'heatmap' | 'route';
type GeoTab = 'colocation' | 'homework' | 'crimescene';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPopupHtml(r: CDRRecord): string {
  return `
    <div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.45;min-width:190px">
      <div style="font-weight:700;margin-bottom:4px">${escapeHtml(r.location || 'Cell Site')}</div>
      <div><b>Caller:</b> ${escapeHtml(r.caller)}</div>
      <div><b>Callee:</b> ${escapeHtml(r.callee)}</div>
      <div><b>Time:</b> ${escapeHtml(r.timestampIso)}</div>
      <div><b>Type:</b> ${escapeHtml(r.type)} (${escapeHtml(r.direction)}) · ${formatDuration(r.duration)}</div>
      ${r.cellId ? `<div><b>Cell ID:</b> ${escapeHtml(r.cellId)}${r.cellSector ? ` / ${escapeHtml(r.cellSector)}` : ''}</div>` : ''}
      ${r.imei ? `<div><b>IMEI:</b> ${escapeHtml(r.imei)}</div>` : ''}
      <div style="color:#64748b;margin-top:3px">${r.latitude?.toFixed(5)}, ${r.longitude?.toFixed(5)}</div>
    </div>
  `;
}

export function MapPage() {
  const { records, loading, activeCase } = useCaseCdrData();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [mode, setMode] = useState<MapMode>('clustered');
  const [selectedNumber, setSelectedNumber] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'all' | 'voice' | 'sms'>('all');
  const [locationQuery, setLocationQuery] = useState('');

  // Coordinate + Radius search
  const [radiusLat, setRadiusLat] = useState('');
  const [radiusLng, setRadiusLng] = useState('');
  const [radiusKm, setRadiusKm] = useState('5');

  // Bounding Box search
  const [minLat, setMinLat] = useState('');
  const [maxLat, setMaxLat] = useState('');
  const [minLng, setMinLng] = useState('');
  const [maxLng, setMaxLng] = useState('');

  const [zoomLevel, setZoomLevel] = useState(12);

  // Route playback state
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeedMs, setPlaybackSpeedMs] = useState(1000);

  // Focus highlight point from Spatio-Temporal forensics panel
  const [highlightedPoint, setHighlightedPoint] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);

  // Spatio-Temporal Forensics Panel state
  const [geoTab, setGeoTab] = useState<GeoTab>('colocation');
  const [coLocDistM, setCoLocDistM] = useState(500);
  const [coLocTimeMin, setCoLocTimeMin] = useState(15);

  // Crime-scene tower dump state
  const [sceneLat, setSceneLat] = useState('');
  const [sceneLng, setSceneLng] = useState('');
  const [sceneRadiusKm, setSceneRadiusKm] = useState('1.5');
  const [sceneStart, setSceneStart] = useState('');
  const [sceneEnd, setSceneEnd] = useState('');

  const geoRecords = useMemo(
    () => records.filter((r) => isValidCoordinate(r.latitude, r.longitude)),
    [records]
  );

  const entities = useMemo(() => computeEntityStats(records), [records]);

  const parsedRadius = useMemo(() => {
    const lat = Number(radiusLat);
    const lng = Number(radiusLng);
    const km = Number(radiusKm);
    if (
      radiusLat.trim() !== '' &&
      radiusLng.trim() !== '' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Number.isFinite(km) &&
      km > 0
    ) {
      return { lat, lng, km };
    }
    return null;
  }, [radiusLat, radiusLng, radiusKm]);

  const parsedBbox = useMemo(() => {
    const la1 = Number(minLat);
    const la2 = Number(maxLat);
    const ln1 = Number(minLng);
    const ln2 = Number(maxLng);
    if (
      minLat.trim() !== '' &&
      maxLat.trim() !== '' &&
      minLng.trim() !== '' &&
      maxLng.trim() !== '' &&
      [la1, la2, ln1, ln2].every(Number.isFinite)
    ) {
      return {
        minLat: Math.min(la1, la2),
        maxLat: Math.max(la1, la2),
        minLng: Math.min(ln1, ln2),
        maxLng: Math.max(ln1, ln2),
      };
    }
    return null;
  }, [minLat, maxLat, minLng, maxLng]);

  const parsedScene = useMemo(() => {
    const lat = Number(sceneLat);
    const lng = Number(sceneLng);
    const km = Number(sceneRadiusKm);
    if (
      sceneLat.trim() !== '' &&
      sceneLng.trim() !== '' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Number.isFinite(km) &&
      km > 0
    ) {
      const startMs = sceneStart ? Date.parse(sceneStart) : undefined;
      const endMs = sceneEnd ? Date.parse(sceneEnd) : undefined;
      return {
        lat,
        lng,
        km,
        startMs: Number.isFinite(startMs) ? startMs : undefined,
        endMs: Number.isFinite(endMs) ? endMs : undefined,
      };
    }
    return null;
  }, [sceneLat, sceneLng, sceneRadiusKm, sceneStart, sceneEnd]);

  const filteredGeoRecords = useMemo(() => {
    const q = locationQuery.trim().toLowerCase();
    return geoRecords.filter((r) => {
      if (selectedNumber !== 'ALL' && r.caller !== selectedNumber && r.callee !== selectedNumber) {
        return false;
      }
      if (typeFilter !== 'all' && r.type !== typeFilter) return false;
      if (q) {
        const hay = `${r.location ?? ''} ${r.cellId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (parsedRadius) {
        const dist = haversineDistanceKm(
          parsedRadius.lat,
          parsedRadius.lng,
          r.latitude!,
          r.longitude!
        );
        if (dist > parsedRadius.km) return false;
      }
      if (parsedBbox) {
        if (
          r.latitude! < parsedBbox.minLat ||
          r.latitude! > parsedBbox.maxLat ||
          r.longitude! < parsedBbox.minLng ||
          r.longitude! > parsedBbox.maxLng
        ) {
          return false;
        }
      }
      return true;
    });
  }, [geoRecords, selectedNumber, typeFilter, locationQuery, parsedRadius, parsedBbox]);

  // Spatio-temporal analytical results
  const routeSteps = useMemo(() => computeRouteSteps(filteredGeoRecords), [filteredGeoRecords]);
  const coLocations = useMemo(
    () => detectCoLocations(records, coLocDistM, coLocTimeMin),
    [records, coLocDistM, coLocTimeMin]
  );
  const homeWorkProfiles = useMemo(() => inferHomeWorkProfiles(records), [records]);
  const sceneSuspects = useMemo(() => {
    if (!parsedScene) return [];
    return analyzeCrimeSceneWindow(
      records,
      parsedScene.lat,
      parsedScene.lng,
      parsedScene.km,
      parsedScene.startMs,
      parsedScene.endMs
    );
  }, [records, parsedScene]);

  // Reset playback index if route shrinks
  useEffect(() => {
    setPlaybackIndex(0);
    setIsPlaying(false);
  }, [routeSteps.length, mode]);

  // Route animation timer
  useEffect(() => {
    if (!isPlaying || mode !== 'route' || routeSteps.length <= 1) return;
    const timer = window.setInterval(() => {
      setPlaybackIndex((prev) => {
        if (prev >= routeSteps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, playbackSpeedMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, mode, routeSteps.length, playbackSpeedMs]);

  // Initialize Leaflet map once container is mounted
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [30.3753, 69.3451],
      zoom: 5,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);

    map.on('zoomend', () => {
      setZoomLevel(map.getZoom());
    });

    mapInstanceRef.current = map;
    layerGroupRef.current = layerGroup;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, [loading, records.length]);

  // Fit bounds when filtered records change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || filteredGeoRecords.length === 0) return;
    const bounds = L.latLngBounds(
      filteredGeoRecords.map((r) => [r.latitude!, r.longitude!] as [number, number])
    );
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
  }, [filteredGeoRecords]);

  // Pan map when user clicks "Show on Map" in forensics panel
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !highlightedPoint) return;
    map.setView([highlightedPoint.lat, highlightedPoint.lng], 15, { animate: true });
  }, [highlightedPoint]);

  // Render markers/clusters/heatmap/route + search & forensics overlays
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = layerGroupRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    if (parsedRadius) {
      L.circle([parsedRadius.lat, parsedRadius.lng], {
        radius: parsedRadius.km * 1000,
        color: '#0ea5e9',
        fillColor: '#0ea5e9',
        fillOpacity: 0.1,
        weight: 2,
        dashArray: '6 4',
      }).addTo(layer);
    }

    if (parsedBbox) {
      L.rectangle(
        [
          [parsedBbox.minLat, parsedBbox.minLng],
          [parsedBbox.maxLat, parsedBbox.maxLng],
        ],
        {
          color: '#f59e0b',
          fillColor: '#f59e0b',
          fillOpacity: 0.08,
          weight: 2,
          dashArray: '6 4',
        }
      ).addTo(layer);
    }

    if (parsedScene) {
      L.circle([parsedScene.lat, parsedScene.lng], {
        radius: parsedScene.km * 1000,
        color: '#f43f5e',
        fillColor: '#f43f5e',
        fillOpacity: 0.14,
        weight: 2,
      })
        .bindTooltip(`Crime-Scene Geofence (${parsedScene.km} km)`)
        .addTo(layer);
    }

    if (highlightedPoint) {
      L.circleMarker([highlightedPoint.lat, highlightedPoint.lng], {
        radius: 16,
        color: '#facc15',
        weight: 3,
        fillColor: '#facc15',
        fillOpacity: 0.25,
      })
        .bindPopup(`<b>${escapeHtml(highlightedPoint.label)}</b>`)
        .addTo(layer)
        .openPopup();
    }

    if (filteredGeoRecords.length === 0) return;

    if (mode === 'heatmap') {
      const coordDensity = new Map<string, number>();
      for (const r of filteredGeoRecords) {
        const key = `${r.latitude!.toFixed(3)},${r.longitude!.toFixed(3)}`;
        coordDensity.set(key, (coordDensity.get(key) ?? 0) + 1);
      }
      const maxDensity = Math.max(1, ...coordDensity.values());

      for (const r of filteredGeoRecords) {
        const key = `${r.latitude!.toFixed(3)},${r.longitude!.toFixed(3)}`;
        const count = coordDensity.get(key) ?? 1;
        const ratio = count / maxDensity;
        L.circleMarker([r.latitude!, r.longitude!], {
          radius: 14 + ratio * 22,
          stroke: false,
          fillColor: ratio > 0.6 ? '#ef4444' : ratio > 0.3 ? '#f59e0b' : '#0ea5e9',
          fillOpacity: 0.25,
        })
          .bindPopup(buildPopupHtml(r))
          .addTo(layer);
      }
      return;
    }

    if (mode === 'clustered') {
      const cellDeg = Math.max(0.002, 12 / Math.pow(2, zoomLevel));
      const clusters = new Map<string, CDRRecord[]>();

      for (const r of filteredGeoRecords) {
        const gx = Math.floor(r.latitude! / cellDeg);
        const gy = Math.floor(r.longitude! / cellDeg);
        const key = `${gx}:${gy}`;
        const arr = clusters.get(key) ?? [];
        arr.push(r);
        clusters.set(key, arr);
      }

      for (const group of clusters.values()) {
        if (group.length === 1 || zoomLevel >= 16) {
          for (const r of group) {
            const color =
              r.direction === 'missed' ? '#f43f5e' : r.type === 'sms' ? '#10b981' : '#0ea5e9';
            L.circleMarker([r.latitude!, r.longitude!], {
              radius: 7,
              color: '#ffffff',
              weight: 2,
              fillColor: color,
              fillOpacity: 0.9,
            })
              .bindPopup(buildPopupHtml(r))
              .addTo(layer);
          }
        } else {
          const avgLat = group.reduce((s, r) => s + r.latitude!, 0) / group.length;
          const avgLng = group.reduce((s, r) => s + r.longitude!, 0) / group.length;
          const size = group.length > 50 ? 40 : group.length > 10 ? 34 : 28;
          const icon = L.divIcon({
            className: 'custom-cluster-marker',
            html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:#0284c7;color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,0.35)">${group.length}</div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
          });
          const marker = L.marker([avgLat, avgLng], { icon });
          marker.on('click', () => {
            map.setView([avgLat, avgLng], Math.min(17, zoomLevel + 2));
          });
          marker.bindTooltip(`${group.length} records in this area — click to zoom`);
          marker.addTo(layer);
        }
      }
      return;
    }

    if (mode === 'route') {
      const visibleSteps = routeSteps.slice(0, playbackIndex + 1);
      const latlngs = visibleSteps.map(
        (s) => [s.record.latitude!, s.record.longitude!] as [number, number]
      );
      if (latlngs.length > 1) {
        L.polyline(latlngs, {
          color: '#0ea5e9',
          weight: 3,
          opacity: 0.9,
          dashArray: '8 6',
        }).addTo(layer);
      }

      visibleSteps.forEach((step, idx) => {
        const r = step.record;
        const isCurrent = idx === visibleSteps.length - 1;
        const bg = isCurrent
          ? '#f59e0b'
          : idx === 0
            ? '#10b981'
            : step.isImpossibleJump
              ? '#f43f5e'
              : '#0284c7';
        const size = isCurrent ? 28 : 22;
        const icon = L.divIcon({
          className: 'route-seq-marker',
          html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${
            isCurrent ? 12 : 10
          }px;box-shadow:0 2px 8px rgba(0,0,0,0.45)">${idx + 1}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
        L.marker([r.latitude!, r.longitude!], { icon })
          .bindPopup(buildPopupHtml(r))
          .addTo(layer);
      });
      return;
    }

    // Default 'markers' mode
    for (const r of filteredGeoRecords) {
      const color =
        r.direction === 'missed' ? '#f43f5e' : r.type === 'sms' ? '#10b981' : '#0ea5e9';
      L.circleMarker([r.latitude!, r.longitude!], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.9,
      })
        .bindPopup(buildPopupHtml(r))
        .addTo(layer);
    }
  }, [
    filteredGeoRecords,
    mode,
    zoomLevel,
    parsedRadius,
    parsedBbox,
    parsedScene,
    highlightedPoint,
    routeSteps,
    playbackIndex,
  ]);

  const handleUseCurrentBounds = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const b = map.getBounds();
    setMinLat(b.getSouth().toFixed(5));
    setMaxLat(b.getNorth().toFixed(5));
    setMinLng(b.getWest().toFixed(5));
    setMaxLng(b.getEast().toFixed(5));
  };

  const handleUseMapCenterForScene = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const c = map.getCenter();
    setSceneLat(c.lat.toFixed(5));
    setSceneLng(c.lng.toFixed(5));
  };

  const handleClearFilters = () => {
    setSelectedNumber('ALL');
    setTypeFilter('all');
    setLocationQuery('');
    setRadiusLat('');
    setRadiusLng('');
    setRadiusKm('5');
    setMinLat('');
    setMaxLat('');
    setMinLng('');
    setMaxLng('');
    setHighlightedPoint(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Loading location data...
      </div>
    );
  }

  if (records.length === 0) {
    return <EmptyCdrState title="No CDR Data for Location Map" />;
  }

  const activeRouteStep = routeSteps[playbackIndex] ?? null;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Geospatial Mobility & Spatio-Temporal Forensics
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Showing {filteredGeoRecords.length.toLocaleString()} of{' '}
            {geoRecords.length.toLocaleString()} geolocated CDR events
          </p>
        </div>

        {/* Mode Toggles & DFIR Geo Exports */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filteredGeoRecords.length === 0}
            onClick={() =>
              exportMapToKml(
                activeCase?.name ?? 'Case',
                filteredGeoRecords,
                coLocations,
                selectedNumber === 'ALL' ? 'All Numbers Trail' : `${selectedNumber} Trail`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            Export KML (Google Earth)
          </button>
          <button
            type="button"
            disabled={filteredGeoRecords.length === 0}
            onClick={() =>
              exportMapToGeoJson(activeCase?.name ?? 'Case', filteredGeoRecords, coLocations)
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-sky-500" />
            GeoJSON
          </button>

          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            {[
              { id: 'clustered', label: 'Clustered', icon: Layers },
              { id: 'markers', label: 'Markers', icon: MapPin },
              { id: 'heatmap', label: 'Heatmap', icon: Crosshair },
              { id: 'route', label: 'Route Playback', icon: Route },
            ].map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id as MapMode)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                    mode === m.id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {geoRecords.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          No valid latitude/longitude coordinates found in the active case CDR records.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Controls Sidebar */}
            <div className="lg:col-span-4 space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Search & Filter Controls
                </span>
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Clear All
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Filter by Phone Number
                  </label>
                  <select
                    value={selectedNumber}
                    onChange={(e) => setSelectedNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  >
                    <option value="ALL">All Numbers ({entities.length})</option>
                    {entities.map((e) => (
                      <option key={e.number} value={e.number}>
                        {e.number} ({e.totalInteractions})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Communication Type
                  </label>
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as 'all' | 'voice' | 'sms')}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  >
                    <option value="all">All Types</option>
                    <option value="voice">Voice Calls Only</option>
                    <option value="sms">SMS Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Location Name or Cell ID Search
                  </label>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={locationQuery}
                      onChange={(e) => setLocationQuery(e.target.value)}
                      placeholder="e.g., Times Square or 12345"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Coordinate + Radius Search */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Crosshair className="h-3.5 w-3.5 text-sky-500" />
                  Coordinate + Radius Search
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={radiusLat}
                    onChange={(e) => setRadiusLat(e.target.value)}
                    placeholder="Lat"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={radiusLng}
                    onChange={(e) => setRadiusLng(e.target.value)}
                    placeholder="Lng"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    value={radiusKm}
                    onChange={(e) => setRadiusKm(e.target.value)}
                    placeholder="km"
                    min={0.1}
                    step={0.5}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                </div>
              </div>

              {/* Bounding Box Search */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Square className="h-3.5 w-3.5 text-amber-500" />
                    Bounding Box Search
                  </span>
                  <button
                    type="button"
                    onClick={handleUseCurrentBounds}
                    className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Use Map View
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={minLat}
                    onChange={(e) => setMinLat(e.target.value)}
                    placeholder="Min Lat"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={maxLat}
                    onChange={(e) => setMaxLat(e.target.value)}
                    placeholder="Max Lat"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={minLng}
                    onChange={(e) => setMinLng(e.target.value)}
                    placeholder="Min Lng"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={maxLng}
                    onChange={(e) => setMaxLng(e.target.value)}
                    placeholder="Max Lng"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Voice
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> SMS
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Missed / Scene
                </span>
              </div>
            </div>

            {/* Map Canvas + Route Playback Controls */}
            <div className="lg:col-span-8 space-y-3">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-900 min-h-[520px] relative">
                <div ref={mapContainerRef} className="w-full h-[520px] z-10" />
              </div>

              {mode === 'route' && routeSteps.length > 0 && activeRouteStep && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (playbackIndex >= routeSteps.length - 1) setPlaybackIndex(0);
                          setIsPlaying((v) => !v);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
                      >
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        {isPlaying ? 'Pause' : 'Play Trail'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setPlaybackIndex(routeSteps.length - 1);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                      >
                        Show Full
                      </button>
                      <select
                        value={playbackSpeedMs}
                        onChange={(e) => setPlaybackSpeedMs(Number(e.target.value))}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs"
                      >
                        <option value={1200}>1x</option>
                        <option value={600}>2x</option>
                        <option value={300}>4x</option>
                      </select>
                    </div>

                    <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                      Step {playbackIndex + 1} / {routeSteps.length} · {activeRouteStep.record.timestampIso}
                    </div>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, routeSteps.length - 1)}
                    value={playbackIndex}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setPlaybackIndex(Number(e.target.value));
                    }}
                    className="w-full accent-sky-500"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>
                      <strong>{activeRouteStep.record.location || 'Cell Site'}</strong> ·{' '}
                      {activeRouteStep.record.caller} → {activeRouteStep.record.callee}
                    </span>
                    <span className="flex items-center gap-2 font-mono">
                      Leg: {activeRouteStep.legDistanceKm} km in {activeRouteStep.elapsedMin}m (
                      {activeRouteStep.impliedSpeedKmh} km/h)
                      {activeRouteStep.isImpossibleJump && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 font-sans font-bold text-[10px]">
                          <AlertTriangle className="h-3 w-3" />
                          Impossible Jump
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Spatio-Temporal Forensics 3-Tab Panel */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1">
                <button
                  type="button"
                  onClick={() => setGeoTab('colocation')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    geoTab === 'colocation'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  Possible Co-Location ({coLocations.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGeoTab('homework')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    geoTab === 'homework'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Home className="h-3.5 w-3.5" />
                  Home vs. Work Inference ({homeWorkProfiles.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGeoTab('crimescene')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    geoTab === 'crimescene'
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Radar className="h-3.5 w-3.5" />
                  Crime-Scene Tower Dump
                </button>
              </div>
            </div>

            {/* Tab 1: Co-Location */}
            {geoTab === 'colocation' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Max Distance:</span>
                    <select
                      value={coLocDistM}
                      onChange={(e) => setCoLocDistM(Number(e.target.value))}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1"
                    >
                      {[100, 500, 1000, 2000].map((m) => (
                        <option key={m} value={m}>
                          {m} m
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Max Time Gap:</span>
                    <select
                      value={coLocTimeMin}
                      onChange={(e) => setCoLocTimeMin(Number(e.target.value))}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1"
                    >
                      {[5, 15, 30, 60].map((m) => (
                        <option key={m} value={m}>
                          {m} min
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {coLocations.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    No co-location overlaps found within {coLocDistM}m and {coLocTimeMin} minutes.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Suspect A ↔ Suspect B</th>
                          <th className="px-3 py-2">Timestamp</th>
                          <th className="px-3 py-2">Coord Distance</th>
                          <th className="px-3 py-2">Match Basis</th>
                          <th className="px-3 py-2">Time Gap</th>
                          <th className="px-3 py-2">Location & Refs</th>
                          <th className="px-3 py-2">Link Status</th>
                          <th className="px-3 py-2">Map</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {coLocations.map((ev) => (
                          <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2 font-mono font-semibold">
                              {ev.numberA} ↔ {ev.numberB}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{ev.timestampIso}</td>
                            <td className="px-3 py-2">{ev.distanceMeters} m</td>
                            <td className="px-3 py-2">
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium">
                                {ev.matchType}
                              </span>
                            </td>
                            <td className="px-3 py-2">{ev.timeDeltaMin} min</td>
                            <td className="px-3 py-2">
                              <div>{ev.location}</div>
                              {ev.evidenceRefs.length > 0 && (
                                <div className="font-mono text-[10px] text-slate-400">
                                  {ev.evidenceRefs.join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {ev.hasDirectCallHistory ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-500/15 text-slate-500">
                                  Direct Call Exists
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                                  No Direct Call
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setHighlightedPoint({
                                    lat: ev.latitude,
                                    lng: ev.longitude,
                                    label: `Possible Co-Location (${ev.matchType}): ${ev.numberA} & ${ev.numberB} (${ev.location})`,
                                  })
                                }
                                className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                              >
                                Show on Map
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Home vs Work */}
            {geoTab === 'homework' && (
              <div className="overflow-x-auto max-h-80">
                {homeWorkProfiles.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    Not enough night (22:00–06:00) or daytime (09:00–17:00) geolocated records.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                      <tr>
                        <th className="px-3 py-2">Number</th>
                        <th className="px-3 py-2">Likely Home (22:00–06:00)</th>
                        <th className="px-3 py-2">Likely Work (09:00–17:00)</th>
                        <th className="px-3 py-2">Commute</th>
                        <th className="px-3 py-2">Confidence</th>
                        <th className="px-3 py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {homeWorkProfiles.map((p) => (
                        <tr key={p.number} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 font-mono font-semibold">{p.number}</td>
                          <td className="px-3 py-2">
                            {p.likelyHome ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setHighlightedPoint({
                                    lat: p.likelyHome!.lat,
                                    lng: p.likelyHome!.lng,
                                    label: `Home Anchor (${p.number}): ${p.likelyHome!.label}`,
                                  })
                                }
                                className="text-left hover:text-sky-500 cursor-pointer"
                              >
                                {p.likelyHome.label} ({p.likelyHome.count} hits)
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {p.likelyWork ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setHighlightedPoint({
                                    lat: p.likelyWork!.lat,
                                    lng: p.likelyWork!.lng,
                                    label: `Work Anchor (${p.number}): ${p.likelyWork!.label}`,
                                  })
                                }
                                className="text-left hover:text-sky-500 cursor-pointer"
                              >
                                {p.likelyWork.label} ({p.likelyWork.count} hits)
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {p.commuteKm !== undefined ? `${p.commuteKm} km` : '—'}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                p.confidence === 'High'
                                  ? 'bg-emerald-500/15 text-emerald-500'
                                  : p.confidence === 'Medium'
                                    ? 'bg-amber-500/15 text-amber-500'
                                    : 'bg-slate-500/15 text-slate-500'
                              }`}
                            >
                              {p.confidence}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <Link
                              to={`/trace?number=${encodeURIComponent(p.number)}`}
                              className="text-sky-600 dark:text-sky-400 hover:underline"
                            >
                              Trace
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* Tab 3: Crime-Scene Tower Dump */}
            {geoTab === 'crimescene' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Scene Lat</label>
                    <input
                      type="text"
                      value={sceneLat}
                      onChange={(e) => setSceneLat(e.target.value)}
                      placeholder="40.7580"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Scene Lng</label>
                    <input
                      type="text"
                      value={sceneLng}
                      onChange={(e) => setSceneLng(e.target.value)}
                      placeholder="-73.9855"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Radius (km)</label>
                    <input
                      type="number"
                      min={0.1}
                      step={0.5}
                      value={sceneRadiusKm}
                      onChange={(e) => setSceneRadiusKm(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Incident Start</label>
                    <input
                      type="datetime-local"
                      value={sceneStart}
                      onChange={(e) => setSceneStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Incident End</label>
                    <input
                      type="datetime-local"
                      value={sceneEnd}
                      onChange={(e) => setSceneEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={handleUseMapCenterForScene}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium cursor-pointer"
                    >
                      Use Center
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSceneLat('');
                        setSceneLng('');
                        setSceneStart('');
                        setSceneEnd('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {!parsedScene ? (
                  <div className="text-xs text-slate-500">
                    Click <strong>Use Center</strong> (or enter Scene Lat/Lng) to draw a crime-scene geofence and rank all numbers active inside that area and time window.
                  </div>
                ) : sceneSuspects.length === 0 ? (
                  <div className="text-xs text-slate-500">
                    No subscribers recorded inside {parsedScene.km} km of the selected coordinates/time window.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Suspect Number</th>
                          <th className="px-3 py-2">Hits in Window</th>
                          <th className="px-3 py-2">Closest Distance</th>
                          <th className="px-3 py-2">First Seen</th>
                          <th className="px-3 py-2">Last Seen</th>
                          <th className="px-3 py-2">IMEIs / Cells</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {sceneSuspects.map((s) => (
                          <tr key={s.number}>
                            <td className="px-3 py-2 font-mono font-bold">
                              <Link
                                to={`/trace?number=${encodeURIComponent(s.number)}`}
                                className="text-sky-600 dark:text-sky-400 hover:underline"
                              >
                                {s.number}
                              </Link>
                            </td>
                            <td className="px-3 py-2 font-bold text-rose-500">{s.hitsInWindow}</td>
                            <td className="px-3 py-2">{s.minDistanceMeters} m</td>
                            <td className="px-3 py-2 whitespace-nowrap">{s.firstSeenIso}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{s.lastSeenIso}</td>
                            <td className="px-3 py-2 font-mono text-[11px]">
                              {s.imeis.join(', ') || '-'} / {s.cells.join(', ') || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
