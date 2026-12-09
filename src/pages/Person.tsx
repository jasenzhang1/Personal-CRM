import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Avatar, CAN_CALL, CallOrText, Chips, Closeness, ContactButton, EditableScore, Modal, formatPhone, SOURCE_ORDER, SourceGlyph, SourceIcon, TagInput, instagramUrl, profileLinkProps } from '@/components/ui';
import { mergePeople, splitAccounts } from '@/db/merge';
import { sourceLinks } from '@/lib/sourceLinks';
import { MergeForm } from './Duplicates';
import {
  addStageNote,
  allTags,
  getTags,
  setTags,
  createPerson,
  deletePerson,
  getPerson,
  getSources,
  getStageEvents,
  allCities,
  addSocialAccount,
  ADDABLE_NETWORKS,
  type AddableNetwork,
  removeInstagramAccount,
  setMainInstagram,
  setArchived,
  listPeople,
  setStage,
  updatePerson,
  type Person,
  type PersonListRow,
  type PersonPatch,
  type SourceRow,
  type StageEvent,
} from '@/db/people';
import { CIRCLES, CLOSENESS_LABELS, FOLLOW_UPS, PRIORITIES, RATINGS, SOURCE_LABELS, STAGES, stageInfo, type Circle, type Rating, type Stage } from '@/lib/constants';
import { formatBirthday, formatDate, isoDate, isValidBirthday } from '@/lib/dates';
import { shrinkImage } from '@/lib/image';
import { effectiveCircle, inferCircle, inRating, ratingsOf } from '@/lib/relationship';
import { guessCity } from '@/lib/location';
import { CitySearch } from '@/components/CitySearch';
import { keepName } from '@/db/names';
import { activitySummary, loadScores, logInteraction, removeRanking, setPlacement, setScoreByHand } from '@/db/ranking';
import { describeScoreInfo, type ScoreInfo } from '@/lib/ranking';
import { useQuery, useStore } from '@/lib/store';

type Form = {
  name: string; nickname: string; phone: string; email: string; bMonth: string; bDay: string; bYear: string; company: string; title: string; city: string;
  how_met: string; met_on: string; notes: string; closeness: number; follow_up: string; last_contacted: string;
  priority: string | null; deal_value: string; next_step: string; next_step_on: string;
  circle: Circle | null; photo: string | null; tags: string[];
};

const EMPTY: Form = {
  name: '', nickname: '', phone: '', email: '', bMonth: '', bDay: '', bYear: '', company: '', title: '', city: '', how_met: '', met_on: '',
  notes: '', closeness: 0, follow_up: 'none', last_contacted: '', priority: null, deal_value: '', next_step: '', next_step_on: '',
  circle: null, photo: null, tags: [],
};

function splitBirthday(b: string | null) {
  if (!b) return { bMonth: '', bDay: '', bYear: '' };
  const md = b.length === 10 ? b.slice(5) : b;
  return { bMonth: String(Number(md.slice(0, 2))), bDay: String(Number(md.slice(3, 5))), bYear: b.length === 10 ? b.slice(0, 4) : '' };
}

const toForm = (p: Person): Form => ({
  name: p.name, nickname: p.nickname ?? '', phone: p.phone ?? '', email: p.email ?? '', ...splitBirthday(p.birthday), company: p.company ?? '',
  title: p.title ?? '', city: p.city ?? '', how_met: p.how_met ?? '', met_on: p.met_on ?? '', notes: p.notes ?? '', closeness: p.closeness,
  follow_up: p.follow_up, last_contacted: p.last_contacted ?? '', priority: p.priority,
  deal_value: p.deal_value != null ? String(p.deal_value) : '', next_step: p.next_step ?? '', next_step_on: p.next_step_on ?? '',
  circle: p.circle, photo: p.photo, tags: [],
});

/** "https://www.linkedin.com/in/jane-doe-123/" → "jane-doe-123", or null for other kinds of links. */
const linkedinHandle = (url: string) => {
  const m = /linkedin\.com\/(?:in|company|school)\/([^/?#]+)/i.exec(url);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
};

const blank = (s: string) => (s.trim() ? s.trim() : null);
const pad2 = (s: string) => s.padStart(2, '0');
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'long' }));

export function PersonPage() {
  const { id: idParam } = useParams();
  const [search] = useSearchParams();
  const queue = search.get('queue') as 'new' | 'backlog' | null;
  const isNew = idParam === 'new';
  const id = isNew ? null : Number(idParam);
  const navigate = useNavigate();
  const { db, bump, proMode, editing } = useStore();

  const [person, setPerson] = useState<Person | null>(null);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [events, setEvents] = useState<StageEvent[]>([]);
  const [stage, setStageLocal] = useState<Stage | null>((search.get('stage') as Stage) ?? null);
  const [note, setNote] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    setError(null);
    if (id === null) {
      setPerson(null);
      setForm(EMPTY);
      return;
    }
    (async () => {
      const p = await getPerson(db, id);
      if (!p) return setMissing(true);
      setPerson(p);
      setForm({ ...toForm(p), tags: await getTags(db, id) });
      setStageLocal(p.stage);
      setSources(await getSources(db, id));
      setEvents(await getStageEvents(db, id));
      if (queue) {
        const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM people WHERE status = ?', queue);
        setRemaining(r?.n ?? 0);
      }
    })();
  }, [db, id, queue]);

  const tagSuggestions = useQuery(() => allTags(db), []);
  const citySuggestions = useQuery(() => allCities(db), []);
  // Which ratings they have: Personal, Professional, or both, from the type you set (or the guess).
  const ratings = ratingsOf(effectiveCircle(form.circle, [...new Set(sources.map((x) => x.source))], !!stage));
  const standing = useQuery(async () => {
    if (id === null || !person) return null;
    // Rank among everyone on that rating's page, so "#3 of 240" means the same thing here as on the Rank page.
    const all = await listPeople(db, { status: ['new', 'backlog', 'reviewed'] });
    const out: { kind: Rating; s: ScoreInfo; withScore: number }[] = [];
    for (const kind of ratings) {
      const pool = all.filter((p) => p.id !== id && inRating(effectiveCircle(p.circle, p.sources, !!p.stage), kind));
      const scores = await loadScores(db, [...pool, person], undefined, kind);
      out.push({ kind, s: scores.get(id)!, withScore: [...scores.values()].filter((s) => s.score > 0).length });
    }
    return { ratings: out, activity: await activitySummary(db, id) };
  }, [id, person, ratings.join()]);
  const [logMinutes, setLogMinutes] = useState('60');
  const [merging, setMerging] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [splitOff, setSplitOff] = useState<{ id: number; name: string } | null>(null);
  const [logDay, setLogDay] = useState(isoDate());
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const inQueue = !!queue && (person?.status === 'new' || person?.status === 'backlog');
  const showPro = proMode || !!stage;

  const birthday = (): string | null | 'invalid' => {
    if (!form.bMonth && !form.bDay && !form.bYear) return null;
    if (!form.bMonth || !form.bDay) return 'invalid';
    const md = `${pad2(form.bMonth)}-${pad2(form.bDay)}`;
    const b = form.bYear.trim() ? `${form.bYear.trim()}-${md}` : md;
    return isValidBirthday(b) ? b : 'invalid';
  };

  const save = async (andNext: boolean) => {
    if (!form.name.trim()) return setError('Please enter a name.');
    const b = birthday();
    if (b === 'invalid') return setError("That birthday isn't a real date.");
    const value = form.deal_value.trim() ? Number(form.deal_value.replace(/[$,]/g, '')) : null;
    if (value !== null && Number.isNaN(value)) return setError('Deal value should be a number.');
    setError(null);
    const patch: PersonPatch = {
      name: form.name.trim(), nickname: blank(form.nickname), phone: blank(form.phone), email: blank(form.email), birthday: b,
      company: blank(form.company), title: blank(form.title), city: blank(form.city), how_met: blank(form.how_met), met_on: blank(form.met_on),
      notes: blank(form.notes), closeness: form.closeness, follow_up: form.follow_up, last_contacted: blank(form.last_contacted),
      priority: form.priority, deal_value: value, next_step: blank(form.next_step), next_step_on: blank(form.next_step_on),
      circle: form.circle, photo: form.photo, status: 'reviewed',
    };
    let savedId = id;
    if (savedId === null) {
      savedId = await createPerson(db, { ...patch, name: patch.name! });
      if (stage) await setStage(db, savedId, stage);
    } else {
      await updatePerson(db, savedId, patch);
    }
    // A name you typed yourself is final: name cleanup won't suggest changing it.
    if (isNew || (person && patch.name !== person.name)) await keepName(db, savedId);
    await setTags(db, savedId, form.tags);
    bump();
    if (andNext && queue) return goNext(savedId);
    if (isNew) return navigate(`/person/${savedId}`, { replace: true });
    setPerson((p) => (p ? { ...p, status: 'reviewed' } : p));
    setSavedAt(Date.now());
  };

  const goNext = async (currentId: number) => {
    const next = await db.getFirstAsync<{ id: number }>(
      'SELECT id FROM people WHERE status = ? AND id != ? ORDER BY name COLLATE NOCASE LIMIT 1',
      queue, currentId,
    );
    if (next) navigate(`/person/${next.id}?queue=${queue}`, { replace: true });
    else {
      alert('All caught up 🎉 Everyone in this list has been filled in.');
      navigate('/');
    }
  };

  const skip = async () => {
    if (id === null) return;
    await updatePerson(db, id, { status: 'archived' });
    bump();
    goNext(id);
  };

  const changeStage = async (s: Stage | null) => {
    setStageLocal(s);
    if (id !== null) {
      await setStage(db, id, s);
      setEvents(await getStageEvents(db, id));
      bump();
    }
  };

  const logNote = async (e?: { preventDefault(): void }) => {
    e?.preventDefault();
    if (id === null || !note.trim()) return;
    await addStageNote(db, id, note.trim());
    setNote('');
    setEvents(await getStageEvents(db, id));
  };

  const remove = async () => {
    if (!confirm(`Delete ${form.name}? They'll stay in the Recycle bin for 30 days in case you change your mind.`)) return;
    await deletePerson(db, id!);
    bump();
    navigate(-1);
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      set('photo', await shrinkImage(file, 160));
    } catch {
      setError("Couldn't read that image. Try a JPEG or PNG.");
    }
  };

  const sourceKinds = [...new Set(sources.map((s) => s.source))];
  const guess = inferCircle(sourceKinds, !!stage);
  const cityGuess = form.city.trim() ? null : guessCity(form);
  const [pickingCity, setPickingCity] = useState(false);
  // Chat-only Instagram links have no username, so look for one that does.
  // One entry per username (main one first), with every row that carries it.
  const igAccounts: { handle: string; ids: number[] }[] = [];
  for (const s of sources) {
    if (s.source !== 'instagram' || !s.handle) continue;
    const handle = s.handle.replace(/^@/, '');
    const seen = igAccounts.find((a) => a.handle.toLowerCase() === handle.toLowerCase());
    if (seen) seen.ids.push(s.id);
    else igAccounts.push({ handle, ids: [s.id] });
  }
  const igHandle = igAccounts[0]?.handle;
  const makeMainIg = async (sourceId: number) => {
    await setMainInstagram(db, id!, sourceId);
    setSources(await getSources(db, id!));
    bump();
  };
  const removeIg = async (a: { handle: string; ids: number[] }) => {
    if (!confirm(`Remove @${a.handle} from ${form.name}? Future Instagram imports won't add it back.`)) return;
    await removeInstagramAccount(db, id!, a.ids);
    setSources(await getSources(db, id!));
    bump();
  };
  // Instagram first; LinkedIn when that's all we have.
  const linkedinUrl = sourceLinks(sources.filter((x) => x.source === 'linkedin')).linkedin ?? null;
  const fromIgChatsOnly = !igHandle && sources.some((s) => s.source === 'instagram');
  // The phone layout's big button under their name: email. Calling and texting are on their phone badge.
  const digits = form.phone.replace(/[^\d+]/g, '');
  const [callOpen, setCallOpen] = useState(false);
  const quick: [string, string, string][] = [];
  if (form.email.trim()) quick.push(['email', `mailto:${form.email.trim()}`, 'Email']);
  // Every other place they're from, after their Instagram pills (in the usual icon order).
  const otherLinks = Object.entries(sourceLinks(sources, form.phone))
    .filter(([s]) => s !== 'instagram')
    .sort(([a], [b]) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b));
  const reload = async () => {
    setSources(await getSources(db, id!));
    bump();
  };

  if (missing) return <div className="page"><p className="empty">This person no longer exists. <Link to="/personal">Back to People</Link></p></div>;

  const b = birthday();
  const days = form.bMonth ? new Date(2000, Number(form.bMonth), 0).getDate() : 31;

  return (
    <form
      className="page person-page"
      onSubmit={(e) => {
        e.preventDefault();
        save(inQueue);
      }}
      // Copy their profile picture on Instagram or LinkedIn, then Ctrl+V here (or drag it in).
      onPaste={(e) => {
        const img = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'));
        if (img) {
          e.preventDefault();
          pickPhoto(img);
        }
      }}
      onDragOver={(e) => {
        if ([...e.dataTransfer.items].some((i) => i.type.startsWith('image/'))) e.preventDefault();
      }}
      onDrop={(e) => {
        const img = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
        if (img) {
          e.preventDefault();
          pickPhoto(img);
        }
      }}
    >
      <div className="person-bar">
        <button type="button" className="btn ghost" onClick={() => navigate(-1)}>
          ← Back
        </button>
        <span className="muted">{inQueue && remaining ? `${remaining} left to fill in` : savedAt ? 'Saved ✓' : ''}</span>
        <span className="row-gap">
          {inQueue && (
            <button type="button" className="btn ghost" onClick={skip}>
              Skip
            </button>
          )}
          <button type="submit" className="btn primary">
            {inQueue ? 'Save & next →' : 'Save'}
          </button>
        </span>
      </div>
      {error && <p className="notice err" role="alert">{error}</p>}

      <header className="person-head">
        <div className="photo-edit">
          <label title="Change photo">
            <Avatar name={form.name || '?'} photo={form.photo} size={72} />
            <span className="photo-edit-badge" aria-hidden>
              📷
            </span>
            <input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} aria-label="Change photo" />
          </label>
          {editing && form.photo && (
            <button type="button" className="link-btn small" onClick={() => set('photo', null)}>
              Remove
            </button>
          )}
          {person?.photo && (
            <span className="small muted photo-date" title="When this picture was last fetched or checked">
              {person.photo_checked_at ? `Updated ${formatDate(person.photo_checked_at.slice(0, 10))}` : 'From an import'}
            </span>
          )}
        </div>
        <div className="grow">
          <input className="name-input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Name" aria-label="Name" autoFocus={isNew} />
          <input
            className="nickname-input"
            value={form.nickname}
            onChange={(e) => set('nickname', e.target.value)}
            placeholder="Also goes by… (nickname, English or Chinese name)"
            aria-label="Nickname or other name"
            title="A nickname, or their other name: an English name next to a legal or Chinese name. Search and duplicate matching use it too."
          />
          {quick.length > 0 && (
            <nav className="quick-actions mobile-only" aria-label={`Contact ${form.name}`}>
              {quick.map(([s, href, caption]) => (
                <ContactButton key={s} source={s} href={href} name={form.name} caption={caption} />
              ))}
            </nav>
          )}
          {id !== null && (
            <div className="social-row" aria-label="Their accounts">
              {igAccounts.map((a, i) => (
                <span key={a.handle} className={`social-pill ig${editing || igAccounts.length > 1 ? "" : " bare"}`}>
                  <a className="social-pill-link" {...profileLinkProps('instagram', instagramUrl(a.handle))} title={`Open @${a.handle} on Instagram`}>
                    <SourceGlyph source="instagram" size={18} />
                    <span className="social-handle">@{a.handle}</span>
                  </a>
                  {igAccounts.length > 1 &&
                    (i === 0 ? (
                      <span className="social-star on" title="Main account: opened first and used for their photo" aria-label="Main account">★</span>
                    ) : (
                      <button type="button" className="social-star" onClick={() => makeMainIg(a.ids[0])} title="Make this their main Instagram" aria-label={`Make @${a.handle} their main Instagram`}>☆</button>
                    ))}
                  {editing && <button type="button" className="social-x" onClick={() => removeIg(a)} aria-label={`Remove @${a.handle}`} title={`Remove @${a.handle}`}>×</button>}
                </span>
              ))}
              {digits && CAN_CALL && (
                <>
                  <button type="button" className="social-pill text-pill phone-pill" onClick={() => setCallOpen(true)} title={`Call or text ${form.name}`} aria-label={`Call or text ${form.name}`}>
                    <SourceGlyph source="phone" size={18} />
                    <span className="social-handle">{formatPhone(form.phone)}</span>
                  </button>
                  <CallOrText open={callOpen} number={digits} name={form.name} onClose={() => setCallOpen(false)} />
                </>
              )}
              {digits && !CAN_CALL && (
                <span className="social-pill text-pill">
                  <SourceIcon source="phone" href={`tel:${digits}`} size={18} />
                  <span className="social-handle">{formatPhone(form.phone)}</span>
                </span>
              )}
              {otherLinks.map(([s, href]) => {
                if (s === 'phone') return null;
                const handle = s === 'linkedin' && href ? linkedinHandle(href) : null;
                return handle ? (
                  <span key={s} className="social-pill text-pill">
                    <a className="social-pill-link" {...profileLinkProps('linkedin', href!)} title={`Open ${handle} on LinkedIn`}>
                      <SourceGlyph source="linkedin" size={18} />
                      <span className="social-handle">{handle}</span>
                    </a>
                  </span>
                ) : (
                  <span key={s} className="social-pill icon-only">
                    <SourceIcon source={s} href={href} size={20} />
                  </span>
                );
              })}
              <AddAccount
                personId={id}
                have={new Set(otherLinks.filter(([, href]) => href).map(([s]) => s))}
                hasInstagram={igAccounts.length > 0}
                onAdded={reload}
              />
            </div>
          )}
          {fromIgChatsOnly && <p className="small muted social-hint">They came from your Instagram chats, which don’t include usernames. Tap + to add their Instagram.</p>}
        </div>
        {id !== null && standing && (
          <div className={`score-heroes${standing.ratings.length > 1 ? ' two' : ''}`}>
            {standing.ratings.map(({ kind, s, withScore }) => (
              <div key={kind} className="score-hero">
                <span className="score-hero-label">{RATINGS[kind].score}</span>
                <EditableScore
                  score={s.score}
                  guess={!s.placed}
                  title={`${RATINGS[kind].label} rating`}
                  onSave={async (n) => {
                    await setScoreByHand(db, id, n, s.activity, kind);
                    bump();
                  }}
                />
                <Link to={`${RATINGS[kind].rankPath}?person=${id}`} className="score-hero-rank" title={s.placed ? 'Re-rank them' : 'Rank them'}>
                  <ScoreRankText s={s} of={withScore} kind={kind} />
                </Link>
              </div>
            ))}
          </div>
        )}
      </header>
      {inQueue && <p className="notice">New connection! Jot down how you met while it's fresh.</p>}
      {!form.photo && (igHandle || linkedinUrl) && (
        <p className="small muted photo-hint">
          No photo yet. Open their{' '}
          <a href={igHandle ? instagramUrl(igHandle) : linkedinUrl!} target="_blank" rel="noreferrer">
            {igHandle ? 'Instagram' : 'LinkedIn'} ↗
          </a>

          <span className="desktop-only">
            , right-click their profile picture → <strong>Copy image</strong>, then press <kbd>Ctrl</kbd>+<kbd>V</kbd> here.
          </span>
          <span className="mobile-only-inline">, save their profile picture, then tap 📷 on their photo here.</span>
        </p>
      )}

      <div className="person-grid">
        <div className="stack">
          <Card title="How you met">
            <textarea className="input" rows={3} value={form.how_met} onChange={(e) => set('how_met', e.target.value)}
              placeholder="e.g. Sat next to them at Dana's wedding; intro'd by Priya at a hackathon" autoFocus={inQueue} />
            <Field label="When you met">
              <DateInput value={form.met_on} onChange={(v) => set('met_on', v)} />
            </Field>
          </Card>
          <Card title="Things to remember">
            <textarea className="input" rows={6} value={form.notes} onChange={(e) => set('notes', e.target.value)}
              placeholder="Kids' names, favorite food, what they're working on, what you talked about…" />
          </Card>
          <Card title="Relationship">
            <Field label={`Closeness · ${CLOSENESS_LABELS[form.closeness]}`}>
              <Closeness value={form.closeness} onChange={(n) => set('closeness', n)} size={28} />
            </Field>

            <Field label="How often do you want to follow up?">
              <Chips label="Follow-up" options={FOLLOW_UPS.map((f) => ({ key: f.key as string, label: f.label }))} value={form.follow_up} onChange={(v) => set('follow_up', v)} />
            </Field>
            <Field label="Last contacted">
              <DateInput value={form.last_contacted} onChange={(v) => set('last_contacted', v)} todayLabel="Talked today" />
            </Field>
            <Field label={`Birthday${b && b !== 'invalid' ? ` · ${formatBirthday(b)}` : ''}`}>
              <div className="row-gap bday-row">
                <select className="input" value={form.bMonth} onChange={(e) => set('bMonth', e.target.value)} aria-label="Birthday month">
                  <option value="">Month</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
                <select className="input" value={form.bDay} onChange={(e) => set('bDay', e.target.value)} aria-label="Birthday day">
                  <option value="">Day</option>
                  {Array.from({ length: days }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
                <input className="input year" inputMode="numeric" maxLength={4} placeholder="Year (optional)" value={form.bYear}
                  onChange={(e) => set('bYear', e.target.value.replace(/\D/g, ''))} aria-label="Birthday year" />
              </div>
            </Field>
          </Card>
        </div>

        <div className="stack">
          {id !== null && standing && (
            <Card title={standing.ratings.length > 1 ? 'Ratings & activity' : `${RATINGS[standing.ratings[0].kind].score} & activity`}>
              {standing.ratings.map(({ kind, s }) => (
                <div key={kind} className="stack rating-block">
                  {standing.ratings.length > 1 && <strong className="small">{RATINGS[kind].icon} {RATINGS[kind].label}{s.score > 0 ? ` · ${s.score.toFixed(1)}` : ''}</strong>}
                  <div className="row-gap">
                    <Link className="btn secondary small" to={`${RATINGS[kind].rankPath}?person=${id}`}>
                      {s.placed ? 'Re-rank' : '🏆 Rank them'}
                    </Link>
                    {s.score > 0 && (
                      <button type="button" className="btn ghost small" onClick={async () => { await setPlacement(db, id, 0, s.activity, kind); bump(); }}>
                        {RATINGS[kind].zeroButton}
                      </button>
                    )}
                    {s.placed && (
                      <button type="button" className="btn ghost small" onClick={async () => { await removeRanking(db, id, kind); bump(); }}>
                        Go back to the activity guess
                      </button>
                    )}
                  </div>
                  <span className="small muted">{describeScoreInfo(s)}</span>
                </div>
              ))}
              <ActivityLine a={standing.activity} />
              <Field label="Log a call or hangout">
                <div className="row-gap log-row">
                  <select className="input" value={logMinutes} onChange={(e) => setLogMinutes(e.target.value)} aria-label="How long">
                    <option value="15">15 min</option>
                    <option value="30">30 min</option>
                    <option value="60">1 hour</option>
                    <option value="120">2 hours</option>
                    <option value="240">Half a day</option>
                    <option value="480">All day</option>
                  </select>
                  <input className="input grow" type="date" value={logDay} max={isoDate()} onChange={(e) => setLogDay(e.target.value)} aria-label="When" />
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={async () => {
                      await logInteraction(db, id, logDay || isoDate(), Number(logMinutes));
                      if (!form.last_contacted || form.last_contacted < logDay) set('last_contacted', logDay);
                      bump();
                    }}
                  >
                    Log it
                  </button>
                </div>
              </Field>
            </Card>
          )}
          <Card title="Type & tags">
            {/* Not set yet: shows the best guess as if chosen (no "guessed" label); tap another to change it. */}
            <Field label="Personal or professional?">
              <Chips
                label="Personal or professional"
                options={CIRCLES.map((c) => ({ key: c.key as string, label: c.label, color: c.color }))}
                value={form.circle ?? guess ?? 'personal'}
                onChange={async (v) => {
                  if (!v || v === (form.circle ?? guess ?? 'personal')) return;
                  const c = v as Circle;
                  set('circle', c);
                  // Saved straight away, so the right rating(s) show at the top and they move to the right page.
                  if (id !== null) {
                    await updatePerson(db, id, { circle: c });
                    bump();
                  }
                }}
              />
            </Field>
            <span className="small muted">
              On your {ratings.map((r) => RATINGS[r].label).join(' and ')} {ratings.length > 1 ? 'pages, with a rating on each' : 'page'}.
            </span>
            <Field label="Tags">
              <TagInput value={form.tags} onChange={(t) => set('tags', t)} suggestions={(tagSuggestions ?? []).map((t) => t.tag)} />
            </Field>
          </Card>
          <Card title="Contact">
            <input className="input" type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Phone" aria-label="Phone" />
            <input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="Email" aria-label="Email" />
            <button type="button" className={`input city-field${form.city ? '' : ' empty'}`} onClick={() => setPickingCity(true)} aria-label="City">
              📍 {form.city || (cityGuess ? `${cityGuess.city} (guessed)` : 'City they live in')}
            </button>
            {cityGuess && (
              <span className="small muted">
                City guessed from their {cityGuess.why}.{' '}
                <button type="button" className="link-btn small" onClick={() => set('city', cityGuess.city)}>
                  Keep {cityGuess.city}
                </button>{' '}
                or pick where they live.
              </span>
            )}
            <Modal open={pickingCity} title={`Where does ${form.name || 'this person'} live?`} onClose={() => setPickingCity(false)}>
              {pickingCity && (
                <CitySearch
                  current={form.city || null}
                  guess={cityGuess?.city}
                  used={(citySuggestions ?? []).map((c) => c.city)}
                  onCancel={() => setPickingCity(false)}
                  onPick={(c) => {
                    set('city', c);
                    setPickingCity(false);
                  }}
                />
              )}
            </Modal>
            <input className="input" value={form.company} onChange={(e) => set('company', e.target.value)} placeholder="Company" aria-label="Company" />
            <input className="input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Job title" aria-label="Job title" />
          </Card>

          {showPro ? (
            <Card title="Pipeline">
              <Field label="Stage">
                <Chips label="Stage" options={STAGES.map((s) => ({ key: s.key as string, label: s.label, color: s.color }))} value={stage} onChange={(v) => changeStage(v as Stage)} />
                {stage && <button type="button" className="link-btn small" onClick={() => changeStage(null)}>Remove from pipeline</button>}
              </Field>
              <Field label="Priority">
                <Chips label="Priority" options={PRIORITIES.map((p) => ({ key: p.key as string, label: p.label, color: p.color }))} value={form.priority}
                  onChange={(v) => set('priority', form.priority === v ? null : v)} />
              </Field>
              <Field label="Deal value ($)">
                <input className="input" inputMode="decimal" value={form.deal_value} onChange={(e) => set('deal_value', e.target.value)} placeholder="e.g. 5000" />
              </Field>
              <Field label="Next step">
                <input className="input" value={form.next_step} onChange={(e) => set('next_step', e.target.value)} placeholder="e.g. Send proposal deck" />
                <DateInput value={form.next_step_on} onChange={(v) => set('next_step_on', v)} />
              </Field>
              {id !== null && (
                <Field label="Lifecycle">
                  <div className="row-gap">
                    <input className="input grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Log an update (call, email, meeting…)"
                      onKeyDown={(e) => e.key === 'Enter' && logNote(e)} />
                    <button type="button" className="btn secondary" onClick={() => logNote()}>Log</button>
                  </div>
                  <Timeline events={events} createdAt={person?.created_at} />
                </Field>
              )}
            </Card>
          ) : (
            id !== null && (
              <button type="button" className="btn secondary" onClick={() => changeStage('lead')}>
                Track as a lead / potential client
              </button>
            )
          )}

          {id !== null && person && (
            <div className="row-gap person-manage">
              <button type="button" className="btn secondary" onClick={() => setMerging(true)}>
                🔗 Merge with someone…
              </button>
              {splitChoices(sources).length > 0 && (
                <button type="button" className="btn secondary" title="Merged by mistake? Move an account that isn't theirs onto its own person." onClick={() => setSplitting(true)}>
                  ✂ Split off an account…
                </button>
              )}
              <button
                type="button"
                className="btn secondary"
                title={person.status === 'archived' ? 'Show them in People again' : 'Hide from People, Rank and suggestions (e.g. not a real person). You can undo this.'}
                onClick={async () => {
                  await setArchived(db, [id], person.status !== 'archived');
                  const fresh = await getPerson(db, id);
                  if (fresh) setPerson(fresh);
                  bump();
                }}
              >
                {person.status === 'archived' ? '↩ Unarchive' : '🗄 Archive'}
              </button>
              <button type="button" className="btn danger" onClick={remove}>
                Delete person
              </button>
            </div>
          )}
          {splitOff && (
            <p className="notice" role="status">
              ✓ Split off into <Link to={`/person/${splitOff.id}`}>{splitOff.name} →</Link>
            </p>
          )}
          {id !== null && person && (
            <SplitDialog
              open={splitting}
              person={person}
              sources={sources}
              onClose={() => setSplitting(false)}
              onSplit={async (sourceIds, name) => {
                const newId = await splitAccounts(db, id, sourceIds, name);
                setSplitting(false);
                setSplitOff({ id: newId, name: name.trim() || 'Unnamed' });
                setSources(await getSources(db, id));
                bump();
              }}
            />
          )}
          {id !== null && person && (
            <MergeDialog
              open={merging}
              person={person}
              onClose={() => setMerging(false)}
              onMerge={async (otherId, name) => {
                await mergePeople(db, id, otherId, name);
                setMerging(false);
                // Reload this page's form with the merged details.
                const fresh = await getPerson(db, id);
                if (fresh) {
                  setPerson(fresh);
                  setForm({ ...toForm(fresh), tags: await getTags(db, id) });
                  setSources(await getSources(db, id));
                }
                bump();
              }}
            />
          )}
        </div>
      </div>
    </form>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card pad stack">
      <h2 className="card-title">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      {children}
    </div>
  );
}

function DateInput({ value, onChange, todayLabel = 'Today' }: { value: string; onChange: (v: string) => void; todayLabel?: string }) {
  return (
    <div className="row-gap">
      <input className="input grow" type="date" value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="btn secondary" onClick={() => onChange(isoDate())}>{todayLabel}</button>
    </div>
  );
}

function Timeline({ events, createdAt }: { events: StageEvent[]; createdAt?: string }) {
  return (
    <ol className="timeline">
      {events.map((e) => {
        const to = stageInfo(e.to_stage);
        const from = stageInfo(e.from_stage);
        const isMove = e.from_stage !== e.to_stage;
        return (
          <li key={e.id} style={{ ['--dot' as string]: isMove ? to?.color ?? 'var(--muted)' : 'var(--border-strong)' }}>
            <div>
              {isMove ? (to ? (from ? `${from.label} → ${to.label}` : `Added to pipeline as ${to.label}`) : 'Removed from pipeline') : e.note}
            </div>
            {isMove && e.note && <div className="muted">{e.note}</div>}
            <time className="muted small">{new Date(e.at).toLocaleString()}</time>
          </li>
        );
      })}
      {createdAt && <li className="muted small" style={{ ['--dot' as string]: 'var(--border-strong)' }}>First added {formatDate(createdAt.slice(0, 10))}</li>}
    </ol>
  );
}

function ActivityLine({ a }: { a: import('@/db/ranking').ActivitySummary }) {
  if (!a.days.length) return <span className="small muted">No chats or calls imported yet. Drop your Instagram, Facebook or Discord export (with Messages) on the Import page, or log a hangout below.</span>;
  const dur = (sec: number) => (sec >= 3600 ? `${(sec / 3600).toFixed(1)} h` : `${Math.round(sec / 60)} min`);
  const recent = [a.messages90 && `${a.messages90.toLocaleString()} messages`, a.calls90 && `${a.calls90} ${a.calls90 === 1 ? 'call / hangout' : 'calls / hangouts'} (${dur(a.callSeconds90)})`].filter(Boolean).join(', ');
  return (
    <span className="small">
      <strong>Last 90 days:</strong> {recent || 'quiet'}. <span className="muted">All time: {a.messagesAll.toLocaleString()} messages{a.callsAll ? `, ${a.callsAll} ${a.callsAll === 1 ? 'call / hangout' : 'calls / hangouts'} (${dur(a.callSecondsAll)})` : ''}{a.lastDay ? ` · last ${formatDate(a.lastDay)}` : ''}.</span>
    </span>
  );
}

function ScoreRankText({ s, of, kind }: { s: ScoreInfo; of: number; kind: Rating }) {
  if (s.score <= 0) return <span className="small">{s.placed ? RATINGS[kind].zeroState : 'No score yet'}</span>;
  return <span className="small">#{s.rank} of {of}{s.placed ? '' : ' · guessed'}</span>;
}

/** Pick someone to fold into this person. Everything of theirs moves here, then they're removed. */
/** Someone's accounts you could split off, one entry per account (rows for the same username grouped). */
function splitChoices(sources: SourceRow[]) {
  const out: { key: string; label: string; guess: string; ids: number[] }[] = [];
  for (const s of sources as (SourceRow & { display_name?: string | null })[]) {
    if (s.external_id.startsWith('chat:')) continue;
    const handle = s.handle && !/^https?:/.test(s.handle) ? s.handle : null;
    const shown = handle ?? (s.handle ? s.handle.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '') : s.display_name || s.external_id);
    const key = `${s.source}:${shown.toLowerCase()}`;
    const seen = out.find((x) => x.key === key);
    if (seen) seen.ids.push(s.id);
    else out.push({ key, label: `${SOURCE_LABELS[s.source] ?? s.source} · ${shown}`, guess: s.display_name || (handle ?? '').replace(/^@/, ''), ids: [s.id] });
  }
  return out;
}

/** Undo a wrong merge: pick the accounts that aren't this person, and they become someone of their own. */
function SplitDialog({ open, person, sources, onClose, onSplit }: { open: boolean; person: Person; sources: SourceRow[]; onClose: () => void; onSplit: (sourceIds: number[], name: string) => Promise<void> }) {
  const choices = splitChoices(sources);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [named, setNamed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = choices.filter((c) => picked.has(c.key));
  const shownName = named ? name : (chosen.find((c) => c.guess)?.guess ?? '');
  const close = () => {
    setPicked(new Set());
    setName('');
    setNamed(false);
    setError(null);
    onClose();
  };
  return (
    <Modal open={open} title={`Split off from ${person.name}`} onClose={close}>
      <div className="stack">
        <p className="small muted">
          Pick the accounts that aren't {person.name}. They become a new person of their own. Their phone, notes and everything else you typed stay here. If no{' '}
          account on that network is left here, its chats go with it too.
        </p>
        <div className="stack">
          {choices.map((c) => (
            <label key={c.key} className="check">
              <input
                type="checkbox"
                checked={picked.has(c.key)}
                onChange={(e) => setPicked((p) => {
                  const n = new Set(p);
                  if (e.target.checked) n.add(c.key);
                  else n.delete(c.key);
                  return n;
                })}
              />
              {c.label}
            </label>
          ))}
        </div>
        <label className="field">
          <span className="field-label">Their name</span>
          <input className="input" value={shownName} placeholder="Who is this?" onChange={(e) => { setName(e.target.value); setNamed(true); }} />
        </label>
        {error && <p className="small err-text" role="alert">{error}</p>}
        <div className="row-gap">
          <button
            type="button"
            className="btn primary"
            disabled={busy || !chosen.length || !shownName.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSplit(chosen.flatMap((c) => c.ids), shownName);
                setPicked(new Set());
                setName('');
                setNamed(false);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Couldn’t split that off.');
              } finally {
                setBusy(false);
              }
            }}
          >
            ✂ Split off
          </button>
          <button type="button" className="btn ghost" onClick={close}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}

function MergeDialog({ open, person, onClose, onMerge }: { open: boolean; person: Person; onClose: () => void; onMerge: (otherId: number, name: string) => Promise<void> }) {
  const { db } = useStore();
  const [search, setSearch] = useState('');
  const [other, setOther] = useState<PersonListRow | null>(null);
  const [busy, setBusy] = useState(false);
  const found = useQuery(async () => (search.trim() ? (await listPeople(db, { search: search.trim() })).filter((p) => p.id !== person.id).slice(0, 12) : []), [search, person.id]);
  const close = () => {
    setOther(null);
    setSearch('');
    onClose();
  };
  return (
    <Modal open={open} title={`Merge with ${person.name}`} onClose={close}>
      {!other ? (
        <div className="stack">
          <p className="small muted">Find the other copy of {person.name}. Everything on it (notes, tags, chats, rankings, imports) moves here.</p>
          <input className="input" type="search" autoFocus placeholder="Search by name or username…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search for the other copy" />
          <ul className="list">
            {(found ?? []).map((p) => (
              <li key={p.id} className="person-row">
                <button type="button" className="person-link pick-btn" onClick={() => setOther(p)}>
                  <Avatar name={p.name} photo={p.photo} size={32} />
                  <span className="person-text">
                    <span className="person-name">{p.name}</span>
                    <span className="person-sub">{[p.how_met, p.company, p.email].filter(Boolean)[0] ?? ''}</span>
                  </span>
                </button>
                <span className="badges">{p.sources.map((s) => <SourceIcon key={s} source={s} href={p.links[s]} />)}</span>
              </li>
            ))}
          </ul>
          {search.trim() && found && !found.length && <p className="small muted">No one by that name.</p>}
        </div>
      ) : (
        <div className="stack">
          <p className="small">
            Merge <strong>{other.name}</strong> into <strong>{person.name}</strong>. Nothing is lost: blank details are filled in, notes are combined, and tags, chats and
            rankings move over.
          </p>
          <MergeForm
            a={person}
            b={other}
            busy={busy}
            onMerge={async (name) => {
              setBusy(true);
              try {
                await onMerge(other.id, name);
                setOther(null);
                setSearch('');
              } finally {
                setBusy(false);
              }
            }}
            extra={
              <button type="button" className="btn ghost" onClick={() => setOther(null)}>
                Pick someone else
              </button>
            }
          />
        </div>
      )}
    </Modal>
  );
}

const ADD_HINTS: Record<AddableNetwork, [string, string]> = {
  instagram: ['Instagram', 'jane.doe or instagram.com/jane.doe'],
  linkedin: ['LinkedIn', 'linkedin.com/in/jane-doe'],
  facebook: ['Facebook', 'facebook.com/jane.doe'],
  discord: ['Discord', 'Discord username or user ID'],
};

/**
 * The "+" at the end of the social row: pick a network they're not linked on yet (Instagram can
 * always take another), then paste their profile link or type their username.
 */
function AddAccount({ personId, have, hasInstagram, onAdded }: { personId: number; have: Set<string>; hasInstagram: boolean; onAdded: () => void }) {
  const { db } = useStore();
  const [menu, setMenu] = useState(false);
  const [network, setNetwork] = useState<AddableNetwork | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [menu]);
  const choices = ADDABLE_NETWORKS.filter((n) => n === 'instagram' || !have.has(n));
  const close = () => {
    setNetwork(null);
    setValue('');
    setError(null);
  };
  const save = async () => {
    if (!network) return;
    const r = await addSocialAccount(db, personId, network, value);
    if (!r.ok) return setError(r.error);
    close();
    onAdded();
  };
  return (
    <>
      <span className="social-add" ref={ref}>
        <button
          type="button"
          className="social-pill social-plus"
          onClick={() => setMenu((m) => !m)}
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-label="Add another account"
          title="Add another account"
        >
          +
        </button>
        {menu && (
          <span className="social-menu card" role="menu">
            {choices.map((n) => (
              <button
                key={n}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  setNetwork(n);
                  setError(null);
                }}
              >
                <SourceGlyph source={n} size={18} />
                {n === 'instagram' && hasInstagram ? 'Another Instagram' : ADD_HINTS[n][0]}
              </button>
            ))}
          </span>
        )}
      </span>
      {network && <AddAccountForm network={network} value={value} setValue={setValue} error={error} onSave={save} onCancel={close} />}
    </>
  );
}

function AddAccountForm({ network, value, setValue, error, onSave, onCancel }: { network: AddableNetwork; value: string; setValue: (v: string) => void; error: string | null; onSave: () => void; onCancel: () => void }) {
  const [name, placeholder] = ADD_HINTS[network];
  // Not a <form>: this sits inside the page's edit form.
  return (
    <span className="ig-add-form social-add-form">
      <SourceGlyph source={network} size={20} />
      <input
        className="input"
        autoFocus
        placeholder={placeholder}
        aria-label={`Their ${name} username or profile link`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onSave();
          }
          if (e.key === 'Escape') onCancel();
        }}
      />
      <button type="button" className="btn secondary small" onClick={onSave} disabled={!value.trim()}>
        Add
      </button>
      <button type="button" className="btn ghost small" onClick={onCancel}>
        Cancel
      </button>
      {error && <span className="small err-text" role="alert">{error}</span>}
    </span>
  );
}
