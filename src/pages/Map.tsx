import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Map as LeafletMap, LayerGroup } from 'leaflet';
import { Avatar, Modal, PageHead, ScoreBadge } from '@/components/ui';
import { CitySearch } from '@/components/CitySearch';
import { listPeople, type PersonListRow } from '@/db/people';
import { loadScores } from '@/db/ranking';
import { cityIndex, loadCities, loadCoords, milesBetween, scatter, type CityDb } from '@/lib/cities';
import { guessCity } from '@/lib/location';
import { useQuery, useStore } from '@/lib/store';

/**
 * Who lives where, on a map: one bubble per city, sized by how many people live there. Zoom in
 * (pinch on a phone) and the bubbles turn into each person's photo, spread around their city so
 * people in the same place don't stack. Planning a trip? Pick the city and a distance to list everyone nearby, closest friends first.
 */

type Who = { p: PersonListRow; score: number; guess: boolean; guessed: boolean };
type Place = { idx: number; label: string; at: [number, number]; people: Who[] };

const RADII = [10, 25, 50, 100, 250];
/** From this zoom in, each person gets their own pin instead of a bubble per city. */
const PEOPLE_ZOOM = 9;
const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function MapPage() {
  const { db } = useStore();
  const data = useQuery(async () => {
    const list = await listPeople(db, { status: ['new', 'backlog', 'reviewed'] });
    return { list, scores: await loadScores(db, list) };
  }, []);
  const [geo, setGeo] = useState<{ cities: CityDb; xy: Float32Array } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    Promise.all([loadCities(), loadCoords()]).then(([cities, xy]) => setGeo({ cities, xy }), () => setFailed(true));
  }, []);
  const [withGuesses, setWithGuesses] = useState(true);
  // Closer friends get bigger pins (remembered on this device).
  const [bySize, setBySize] = useState(() => localStorage.getItem('map_size_by_closeness') !== '0');
  const [selected, setSelected] = useState<string | null>(null);
  const [trip, setTrip] = useState<string | null>(null);
  const [radius, setRadius] = useState(50);
  const [picking, setPicking] = useState(false);

  const { places, unplaced } = useMemo(() => {
    const byIdx = new Map<number, Place>();
    let unplaced = 0;
    if (!geo || !data) return { places: [] as Place[], unplaced };
    for (const p of data.list) {
      const g = p.city ? null : withGuesses ? guessCity(p) : null;
      const idx = cityIndex(geo.cities, p.city || g?.city);
      if (idx === null) {
        unplaced++;
        continue;
      }
      const s = data.scores.get(p.id)!;
      const place = byIdx.get(idx) ?? { idx, label: geo.cities.labels[idx], at: [geo.xy[idx * 2], geo.xy[idx * 2 + 1]] as [number, number], people: [] };
      place.people.push({ p, score: s.score, guess: !s.placed, guessed: !!g });
      byIdx.set(idx, place);
    }
    const places = [...byIdx.values()];
    for (const pl of places) pl.people.sort((a, b) => b.score - a.score);
    return { places: places.sort((a, b) => b.people.length - a.people.length), unplaced };
  }, [geo, data, withGuesses]);

  const tripAt = useMemo(() => {
    if (!trip || !geo) return null;
    const i = cityIndex(geo.cities, trip);
    return i === null ? null : ([geo.xy[i * 2], geo.xy[i * 2 + 1]] as [number, number]);
  }, [trip, geo]);

  // Everyone within the trip's radius, closest friends first.
  const nearby = useMemo(() => {
    if (!tripAt) return [];
    return places
      .map((pl) => ({ pl, miles: milesBetween(tripAt, pl.at) }))
      .filter((x) => x.miles <= radius)
      .flatMap(({ pl, miles }) => pl.people.map((w) => ({ ...w, place: pl.label, miles })))
      .sort((a, b) => b.score - a.score);
  }, [tripAt, places, radius]);

  const placed = places.reduce((n, pl) => n + pl.people.length, 0);
  const selectedPlace = places.find((pl) => pl.label === selected) ?? null;

  return (
    <div className="page map-page">
      <PageHead title="Map" sub={data && geo ? `${placed.toLocaleString()} people in ${places.length.toLocaleString()} places` : 'Loading…'}>
        <button type="button" className="btn primary" onClick={() => setPicking(true)}>
          ✈️ Plan a trip
        </button>
      </PageHead>
      {failed && <p className="empty">Couldn’t load the city list. Check your connection and reload.</p>}
      <div className="map-layout">
        <PeopleMap places={places} selected={selected} onSelect={setSelected} trip={tripAt} radius={radius} bySize={bySize} />
        <aside className="card map-panel">
          {trip ? (
            <>
              <div className="map-panel-head">
                <h2>Near {trip}</h2>
                <button type="button" className="link-btn small" onClick={() => setTrip(null)}>
                  ✕ End trip
                </button>
              </div>
              <label className="small muted map-radius">
                Within{' '}
                <select className="input" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
                  {RADII.map((r) => (
                    <option key={r} value={r}>
                      {r} miles
                    </option>
                  ))}
                </select>
              </label>
              {nearby.length ? (
                <PeopleList people={nearby.map((w) => ({ ...w, where: `${w.place}${w.miles >= 1 ? ` · ${Math.round(w.miles)} mi` : ''}` }))} />
              ) : (
                <p className="small muted">Nobody within {radius} miles yet. Try a bigger distance.</p>
              )}
            </>
          ) : selectedPlace ? (
            <>
              <div className="map-panel-head">
                <h2>{selectedPlace.label}</h2>
                <button type="button" className="link-btn small" onClick={() => setSelected(null)}>
                  All places
                </button>
              </div>
              <PeopleList people={selectedPlace.people.map((w) => ({ ...w, where: w.p.company ?? '' }))} />
            </>
          ) : (
            <>
              <h2>Places</h2>
              <ul className="map-places">
                {places.slice(0, 60).map((pl) => (
                  <li key={pl.idx}>
                    <button type="button" className="city-option" onClick={() => setSelected(pl.label)}>
                      <span className="city-name">{pl.label}</span>
                      <span className="city-sub">
                        {pl.people.length.toLocaleString()} {pl.people.length === 1 ? 'person' : 'people'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {data && geo && !places.length && <p className="small muted">Nobody has a location yet. Add one with the + in the Location column on People.</p>}
            </>
          )}
          <div className="map-panel-foot small muted">
            <label>
              <input type="checkbox" checked={withGuesses} onChange={(e) => setWithGuesses(e.target.checked)} /> Include guessed locations (from area codes and school emails)
            </label>
            <label>
              <input
                type="checkbox"
                checked={bySize}
                onChange={(e) => {
                  setBySize(e.target.checked);
                  localStorage.setItem('map_size_by_closeness', e.target.checked ? '1' : '0');
                }}
              />{' '}
              Bigger circles for people you’re closer to (zoom in to see each person)
            </label>
            {unplaced > 0 && (
              <span>
                {unplaced.toLocaleString()} {unplaced === 1 ? 'person has' : 'people have'} no location. <Link to="/people">Add them on People →</Link>
              </span>
            )}
          </div>
        </aside>
      </div>
      <Modal open={picking} title="Where are you going?" onClose={() => setPicking(false)}>
        {picking && (
          <CitySearch
            used={places.slice(0, 8).map((pl) => pl.label)}
            onCancel={() => setPicking(false)}
            onPick={(c) => {
              setPicking(false);
              if (c) setTrip(c);
            }}
          />
        )}
      </Modal>
    </div>
  );
}

function PeopleList({ people }: { people: (Who & { where: string })[] }) {
  return (
    <ul className="map-people">
      {people.map(({ p, score, guess, guessed, where }) => (
        <li key={p.id}>
          <Link to={`/person/${p.id}`} className="map-person">
            <Avatar name={p.name} photo={p.photo} size={32} />
            <span className="map-person-text">
              <span className="map-person-name">{p.name}</span>
              <span className="small muted">
                {where}
                {guessed && <em> · guessed</em>}
              </span>
            </span>
            <ScoreBadge score={score} guess={guess} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The Leaflet map (loaded only on this page). Bubbles are redrawn when the places change. */
function PeopleMap({
  places,
  selected,
  onSelect,
  trip,
  radius,
  bySize,
}: {
  places: Place[];
  selected: string | null;
  onSelect: (label: string) => void;
  trip: [number, number] | null;
  radius: number;
  bySize: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const bubbles = useRef<LayerGroup | null>(null);
  const pins = useRef<LayerGroup | null>(null);
  const L = useRef<typeof import('leaflet') | null>(null);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    let alive = true;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([mod]) => {
      if (!alive || !el.current) return;
      const lf = (mod as unknown as { default?: typeof import('leaflet') }).default ?? mod;
      L.current = lf;
      map.current = lf.map(el.current, { worldCopyJump: true }).setView([37.5, -96], 4);
      lf.tileLayer(OSM, { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map.current);
      layer.current = lf.layerGroup().addTo(map.current);
      bubbles.current = lf.layerGroup();
      pins.current = lf.layerGroup();
      // Zoomed out: a bubble per city. Zoomed in: everyone's own pin.
      const swap = () => {
        const m = map.current;
        if (!m || !bubbles.current || !pins.current) return;
        const close = m.getZoom() >= PEOPLE_ZOOM;
        (close ? bubbles.current : pins.current).remove();
        (close ? pins.current : bubbles.current).addTo(m);
      };
      map.current.on('zoomend', swap);
      swap();
      // The page may still be laying out: measure again so every tile gets drawn.
      setTimeout(() => map.current?.invalidateSize(), 200);
      setReady(true);
    });
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const lf = L.current;
    if (!ready || !lf || !map.current || !layer.current) return;
    layer.current.clearLayers();
    bubbles.current?.clearLayers();
    pins.current?.clearLayers();
    const css = getComputedStyle(document.documentElement);
    const color = css.getPropertyValue('--primary').trim() || '#4f46e5';
    for (const pl of places) {
      const n = pl.people.length;
      const allGuessed = pl.people.every((w) => w.guessed);
      lf.circleMarker(pl.at, {
        radius: 6 + Math.sqrt(n) * 3,
        color,
        weight: pl.label === selected ? 3 : 1.5,
        dashArray: allGuessed ? '3 3' : undefined,
        fillColor: color,
        fillOpacity: allGuessed ? 0.15 : 0.35,
      })
        .bindTooltip(`${pl.label} · ${n} ${n === 1 ? 'person' : 'people'}${allGuessed ? ' (guessed)' : ''}`)
        .on('click', () => select.current(pl.label))
        .addTo(bubbles.current!);
      // Everyone's own pin, for when you zoom in. Best friends are drawn on top.
      pl.people.forEach(({ p, guessed, score }, i) => {
        // 0–10 closeness → 28–60 px across, when sized by closeness.
        const size = bySize ? Math.round(28 + Math.max(0, Math.min(10, score)) * 3.2) : 36;
        const at = pl.people.length === 1 && !guessed ? pl.at : scatter(pl.at, pl.idx, p.id);
        // Initials underneath; the photo (if any) covers them, and hides itself if it won't load.
        const h = hue(p.name);
        const face =
          `<span style="background:hsl(${h} 55% 85%);color:hsl(${h} 45% 28%);font-size:${Math.round(size * 0.36)}px">${esc(initials(p.name))}</span>` +
          (p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy" onerror="this.remove()">` : '');
        lf.marker(at, {
          icon: lf.divIcon({ className: `map-pin${guessed ? ' guessed' : ''}`, html: face, iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2] }),
          // Closer friends on top, everywhere on the map (not just within a city).
          zIndexOffset: Math.round(score * 100) + (pl.people.length - i),
          title: p.name,
          alt: p.name,
        })
          .bindTooltip(esc(p.name), { direction: 'top', offset: [0, -size / 2] })
          .bindPopup(
            `<a class="map-pop" href="#/person/${p.id}"><strong>${esc(p.name)}</strong><span>${esc(pl.label)}${guessed ? ' · guessed' : ''}</span><span class="map-pop-open">Open →</span></a>`,
          )
          .addTo(pins.current!);
      });
    }
    if (trip) {
      const circle = lf.circle(trip, { radius: radius * 1609.34, color, weight: 2, fillOpacity: 0.05 }).addTo(layer.current);
      map.current.fitBounds(circle.getBounds(), { padding: [20, 20] });
    } else if (!fitted.current && places.length) {
      // First time: show where most of your people are (the top places), not every far-off one.
      const top = places.slice(0, 15).map((pl) => pl.at);
      map.current.fitBounds(lf.latLngBounds(top), { padding: [30, 30], maxZoom: 10 });
      fitted.current = true;
    }
  }, [ready, places, selected, trip, radius, bySize]);

  useEffect(() => {
    const pl = places.find((x) => x.label === selected);
    if (pl && map.current && !trip) map.current.flyTo(pl.at, Math.max(map.current.getZoom(), 10), { duration: 0.6 });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="card people-map" role="region" aria-label="Map of where people live" />;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase())
    .join('') || '?';
const hue = (s: string) => {
  let h = 0;
  for (const ch of s.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};
