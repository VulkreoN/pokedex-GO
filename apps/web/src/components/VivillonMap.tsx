/**
 * Lazy-loaded interactive Leaflet Atlas for the 18 regional Vivillon (Prismillon) patterns.
 * - Uses S2-cell crowdsourced polygon estimates & borders from The Vivillon Mapping Project (r/TheSilphRoad),
 *   bundled locally in `src/data/vivillonMap.json` (~13 kB gzip).
 * - Theme-aware CartoDB Positron (light) / Dark Matter (dark) tiles synced live with `<html class="dark">`.
 * - Zero-latency built-in search for 125+ French/DOM-TOM/world cities + on-demand OpenStreetMap Nominatim lookup
 *   for any town or village worldwide.
 * - 100% local browser geolocation ("My position") — coordinates never leave the device.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  VIVILLON_META,
  vivillonName,
  type VivillonPattern,
} from '@mydexpogo/shared';
import rawMapData from '../data/vivillonMap.json' with { type: 'json' };
import { useDataset } from '../lib/dataset.js';
import { useLang, useT } from '../lib/i18n.js';
import {
  OVERSEAS_FRANCE_JUMPS,
  REGION_JUMPS,
  lookupVivillonAt,
  searchBuiltInPlaces,
  wrapLon,
  type VivillonJump,
  type VivillonMapData,
  type VivillonPlace,
} from '../lib/vivillonGeo.js';
import { Sprite } from './Sprite.js';

const MAP_DATA = rawMapData as unknown as VivillonMapData;

const CARTO_KEY = (import.meta.env.VITE_CARTO_KEY as string | undefined) || 'cb1_5mge_1_34f916f1dce10b83a09f6f97';
const LIGHT_TILES = `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`;
const DARK_TILES = `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`;
const OSM_FALLBACK_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OSM</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>';

type MapFilter = 'all' | 'wanted' | 'mine';

interface PinResult {
  label: string;
  lat: number;
  lon: number;
  patterns: VivillonPattern[];
  isGeo?: boolean;
}

interface NominatimItem {
  display_name: string;
  lat: string;
  lon: string;
}

export interface VivillonMapProps {
  /** Currently focused pattern (controlled bidirectionally with the 18-pattern grid / trainer filter). */
  selectedPattern: VivillonPattern | null;
  onSelectPattern: (pattern: VivillonPattern | null) => void;
  /** Patterns still missing in the signed-in trainer's collections. */
  wantedSet?: ReadonlySet<VivillonPattern>;
  /** Patterns the signed-in trainer can already send as postcards. */
  myPatterns?: ReadonlySet<VivillonPattern>;
  /** Optional 1-tap callback to declare a detected location's pattern as unlimited home postcard. */
  onDeclareHome?: (pattern: VivillonPattern) => void;
  /** Default starting region focus (`france` for French users feels instantly relevant, `world` shows everything). */
  initialView?: 'world' | 'france';
  /** Compact height when embedded inside `#666` Pokédex page. */
  compact?: boolean;
  /** Incrementing token to force flying to `selectedPattern` even when already selected. */
  focusTick?: number;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function MiniSprite({ pattern, size = 20 }: { pattern: VivillonPattern; size?: number }) {
  const ds = useDataset().data;
  const v = ds?.variantByKey.get(VIVILLON_META[pattern].variantKey);
  if (!ds || !v) {
    return (
      <span
        className="inline-block shrink-0 rounded-full"
        style={{ width: size * 0.55, height: size * 0.55, backgroundColor: VIVILLON_META[pattern].color }}
        aria-hidden="true"
      />
    );
  }
  return <Sprite idx={ds} variant={v} size={size} />;
}

export default function VivillonMap({
  selectedPattern,
  onSelectPattern,
  wantedSet,
  myPatterns,
  onDeclareHome,
  initialView = 'world',
  compact = false,
  focusTick = 0,
}: VivillonMapProps) {
  const t = useT();
  const { lang } = useLang();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const polyLayersRef = useRef<{ pattern: VivillonPattern; layer: L.Polygon }[]>([]);
  const borderGroupRef = useRef<L.LayerGroup | null>(null);
  const pinLayerRef = useRef<L.LayerGroup | null>(null);
  const appliedDarkRef = useRef<boolean | null>(null);
  const usingOsmFallbackRef = useRef(false);
  const [osmFallback, setOsmFallback] = useState(false);
  const selectCbRef = useRef(onSelectPattern);
  selectCbRef.current = onSelectPattern;

  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  const [mapFilter, setMapFilter] = useState<MapFilter>('all');
  const [showBorders, setShowBorders] = useState(initialView === 'france');
  const [showOverseas, setShowOverseas] = useState(false);
  const [activeJump, setActiveJump] = useState<VivillonJump['id'] | 'overseas' | null>(initialView);
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchingWeb, setSearchingWeb] = useState(false);
  const [webResults, setWebResults] = useState<VivillonPlace[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [pin, setPin] = useState<PinResult | null>(null);
  const skipNextAutoFlyRef = useRef(false);

  const builtInHits = useMemo(() => searchBuiltInPlaces(query, 6), [query]);

  // Track `<html class="dark">` mutations live so map tiles switch seamlessly between light & dark themes.
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setDark(root.classList.contains('dark'));
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const moveTo = (lat: number, lon: number, zoom: number) => {
    const map = mapRef.current;
    if (!map) return;
    if (prefersReducedMotion()) map.setView([lat, lon], zoom, { animate: false });
    else map.flyTo([lat, lon], zoom, { duration: 0.65, easeLinearity: 0.35 });
  };

  const dropPin = (lat: number, rawLon: number, label: string, zoom?: number, isGeo = false) => {
    const lon = wrapLon(rawLon);
    const patterns = lookupVivillonAt(MAP_DATA, lat, lon);
    setPin({ label, lat, lon, patterns, isGeo });
    if (zoom !== undefined) moveTo(lat, lon, zoom);
    if (patterns.length === 1) {
      skipNextAutoFlyRef.current = true;
      selectCbRef.current(patterns[0]!);
    } else if (patterns.length > 1) {
      skipNextAutoFlyRef.current = true;
      selectCbRef.current(patterns[0]!);
    }
  };

  // Initialize Leaflet instance once.
  useEffect(() => {
    const el = hostRef.current;
    if (!el || mapRef.current) return;
    const start = initialView === 'france' ? REGION_JUMPS[1]! : REGION_JUMPS[0]!;
    const map = L.map(el, {
      center: [start.lat, start.lon],
      zoom: start.zoom,
      minZoom: 2,
      maxZoom: 14,
      worldCopyJump: false,
      maxBounds: [[-85, -192], [85, 192]],
      maxBoundsViscosity: 0.85,
      scrollWheelZoom: false,
      fadeAnimation: false,
      zoomControl: true,
      attributionControl: true,
    });
    map.attributionControl.setPrefix(false);

    const isDarkNow = document.documentElement.classList.contains('dark');
    appliedDarkRef.current = isDarkNow;
    usingOsmFallbackRef.current = false;
    let cartoLoaded = 0;
    let cartoErrors = 0;
    const tiles = L.tileLayer(isDarkNow ? DARK_TILES : LIGHT_TILES, {
      subdomains: 'abcd',
      maxZoom: 19,
      maxNativeZoom: 18,
      keepBuffer: 4,
      updateWhenIdle: false,
      attribution: TILE_ATTR,
    }).addTo(map);
    tiles.on('tileload', () => {
      cartoLoaded++;
    });
    tiles.on('tileerror', () => {
      cartoErrors++;
      if (!usingOsmFallbackRef.current && cartoErrors >= 4 && cartoLoaded === 0) {
        usingOsmFallbackRef.current = true;
        setOsmFallback(true);
        tiles.setUrl(OSM_FALLBACK_TILES);
      }
    });
    tileRef.current = tiles;

    const polyLayers: { pattern: VivillonPattern; layer: L.Polygon }[] = [];
    for (const reg of MAP_DATA.regions) {
      const color = VIVILLON_META[reg.p].color;
      const layer = L.polygon(reg.r, {
        color,
        fillColor: color,
        weight: 1.2,
        opacity: 0.75,
        fillOpacity: 0.36,
        smoothFactor: 0.5,
      }).addTo(map);

      layer.bindTooltip('', { sticky: true, direction: 'top', offset: [0, -8], className: 'viv-map-tooltip' });
      layer.on('click', (ev: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(ev);
        const { lat, lng } = ev.latlng;
        const hits = lookupVivillonAt(MAP_DATA, lat, lng);
        const pats = hits.length ? hits : [reg.p];
        const coordsLabel = `${lat.toFixed(2)}°, ${wrapLon(lng).toFixed(2)}°`;
        setPin({ label: coordsLabel, lat, lon: wrapLon(lng), patterns: pats });
        skipNextAutoFlyRef.current = true;
        selectCbRef.current(pats[0]!);
      });
      polyLayers.push({ pattern: reg.p, layer });
    }
    polyLayersRef.current = polyLayers;

    const borderGroup = L.layerGroup();
    for (const b of MAP_DATA.borders) {
      const style: L.PolylineOptions =
        b.k === 'known'
          ? { color: '#0f172a', weight: 2.1, opacity: 0.88, interactive: false }
          : b.k === 'assumed'
            ? { color: '#f59e0b', weight: 1.7, opacity: 0.85, dashArray: '5 4', interactive: false }
            : { color: '#ef4444', weight: 1.5, opacity: 0.72, dashArray: '2 4', interactive: false };
      L.polyline(b.c, style).addTo(borderGroup);
    }
    borderGroupRef.current = borderGroup;

    const pinGroup = L.layerGroup().addTo(map);
    pinLayerRef.current = pinGroup;

    map.on('click', (ev: L.LeafletMouseEvent) => {
      const { lat, lng } = ev.latlng;
      const lon = wrapLon(lng);
      const hits = lookupVivillonAt(MAP_DATA, lat, lon);
      if (hits.length) {
        setPin({ label: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, lat, lon, patterns: hits });
        skipNextAutoFlyRef.current = true;
        selectCbRef.current(hits[0]!);
      } else {
        setPin({ label: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, lat, lon, patterns: [] });
        selectCbRef.current(null);
      }
    });

    map.on('focus', () => map.scrollWheelZoom.enable());
    map.on('blur', () => map.scrollWheelZoom.disable());

    mapRef.current = map;

    // Keep Leaflet's viewport & SVG pane synced only when the host dimensions actually change.
    let roRaf = 0;
    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0 || (w === lastW && h === lastH)) return;
      lastW = w;
      lastH = h;
      if (roRaf) cancelAnimationFrame(roRaf);
      roRaf = requestAnimationFrame(() => {
        map.invalidateSize({ animate: false, pan: false });
      });
    });
    ro.observe(el);

    return () => {
      if (roRaf) cancelAnimationFrame(roRaf);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      polyLayersRef.current = [];
      borderGroupRef.current = null;
      pinLayerRef.current = null;
    };
  }, [initialView]);

  // Swap tile URL + known border line contrast only when light/dark mode actually flips.
  useEffect(() => {
    if (appliedDarkRef.current !== null && appliedDarkRef.current !== dark && !usingOsmFallbackRef.current) {
      tileRef.current?.setUrl(dark ? DARK_TILES : LIGHT_TILES);
    }
    appliedDarkRef.current = dark;
    const bg = borderGroupRef.current;
    if (!bg) return;
    let i = 0;
    bg.eachLayer((l) => {
      const b = MAP_DATA.borders[i++];
      if (b?.k === 'known' && l instanceof L.Polyline) {
        l.setStyle({ color: dark ? '#f8fafc' : '#0f172a' });
      }
    });
  }, [dark]);

  // Toggle S2 border lines layer.
  useEffect(() => {
    const map = mapRef.current;
    const bg = borderGroupRef.current;
    if (!map || !bg) return;
    if (showBorders) bg.addTo(map);
    else bg.removeFrom(map);
  }, [showBorders]);

  // Sync polygon tooltips to active language.
  useEffect(() => {
    for (const { pattern, layer } of polyLayersRef.current) {
      const color = VIVILLON_META[pattern].color;
      const name = vivillonName(pattern, lang);
      const isWanted = !!wantedSet?.has(pattern);
      const badge = isWanted ? ` · ${t.vivillon_status_missing}` : '';
      layer.setTooltipContent(
        `<span style="display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:12px;">` +
          `<span style="width:9px;height:9px;border-radius:999px;background:${color};flex-shrink:0;border:1px solid rgba(255,255,255,.7);"></span>` +
          `${name}<span style="font-weight:500;opacity:.8">${badge}</span></span>`,
      );
    }
  }, [lang, wantedSet, t.vivillon_status_missing]);

  // Update polygon highlight / dimming when selection, filter, or dark mode changes.
  useEffect(() => {
    const baseFill = dark ? 0.34 : 0.36;
    for (const { pattern, layer } of polyLayersRef.current) {
      const color = VIVILLON_META[pattern].color;
      const matchesFilter =
        mapFilter === 'all' ||
        (mapFilter === 'wanted' && !!wantedSet?.has(pattern)) ||
        (mapFilter === 'mine' && !!myPatterns?.has(pattern));
      const isSelected = selectedPattern === pattern;
      const hasSel = selectedPattern !== null;

      if (isSelected) {
        layer.setStyle({
          color: dark ? '#ffffff' : '#0f172a',
          fillColor: color,
          weight: 2.5,
          opacity: 0.95,
          fillOpacity: dark ? 0.56 : 0.54,
        });
        layer.bringToFront();
      } else if (!matchesFilter) {
        layer.setStyle({
          color,
          fillColor: color,
          weight: 0.6,
          opacity: 0.16,
          fillOpacity: 0.05,
        });
      } else if (hasSel) {
        layer.setStyle({
          color,
          fillColor: color,
          weight: 0.9,
          opacity: 0.35,
          fillOpacity: dark ? 0.14 : 0.15,
        });
      } else {
        layer.setStyle({
          color,
          fillColor: color,
          weight: 1.2,
          opacity: 0.78,
          fillOpacity: baseFill,
        });
      }
    }
  }, [selectedPattern, mapFilter, wantedSet, myPatterns, dark]);

  // Fly to externally selected pattern (from clicking a grid tile below the map).
  useEffect(() => {
    if (!selectedPattern) return;
    if (skipNextAutoFlyRef.current) {
      skipNextAutoFlyRef.current = false;
      return;
    }
    const [lat, lon, zoom] = VIVILLON_META[selectedPattern].focus;
    moveTo(lat, lon, zoom);
    setActiveJump(null);
  }, [selectedPattern, focusTick]);

  // Render active search / click / geolocation pin on the map.
  useEffect(() => {
    const group = pinLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!pin) return;
    const accent = pin.patterns[0] ? VIVILLON_META[pin.patterns[0]].color : '#64748b';
    L.circleMarker([pin.lat, pin.lon], {
      radius: 13,
      color: accent,
      fillColor: accent,
      weight: 1.5,
      opacity: 0.45,
      fillOpacity: 0.18,
      interactive: false,
    }).addTo(group);
    L.circleMarker([pin.lat, pin.lon], {
      radius: 6,
      color: '#ffffff',
      fillColor: accent,
      weight: 2.5,
      opacity: 1,
      fillOpacity: 1,
      interactive: false,
    }).addTo(group);
  }, [pin]);

  const jumpTo = (j: VivillonJump) => {
    setActiveJump(j.id);
    setShowOverseas(false);
    if (j.id === 'france') setShowBorders(true);
    moveTo(j.lat, j.lon, j.zoom);
  };

  const pickPlace = (place: VivillonPlace) => {
    setQuery(place.name);
    setDropdownOpen(false);
    setWebResults([]);
    setSearchError(null);
    setActiveJump(null);
    const z = place.zoom ?? 8;
    if (z >= 7) setShowBorders(true);
    dropPin(place.lat, place.lon, place.name, z);
  };

  const searchOnline = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearchError(null);
    // Exact or single instant offline hit when submitting quickly:
    const exact = builtInHits.find((p) => p.name.toLowerCase() === q.toLowerCase());
    if (exact) {
      pickPlace(exact);
      return;
    }
    setSearchingWeb(true);
    setDropdownOpen(true);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=${encodeURIComponent(lang)}&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error('http');
      const items = (await res.json()) as NominatimItem[];
      const mapped: VivillonPlace[] = items
        .map((it) => {
          const lat = Number(it.lat);
          const lon = Number(it.lon);
          const parts = it.display_name.split(',').map((s) => s.trim());
          return {
            name: parts[0] ?? it.display_name,
            sub: parts.slice(1, 4).join(', '),
            lat,
            lon,
            zoom: 9,
          };
        })
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      setWebResults(mapped);
      if (mapped.length === 0) setSearchError(t.vivillon_map_not_found);
      else if (mapped.length === 1 && builtInHits.length === 0) pickPlace(mapped[0]!);
    } catch {
      setSearchError(t.vivillon_map_search_err);
    } finally {
      setSearchingWeb(false);
    }
  };

  const locateMe = () => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError(t.vivillon_map_geo_unsupported);
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoBusy(false);
        setShowBorders(true);
        setActiveJump(null);
        dropPin(pos.coords.latitude, pos.coords.longitude, t.vivillon_map_my_pos, 8, true);
      },
      () => {
        setGeoBusy(false);
        setGeoError(t.vivillon_map_geo_denied);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const jumpLabel = (id: VivillonJump['id']): string => {
    switch (id) {
      case 'world': return t.vivillon_jump_world;
      case 'france': return t.vivillon_jump_france;
      case 'europe': return t.vivillon_jump_europe;
      case 'americas': return t.vivillon_jump_americas;
      case 'asia': return t.vivillon_jump_asia;
      case 'oceania': return t.vivillon_jump_oceania;
      case 'africa': return t.vivillon_jump_africa;
    }
  };

  const heightCls = compact ? 'h-[260px] sm:h-[360px]' : 'h-[300px] sm:h-[440px]';

  const wantedCount = wantedSet?.size ?? 0;
  const mineCount = myPatterns?.size ?? 0;
  const combinedHits = useMemo(() => {
    const out: VivillonPlace[] = [...builtInHits];
    for (const w of webResults) {
      if (!out.some((o) => Math.abs(o.lat - w.lat) < 0.08 && Math.abs(o.lon - w.lon) < 0.08)) {
        out.push(w);
      }
    }
    return out.slice(0, 8);
  }, [builtInHits, webResults]);

  return (
    <div className="viv-atlas card overflow-hidden">
      {/* Top toolbar: city search + local geolocation */}
      <div className="relative z-10 space-y-2.5 border-b border-line p-3">
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={searchOnline} className="relative min-w-0 flex-1">
            <label className="sr-only" htmlFor="viv-city-search">{t.vivillon_map_search_placeholder}</label>
            <input
              id="viv-city-search"
              type="search"
              value={query}
              onFocus={() => setDropdownOpen(true)}
              onBlur={() => window.setTimeout(() => setDropdownOpen(false), 180)}
              onChange={(e) => {
                setQuery(e.target.value);
                setWebResults([]);
                setSearchError(null);
                setDropdownOpen(true);
              }}
              placeholder={t.vivillon_map_search_placeholder}
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-field bg-paper/75 pl-8 pr-16 text-[16px] font-medium text-ink placeholder:text-ink-3 focus:border-go focus:outline-none sm:h-9 sm:pr-20 sm:text-sm"
            />
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            {query.trim().length > 0 && (
              <button
                type="submit"
                disabled={searchingWeb}
                className="viv-press absolute right-1 top-1/2 -translate-y-1/2 rounded-lg bg-go px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50"
              >
                {searchingWeb ? '…' : t.vivillon_map_search_btn}
              </button>
            )}

            {dropdownOpen && query.trim().length >= 1 && (combinedHits.length > 0 || searchError || query.trim().length >= 2) && (
              <div
                role="listbox"
                className="absolute left-0 right-0 top-[calc(100%+4px)] z-[1000] max-h-64 overflow-y-auto rounded-xl border border-line bg-card p-1 shadow-xl"
              >
                {combinedHits.map((pl, idx) => {
                  const pats = lookupVivillonAt(MAP_DATA, pl.lat, pl.lon);
                  return (
                    <button
                      key={`${pl.name}-${pl.lat}-${idx}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickPlace(pl);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-paper-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{pl.name}</span>
                        {pl.sub && <span className="block truncate text-[11px] text-ink-3">{pl.sub}</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {pats.length > 0 ? (
                          pats.map((p) => (
                            <span
                              key={p}
                              className="inline-flex items-center gap-1 rounded-full border border-line bg-paper/80 px-1.5 py-0.5 text-[10px] font-bold text-ink"
                            >
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: VIVILLON_META[p].color }} />
                              {vivillonName(p, lang)}
                            </span>
                          ))
                        ) : (
                          <span className="text-[10px] text-ink-3">—</span>
                        )}
                      </span>
                    </button>
                  );
                })}
                {query.trim().length >= 2 && webResults.length === 0 && !searchingWeb && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void searchOnline();
                    }}
                    className="mt-0.5 flex w-full items-center justify-center gap-1.5 rounded-lg border-t border-line/60 px-2.5 py-2 text-[11px] font-semibold text-sky hover:bg-paper-2"
                  >
                    🌐 {t.vivillon_map_search_osm(query.trim())}
                  </button>
                )}
                {searchError && (
                  <p className="px-2.5 py-1.5 text-[11px] text-ink-3">{searchError}</p>
                )}
              </div>
            )}
          </form>

          <button
            type="button"
            onClick={locateMe}
            disabled={geoBusy}
            title={t.vivillon_map_geo_hint}
            aria-label={t.vivillon_map_my_pos}
            className="viv-press inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-line bg-paper-2 text-xs font-semibold text-ink hover:border-ink-3 disabled:opacity-50 sm:h-9 sm:w-auto sm:px-2.5"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
            </svg>
            <span className="hidden sm:inline">{geoBusy ? '…' : t.vivillon_map_my_pos}</span>
          </button>
        </div>

        {geoError && <p className="text-[11px] font-medium text-berry">{geoError}</p>}

        {/* Quick jumps row */}
        <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {REGION_JUMPS.map((j) => (
            <button
              key={j.id}
              type="button"
              onClick={() => jumpTo(j)}
              className={`viv-press shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                activeJump === j.id
                  ? 'border-go bg-go text-white'
                  : 'border-line bg-paper/70 text-ink-2 hover:border-ink-3 hover:text-ink'
              }`}
            >
              {jumpLabel(j.id)}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={showOverseas}
            onClick={() => {
              setShowOverseas((v) => !v);
              setActiveJump('overseas');
            }}
            className={`viv-press shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              showOverseas || activeJump === 'overseas'
                ? 'border-sky bg-sky/15 text-ink'
                : 'border-line bg-paper/70 text-ink-2 hover:border-ink-3 hover:text-ink'
            }`}
          >
            {t.vivillon_jump_overseas} {showOverseas ? '▴' : '▾'}
          </button>
        </div>

        {/* Expandable French overseas jump pills (France covers 7 distinct Vivillon patterns!) */}
        {showOverseas && (
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-paper-2/70 p-2">
            {OVERSEAS_FRANCE_JUMPS.map((o) => {
              const p = lookupVivillonAt(MAP_DATA, o.lat, o.lon)[0];
              return (
                <button
                  key={o.name}
                  type="button"
                  onClick={() => pickPlace(o)}
                  className="viv-press inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-ink-3"
                >
                  {p && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: VIVILLON_META[p].color }} />}
                  <span>{lang === 'fr' ? o.labelFr : o.labelEn}</span>
                  {p && <span className="text-[10px] font-normal text-ink-3">({vivillonName(p, lang)})</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Map overlay filters + S2 borders switch */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              aria-pressed={mapFilter === 'all'}
              onClick={() => setMapFilter('all')}
              className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                mapFilter === 'all' ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2 hover:text-ink'
              }`}
            >
              {t.vivillon_map_filter_all}
            </button>
            {wantedCount > 0 && (
              <button
                type="button"
                aria-pressed={mapFilter === 'wanted'}
                onClick={() => setMapFilter(mapFilter === 'wanted' ? 'all' : 'wanted')}
                className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                  mapFilter === 'wanted' ? 'bg-go text-white' : 'bg-go-soft/50 text-go-ink hover:brightness-95'
                }`}
              >
                {t.vivillon_map_filter_missing(wantedCount)}
              </button>
            )}
            {mineCount > 0 && (
              <button
                type="button"
                aria-pressed={mapFilter === 'mine'}
                onClick={() => setMapFilter(mapFilter === 'mine' ? 'all' : 'mine')}
                className={`rounded-lg px-2 py-1 font-semibold transition-colors ${
                  mapFilter === 'mine' ? 'bg-sky text-white' : 'bg-paper-2 text-ink-2 hover:text-ink'
                }`}
              >
                {t.vivillon_map_filter_mine(mineCount)}
              </button>
            )}
            {selectedPattern && (
              <button
                type="button"
                onClick={() => onSelectPattern(null)}
                className="rounded-lg border border-line px-2 py-1 font-semibold text-ink-2 hover:bg-paper-2 hover:text-ink"
              >
                × {vivillonName(selectedPattern, lang)}
              </button>
            )}
          </div>

          <button
            type="button"
            aria-pressed={showBorders}
            onClick={() => setShowBorders((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-semibold transition-colors ${
              showBorders
                ? 'border-ink/40 bg-paper-2 text-ink'
                : 'border-line bg-transparent text-ink-3 hover:text-ink'
            }`}
          >
            <span className={`inline-block h-2 w-2 rounded-full ${showBorders ? 'bg-go' : 'bg-line'}`} />
            {t.vivillon_map_borders_toggle}
          </button>
        </div>
      </div>

      {/* Interactive Leaflet canvas */}
      <div className="relative overflow-hidden">
        <div
          ref={hostRef}
          className={`viv-leaflet-host w-full ${heightCls} ${osmFallback && dark ? 'viv-osm-dark' : ''}`}
          aria-label={t.vivillon_map_aria}
        />
        <span className="pointer-events-none absolute bottom-2 left-2 z-[400] hidden rounded-md bg-card/85 px-2 py-0.5 text-[10px] font-medium text-ink-2 shadow-sm backdrop-blur sm:inline-block">
          {t.vivillon_map_tap_hint}
        </span>
      </div>

      {/* Pinned city / click / geolocation verdict bar */}
      {pin && (
        <div className="flex flex-col gap-1.5 border-t border-line bg-paper-2/65 px-3 py-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
          <div className="flex items-center justify-between gap-2 sm:contents">
            <span className="min-w-0 font-semibold text-ink">
              📍 {pin.label}
              {pin.isGeo && <span className="ml-1 text-[10px] font-normal text-ink-3">({t.vivillon_map_geo_local})</span>}
            </span>
            <button
              type="button"
              onClick={() => setPin(null)}
              aria-label={t.close}
              className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-bold text-ink-3 hover:bg-paper-2 hover:text-ink sm:order-last sm:ml-auto"
            >
              ×
            </button>
          </div>
          {pin.patterns.length === 0 ? (
            <span className="text-ink-3">{t.vivillon_map_ocean_empty}</span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {pin.patterns.length > 1 && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                  {t.vivillon_map_border_zone}
                </span>
              )}
              {pin.patterns.map((p) => {
                const isDeclared = !!myPatterns?.has(p);
                return (
                  <span key={p} className="inline-flex items-center gap-1 rounded-full border border-line bg-card py-0.5 pl-1.5 pr-2 font-bold text-ink">
                    <MiniSprite pattern={p} size={20} />
                    <button
                      type="button"
                      onClick={() => onSelectPattern(p)}
                      className="hover:underline"
                    >
                      {vivillonName(p, lang)}
                    </button>
                    {onDeclareHome && !isDeclared && (
                      <button
                        type="button"
                        onClick={() => onDeclareHome(p)}
                        className="ml-1 rounded-full bg-go px-1.5 py-0.5 text-[10px] font-bold text-white hover:brightness-110"
                      >
                        + ∞
                      </button>
                    )}
                    {isDeclared && <span className="text-[10px] text-go-ink">✓</span>}
                  </span>
                );
              })}
              {pin.patterns.length > 1 && (
                <span className="text-[11px] text-ink-3">{t.vivillon_map_border_tip}</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Compact legend + community attribution */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line/70 bg-paper/50 px-3 py-1.5 text-[10px] text-ink-3">
        {showBorders ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-0.5 w-3.5 bg-ink" /> {t.vivillon_border_known}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3.5 border-t-2 border-dashed border-amber-500" /> {t.vivillon_border_assumed}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3.5 border-t-2 border-dotted border-red-500" /> {t.vivillon_border_unknown}
            </span>
          </div>
        ) : (
          <span>{t.vivillon_map_s2_note}</span>
        )}
        <a
          href={MAP_DATA.source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-line underline-offset-2 hover:text-ink"
        >
          {t.vivillon_map_credit}
        </a>
      </div>
    </div>
  );
}
