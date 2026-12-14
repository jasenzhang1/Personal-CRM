import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatBirthday, formatDate } from '@/lib/dates';
import { Link, useLocation } from 'react-router';
import { Avatar, Empty, LabelMenu, Modal, PageHead, Pager, PhoneNumber, PhotoIndicator, EditableScore, ScoreBadge, SOURCE_ORDER, SourceIcon, TagChip } from '@/components/ui';
import { allTags, getPerson, listPeople, updatePerson, type PersonListRow, type PersonStatus } from '@/db/people';
import { CIRCLES, circleInfo, RATINGS, SOURCE_LABELS, type Circle, type Rating } from '@/lib/constants';
import { describeScoreInfo, type ScoreInfo } from '@/lib/ranking';
import { effectiveCircle, inferCircle, inRating } from '@/lib/relationship';
import { RatingTabs } from './Rank';
import { cityCode } from '@/lib/cityCode';
import { guessCity } from '@/lib/location';
import { CitySearch } from '@/components/CitySearch';
import { loadScores, setScoreByHand } from '@/db/ranking';
import { nameReviewList } from '@/db/names';
import { photoStatus } from '@/db/photos';
import { listDuplicates, mergePeople, richness } from '@/db/merge';
import { MergeForm, PersonMini } from './Duplicates';
import { deletePeople, getSetting, setArchived, setCity, setSetting, setTags, unlinkedPeople } from '@/db/people';
import { looksLikeOrganization } from '@/lib/orgs';
import { useQuery, useStore } from '@/lib/store';
import { EditControls } from '@/components/EditControls';
import { restoreFromTrash } from '@/db/trash';

/** People lists everyone you haven't archived; the Archived tab lists the rest. */
type Filter = 'all' | 'archived';
const FILTER_STATUS: Record<Filter, PersonStatus[]> = {
  all: ['new', 'backlog', 'reviewed'],
  archived: ['archived'],
};
type SortKey = 'name' | ColumnKey;
type SortDir = 'asc' | 'desc';
/** Numbers and dates read best biggest/newest first; text A–Z. */
const DEFAULT_DIR: Partial<Record<SortKey, SortDir>> = { score: 'desc', created: 'desc', last_contacted: 'desc', sources: 'desc' };

/** Optional table columns, in display order. Person is always first. */
const COLUMN_ORDER = ['type', 'tags', 'score', 'sources', 'phone', 'email', 'company', 'city', 'how_met', 'birthday', 'last_contacted', 'created'] as const;
type ColumnKey = (typeof COLUMN_ORDER)[number];
const DEFAULT_COLUMNS: ColumnKey[] = ['type', 'tags', 'score', 'sources', 'city'];
type Column = {
  label: string;
  title?: string;
  mobileLabel?: string;
  width: string;
  min: number;
  render: (r: Row) => ReactNode;
  /** What to sort by (null/empty sorts last). Omit for columns that can't be sorted. */
  sortValue?: (r: Row) => string | number | null;
};
type CircleFilter = 'any' | Circle | 'unset' | 'org';

const PAGE = 50;
/** cityShown is what you set, else a guess (cityWhy says from what). */
type Score = { score: number; guess: boolean; why: string; activity: number };
/** On the Both page, `pro` is the professional rating (the main score is the personal one). */
type Row = PersonListRow & Score & { circleShown: Circle | null; guessed: boolean; cityShown: string | null; cityWhy: string | null; pro?: Score };
/** Which list: a rating's own page, or the people who are in both. */
export type Section = Rating | 'both';

/** How each sortable column sorts. Kept outside the component so the list can sort before columns render. */
const columnSort: Partial<Record<ColumnKey, (r: Row) => string | number | null>> = {
  type: (r) => circleInfo(r.circleShown)?.label ?? null,
  tags: (r) => (r.tags.length ? r.tags.join(', ').toLowerCase() : null),
  score: (r) => r.score,
  sources: (r) => r.sources.length,
  phone: (r) => r.phone,
  email: (r) => r.email?.toLowerCase() ?? null,
  company: (r) => r.company?.toLowerCase() ?? null,
  city: (r) => r.cityShown?.toLowerCase() ?? null,
  how_met: (r) => r.how_met?.toLowerCase() ?? null,
  birthday: (r) => (r.birthday ? r.birthday.slice(-5) : null),
  last_contacted: (r) => r.last_contacted,
  created: (r) => r.created_at,
};

function SortHeader({ label, title, k, sortKey, sortDir, onSort }: { label: string; title?: string; k: SortKey; sortKey: SortKey; sortDir: SortDir; onSort: (k: SortKey) => void }) {
  const active = k === sortKey;
  return (
    <span role="columnheader" aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} title={title}>
      <button type="button" className={`sort-head${active ? ' active' : ''}`} onClick={() => onSort(k)}>
        {label}
        <span aria-hidden className="sort-arrow">{active ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}</span>
      </button>
    </span>
  );
}

/** One line that fades out at its right edge, only when what's inside doesn't fit (tags in a narrow column). */
function ClipFade({ className, children }: { className: string; children: ReactNode }) {
  const el = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const e = el.current;
    if (!e) return;
    const check = () => setClipped(e.scrollWidth > e.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(e);
    return () => ro.disconnect();
  });
  return (
    <span ref={el} className={`${className}${clipped ? ' clipped' : ''}`}>
      {children}
    </span>
  );
}

/** A "+" in a table cell that opens a small search box under it (tags, location). */
function usePlusPopup(width = 230, height = 320) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    // Kept on screen: never off the right edge, and opened upward when there's no room below (phones).
    const below = r.bottom + 4 + height <= innerHeight || r.top < height + 8;
    setPos({ top: below ? r.bottom + 4 : r.top - 4 - height, left: Math.max(8, Math.min(r.left, innerWidth - width - 16)) });
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Pinned to the screen (the table scrolls sideways, which would clip it), so follow the + on scroll.
    const hide = () => place();
    addEventListener('mousedown', close);
    addEventListener('scroll', hide, true);
    return () => {
      removeEventListener('mousedown', close);
      removeEventListener('scroll', hide, true);
    };
  }, [open]);
  const toggle = () => {
    place();
    setOpen((o) => !o);
  };
  return { open, setOpen, pos, box, btn, toggle };
}

/**
 * A Location cell's picker. With no city yet it's a "+" (like Tags) offering their guess first;
 * with a city, click the city to change or clear it. You pick from real cities (CitySearch).
 */
function CityPicker({ person, guess, usedCities, onSet }: { person: PersonListRow; guess: string | null; usedCities: string[]; onSet: (city: string) => void }) {
  const { open, setOpen, pos, box, btn, toggle } = usePlusPopup(Math.min(280, innerWidth - 16), 340);
  const current = person.city ?? '';
  return (
    <span className="tag-adder" ref={box}>
      {current ? (
        <button type="button" className="city-btn" ref={btn} onClick={toggle} title="Change location">
          {current}
        </button>
      ) : (
        <button type="button" className="tag-plus" ref={btn} onClick={toggle} aria-label={`Add a location for ${person.name}`} title="Add a location">
          +
        </button>
      )}
      {open && (
        <span className="tag-pop card city-pop" style={pos ?? undefined} role="dialog" aria-label={`Location for ${person.name}`}>
          <CitySearch
            current={current}
            guess={guess}
            used={usedCities}
            onCancel={() => setOpen(false)}
            onPick={(c) => {
              if (c !== current) onSet(c);
              setOpen(false);
            }}
          />
        </span>
      )}
    </span>
  );
}

/** The "+" in a Tags cell: pick a tag you've used before, or type a new one to create it. */
function TagAdder({ person, allTags, onAdd }: { person: PersonListRow; allTags: string[]; onAdd: (tag: string) => void }) {
  const { open, setOpen, pos, box, btn, toggle } = usePlusPopup();
  const [q, setQ] = useState('');
  const have = new Set(person.tags.map((t) => t.toLowerCase()));
  const query = q.trim();
  const options = allTags.filter((t) => !have.has(t.toLowerCase()) && t.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
  const exists = allTags.some((t) => t.toLowerCase() === query.toLowerCase()) || have.has(query.toLowerCase());
  const add = (t: string) => {
    onAdd(t);
    setQ('');
    setOpen(false);
  };
  return (
    <span className="tag-adder" ref={box}>
      <button
        type="button"
        className="tag-plus"
        ref={btn}
        onClick={toggle} aria-label={`Add a tag to ${person.name}`} title="Add a tag">
        +
      </button>
      {open && (
        <span className="tag-pop card" style={pos ?? undefined} role="dialog" aria-label={`Tags for ${person.name}`}>
          <input
            className="input"
            autoFocus
            placeholder="Search or create a tag…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'Enter' && query) {
                e.preventDefault();
                add(options.find((o) => o.toLowerCase() === query.toLowerCase()) ?? query);
              }
            }}
          />
          {options.map((t) => (
            <button key={t} type="button" className="tag-option" onClick={() => add(t)}>
              <TagChip tag={t} />
            </button>
          ))}
          {query && !exists && (
            <button type="button" className="tag-option create" onClick={() => add(query)}>
              + Create “{query}”
            </button>
          )}
          {!options.length && !query && <span className="small muted">Type a name to create your first tag.</span>}
        </span>
      )}
    </span>
  );
}

/** What the list looked like, so Back from a profile lands on the same page, filters and scroll. */
type View = { search: string; tag: string; circle: CircleFilter; sortKey: SortKey; sortDir: SortDir; platform: string; city: string; page: number; scrollY: number };

/** Saved per history entry (location.key): Back restores it, clicking the People tab starts fresh. */
function readView(key: string): Partial<View> {
  try {
    return JSON.parse(sessionStorage.getItem(`people-view:${key}`) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
function writeView(key: string, v: Partial<View>) {
  try {
    sessionStorage.setItem(`people-view:${key}`, JSON.stringify({ ...readView(key), ...v }));
  } catch {
    // Private mode or storage full: Back just won't remember.
  }
}

/**
 * A people list. `section` makes it the Personal or Professional page: only people of that type
 * (Both shows on each), scored with that page's own rating. The Both page lists only people who
 * are both, with each rating. Archived lists everyone archived.
 */
export function People({ archived = false, section }: { archived?: boolean; section?: Section }) {
  const kind: Rating = section === 'professional' ? 'professional' : 'personal';
  const both = section === 'both';
  const R = RATINGS[kind];
  const { db, bump, editing } = useStore();
  const { key: viewKey } = useLocation();
  const [saved] = useState(() => readView(viewKey));
  const [search, setSearch] = useState(saved.search ?? '');
  const filter: Filter = archived ? 'archived' : 'all';
  const [tag, setTag] = useState(saved.tag ?? '');
  const [circle, setCircle] = useState<CircleFilter>(saved.circle ?? 'any');
  const [sortKey, setSortKey] = useState<SortKey>(saved.sortKey ?? 'score');
  const [sortDir, setSortDir] = useState<SortDir>(saved.sortDir ?? 'desc');
  const [platform, setPlatform] = useState(saved.platform ?? '');
  const [city, setCityFilter] = useState(saved.city ?? '');
  const sortBy = (k: SortKey) => {
    setPage(0);
    if (k === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(k);
      setSortDir(DEFAULT_DIR[k] ?? 'asc');
    }
  };
  const [page, setPage] = useState(saved.page ?? 0);
  useEffect(() => writeView(viewKey, { search, tag, circle, sortKey, sortDir, platform, city, page }), [viewKey, search, tag, circle, sortKey, sortDir, platform, city, page]);
  // Layout effect so the listener is gone before the next page scrolls to the top.
  useLayoutEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => writeView(viewKey, { scrollY: window.scrollY }));
    };
    addEventListener('scroll', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', onScroll);
    };
  }, [viewKey]);
  const [selecting, setSelecting] = useState(false);
  // Drag one row onto another to merge them (on a phone: hold, then drag).
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropId, setDropId] = useState<number | null>(null);
  const [mergePair, setMergePair] = useState<{ keep: Row; drop: Row } | null>(null);
  // On a phone: press and hold a person, then drag onto another to merge them.
  const mobileList = useRef<HTMLUListElement>(null);
  const [touchGhost, setTouchGhost] = useState<{ x: number; y: number; name: string } | null>(null);
  const [merging, setMerging] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<{ el: HTMLElement; row: Row } | null>(null);

  const people = useQuery(async () => {
    const list = await listPeople(db, { status: FILTER_STATUS[filter], search, tag: tag || undefined });
    const mine = !section
      ? list
      : list.filter((p) => {
          const c = effectiveCircle(p.circle, p.sources, !!p.stage);
          return section === 'both' ? c === 'both' : inRating(c, section);
        });
    return { list: mine, scores: await loadScores(db, mine, undefined, kind), pro: section === 'both' ? await loadScores(db, mine, undefined, 'professional') : null };
  }, [filter, search, tag, section]);
  const tags = useQuery(() => allTags(db), []);
  // Cities for the filter, counting guesses too, so filtering by a city finds everyone shown there.
  const cities = useMemo(() => {
    const counts = new Map<string, { city: string; n: number }>();
    for (const p of people?.list ?? []) {
      const c = p.city || guessCity(p)?.city;
      if (!c) continue;
      const e = counts.get(c.toLowerCase()) ?? { city: c, n: 0 };
      e.n++;
      counts.set(c.toLowerCase(), e);
    }
    return [...counts.values()].sort((a, b) => b.n - a.n || a.city.localeCompare(b.city));
  }, [people]);
  // The Location column is as wide as its longest city (plus the + next to it), so a city is never
  // cut off with "…". Every row is its own grid, so the width is measured here rather than by the browser.
  const cityColWidth = useMemo(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return 200;
    const family = getComputedStyle(document.body).fontFamily;
    let widest = 0;
    for (const p of people?.list ?? []) {
      const c = p.city || guessCity(p)?.city;
      if (!c) continue;
      ctx.font = `${p.city ? '' : 'italic '}13px ${family}`;
      // A saved city is a button (8px padding); a guess has the 26px + beside it.
      widest = Math.max(widest, ctx.measureText(c).width + (p.city ? 8 : 30));
    }
    return Math.min(360, Math.max(110, Math.ceil(widest) + 6));
  }, [people]);
  const photoInfo = useQuery(() => photoStatus(db), []);
  const unlinked = useQuery(() => unlinkedPeople(db), []);
  // One column per source you've imported from, in a fixed order, so icons line up row to row.
  const sourceCols = useQuery(async () => {
    const used = new Set((await db.getAllAsync<{ source: string }>('SELECT DISTINCT source FROM sources')).map((r) => r.source));
    return [...SOURCE_ORDER.filter((s) => used.has(s)), ...[...used].filter((s) => !SOURCE_ORDER.includes(s))];
  }, []) ?? [];

  // Which columns to show (Person is always shown). Saved with your data so it sticks.
  const savedCols = useQuery(async () => {
    const v = await getSetting(db, 'people_columns');
    let cols: ColumnKey[] | null;
    try {
      cols = v ? (JSON.parse(v) as ColumnKey[]) : null;
    } catch {
      return null;
    }
    // Location became a default column after some people had already picked their columns: add it
    // to their choice once. Hiding it afterwards sticks.
    if (cols && (await getSetting(db, 'people_columns_city_added')) === null) {
      if (!cols.includes('city')) {
        const had = cols;
        cols = COLUMN_ORDER.filter((k) => k === 'city' || had.includes(k));
        await setSetting(db, 'people_columns', JSON.stringify(cols));
      }
      await setSetting(db, 'people_columns_city_added', '1');
    }
    return cols;
  }, []);
  // On the Personal and Professional pages the page already says which type everyone is, so Type is
  // hidden there unless you turn it on (remembered apart from the other columns).
  const savedTypeOnPages = useQuery(async () => (await getSetting(db, 'people_type_on_pages')) === '1', []);
  const [typeOnPages, setTypeOnPages] = useState<boolean | null>(null);
  const showTypeHere = typeOnPages ?? savedTypeOnPages ?? false;
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCols, setVisibleCols] = useState<ColumnKey[] | null>(null);
  const baseCols = visibleCols ?? savedCols ?? DEFAULT_COLUMNS;
  const colKeys = section ? COLUMN_ORDER.filter((k) => (k === 'type' ? showTypeHere : baseCols.includes(k))) : baseCols;
  const toggleCol = async (key: ColumnKey) => {
    if (section && key === 'type') {
      setTypeOnPages(!showTypeHere);
      await setSetting(db, 'people_type_on_pages', showTypeHere ? null : '1');
      return;
    }
    const next = baseCols.includes(key) ? baseCols.filter((k) => k !== key) : COLUMN_ORDER.filter((k) => k === key || baseCols.includes(k));
    setVisibleCols(next);
    await setSetting(db, 'people_columns', JSON.stringify(next));
  };

  const columns: Record<ColumnKey, Column> = {
    type: {
      label: 'Type',
      width: '120px',
      min: 110,
      sortValue: (r) => circleInfo(r.circleShown)?.label ?? null,
      render: (r) => {
        const c = circleInfo(r.circleShown);
        return (
          <button
            type="button"
            className={`pill pill-sm${c ? '' : ' unset'}${r.guessed ? ' guessed' : ''}`}
            style={c ? { background: c.color } : undefined}
            title={r.guessed ? `Guessed from ${r.sources.map((x) => SOURCE_LABELS[x] ?? x).join(', ')}. Click to set.` : 'Click to change'}
            onClick={(e) => setMenu({ el: e.currentTarget, row: r })}
          >
            {c ? c.label : '+ Type'}
          </button>
        );
      },
    },
    tags: {
      label: 'Tags',
      // Tags give up space first: one line, extra tags fade out at the edge (hover the row to see them all).
      width: 'minmax(110px, 1fr)',
      min: 110,
      sortValue: (r) => (r.tags.length ? r.tags.join(', ').toLowerCase() : null),
      render: (r) => (
        <span className="pt-tags-line" title={r.tags.length > 1 ? r.tags.join(', ') : undefined}>
          {r.tags.length > 0 && (
            <ClipFade className="pt-tag-chips">
              {r.tags.map((t) => (
                <button key={t} type="button" className="tag-btn" onClick={() => resetPaging(setTag)(t)} title={`Show everyone tagged ${t}`}>
                  <TagChip tag={t} />
                </button>
              ))}
            </ClipFade>
          )}
          <TagAdder
            person={r}
            allTags={(tags ?? []).map((t) => t.tag)}
            onAdd={async (t) => {
              await setTags(db, r.id, [...r.tags, t]);
              bump();
            }}
          />
        </span>
      ),
    },
    score: both ? {
      label: 'Scores',
      title: 'Personal (👥) and professional (💼) ratings, 0–10, sorted by their average. Faded = guessed from how much you talk. Click a score to set it yourself, or play Rank.',
      width: '190px',
      min: 180,
      render: (r) => (
        <span className="both-scores">
          {(['personal', 'professional'] as const).map((k) => {
            const s = k === 'personal' ? r : r.pro!;
            return (
              <span key={k} className="both-score" title={RATINGS[k].label}>
                <span aria-hidden>{RATINGS[k].icon}</span>
                <EditableScore
                  score={s.score}
                  title={`${RATINGS[k].label}: ${s.why}`}
                  guess={s.guess}
                  onSave={async (n) => {
                    await setScoreByHand(db, r.id, n, s.activity, k);
                    bump();
                  }}
                />
              </span>
            );
          })}
        </span>
      ),
      sortValue: (r) => (r.score + (r.pro?.score ?? r.score)) / 2,
    } : {
      label: R.score,
      title: `Your ${R.label.toLowerCase()} rating, 0–10. Faded = guessed from how much you talk. Click a score to set it yourself, or play Rank.`,
      width: '150px',
      min: 110,
      render: (r) => (
        <EditableScore
          score={r.score}
          title={r.why}
          guess={r.guess}
          onSave={async (n) => {
            await setScoreByHand(db, r.id, n, r.activity, kind);
            bump();
          }}
        />
      ),
      sortValue: (r) => r.score,
    },
    sources: {
      label: 'Connected on',
      sortValue: (r) => r.sources.length,
      // Wide enough for its icons, and never narrower than its own heading ("Connected on ↕").
      width: `${Math.max(Math.max(sourceCols.length, 1) * 28 + 8, 104)}px`,
      min: Math.max(Math.max(sourceCols.length, 1) * 28 + 8, 104),
      render: (r) => (
        <span className="source-grid" style={{ gridTemplateColumns: `repeat(${Math.max(sourceCols.length, 1)}, 26px)` }}>
          {sourceCols.map((x) => (
            <SourceIcon key={x} source={x} href={r.links[x]} missing={!r.sources.includes(x)} />
          ))}
        </span>
      ),
    },
    phone: { label: 'Phone', mobileLabel: '📞', width: '150px', min: 130, sortValue: (r) => r.phone, render: (r) => (r.phone ? <PhoneNumber phone={r.phone} name={r.name} /> : null) },
    email: { label: 'Email', mobileLabel: '✉️', width: 'minmax(160px, 1.5fr)', min: 160, sortValue: (r) => r.email?.toLowerCase() ?? null, render: (r) => (r.email ? <a href={`mailto:${r.email}`}>{r.email}</a> : null) },
    company: { label: 'Company', mobileLabel: '🏢', width: 'minmax(120px, 1.2fr)', min: 120, sortValue: (r) => r.company?.toLowerCase() ?? null, render: (r) => r.company || null },
    city: { label: 'Location', mobileLabel: '📍', width: `${cityColWidth}px`, min: cityColWidth, sortValue: (r) => r.cityShown?.toLowerCase() ?? null,
      render: (r) => (
        <span className="pt-city-line">
          {r.cityWhy && <span className="guessed-text" title={`Guessed from their ${r.cityWhy}. Press + to keep it or pick another.`}>{r.cityShown}</span>}
          <CityPicker
            person={r}
            guess={r.cityWhy ? r.cityShown : null}
            usedCities={cities.map((c) => c.city)}
            onSet={async (c) => {
              await setCity(db, [r.id], c);
              bump();
            }}
          />
        </span>
      ),
    },
    how_met: { label: 'How you met', mobileLabel: '🤝', width: 'minmax(140px, 1.5fr)', min: 140, sortValue: (r) => r.how_met?.toLowerCase() ?? null, render: (r) => r.how_met || null },
    birthday: { label: 'Birthday', mobileLabel: '🎂', width: '110px', min: 100, sortValue: (r) => (r.birthday ? r.birthday.slice(-5) : null), render: (r) => (r.birthday ? formatBirthday(r.birthday) : null) },
    last_contacted: { label: 'Last talked', mobileLabel: '💬', width: '120px', min: 110, sortValue: (r) => r.last_contacted, render: (r) => (r.last_contacted ? formatDate(r.last_contacted) : null) },
    created: { label: 'Added', mobileLabel: 'Added', width: '120px', min: 110, sortValue: (r) => r.created_at, render: (r) => formatDate(r.created_at.slice(0, 10)) },
  };
  const shownCols = COLUMN_ORDER.filter((k) => colKeys.includes(k)).map((k) => ({ key: k, ...columns[k] }));
  // Last column: Archive and Delete. Always the same width; the buttons only show while editing.
  const gridCols = ['44px', 'minmax(190px, 2.2fr)', ...shownCols.map((c) => c.width), '56px'].join(' ');
  // The narrowest the grid can be: each column's fixed width (or its minmax minimum), the 12px gaps and
  // the row's 14px right padding. Any narrower and rows overflow their background, so the table scrolls sideways instead.
  const colMin = (c: { width: string; min: number }) => Number(/^(?:minmax\()?(\d+)px/.exec(c.width)?.[1] ?? c.min);
  const tableMinWidth = 44 + 12 + 190 + shownCols.reduce((n, c) => n + colMin(c) + 12, 0) + 56 + 14;
  const filtersOn = !!tag || !!city || circle !== 'any' || !!platform;
  const needNames = useQuery(async () => (await nameReviewList(db)).length, []) ?? 0;
  const dupes = useQuery(async () => (await listDuplicates(db)).filter((p) => p.strong).length, []) ?? 0;

  const rows = useMemo(() => {
    if (!people) return null;
    const out: Row[] = people.list.map((p) => {
      const guess = inferCircle(p.sources, !!p.stage);
      const score = (s: ScoreInfo): Score => ({ score: s.score, guess: !s.placed, why: describeScoreInfo(s), activity: s.activity });
      const place = p.city ? null : guessCity(p);
      const pro = people.pro?.get(p.id);
      return { ...p, circleShown: p.circle ?? guess, guessed: !p.circle && !!guess, cityShown: p.city || place?.city || null, cityWhy: place?.why ?? null, ...score(people.scores.get(p.id)!), ...(pro ? { pro: score(pro) } : {}) };
    });
    const filtered =
      circle === 'any'
        ? out
        : circle === 'org'
          ? out.filter((r) => looksLikeOrganization(r.name, r.ig_handle ? [r.ig_handle] : []))
          : out.filter((r) => (circle === 'unset' ? !r.circleShown : r.circleShown === circle || r.circleShown === 'both'));
    if (city) {
      const c = city.toLowerCase();
      for (let i = filtered.length - 1; i >= 0; i--) if ((filtered[i].cityShown ?? '').toLowerCase() !== (c === '__none' ? '' : c)) filtered.splice(i, 1);
    }
    const list = platform ? filtered.filter((r) => r.sources.includes(platform)) : filtered;
    // Sort by the chosen column; empty values always go last; ties fall back to name.
    const value = sortKey === 'name' ? (r: Row) => r.name.toLowerCase() : sortKey === 'score' && both ? (r: Row) => (r.score + (r.pro?.score ?? r.score)) / 2 : columnSort[sortKey];
    if (value) {
      const sign = sortDir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        const x = value(a);
        const y = value(b);
        const xe = x === null || x === '';
        const ye = y === null || y === '';
        if (xe !== ye) return xe ? 1 : -1;
        const c = xe ? 0 : typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return sign * c || a.name.localeCompare(b.name);
      });
    }
    return list;
  }, [people, circle, sortKey, sortDir, city, platform, both]);

  // Swipe a row right to delete it, like email (it goes to the Recycle bin), or left to archive it:
  // still in your contacts, just out of the way. Either way a toast offers Undo.
  // Swiping left on someone already archived brings them back.
  const [undo, setUndo] = useState<{ kind: 'deleted' | 'archived' | 'unarchived'; ids: number[]; name: string } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(t);
  }, [undo]);
  const swipeAction = useRef<(row: Row, dir: 'right' | 'left') => Promise<boolean>>(async () => false);
  swipeAction.current = async (row, dir) => {
    const kind = dir === 'right' ? 'deleted' : row.status === 'archived' ? 'unarchived' : 'archived';
    try {
      if (kind === 'deleted') await deletePeople(db, [row.id]);
      else await setArchived(db, [row.id], kind === 'archived');
    } catch (e) {
      void Promise.reject(e); // let the app say "Edit mode is off" if that's why
      return false;
    }
    if (kind === 'deleted') setSelected((s) => new Set([...s].filter((id) => id !== row.id)));
    setUndo({ kind, ids: [row.id], name: row.name });
    bump();
    return true;
  };
  const undoSwipe = async () => {
    if (!undo) return;
    setUndo(null);
    if (undo.kind === 'deleted') await restoreFromTrash(db, undo.ids);
    else await setArchived(db, undo.ids, undo.kind === 'unarchived');
    bump();
  };

  // Phone drag-to-merge. Browsers don't do HTML drag-and-drop with a finger, so this is done by hand:
  // hold a row still for a moment (moving first is a normal scroll), then drag it onto someone else.
  // Native listeners because the page must not scroll while dragging (React's touch listeners are passive).
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  useEffect(() => {
    const ul = mobileList.current;
    if (!ul || selecting) return;
    const HOLD_MS = 450;
    const SLOP = 10;
    let timer = 0;
    let frame = 0;
    let start: { x: number; y: number } | null = null;
    let from: Row | null = null;
    let over: number | null = null;
    let lastY = 0;
    let justDragged = false;
    // Swipe-to-delete (right) or archive (left): a mostly sideways move, before the hold kicks in.
    let swipe: { li: HTMLElement; slide: HTMLElement; row: Row; dx: number; dir: 'right' | 'left' } | null = null;
    let swipeRow: Row | null = null;
    const SWIPE_AT = 0.4; // of the row's width
    const setSlide = (s: NonNullable<typeof swipe>, x: number, animate: boolean) => {
      s.slide.style.transition = animate ? 'transform 0.2s ease' : 'none';
      s.slide.style.transform = x ? `translateX(${x}px)` : '';
    };
    const idAt = (x: number, y: number) => {
      const li = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('.pm-row[data-person-id]');
      return li && ul.contains(li) ? Number(li.dataset.personId) : null;
    };
    const autoScroll = () => {
      if (!from) return;
      const edge = 70;
      const h = window.innerHeight;
      const dy = lastY < edge ? -(edge - lastY) / 4 : lastY > h - edge ? (lastY - (h - edge)) / 4 : 0;
      if (dy) window.scrollBy(0, dy);
      frame = requestAnimationFrame(autoScroll);
    };
    const reset = () => {
      clearTimeout(timer);
      if (swipe) {
        swipe.li.classList.remove('swiping', 'swipe-right', 'swipe-left', 'swipe-armed');
        setSlide(swipe, 0, true);
        swipe = null;
      }
      cancelAnimationFrame(frame);
      start = null;
      from = null;
      over = null;
      setDragId(null);
      setDropId(null);
      setTouchGhost(null);
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return reset();
      if (swipe) return;
      // The location picker and its search box: taps there are for picking a city.
      if ((e.target as HTMLElement).closest('.pm-city')) return;
      const t = e.touches[0];
      const id = idAt(t.clientX, t.clientY);
      const row = rowsRef.current?.find((r) => r.id === id);
      if (!row) return;
      start = { x: t.clientX, y: t.clientY };
      swipeRow = row;
      lastY = t.clientY;
      // The contact buttons on the right are for calling/texting, not dragging (swiping is fine).
      timer = window.setTimeout(() => {
        from = row;
        navigator.vibrate?.(30);
        setDragId(row.id);
        setTouchGhost({ x: start!.x, y: start!.y, name: row.name });
        frame = requestAnimationFrame(autoScroll);
      }, HOLD_MS);
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (swipe) {
        e.preventDefault();
        // Stays on the side it started; dragging back past the start just undoes the swipe.
        swipe.dx = swipe.dir === 'right' ? Math.max(0, dx) : Math.min(0, dx);
        setSlide(swipe, swipe.dx, false);
        swipe.li.classList.toggle('swipe-armed', Math.abs(swipe.dx) > swipe.li.offsetWidth * SWIPE_AT);
        return;
      }
      if (!from) {
        // Moved before the hold finished: sideways is a swipe, anything else a scroll.
        if (Math.hypot(dx, dy) > SLOP) {
          clearTimeout(timer);
          const li = ul.querySelector<HTMLElement>(`.pm-row[data-person-id="${swipeRow?.id}"]`);
          const slide = li?.querySelector<HTMLElement>('.pm-slide');
          if (Math.abs(dx) > Math.abs(dy) * 1.5 && li && slide && swipeRow) {
            e.preventDefault();
            const dir = dx > 0 ? 'right' : 'left';
            swipe = { li, slide, row: swipeRow, dx, dir };
            li.classList.add('swiping', `swipe-${dir}`);
            setSlide(swipe, dx, false);
          } else start = null;
        }
        return;
      }
      e.preventDefault();
      lastY = t.clientY;
      setTouchGhost({ x: t.clientX, y: t.clientY, name: from.name });
      const id = idAt(t.clientX, t.clientY);
      over = id !== null && id !== from.id ? id : null;
      setDropId(over);
    };
    const onEnd = (e: TouchEvent) => {
      if (swipe) {
        const s = swipe;
        swipe = null;
        start = null;
        e.preventDefault(); // no tap on the row's link after a swipe
        justDragged = true;
        setTimeout(() => (justDragged = false), 400);
        const done = () => {
          s.li.classList.remove('swiping', 'swipe-right', 'swipe-left', 'swipe-armed');
          setSlide(s, 0, false);
        };
        if (Math.abs(s.dx) <= s.li.offsetWidth * SWIPE_AT) {
          setSlide(s, 0, true);
          setTimeout(done, 200);
          return;
        }
        navigator.vibrate?.(20);
        setSlide(s, s.dir === 'right' ? s.li.offsetWidth : -s.li.offsetWidth, true);
        setTimeout(() => {
          void swipeAction.current(s.row, s.dir).then((ok) => {
            if (!ok) setSlide(s, 0, true);
            setTimeout(done, ok ? 0 : 200);
          });
        }, 180);
        return;
      }
      const dragged = from;
      const target = over;
      if (dragged) {
        e.preventDefault(); // no tap on the row's link after a drag
        justDragged = true;
        setTimeout(() => (justDragged = false), 400);
      }
      reset();
      if (dragged && target !== null) {
        const keep = rowsRef.current?.find((r) => r.id === target);
        if (keep) setMergePair({ keep, drop: dragged });
      }
    };
    const onClick = (e: MouseEvent) => {
      if (justDragged) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onMenu = (e: Event) => {
      if (start || from) e.preventDefault(); // Android's long-press menu
    };
    ul.addEventListener('touchstart', onStart, { passive: true });
    ul.addEventListener('touchmove', onMove, { passive: false });
    ul.addEventListener('touchend', onEnd, { passive: false });
    ul.addEventListener('touchcancel', reset);
    ul.addEventListener('click', onClick, true);
    ul.addEventListener('contextmenu', onMenu);
    return () => {
      reset();
      ul.removeEventListener('touchstart', onStart);
      ul.removeEventListener('touchmove', onMove);
      ul.removeEventListener('touchend', onEnd);
      ul.removeEventListener('touchcancel', reset);
      ul.removeEventListener('click', onClick, true);
      ul.removeEventListener('contextmenu', onMenu);
    };
  }, [selecting, !!rows?.length]);

  // The list loads after the first render, so scroll back once the rows are on screen.
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current || !rows) return;
    restored.current = true;
    if (saved.scrollY) window.scrollTo(0, saved.scrollY);
  }, [rows, saved]);

  const [bulkCityOpen, setBulkCityOpen] = useState(false);
  const bulkCity = async (c: string) => {
    setBulkCityOpen(false);
    await setCity(db, [...selected], c);
    setSelected(new Set());
    bump();
  };

  /** Edit mode only, so it can still be undone with Discard until you press Save. Always asks first. */
  const removePeople = async (ids: number[], label: string) => {
    if (!ids.length || !confirm(`Delete ${label}? They'll stay in the Recycle bin for 30 days in case you change your mind.`)) return;
    await deletePeople(db, ids);
    setSelected((s) => new Set([...s].filter((id) => !ids.includes(id))));
    bump();
  };

  const bulkArchive = async (archive: boolean) => {
    const n = selected.size;
    if (archive && n > 20 && !confirm(`Archive ${n.toLocaleString()} people? They'll move to the Archived tab, and you can bring them back any time.`)) return;
    await setArchived(db, [...selected], archive);
    setSelected(new Set());
    bump();
  };

  // If filters shrink the list, stay on the last page that still exists.
  const pg = Math.min(page, Math.max(0, Math.ceil((rows?.length ?? 0) / PAGE) - 1));

  const resetPaging = <T,>(fn: (v: T) => void) => (v: T) => {
    setPage(0);
    fn(v);
  };

  const pickCircle = async (c: Circle | null) => {
    if (!menu) return;
    await updatePerson(db, menu.row.id, { circle: c });
    setMenu(null);
    bump();
  };

  return (
    <div className="page page-wide people-page">
      <PageHead
        title={archived ? 'Archived' : both ? 'Personal & professional' : section ? R.label : 'People'}
        sub={
          rows ? (
            <>
              {rows.length.toLocaleString()} {rows.length === 1 ? 'person' : 'people'}
              {photoInfo && !archived && (
                <span className="desktop-only">
                  <br />
                  <PhotoIndicator withPhoto={photoInfo.withPhoto} total={photoInfo.total} updatedAt={photoInfo.updatedAt} fetchLink={false} />
                </span>
              )}
            </>
          ) : undefined
        }
      >
        {/* Phones skip these: picture fetching is a desktop job, and Rank has its own tab at the bottom. */}
        {!archived && (
          <Link className="btn secondary desktop-only" to="/photos?fetch=1" title="Get profile pictures from Gravatar and Google, then copy the rest from Instagram/LinkedIn">
            📸 Fetch pictures
          </Link>
        )}
        {dupes > 0 && (
          <Link className="btn secondary" to="/duplicates" title="The same person imported twice">
            🔗 {dupes.toLocaleString()} possible {dupes === 1 ? 'duplicate' : 'duplicates'}
          </Link>
        )}
        {needNames > 0 && (
          <Link className="btn secondary" to="/names" title="Turn usernames into First Last">
            ✨ Clean up {needNames.toLocaleString()} {needNames === 1 ? 'name' : 'names'}
          </Link>
        )}
        {!archived && !both && (
          <Link className="btn secondary desktop-only" to={R.rankPath}>
            🏆 {kind === 'personal' ? 'Rank friends' : 'Rank professional'}
          </Link>
        )}
        <button type="button" className={`btn ${selecting ? 'primary' : 'secondary'}`} onClick={() => { setSelecting((v) => !v); setSelected(new Set()); }}>
          {selecting ? 'Done selecting' : '☑ Select'}
        </button>
        <Link className="btn secondary mobile-only" to="/map">
          🗺 Map
        </Link>
        {!archived && (
          <Link className="btn primary" to="/person/new">
            + Add person
          </Link>
        )}
      </PageHead>
      {section && <RatingTabs kind={section} to={(k) => RATINGS[k].path} bothPath="/both" />}
      {both && (
        <p className="small muted">
          People who are both a friend and a professional contact, with each rating. Merge someone’s LinkedIn with their
          Instagram or Facebook and they show up here.
        </p>
      )}
      <EditControls />
      {!archived && unlinked && unlinked.length > 0 && (
        <section className="card pad row-gap chat-only">
          <span className="grow small">
            <strong>{unlinked.length.toLocaleString()} people have no contact or profile link</strong>: no phone contact, Instagram, LinkedIn,
            Facebook or Discord account, phone number or email. Most came from chats in older versions; chats no longer add people.
          </span>
          <button
            type="button"
            className="btn danger small"
            onClick={async () => {
              if (!confirm(`Remove ${unlinked.length.toLocaleString()} people with no contact or profile link, including any notes, tags or rankings on them? They'll stay in the Recycle bin for 30 days.`)) return;
              await deletePeople(db, unlinked);
              bump();
            }}
          >
            Remove them
          </button>
        </section>
      )}
      <div className="toolbar">
        <input
          type="search"
          className="input"
          placeholder="Search names, tags, @handles, companies, notes…"
          value={search}
          onChange={(e) => resetPaging(setSearch)(e.target.value)}
          aria-label="Search people"
        />
        <div className="mobile-only filter-toggle">
          <button type="button" className={`btn ${filtersOn ? 'primary' : 'secondary'} small`} aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
            ☰ Filters &amp; sort{filtersOn ? ' (on)' : ''}
          </button>
        </div>
        <div className={`filter-row${showFilters ? ' open' : ''}`}>
          <div className="row-gap selects">
            <select className="input" value={circle} onChange={(e) => resetPaging(setCircle)(e.target.value as CircleFilter)} aria-label="Personal or professional">
              {both ? (
                <option value="any">Everyone here</option>
              ) : section ? (
                <>
                  <option value="any">Everyone {section === 'personal' ? 'personal' : 'professional'}</option>
                  <option value="both">Also {section === 'personal' ? 'professional' : 'personal'} (Both)</option>
                </>
              ) : (
                <>
                  <option value="any">Personal & professional</option>
                  <option value="personal">Personal</option>
                  <option value="professional">Professional</option>
                </>
              )}
              <option value="unset">Type not set</option>
              <option value="org">Looks like an organization</option>
            </select>
            <select className="input" value={tag} onChange={(e) => resetPaging(setTag)(e.target.value)} aria-label="Tag">
              <option value="">All tags</option>
              {tags?.map((t) => (
                <option key={t.tag} value={t.tag}>
                  {t.tag} ({t.n})
                </option>
              ))}
            </select>
            <select className="input" value={city} onChange={(e) => resetPaging(setCityFilter)(e.target.value)} aria-label="City">
              <option value="">All cities</option>
              {cities?.map((c) => (
                <option key={c.city} value={c.city}>
                  {c.city} ({c.n})
                </option>
              ))}
              <option value="__none">City not set</option>
            </select>
            <details className="col-menu desktop-only">
              <summary className="btn secondary small">⚙︎ Columns</summary>
              <div className="col-menu-pop card" role="group" aria-label="Columns to show">
                <span className="small muted">Show columns</span>
                {COLUMN_ORDER.map((k) => (
                  <label key={k} className="check">
                    <input type="checkbox" checked={colKeys.includes(k)} onChange={() => toggleCol(k)} />
                    {columns[k].label}
                  </label>
                ))}
                <button type="button" className="link-btn small" onClick={() => {
                    setVisibleCols(DEFAULT_COLUMNS);
                    void setSetting(db, 'people_columns', null);
                    if (section) {
                      setTypeOnPages(false);
                      void setSetting(db, 'people_type_on_pages', null);
                    }
                  }}>
                  Reset to default
                </button>
              </div>
            </details>
            <select className="input" value={platform} onChange={(e) => resetPaging(setPlatform)(e.target.value)} aria-label="Platform">
              <option value="">All platforms</option>
              {sourceCols.map((x) => (
                <option key={x} value={x}>
                  {SOURCE_LABELS[x] ?? x}
                </option>
              ))}
            </select>
            <span className="sort-picker">
              <select
                className="input"
                value={sortKey}
                onChange={(e) => {
                  const k = e.target.value as SortKey;
                  setPage(0);
                  setSortKey(k);
                  setSortDir(DEFAULT_DIR[k] ?? 'asc');
                }}
                aria-label="Sort"
              >
                <option value="name">Sort: Name</option>
                {COLUMN_ORDER.filter((k) => columnSort[k]).map((k) => (
                  <option key={k} value={k}>
                    Sort: {columns[k].label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn secondary small" onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))} aria-label={sortDir === 'asc' ? 'Ascending, click to reverse' : 'Descending, click to reverse'} title="Reverse the order">
                {sortDir === 'asc' ? '↑' : '↓'}
              </button>
            </span>
          </div>
        </div>
      </div>

      {selecting && rows && (
        <div className="bulk-bar card" role="toolbar" aria-label="Selected people">
          <strong>{selected.size.toLocaleString()} selected</strong>
          <button type="button" className="btn ghost small" onClick={() => setSelected(new Set([...selected, ...rows.slice(pg * PAGE, (pg + 1) * PAGE).map((r) => r.id)]))}>
            Select this page
          </button>
          <button type="button" className="btn ghost small" onClick={() => setSelected(new Set(rows.map((r) => r.id)))}>
            Select all {rows.length.toLocaleString()}
          </button>
          {selected.size > 0 && (
            <button type="button" className="btn ghost small" onClick={() => setSelected(new Set())}>
              Clear
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn secondary small" disabled={!selected.size} onClick={() => setBulkCityOpen(true)}>
            📍 Set city
          </button>
          {filter === 'archived' ? (
            <button type="button" className="btn primary small" disabled={!selected.size} onClick={() => bulkArchive(false)}>
              Unarchive {selected.size || ''}
            </button>
          ) : (
            <button type="button" className="btn primary small" disabled={!selected.size} onClick={() => bulkArchive(true)}>
              Archive {selected.size || ''}
            </button>
          )}
          {editing && (
            <button
              type="button"
              className="btn danger small"
              disabled={!selected.size}
              onClick={() => removePeople([...selected], `${selected.size.toLocaleString()} ${selected.size === 1 ? 'person' : 'people'}`)}
            >
              🗑 Delete {selected.size || ''}
            </button>
          )}
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="card people-table" role="table" aria-label="People">
          <div className="pt-inner" style={{ ['--pt-cols' as string]: gridCols, ['--pt-min' as string]: `${tableMinWidth}px` }}>
            <div className="pt-row pt-head" role="row">
              <span role="columnheader" className="pt-num">#</span>
              <SortHeader label="Person" k="name" sortKey={sortKey} sortDir={sortDir} onSort={sortBy} />
              {shownCols.map((c) =>
                c.sortValue ? (
                  <SortHeader key={c.key} label={c.label} title={c.title} k={c.key} sortKey={sortKey} sortDir={sortDir} onSort={sortBy} />
                ) : (
                  <span key={c.key} role="columnheader" title={c.title}>
                    {c.label}
                  </span>
                ),
              )}
              <span role="columnheader" aria-label="Archive or delete" />
            </div>
            {rows.slice(pg * PAGE, (pg + 1) * PAGE).map((r, j) => {
              const i = pg * PAGE + j;
              const person = (
                <>
                  <Avatar name={r.name} photo={r.photo} size={36} />
                  <span className="person-name">
                    {r.name}
                    {r.nickname && <span className="nickname"> ({r.nickname})</span>}
                  </span>
                </>
              );
              return (
                <div
                  key={r.id}
                  className={`pt-row${r.status === 'archived' && !archived ? ' dim' : ''}${dragId === r.id ? ' dragging' : ''}${dropId === r.id ? ' drop-target' : ''}`}
                  role="row"
                  draggable={!selecting}
                  title={selecting ? undefined : 'Drag onto another person to merge them'}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-crm-person', String(r.id));
                    e.dataTransfer.effectAllowed = 'move';
                    setDragId(r.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDropId(null);
                  }}
                  onDragOver={(e) => {
                    if (dragId === null || dragId === r.id) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropId !== r.id) setDropId(r.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropId((d) => (d === r.id ? null : d));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = rows.find((x) => x.id === Number(e.dataTransfer.getData('application/x-crm-person')));
                    setDragId(null);
                    setDropId(null);
                    if (from && from.id !== r.id) setMergePair({ keep: r, drop: from });
                  }}
                >
                  <span className="pt-num" role="cell">{i + 1}</span>
                  {selecting ? (
                    <label className="pt-person selectable" role="cell">
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(r.id);
                          else next.delete(r.id);
                          setSelected(next);
                        }}
                        aria-label={`Select ${r.name}`}
                      />
                      {person}
                    </label>
                  ) : (
                    <Link to={`/person/${r.id}`} className="pt-person" role="cell">
                      {person}
                    </Link>
                  )}
                  {shownCols.map((c) => {
                    const v = c.render(r);
                    return (
                      <span key={c.key} role="cell" className={`pt-cell pt-${c.key}${v === null ? ' is-empty' : ''}`} data-label={c.mobileLabel}>
                        {v}
                      </span>
                    );
                  })}
                  {/* Always laid out, so turning Edit on only makes the buttons appear: nothing moves. */}
                  <span role="cell" className={`pt-cell pt-delete pt-actions${editing ? '' : ' hidden-actions'}`} aria-hidden={!editing || undefined}>
                    {/* Archive (or bring back) in one click, with Undo, like swiping left on a phone. */}
                    <button
                      type="button"
                      tabIndex={editing ? undefined : -1}
                      className="btn ghost small icon-btn archive-btn"
                      title={r.status === 'archived' ? `Unarchive ${r.name}: show them in People and Rank again` : `Archive ${r.name}: hide them from People and Rank (find them in the Archived tab)`}
                      aria-label={r.status === 'archived' ? `Unarchive ${r.name}` : `Archive ${r.name}`}
                      onClick={() => void swipeAction.current(r, 'left')}
                    >
                      {r.status === 'archived' ? '↩' : '🗄'}
                    </button>
                    <button type="button" tabIndex={editing ? undefined : -1} className="btn ghost small icon-btn" title={`Delete ${r.name}`} aria-label={`Delete ${r.name}`} onClick={() => removePeople([r.id], r.name)}>
                      🗑
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {rows && rows.length > 1 && !selecting && <p className="small muted mobile-hint">Tip: swipe a person right to delete, left to archive, or hold and drag onto another to merge.</p>}
      {rows && rows.length > 0 && (
        <ul className="card people-mobile" aria-label="People" ref={mobileList}>
          {rows.slice(pg * PAGE, (pg + 1) * PAGE).map((r, j) => {
            const code = cityCode(r.cityShown);
            const who = (
              <>
                <span className="pm-num">{pg * PAGE + j + 1}</span>
                <Avatar name={r.name} photo={r.photo} size={44} />
                <span className="pm-text">
                  <span className="pm-name">
                    {r.name}
                    {r.nickname && <span className="nickname"> ({r.nickname})</span>}
                  </span>
                </span>
                <span className="pm-score">
                  <ScoreBadge score={r.score} guess={r.guess} title={r.pro ? `Personal: ${r.why}` : r.why} />
                  {r.pro && <ScoreBadge score={r.pro.score} guess={r.pro.guess} title={`Professional: ${r.pro.why}`} />}
                </span>
                <span
                  className={`pm-city${r.city ? '' : ' guessed-text'}`}
                  title={r.cityShown ? `${r.cityShown}${r.city ? '' : ' (guessed)'}` : 'No location yet'}
                  aria-label={r.cityShown ? `Lives in ${r.cityShown}${r.city ? '' : ' (guessed)'}` : 'No location yet'}
                >
                  {code ?? '—'}
                </span>
              </>
            );
            return (
              <li
                key={r.id}
                data-person-id={r.id}
                className={`pm-row${r.status === 'archived' && !archived ? ' dim' : ''}${dragId === r.id ? ' dragging' : ''}${dropId === r.id ? ' drop-target' : ''}`}
              >
                <span className="pm-swipe-bg pm-swipe-del" aria-hidden>
                  🗑 Delete
                </span>
                <span className="pm-swipe-bg pm-swipe-arch" aria-hidden>
                  {r.status === 'archived' ? 'Unarchive' : 'Archive'} 🗄
                </span>
                <div className="pm-slide">
                  {selecting ? (
                    <label className="pm-person">
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(r.id);
                          else next.delete(r.id);
                          setSelected(next);
                        }}
                        aria-label={`Select ${r.name}`}
                      />
                      {who}
                    </label>
                  ) : (
                    <Link to={`/person/${r.id}`} className="pm-person">
                      {who}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {touchGhost && (
        <div className="touch-ghost" style={{ left: touchGhost.x, top: touchGhost.y }} aria-hidden>
          {touchGhost.name}
        </div>
      )}
      {undo && (
        <div className="edit-toast" role="status">
          <span className="grow">
            {undo.kind === 'deleted' ? 'Deleted' : undo.kind === 'archived' ? 'Archived' : 'Unarchived'} {undo.name}.
          </span>
          <button type="button" className="btn primary small" onClick={() => void undoSwipe()}>
            Undo
          </button>
          <button type="button" className="btn ghost small" onClick={() => setUndo(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      {rows && <Pager page={pg} pageSize={PAGE} count={rows.length} onChange={setPage} />}
      {rows && rows.length === 0 && <Empty>{search || tag || city || circle !== 'any' ? 'No matches.' : archived ? 'Nobody is archived.' : 'No one here yet.'}</Empty>}

      <Modal open={bulkCityOpen} title={`City for ${selected.size.toLocaleString()} ${selected.size === 1 ? 'person' : 'people'}`} onClose={() => setBulkCityOpen(false)}>
        {bulkCityOpen && <CitySearch used={cities.map((c) => c.city)} current={city && city !== '__none' ? city : null} onPick={bulkCity} onCancel={() => setBulkCityOpen(false)} />}
      </Modal>
      <Modal open={!!mergePair} title="Merge these two?" onClose={() => setMergePair(null)}>
        {mergePair && (
          <div className="stack">
            <p className="small muted">
              Everything from both is kept: blank details are filled in, notes are combined, and tags, chats, rankings and where they came from all move to one person.
            </p>
            <div className="dup-pair">
              <PersonMini p={mergePair.drop} />
              <span className="dup-and" aria-hidden>
                →
              </span>
              <PersonMini p={mergePair.keep} />
            </div>
            <MergeForm
              a={mergePair.keep}
              b={mergePair.drop}
              busy={merging}
              onMerge={async (name) => {
                setMerging(true);
                try {
                  // Keep whichever record has more on it; the name is your choice.
                  const [ka, kb] = [await getPerson(db, mergePair.keep.id), await getPerson(db, mergePair.drop.id)];
                  const keepFirst = !ka || !kb || (await richness(db, ka)) >= (await richness(db, kb));
                  const [keepId, dropId2] = keepFirst ? [mergePair.keep.id, mergePair.drop.id] : [mergePair.drop.id, mergePair.keep.id];
                  await mergePeople(db, keepId, dropId2, name);
                  setMergePair(null);
                  bump();
                } finally {
                  setMerging(false);
                }
              }}
              extra={
                <button type="button" className="btn ghost" onClick={() => setMergePair(null)}>
                  Cancel
                </button>
              }
            />
          </div>
        )}
      </Modal>

      <LabelMenu
        anchor={menu?.el ?? null}
        title={menu?.row.name}
        options={CIRCLES}
        current={menu?.row.circle ?? null}
        clearLabel={menu?.row.circle ? 'Clear (go back to the guess)' : 'Leave unset'}
        onPick={pickCircle}
        onClose={() => setMenu(null)}
      />
    </div>
  );
}

