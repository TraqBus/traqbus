// The office map: buses on the live board, and the stops of a route being edited. The map library
// loads only when a map is on screen. Everything the map shows is also listed beside it as text, so
// a blocked map or a screen reader loses nothing.
import { useEffect, useRef, useState } from 'react';
import type { Map as MapView, Marker } from 'maplibre-gl';
import { useLang } from './lang.tsx';

const STYLE = import.meta.env.VITE_MAP_STYLE ?? 'https://tiles.openfreemap.org/styles/positron';
const INDIA: [number, number] = [78.9, 22.6];
export type Pin = { id: string; lat: number; lng: number; label: string; tone?: 'live' | 'old' | 'stop' | 'picked' };

export function BusMap({ pins, line = false, label, onPick, onMove }: {
  pins: Pin[]; line?: boolean; label: string; onPick?: (at: { lat: number; lng: number }) => void; onMove?: (id: string, at: { lat: number; lng: number }) => void;
}) {
  const { t } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapView | null>(null);
  const [failed, setFailed] = useState(false);
  const markers = useRef(new Map<string, Marker>());
  const framed = useRef('');
  const on = useRef({ onPick, onMove });
  on.current = { onPick, onMove };
  const lib = useRef<typeof import('maplibre-gl') | null>(null);

  useEffect(() => {
    let live = true, view: MapView | null = null;
    void (async () => {
      try {
        const [gl, worker] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'), import('maplibre-gl/dist/maplibre-gl.css')]);
        if (!live || !box.current) return;
        lib.current = gl;
        gl.setWorkerUrl(worker.default);
        view = new gl.Map({ container: box.current, style: STYLE, center: INDIA, zoom: 3.6, attributionControl: { compact: true }, cooperativeGestures: true });
        view.addControl(new gl.NavigationControl({ showCompass: false }), 'top-right');
        view.on('click', e => on.current.onPick?.({ lat: +e.lngLat.lat.toFixed(6), lng: +e.lngLat.lng.toFixed(6) }));
        let loaded = false;
        view.on('load', () => { loaded = true; if (live) setMap(view); });
        // A failed tile later is only a gap; an error before the first load means no map at all.
        view.on('error', () => { if (live && !loaded) setFailed(true); });
      } catch { if (live) setFailed(true); }
    })();
    return () => { live = false; markers.current.clear(); view?.remove(); setMap(null); };
  }, []);

  useEffect(() => {
    const gl = lib.current;
    if (!map || !gl) return;
    const seen = new Set(pins.map(p => p.id));
    for (const [id, marker] of markers.current) if (!seen.has(id)) { marker.remove(); markers.current.delete(id); }
    for (const p of pins) {
      let marker = markers.current.get(p.id);
      if (!marker) {
        marker = new gl.Marker({ element: document.createElement('div'), draggable: !!onMove }).setLngLat([p.lng, p.lat]).addTo(map);
        const made = marker;
        marker.on('dragend', () => { const at = made.getLngLat(); on.current.onMove?.(p.id, { lat: +at.lat.toFixed(6), lng: +at.lng.toFixed(6) }); });
        markers.current.set(p.id, marker);
      }
      marker.setLngLat([p.lng, p.lat]);
      const element = marker.getElement();
      element.classList.remove('live', 'old', 'stop', 'picked');
      element.classList.add('pin', p.tone ?? 'stop');
      element.textContent = p.label;
    }
    const path = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line ? pins.map(p => [p.lng, p.lat]) : [] } };
    const source = map.getSource('line') as import('maplibre-gl').GeoJSONSource | undefined;
    if (source) source.setData(path);
    else if (line) {
      map.addSource('line', { type: 'geojson', data: path });
      map.addLayer({ id: 'line', type: 'line', source: 'line', paint: { 'line-color': '#1d3f94', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
    }
    // Frame the pins when the set changes, not on every move, so the map stays where the reader put it.
    const key = [...seen].sort().join();
    if (pins.length && key !== framed.current) {
      const bounds = new gl.LngLatBounds();
      for (const p of pins) bounds.extend([p.lng, p.lat]);
      if (!framed.current || !onPick) map.fitBounds(bounds, { padding: 60, maxZoom: 15, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches });
      framed.current = key;
    }
  }, [map, pins, line]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <p className="muted">{t('map.failed')}</p>;
  return <div ref={box} role="region" aria-label={label} className={'map' + (onPick ? ' picking' : '')} />;
}
