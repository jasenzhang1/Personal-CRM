import { useEffect, useState } from 'react';
import { loadCities, searchCities, type City, type CityDb } from '@/lib/cities';

/**
 * Pick a city like in a weather app: type a few letters, choose from real cities. Used by the
 * People table's Location cell, a person's page, and Set city for many people.
 */
export function CitySearch({
  current,
  guess,
  used = [],
  onPick,
  onCancel,
}: {
  current?: string | null;
  /** Their guessed city, offered first. */
  guess?: string | null;
  /** Cities you've already used, offered before typing. */
  used?: string[];
  /** A city's label, or '' to clear. */
  onPick: (city: string) => void;
  onCancel?: () => void;
}) {
  const [db, setDb] = useState<CityDb | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    loadCities().then(setDb, () => setFailed(true));
  }, []);
  const first = [...(guess ? [guess] : []), ...used];
  const options: City[] = db ? searchCities(db, q, first) : [];
  useEffect(() => setActive(0), [q]);
  return (
    <div className="city-search">
      <input
        className="input"
        autoFocus
        placeholder="Search for a city…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel?.();
          else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && options[active]) {
            e.preventDefault();
            onPick(options[active].label);
          }
        }}
        aria-label="Search for a city"
      />
      {failed && <span className="small muted">Couldn’t load the city list. Check your connection and try again.</span>}
      {!db && !failed && <span className="small muted">Loading cities…</span>}
      {options.map((c, i) => (
        <button key={c.label} type="button" className={`city-option${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => onPick(c.label)}>
          <span className="city-name">
            {c.label}
            {c.label === guess && <span className="small muted"> · guessed</span>}
            {c.label === current && <span className="small muted"> · current</span>}
          </span>
          {c.sub && <span className="city-sub">{c.sub}</span>}
        </button>
      ))}
      {db && q.trim() && !options.length && <span className="small muted">No city by that name. Try a nearby bigger city.</span>}
      {db && !q.trim() && !options.length && <span className="small muted">Type a city, like Pasadena.</span>}
      {current && (
        <button type="button" className="city-option clear" onClick={() => onPick('')}>
          ✕ Clear location
        </button>
      )}
    </div>
  );
}
