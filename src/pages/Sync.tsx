import { useEffect, useRef, useState } from 'react';
import { fbLinksBookmarklet } from '@/lib/fbFriendLinks';
import { fbBirthdaysBookmarklet } from '@/lib/fbBirthdays';
import { Link, useSearchParams } from 'react-router';
import { cloud, useCloud } from '@/lib/cloud';
import { applyNameSuggestions, AUTO_NAMES_KEY, nameReviewList } from '@/db/names';
import { listDuplicates } from '@/db/merge';
import { PageHead, SourceBadge } from '@/components/ui';
import { getSetting, setSetting } from '@/db/people';
import { SOURCE_LABELS } from '@/lib/constants';
import { daysBetween, isoDate } from '@/lib/dates';
import { shrinkPhotos } from '@/lib/image';
import { migrate } from '@/db/schema';
import { useQuery, useStore } from '@/lib/store';
import { expandFiles } from '@/sync/files';
import { fetchGoogleContacts } from '@/sync/google';
import { ingest, type IngestResult } from '@/sync/ingest';
import { fromContactPicker, parseMany } from '@/sync/parsers';
import { isMessageEntry, parseChats } from '@/sync/messages';
import { describeChats, importChats } from '@/sync/activity';
import { applyInstagramNames, isInstagramNameEntry, parseInstagramNames } from '@/sync/igNames';
import { describeFollowSync, exportDateOf, followListKind, isUnfollowedByMeEntry, parseFollowList, recordUnfollowedByMe, syncFollowList } from '@/sync/igFollows';

type FileSource = {
  key: string;
  title: string;
  link?: string;
  linkLabel?: string;
  drop: string;
  wait: string;
  steps: string[];
  /** Optional heading over the main steps, when there's also an alternative. */
  stepsTitle?: string;
  /** A second way to do it, e.g. iCloud.com instead of the iPhone itself. */
  alt?: { title: string; link?: string; linkLabel?: string; steps: string[] };
  /** Troubleshooting, collapsed by default. */
  help?: { title: string; items: { q: string; a: string[] }[] };
};

/**
 * Facebook's export has names only. This card explains the bookmark that, clicked on your friends
 * page, saves each friend's real profile link to facebook_friend_links.json for importing here.
 */
function FacebookLinksCard() {
  const { db } = useStore();
  const link = useRef<HTMLAnchorElement>(null);
  // React won't render javascript: links, so set it directly.
  useEffect(() => {
    link.current?.setAttribute('href', fbLinksBookmarklet());
  }, []);
  const counts = useQuery(() =>
    db.getFirstAsync<{ friends: number; linked: number }>(
      `SELECT COUNT(DISTINCT person_id) AS friends,
              COUNT(DISTINCT CASE WHEN handle LIKE 'https://www.facebook.com/%' THEN person_id END) AS linked
       FROM sources WHERE source = 'facebook' AND external_id NOT LIKE 'fb-contacts:%'`,
    ),
  );
  return (
    <section className="card pad source-card">
      <header className="source-head">
        <SourceBadge source="facebook" />
        <h3 className="card-title grow">Facebook profile links</h3>
      </header>
      <span className="muted small">
        {counts && counts.friends
          ? `${counts.linked} of ${counts.friends} Facebook friends have their profile link`
          : 'Not imported yet'}
      </span>
      <p className="small">
        Facebook’s export only lists names, so their Facebook icon searches by name. This gets each friend’s real profile link
        from your friends page instead. Do it on a computer, in Chrome, Edge or Firefox.
      </p>
      <h4 className="steps-title">Once: add the bookmark</h4>
      <ol className="steps">
        <li>
          Show your bookmarks bar: press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> (<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> on a Mac).
        </li>
        <li>
          Drag this button onto the bar:{' '}
          <a ref={link} className="btn secondary small" onClick={(e) => e.preventDefault()} draggable title="Drag me to your bookmarks bar">
            🔗 Save Facebook friend links
          </a>
          {' '}(clicking it here does nothing).
        </li>
      </ol>
      <h4 className="steps-title">Each time: save and import the links</h4>
      <a className="btn secondary block" href="https://www.facebook.com/me/friends" target="_blank" rel="noreferrer">
        Open your Facebook friends list ↗
      </a>
      <ol className="steps">
        <li>Sign in to Facebook if it asks. You should see your profile’s Friends tab with “All friends”.</li>
        <li>Click 🔗 Save Facebook friend links on your bookmarks bar.</li>
        <li>A box in the bottom-right corner counts your friends while the page scrolls by itself. Leave the tab open until it finishes (about a minute per few hundred friends).</li>
        <li>It downloads facebook_friend_links.json to your Downloads folder.</li>
        <li>Come back here and drop that file in the box above (or click it and pick the file).</li>
        <li>Friends you already have get their real link, so their Facebook icon opens their profile. Do the regular Facebook export first, so people are matched with their friend dates.</li>
      </ol>
      <details className="help">
        <summary>Not working?</summary>
        <div className="help-item">
          <strong className="small">Nothing happens when I click the bookmark</strong>
          <ul className="steps">
            <li>Make sure you’re on facebook.com (not the app) and the page has finished loading, then click it again.</li>
            <li>If it opened your friends list for you, wait for it to load and click the bookmark once more.</li>
          </ul>
        </div>
        <div className="help-item">
          <strong className="small">It stopped early or found 0 friends</strong>
          <ul className="steps">
            <li>Open your profile → Friends → All friends, scroll down a little yourself, then click the bookmark again.</li>
            <li>Still 0? Facebook may have changed its page layout, and the bookmark needs updating to match.</li>
          </ul>
        </div>
        <div className="help-item">
          <strong className="small">Some people still search by name</strong>
          <ul className="steps">
            <li>Their name on Facebook changed since your export, or two friends share the exact same name. Run the regular Facebook export again, then this.</li>
          </ul>
        </div>
      </details>
    </section>
  );
}

/**
 * Facebook's export has no birthdays. This card explains the bookmark that, clicked on your
 * birthdays page, saves each friend's birthday to facebook_birthdays.json for importing here.
 */
function FacebookBirthdaysCard() {
  const { db } = useStore();
  const link = useRef<HTMLAnchorElement>(null);
  // React won't render javascript: links, so set it directly.
  useEffect(() => {
    link.current?.setAttribute('href', fbBirthdaysBookmarklet());
  }, []);
  const counts = useQuery(() =>
    db.getFirstAsync<{ friends: number; dated: number }>(
      `SELECT COUNT(DISTINCT s.person_id) AS friends,
              COUNT(DISTINCT CASE WHEN p.birthday IS NOT NULL AND p.birthday != '' THEN s.person_id END) AS dated
       FROM sources s JOIN people p ON p.id = s.person_id
       WHERE s.source = 'facebook' AND s.external_id NOT LIKE 'fb-contacts:%'`,
    ),
  );
  return (
    <section className="card pad source-card">
      <header className="source-head">
        <SourceBadge source="facebook" />
        <h3 className="card-title grow">Facebook birthdays</h3>
      </header>
      <span className="muted small">
        {counts && counts.friends ? `${counts.dated} of ${counts.friends} Facebook friends have a birthday` : 'Not imported yet'}
      </span>
      <p className="small">
        Facebook’s export has no birthdays, but your birthdays page on Facebook lists them. This saves them from there. Birthdays
        you’ve already typed in are never changed. Do it on a computer, in Chrome, Edge or Firefox, with Facebook in English.
      </p>
      <h4 className="steps-title">Once: add the bookmark</h4>
      <ol className="steps">
        <li>
          Show your bookmarks bar: press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> (<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> on a Mac).
        </li>
        <li>
          Drag this button onto the bar:{' '}
          <a ref={link} className="btn secondary small" onClick={(e) => e.preventDefault()} draggable title="Drag me to your bookmarks bar">
            🎂 Save Facebook birthdays
          </a>
          {' '}(clicking it here does nothing).
        </li>
      </ol>
      <h4 className="steps-title">Each time: save and import the birthdays</h4>
      <a className="btn secondary block" href="https://www.facebook.com/events/birthdays/" target="_blank" rel="noreferrer">
        Open your Facebook birthdays page ↗
      </a>
      <ol className="steps">
        <li>Sign in to Facebook if it asks. You should see today’s, recent and upcoming birthdays.</li>
        <li>Click 🎂 Save Facebook birthdays on your bookmarks bar.</li>
        <li>A box in the bottom-right corner counts birthdays while the page scrolls by itself through the months. Then it checks friends shown only as a photo, one by one. Leave the tab open until it finishes (a few minutes).</li>
        <li>It downloads facebook_birthdays.json to your Downloads folder.</li>
        <li>Come back here and drop that file in the box above. Do the regular Facebook export first, so birthdays go onto the people you already have.</li>
      </ol>
      <details className="help">
        <summary>Not working?</summary>
        <div className="help-item">
          <strong className="small">It found friends but few or no birthdays</strong>
          <ul className="steps">
            <li>Facebook may have changed its birthdays page, and the bookmark needs updating to match. The downloaded file shows what it saw next to each name, which is what’s needed to fix it.</li>
          </ul>
        </div>
        <div className="help-item">
          <strong className="small">Some friends are missing</strong>
          <ul className="steps">
            <li>Facebook only lists friends who share their birthday with you.</li>
            <li>A friend whose name on Facebook changed since your export, or who shares a name with another friend, may come in as a new person. Check Duplicates afterwards.</li>
          </ul>
        </div>
      </details>
    </section>
  );
}

const FILE_SOURCES: FileSource[] = [
  {
    key: 'phone',
    title: 'iPhone contacts',
    drop: 'the .vcf file',
    wait: 'Instant',
    stepsTitle: 'Easiest: straight from your iPhone (iOS 16 or later, no iCloud needed)',
    steps: [
      'Open the Contacts app and tap Lists (top left). If you only see “Contacts”, tap ‹ Lists first.',
      'Press and hold the All Contacts row itself (not a person) until a menu pops up, then tap Export → Done. No need to select anyone.',
      'Send the file to where you use this site: Save to Files (to import on the iPhone), or AirDrop / Mail it to yourself (to import on your computer).',
      'Drop the .vcf in the box above. On the iPhone, tap the box and pick the file from Files.',
      'This includes every contact on the phone, even ones saved in Gmail or Outlook, plus their photos and birthdays.',
    ],
    alt: {
      title: 'Or from iCloud.com (on a computer)',
      link: 'https://www.icloud.com/contacts/',
      linkLabel: 'Open iCloud Contacts',
      steps: [
        'Sign in with your Apple ID.',
        'Click one name in the middle list (not the card on the right), then press Ctrl+A (⌘A on Mac). There’s no Select all button: every name should highlight and the right side should say “… contacts selected”. Nothing highlighted? Click a name again and retry.',
        'Click the ⋯ button above the list → Export vCard, and drop the .vcf above.',
        'On a phone or iPad browser there’s no keyboard shortcut, so use the iPhone steps above instead.',
        'This only has the contacts your iPhone syncs to iCloud. Missing some? See below.',
      ],
    },
    help: {
      title: 'Contacts missing on iCloud.com?',
      items: [
        {
          q: 'Turn on iCloud Contacts on your iPhone',
          a: [
            'Settings → tap your name → iCloud.',
            'Under “Saved to iCloud”, tap See All (or Show All), then Contacts, and turn on Sync this iPhone (on older iOS, just switch Contacts on).',
            'If it asks what to do with contacts already on your iPhone, choose Merge.',
            'Stay on Wi-Fi for a few minutes, then refresh iCloud.com. The count at the top should match your iPhone.',
          ],
        },
        {
          q: 'Check where your contacts are saved',
          a: [
            'In the Contacts app, tap Lists. You’ll see each account (iCloud, Gmail, Outlook, “iPhone”) with how many contacts it has.',
            'Only the iCloud ones show up on iCloud.com. Gmail contacts: use “Sync with Google” on this page, or export from the iPhone (above), which includes everything.',
            'Contacts under “iPhone” are only on the phone. Turning on iCloud Contacts and choosing Merge moves them to iCloud.',
          ],
        },
        {
          q: 'Make new contacts go to iCloud',
          a: ['Settings → Apps → Contacts → Default Account → iCloud (on older iOS: Settings → Contacts → Default Account).'],
        },
        {
          q: 'Already imported an older copy?',
          a: ['Just import the new file. People you already have are matched by phone, email or name, so nobody is duplicated, and only new people are added.'],
        },
      ],
    },
  },
  {
    key: 'linkedin',
    title: 'LinkedIn',
    link: 'https://www.linkedin.com/mypreferences/d/download-my-data',
    linkLabel: 'Open LinkedIn data export',
    drop: 'the .zip',
    wait: '10 minutes to 24 hours, by email',
    steps: ['Choose the first option, “Download larger data archive” (Connections is often missing from the “Want something in particular?” list).', 'Click Request archive and enter your password.', 'When LinkedIn emails you, download the .zip (or every .zip, if it sends more than one) and drop it here.'],
  },
  {
    key: 'instagram',
    title: 'Instagram',
    link: 'https://accountscenter.instagram.com/info_and_permissions/dyi/',
    linkLabel: 'Open Instagram export',
    drop: 'the .zip',
    wait: 'Minutes to a few hours',
    steps: [
      'Download or transfer information → your account → Some of your information.',
      'Tick Followers and following, and Messages (for chat and call counts) → Download to device.',
      'Date range: All time. Format: JSON. Create files.',
      'When it’s ready, download the .zip and drop it here.',
    ],
  },
  {
    key: 'facebook',
    title: 'Facebook',
    link: 'https://accountscenter.facebook.com/info_and_permissions/dyi/',
    linkLabel: 'Open Facebook export',
    drop: 'the .zip',
    wait: 'Minutes to a few hours',
    steps: [
      'Download or transfer information → your profile → Some of your information.',
      'Tick Friends (and Messages, for chat and call counts). Optional: Personal information, for the phone contacts you once uploaded.',
      'Date range: All time. Format: JSON if you can (HTML works too). Create files.',
      'When it’s ready, download the .zip and drop it here.',
      'This export has names only, no profile links or birthdays. To get those, also do “Facebook profile links” and “Facebook birthdays” (the next cards).',
    ],
  },
  {
    key: 'discord',
    title: 'Discord',
    link: 'https://discord.com/app',
    linkLabel: 'Open Discord',
    drop: 'package.zip',
    wait: 'Usually 1–3 days, by email',
    steps: [
      'User Settings (⚙︎) → Data & Privacy → Request all of my data (tick Account, plus Messages for DM counts).',
      'When Discord emails you, download package.zip and drop it here. Your friends list comes from it.',
    ],
  },
];

const REFRESH_AFTER_DAYS = 60;

type Log = { ok: boolean; text: string; link?: { to: string; label: string } };

const describe = (r: IngestResult) =>
  `${SOURCE_LABELS[r.source]}: ${r.total} found · ${r.added} new${r.added ? (r.baseline ? ' → Older connections' : ' → Inbox') : ''} · ${r.linked} matched to people you already had` +
  (r.relabeled ? ` · ${r.relabeled} changed their username (updated)` : '') +
  (r.birthdays ? ` · ${r.birthdays} ${r.birthdays === 1 ? 'birthday' : 'birthdays'} filled in or corrected` : '') +
  (r.birthdaysCleared ? ` · ${r.birthdaysCleared} wrong ${r.birthdaysCleared === 1 ? 'birthday' : 'birthdays'} removed` : '');

/** Log line pointing to Duplicates when an import found accounts that may have been renamed. */
const renameLog = (r: IngestResult): Log[] =>
  r.maybeRenamed
    ? [{ ok: true, text: `${SOURCE_LABELS[r.source]}: ${r.maybeRenamed} ${r.maybeRenamed === 1 ? 'person' : 'people'} may have changed their name or profile link.`, link: { to: '/duplicates', label: 'Check duplicates →' } }]
    : [];

declare global {
  interface Navigator {
    contacts?: { select(props: string[], opts?: { multiple?: boolean }): Promise<{ name?: string[]; tel?: string[]; email?: string[] }[]> };
  }
}

export function Sync() {
  const { db, bump, proMode, setProMode } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<Log[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();

  const saveClientId = async (id: string) => {
    await setSetting(db, 'google_client_id', id.trim() || null);
    bump();
  };

  // A setup link from another device ("#/sync?ghrepo=…&ghtoken=…") connects this one to the same GitHub repo.
  useEffect(() => {
    const repo = params.get('ghrepo');
    const token = params.get('ghtoken');
    if (!repo || !token) return;
    setParams({}, { replace: true });
    cloud.connect(repo, token).catch((e) => alert(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const status = useQuery(async () => {
    const counts = new Map(
      (await db.getAllAsync<{ source: string; n: number }>('SELECT source, COUNT(*) AS n FROM sources GROUP BY source')).map((r) => [r.source, r.n]),
    );
    const last: Record<string, string | null> = {};
    for (const k of Object.keys(SOURCE_LABELS)) last[k] = await getSetting(db, `last_sync_${k}`);
    return { counts, last, googleClientId: (await getSetting(db, 'google_client_id')) ?? '' };
  });
  const totals = useQuery(() => db.getFirstAsync<{ people: number }>('SELECT COUNT(*) AS people FROM people'));

  const addLog = (entries: Log[]) => setLog((l) => [...entries, ...l]);

  /**
   * Instagram followers/following: save a snapshot per export and compare with the last one, so
   * we can tell who unfollowed you. Several exports dropped at once are applied oldest first.
   */
  const trackFollows = async (entries: { name: string; text: string }[]): Promise<Log[]> => {
    const out: Log[] = [];
    const byExport = new Map<string, { name: string; text: string }[]>();
    for (const e of entries) if (followListKind(e.name)) byExport.set(e.name.split(' › ')[0], [...(byExport.get(e.name.split(' › ')[0]) ?? []), e]);
    const exports = [...byExport.values()].sort((a, b) => (exportDateOf(a[0].name) ?? '').localeCompare(exportDateOf(b[0].name) ?? ''));
    for (const files of exports) {
      const date = exportDateOf(files[0].name) ?? isoDate();
      for (const kind of ['followers', 'following'] as const) {
        const lists = files.filter((e) => followListKind(e.name) === kind);
        if (!lists.length) continue;
        const r = await syncFollowList(db, kind, lists.flatMap((e) => parseFollowList(e.text)), date);
        out.push({ ok: true, text: describeFollowSync(r), link: { to: '/followers', label: 'See followers →' } });
      }
    }
    const mine = entries.filter((e) => isUnfollowedByMeEntry(e.name)).flatMap((e) => parseFollowList(e.text));
    if (mine.length) await recordUnfollowedByMe(db, mine);
    return out;
  };

  /** After an import: apply sure-thing name fixes (unless turned off) and point to the rest. */
  const cleanNames = async (): Promise<Log[]> => {
    const auto = (await getSetting(db, AUTO_NAMES_KEY)) !== '0';
    const { fixed, left } = auto ? await applyNameSuggestions(db) : { fixed: 0, left: (await nameReviewList(db)).length };
    const out: Log[] = [];
    if (fixed) out.push({ ok: true, text: `Cleaned up ${fixed.toLocaleString()} ${fixed === 1 ? 'name' : 'names'} (e.g. usernames → First Last).` });
    if (left) out.push({ ok: true, text: `${left.toLocaleString()} ${left === 1 ? 'name still needs' : 'names still need'} a look.`, link: { to: '/names', label: 'Clean up names →' } });
    const dupes = (await listDuplicates(db)).filter((p) => p.strong).length;
    if (dupes) out.push({ ok: true, text: `${dupes.toLocaleString()} ${dupes === 1 ? 'person looks' : 'people look'} like they're in here twice.`, link: { to: '/duplicates', label: 'Merge duplicates →' } });
    return out;
  };

  const importFiles = async (files: File[]) => {
    if (!db.editing) return alert('Turn on Edit mode (top of the page) to import.');
    setBusy('files');
    try {
      const { entries, notes } = await expandFiles(files);
      const chatEntries = entries.filter((e) => isMessageEntry(e.name));
      const nameEntries = entries.filter((e) => isInstagramNameEntry(e.name));
      const batch = parseMany(entries.filter((e) => !isMessageEntry(e.name) && !isInstagramNameEntry(e.name)));
      const out: Log[] = notes.map((text) => ({ ok: false, text }));
      for (const f of batch.files) if (f.error) out.push({ ok: false, text: `${f.name}: ${f.error}` });
      // Follow lists first: they spot Instagram username changes and move those people to their
      // new username, so the import below doesn't add them again as someone new.
      out.push(...(await trackFollows(entries)));
      for (const [kind, candidates] of batch.bySource) {
        const r = await ingest(db, kind, await shrinkPhotos(candidates));
        out.push({ ok: true, text: describe(r) }, ...renameLog(r));
      }
      // Real names from Close Friends / follow requests first, then chats last, so chats can match
      // the people (and names) this same import just added.
      if (nameEntries.length) {
        const named = await applyInstagramNames(db, nameEntries.flatMap((e) => parseInstagramNames(e.text)));
        if (named) out.push({ ok: true, text: `Found real names for ${named.toLocaleString()} Instagram ${named === 1 ? 'account' : 'accounts'} (from Close Friends and follow requests).` });
      }
      if (chatEntries.length) for (const r of await importChats(db, parseChats(chatEntries))) out.push({ ok: true, text: describeChats(r) });
      if (!out.length) out.push({ ok: false, text: 'Nothing to import in those files.' });
      else if (out.some((l) => l.ok)) out.push(...(await cleanNames()));
      addLog(out);
    } catch (e) {
      addLog([{ ok: false, text: e instanceof Error ? e.message : String(e) }]);
    } finally {
      setBusy(null);
      bump();
    }
  };

  const syncGoogle = async () => {
    if (!status?.googleClientId) return;
    setBusy('google');
    try {
      addLog([{ ok: true, text: describe(await ingest(db, 'google', await fetchGoogleContacts(status.googleClientId))) }, ...(await cleanNames())]);
    } catch (e) {
      addLog([{ ok: false, text: e instanceof Error ? e.message : String(e) }]);
    } finally {
      setBusy(null);
      bump();
    }
  };

  const pickContacts = async () => {
    try {
      const picked = await navigator.contacts!.select(['name', 'tel', 'email'], { multiple: true });
      if (picked.length) addLog([{ ok: true, text: describe(await ingest(db, 'phone', fromContactPicker(picked))) }, ...(await cleanNames())]);
      bump();
    } catch (e) {
      addLog([{ ok: false, text: String(e) }]);
    }
  };

  const downloadBackup = () => {
    const blob = new Blob([db.exportFile() as BlobPart], { type: 'application/x-sqlite3' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `personal-crm-backup-${isoDate()}.sqlite`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const restoreBackup = async (f: File) => {
    if (!db.editing) return alert('Turn on Edit mode (top of the page) to restore a backup.');
    if (!confirm(`Replace everything in this browser with “${f.name}”? Your current data here will be overwritten.`)) return;
    try {
      await db.importFile(new Uint8Array(await f.arrayBuffer()));
      await migrate(db); // older backups get the newer columns
      cloud.markChanged(); // and commit it to GitHub
      bump();
      alert('Backup restored.');
    } catch {
      alert("That file isn't a Personal CRM backup.");
    }
  };

  const sourceStatus = (key: string) => {
    const last = status?.last[key];
    const n = status?.counts.get(key) ?? 0;
    if (!last) return <span className="muted small">Not imported yet</span>;
    const age = daysBetween(new Date(last), new Date());
    return (
      <span className="small">
        <span className="muted">
          {n} {n === 1 ? 'person' : 'people'} · updated {age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} ago`}
        </span>
        {age >= REFRESH_AFTER_DAYS && <span className="tag">Time to refresh</span>}
      </span>
    );
  };

  return (
    <div className="page">
      <PageHead title="Import & settings" sub="Bring in everyone you know. Re-import any time; only new people land in your Inbox." />

      <section
        className={`dropzone big${dragging ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) importFiles(Array.from(e.dataTransfer.files));
        }}
      >
        <div className="drop-icon">⤓</div>
        <strong>Drop any export here</strong>
        <span className="muted small">Whole .zip files are fine, no need to unzip. You can also drop .vcf, .csv or .json files, several at once.</span>
        <div className="row-gap center">
          <button className="btn primary" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            {busy === 'files' ? 'Importing…' : 'Choose files'}
          </button>
          {navigator.contacts?.select && (
            <button className="btn secondary" onClick={pickContacts}>
              Pick from this phone's contacts
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".zip,.vcf,.vcard,.csv,.json,.html,application/zip,text/vcard,text/x-vcard,text/csv,application/json,text/html"
          onChange={(e) => {
            if (e.target.files?.length) importFiles(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
      </section>

      {log.length > 0 && (
        <ul className="import-log" aria-live="polite">
          {log.map((l, i) => (
            <li key={i} className={l.ok ? 'ok' : 'err'}>
              {l.ok ? '✓ ' : '⚠ '}
              {l.text}
              {l.link && (
                <>
                  {' '}
                  <Link to={l.link.to}>{l.link.label}</Link>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <GoogleCard
        clientId={status?.googleClientId ?? ''}
        busy={busy === 'google'}
        status={sourceStatus('google')}
        onSync={syncGoogle}
        onSaveClientId={saveClientId}
      />

      <div className="howto-grid">
        {FILE_SOURCES.flatMap((s) => [
          <section key={s.key} className="card pad source-card">
            <header className="source-head">
              <SourceBadge source={s.key} />
              <h3 className="card-title grow">{s.title}</h3>
            </header>
            {sourceStatus(s.key)}
            {s.link && (
              <a className="btn secondary block" href={s.link} target="_blank" rel="noreferrer">
                {s.linkLabel} ↗
              </a>
            )}
            {s.stepsTitle && <h4 className="steps-title">{s.stepsTitle}</h4>}
            <ol className="steps">
              {s.steps.map((st) => (
                <li key={st}>{st}</li>
              ))}
            </ol>
            {s.alt && (
              <>
                <h4 className="steps-title">{s.alt.title}</h4>
                {s.alt.link && (
                  <a className="btn ghost small" href={s.alt.link} target="_blank" rel="noreferrer">
                    {s.alt.linkLabel} ↗
                  </a>
                )}
                <ol className="steps">
                  {s.alt.steps.map((st) => (
                    <li key={st}>{st}</li>
                  ))}
                </ol>
              </>
            )}
            {s.help && (
              <details className="help">
                <summary>{s.help.title}</summary>
                {s.help.items.map((item) => (
                  <div key={item.q} className="help-item">
                    <strong className="small">{item.q}</strong>
                    <ul className="steps">
                      {item.a.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </details>
            )}
            <p className="muted small">
              Wait: {s.wait}. Then drop {s.drop} in the box above.
            </p>
          </section>,
          ...(s.key === 'facebook' ? [<FacebookLinksCard key="facebook-links" />, <FacebookBirthdaysCard key="facebook-birthdays" />] : []),
        ])}
      </div>

      <section className="card pad">
        <label className="toggle-row">
          <span>
            <span className="card-title">Professional mode</span>
            <span className="muted block">
              Adds a Pipeline board for leads and potential clients, with stages, priority, deal value, next steps and a
              lifecycle timeline for each person.
            </span>
          </span>
          <input type="checkbox" className="switch" checked={proMode} onChange={(e) => setProMode(e.target.checked)} />
        </label>
      </section>

      <section className="card pad stack">
        <h2 className="card-title">Your data</h2>
        <p className="muted">
          {totals ? `${totals.people} people. ` : ''}
          Connect GitHub below and every change is committed to your private data repo within seconds, so your phone and
          computer always show the same, latest data, and every past version is kept in the repo's history.
        </p>
        <div className="row-gap">
          <button className="btn secondary" onClick={downloadBackup}>
            Download backup
          </button>
          <button className="btn ghost" onClick={() => restoreRef.current?.click()}>
            Restore from backup…
          </button>
          <input
            ref={restoreRef}
            type="file"
            hidden
            accept=".sqlite,.db,application/x-sqlite3,application/octet-stream"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) restoreBackup(f);
              e.target.value = '';
            }}
          />
        </div>
      </section>

      <GitHubCard />
    </div>
  );
}

function GitHubCard() {
  const sync = useCloud();
  const [repo, setRepo] = useState(sync.repo || '');
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const busy = sync.status === 'syncing';
  const ago = sync.lastSync ? new Date(sync.lastSync).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null;
  const commits = sync.repo ? `https://github.com/${sync.repo}/commits` : null;

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    setErr(null);
    try {
      await cloud.connect(repo, token);
      setToken('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <section className="card pad stack drive-card">
      <header className="source-head">
        <span className="source-icon">☁</span>
        <h2 className="card-title grow">Cloud sync (GitHub)</h2>
        {sync.enabled && <span className="tag live">On</span>}
      </header>
      <p className="muted small">
        Your data is committed to a private GitHub repo a second or two after every change. Your phone and computer
        download the latest when you open or switch back to the app, and every minute while it's open. Every commit is a
        saved version, so you can always go back.
      </p>

      {sync.enabled ? (
        <>
          <div className="cloud-status small">
            {busy ? (
              <span>Syncing…</span>
            ) : sync.status === 'error' ? (
              <span className="err-text">{sync.error}</span>
            ) : (
              <span className="muted">
                {sync.pending ? 'Changes waiting to upload. ' : ''}
                {ago ? `Last synced ${ago}.` : 'Not synced yet.'} {sync.lastAction}
              </span>
            )}
          </div>
          <p className="small">
            Repo: <b>{sync.repo}</b>
            {commits && (
              <>
                {' · '}
                <a href={commits} target="_blank" rel="noreferrer">History ↗</a>
              </>
            )}
          </p>
          <div className="row-gap">
            <button className="btn primary" disabled={busy} onClick={() => void cloud.sync()}>
              {busy ? 'Syncing…' : 'Sync now'}
            </button>
            <button
              className="btn ghost small"
              onClick={() => {
                void navigator.clipboard?.writeText(cloud.setupLink());
                setCopied(true);
              }}
            >
              {copied ? 'Copied ✓' : 'Copy setup link for your phone'}
            </button>
            <button className="btn ghost small" onClick={() => confirm('Stop syncing this device? Your data stays here and on GitHub.') && cloud.disable()}>
              Turn off
            </button>
          </div>
          <p className="small muted">
            The setup link contains your GitHub token, so only send it to yourself (for example AirDrop or a note to
            yourself). Open it on your phone and it connects automatically.
          </p>
        </>
      ) : (
        <form className="stack" onSubmit={connect}>
          <ol className="steps">
            <li>
              <a href="https://github.com/new?name=personal-crm-data&visibility=private" target="_blank" rel="noreferrer">Create a <b>private</b> repo ↗</a> named{' '}
              <code>personal-crm-data</code>. Leave it empty.
            </li>
            <li>
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Create a fine-grained token ↗</a>: Repository access → <b>Only select repositories</b> →{' '}
              personal-crm-data. Permissions → <b>Contents: Read and write</b>. Set the expiration as long as you like. Generate and copy it.
            </li>
            <li>Paste both here:</li>
          </ol>
          <input className="input" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="your-username/personal-crm-data" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" />
          {err && <p className="small err-text">{err}</p>}
          <div className="row-gap">
            <button className="btn primary" type="submit" disabled={connecting || !repo.includes('/') || token.trim().length < 20}>
              {connecting ? 'Connecting…' : 'Connect and sync'}
            </button>
          </div>
          <p className="small muted">
            On your phone, use the setup link from your computer instead of typing the token. The token is stored only in
            this browser and sent only to GitHub.
          </p>
        </form>
      )}
    </section>
  );
}

function GoogleCard({ clientId, busy, status, onSync, onSaveClientId }: {
  clientId: string;
  busy: boolean;
  status: React.ReactNode;
  onSync: () => void;
  onSaveClientId: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const origin = location.origin;
  const setup = !clientId || editing;
  return (
    <section className="card pad source-card google-card">
      <header className="source-head">
        <SourceBadge source="google" />
        <h3 className="card-title grow">Gmail & Google Contacts</h3>
        <span className="tag live">Live sync</span>
      </header>
      <p className="muted small">
        Imports your saved Google Contacts and everyone you've emailed in Gmail. Read-only, straight from Google to this
        browser. Click Sync any time to pick up new people.
      </p>
      {status}
      {!setup ? (
        <div className="row-gap">
          <button className="btn primary" disabled={busy} onClick={onSync}>
            {busy ? 'Syncing…' : 'Sync with Google'}
          </button>
          <button
            className="btn ghost small"
            onClick={() => {
              setDraft(clientId);
              setEditing(true);
            }}
          >
            Change Client ID
          </button>
        </div>
      ) : (
        <details className="setup" open={!clientId}>
          <summary>One-time setup (about 5 minutes, free)</summary>
          <p className="small muted">
            Google only lets websites read contacts through your own “Client ID”. You create one once, and it stays on this
            device.
          </p>
          <ol className="steps">
            <li>
              Open the <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Google Cloud console ↗</a>, sign in with the Gmail account you want to sync, and create a project named <b>Personal CRM</b>.
            </li>
            <li>
              Turn on the <a href="https://console.cloud.google.com/apis/library/people.googleapis.com" target="_blank" rel="noreferrer">People API ↗</a> (make sure your new project is selected at the top) → <b>Enable</b>.
            </li>
            <li>
              Open <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform ↗</a> → <b>Get started</b>. App name: Personal CRM. Support email: yours. Audience: <b>External</b>. Contact email: yours. Agree and <b>Create</b>.
            </li>
            <li>
              Go to <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">Audience ↗</a> → <b>Test users</b> → <b>Add users</b> → add your own Gmail address.
            </li>
            <li>
              Go to <a href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noreferrer">Clients → Create client ↗</a>. Application type: <b>Web application</b>. Under <b>Authorized JavaScript origins</b>, add{' '}
              <code className="copy" onClick={() => navigator.clipboard?.writeText(origin)} title="Click to copy">{origin}</code>. Click <b>Create</b>.
            </li>
            <li>Copy the <b>Client ID</b> (it ends in <code>.apps.googleusercontent.com</code>) and paste it here:</li>
          </ol>
          <form
            className="row-gap"
            onSubmit={async (e) => {
              e.preventDefault();
              await onSaveClientId(draft);
              setEditing(false);
            }}
          >
            <input className="input grow" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="1234567890-abc123.apps.googleusercontent.com" spellCheck={false} />
            <button className="btn primary" type="submit" disabled={!/\.apps\.googleusercontent\.com\s*$/.test(draft)}>
              Save
            </button>
            {editing && (
              <button className="btn ghost" type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </form>
          <p className="small muted">
            When you first sync, Google will say “Google hasn't verified this app”. That's expected for your own personal
            app: click <b>Continue</b>. Google sync works at {origin}. To use it at another address too (like the live
            site on your phone), add that address to Authorized JavaScript origins as well.
          </p>
        </details>
      )}
    </section>
  );
}
