import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../src/db/schema.ts';
import { ingest } from '../src/sync/ingest.ts';
import { parseInstagram } from '../src/sync/parsers.ts';
import { importChats } from '../src/sync/activity.ts';
import { createPerson, getTags, listPeople, setTags } from '../src/db/people.ts';
import { dismissDuplicate, listDuplicates, mergePeople, splitAccounts } from '../src/db/merge.ts';
import { listRanking, logInteraction, setPlacement } from '../src/db/ranking.ts';
import { findDuplicates } from '../src/lib/duplicates.ts';

function fakeDb() {
  const d = new DatabaseSync(':memory:');
  d.exec('PRAGMA foreign_keys = ON');
  const args = (p: unknown[]) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p) as any[];
  return {
    execAsync: async (sql: string) => void d.exec(sql),
    runAsync: async (sql: string, ...p: unknown[]) => {
      const r = d.prepare(sql).run(...args(p));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getFirstAsync: async (sql: string, ...p: unknown[]) => {
      const r = d.prepare(sql).get(...args(p));
      return r ? { ...r } : null;
    },
    getAllAsync: async (sql: string, ...p: unknown[]) => d.prepare(sql).all(...args(p)).map((r) => ({ ...r })),
    withTransactionAsync: async (fn: () => Promise<void>) => {
      d.exec('BEGIN');
      try {
        await fn();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  } as any;
}

const P = (id: number, name: string, ig?: string, extra: object = {}) => ({
  id, name, email: null, phone: null,
  sources: ig ? [{ source: 'instagram', external_id: ig, handle: '@' + ig, display_name: null }] : [],
  ...extra,
});

test('finding duplicates: usernames, same names, initials, but not two different accounts', () => {
  const pairs = findDuplicates([
    P(1, 'jackiezhang26', 'jackiezhang26'),
    P(2, 'Jackie Zhang'),
    P(3, 'lydiiiaaa.lu', 'lydiiiaaa.lu'),
    P(4, 'Lydia Lu'),
    P(5, 'jsmith', 'jsmith'),
    P(6, 'John Smith'),
    P(7, 'Kevin Lee', 'kevinlee1'),
    P(8, 'Kevin Lee', 'kevin.lee.2'), // same name, different Instagram accounts â†’ weak
    P(9, 'Amy Tran'),
    P(10, 'amy tran'),
    P(11, 'Sam', undefined, { email: 'sam@x.com' }),
    P(12, 'Samuel Ortiz', undefined, { email: 'SAM@x.com' }),
  ]);
  const got = Object.fromEntries(pairs.map((p) => [`${p.a}-${p.b}`, `${p.reason}${p.strong ? '' : '?'}`]));
  assert.deepEqual(got, {
    '11-12': 'same-contact',
    '1-2': 'username',
    '9-10': 'same-name',
    '7-8': 'same-name?',
    '3-4': 'suggested?',
    '5-6': 'initial?',
  });
  assert.equal(findDuplicates([P(1, 'Jackie Zhang'), P(2, 'Jackie Zhang')], new Set(['1:2'])).length, 0);
});

test('merging keeps everything and future imports land on the kept person', async () => {
  const db = fakeDb();
  await migrate(db);
  const follower = (u: string) => ({ string_list_data: [{ value: u, href: `https://www.instagram.com/${u}`, timestamp: 1700000000 }] });
  // A contact and their chat first, the Instagram follower later: the case the import can't prevent.
  await createPerson(db, { name: 'Jackie Zhang' });
  const chat = { source: 'instagram', threadId: 'jz_999', otherName: 'Jackie Zhang', messages: 30, calls: 1, callSeconds: 600, days: [{ day: '2026-11-10', messages: 30, calls: 1, call_seconds: 600 }] } as any;
  await importChats(db, [chat]);
  await ingest(db, 'instagram', parseInstagram([follower('jackiezhang26')]));
  const all = await db.getAllAsync('SELECT id, name FROM people ORDER BY id');
  const [chatPerson, ig] = all.map((r: any) => r.id);
  await db.runAsync("UPDATE people SET notes = 'Met at UCLA', birthday = '03-14' WHERE id = ?", chatPerson);
  await db.runAsync("UPDATE people SET notes = 'Loves boba', status = 'reviewed' WHERE id = ?", ig);
  await setTags(db, ig, ['UCLA']);
  await setTags(db, chatPerson, ['ucla', 'Climbing']);
  await setPlacement(db, chatPerson, 8.5, 3);
  await setPlacement(db, ig, 6, 0, 'professional');
  await logInteraction(db, ig, '2026-11-10', 30);

  const pairs = await listDuplicates(db);
  assert.deepEqual(pairs.map((p) => [p.a, p.b, p.reason]), [[chatPerson, ig, 'username']]);

  await mergePeople(db, chatPerson, ig);
  const [p] = await db.getAllAsync('SELECT * FROM people');
  assert.equal((await db.getAllAsync('SELECT * FROM people')).length, 1);
  assert.equal(p.name, 'Jackie Zhang');
  assert.equal(p.notes, 'Met at UCLA\n\nLoves boba');
  assert.equal(p.birthday, '03-14');
  assert.equal(p.status, 'reviewed');
  assert.deepEqual((await getTags(db, chatPerson)).map((t) => t.toLowerCase()).sort(), ['climbing', 'ucla']);
  assert.equal((await listRanking(db))[0].base, 8.5);
  assert.deepEqual((await listRanking(db, 'professional')).map((r) => [r.person_id, r.base]), [[chatPerson, 6]], 'professional score moves over too');
  const act = await db.getFirstAsync('SELECT SUM(messages) m, SUM(calls) c FROM interactions WHERE person_id = ?', chatPerson);
  assert.deepEqual([act.m, act.c], [30, 2]);
  assert.equal((await listDuplicates(db)).length, 0);

  // Re-importing both exports doesn't bring the duplicate back or double-count.
  await ingest(db, 'instagram', parseInstagram([follower('jackiezhang26')]));
  await importChats(db, [chat]);
  assert.equal((await db.getAllAsync('SELECT * FROM people')).length, 1);
  const again = await db.getFirstAsync("SELECT SUM(messages) m FROM interactions WHERE person_id = ? AND source = 'instagram'", chatPerson);
  assert.equal(again.m, 30);
});

test('merging with a new name, and "not the same person" sticks', async () => {
  const db = fakeDb();
  await migrate(db);
  const a = await createPerson(db, { name: 'Amy Tran' });
  const b = await createPerson(db, { name: 'amy tran' });
  const c = await createPerson(db, { name: 'Amy Tran' });
  assert.equal((await listDuplicates(db)).length, 3);
  await dismissDuplicate(db, c, a);
  await dismissDuplicate(db, c, b);
  assert.equal((await listDuplicates(db)).length, 1);
  await mergePeople(db, b, a, 'Amy N. Tran');
  const kept = await db.getFirstAsync('SELECT name, name_ok FROM people WHERE id = ?', b);
  assert.deepEqual([kept.name, kept.name_ok], ['Amy N. Tran', 1]);
  assert.equal((await listDuplicates(db)).length, 0);
});

test('username matching avoids look-alike names', () => {
  const pairs = (u: string, name: string) => findDuplicates([P(1, u, u), P(2, name)]).map((p) => `${p.reason}${p.strong ? '' : '?'}`);
  assert.deepEqual(pairs('notarthurzhou', 'Arthur Zhou'), ['username']);
  assert.deepEqual(pairs('darren.linsta', 'Darren Lin'), ['username']);
  assert.deepEqual(pairs('nataliewucomedy', 'Natalie Wu'), ['username']);
  assert.deepEqual(pairs('kellylin', 'Kelly Li'), []);
  assert.deepEqual(pairs('senyoungkim', 'Young Kim'), []);
  const chat = findDuplicates([{ ...P(1, '_stephen007_', '_stephen007_'), sources: [{ source: 'instagram', external_id: 'chat:s_1', handle: null, display_name: 'Stephen' }] }, P(2, 'Stephen')]);
  assert.deepEqual(chat.map((p) => p.strong), [false]);
});

test('linking an Instagram account by hand', async () => {
  const { addInstagramAccount, parseInstagramUsername, listPeople } = await import('../src/db/people.ts');
  assert.equal(parseInstagramUsername('@jane.doe'), 'jane.doe');
  assert.equal(parseInstagramUsername('https://www.instagram.com/jane.doe/?hl=en'), 'jane.doe');
  assert.equal(parseInstagramUsername('instagram.com/_u/Jane_Doe'), 'Jane_Doe');
  assert.equal(parseInstagramUsername('jane doe'), null);
  const db = fakeDb();
  await migrate(db);
  const jane = await createPerson(db, { name: 'Jane Doe' });
  const bob = await createPerson(db, { name: 'Bob' });
  assert.deepEqual(await addInstagramAccount(db, jane, 'instagram.com/Jane.Doe'), { ok: true, username: 'Jane.Doe' });
  assert.equal((await listPeople(db)).find((p) => p.id === jane)!.ig_handle, 'Jane.Doe');
  const clash = await addInstagramAccount(db, bob, '@jane.doe');
  assert.equal(clash.ok, false);
  assert.equal((clash as any).otherId, jane);
  // A later Instagram import matches her instead of adding a new person.
  const follower = (u: string) => ({ string_list_data: [{ value: u, href: `https://www.instagram.com/${u}`, timestamp: 1700000000 }] });
  await ingest(db, 'instagram', parseInstagram([follower('jane.doe')]));
  assert.equal((await listPeople(db)).length, 2);
});

test('an Instagram chat attaches to its follower instead of creating a second person', async () => {
  const db = fakeDb();
  await migrate(db);
  const follower = (u: string) => ({ string_list_data: [{ value: u, href: `https://www.instagram.com/${u}`, timestamp: 1700000000 }] });
  await ingest(db, 'instagram', parseInstagram([follower('jackiezhang26'), follower('zd_77'), follower('kevinlee1'), follower('kevin.lee.2')]));
  await db.runAsync("UPDATE sources SET display_name = 'Zoe Deng' WHERE external_id = 'zd_77'"); // from Close Friends
  const chat = (threadId: string, otherName: string, n = 30) =>
    ({ source: 'instagram', threadId, otherName, messages: n, calls: 0, callSeconds: 0, days: [{ day: '2026-11-10', messages: n, calls: 0, call_seconds: 0 }] }) as any;
  const [r] = await importChats(db, [chat('jz_1', 'Jackie Zhang'), chat('zoe_2', 'Zoe Deng', 3), chat('kl_3', 'Kevin Lee')]);
  assert.equal(r.linkedToFollower, 2); // Jackie by username, Zoe by her Instagram name (even a small chat)
  assert.equal(r.created, 0); // two Kevin Lee accounts: too ambiguous, so the chat is skipped (chats never add people)
  assert.equal(r.skipped, 1);
  const names = (await db.getAllAsync('SELECT name FROM people')).map((x: any) => x.name).sort((x: string, y: string) => x.localeCompare(y));
  assert.deepEqual(names, ['jackiezhang26', 'kevin.lee.2', 'kevinlee1', 'zd_77'].sort((x, y) => x.localeCompare(y)));
  const jz = await db.getFirstAsync("SELECT SUM(i.messages) m FROM interactions i JOIN sources s ON s.person_id = i.person_id WHERE s.external_id = 'jackiezhang26'");
  assert.equal(jz.m, 30);
});

test('merge all likely: skips anyone matching more than one person', async () => {
  const { mergeAllLikely } = await import('../src/db/merge.ts');
  const db = fakeDb();
  await migrate(db);
  const follower = (u: string) => ({ string_list_data: [{ value: u, href: `https://www.instagram.com/${u}`, timestamp: 1700000000 }] });
  await ingest(db, 'instagram', parseInstagram([follower('amytran99'), follower('kevinlee1'), follower('kevin.lee.2')]));
  await createPerson(db, { name: 'Amy Tran', notes: 'Roommate' });
  await createPerson(db, { name: 'Kevin Lee' });
  const before = (await listDuplicates(db)).filter((p) => p.strong).length;
  assert.equal(before, 3);
  assert.deepEqual(await mergeAllLikely(db), { merged: 1, skipped: 2 });
  const amy = await db.getAllAsync("SELECT p.name, p.notes, s.external_id FROM people p JOIN sources s ON s.person_id = p.id WHERE p.name LIKE 'Amy%'");
  assert.deepEqual(amy.map((x: any) => [x.name, x.notes, x.external_id]), [['Amy Tran', 'Roommate', 'amytran99']]);
  assert.equal((await listDuplicates(db)).filter((p) => p.strong).length, 2); // the Kevin pairs are still there to check
});

test('people with no contact or profile link are found for removal; a typed-in phone keeps someone', async () => {
  const { unlinkedPeople, deletePeople } = await import('../src/db/people.ts');
  const db = fakeDb();
  await migrate(db);
  // Older versions created these from busy chats.
  const t = new Date().toISOString();
  const mk = async (name: string, thread: string) => {
    const id = (await db.runAsync("INSERT INTO people (name, status, created_at, updated_at) VALUES (?, 'backlog', ?, ?)", name, t, t)).lastInsertRowId;
    await db.runAsync("INSERT INTO sources (person_id, source, external_id, first_seen) VALUES (?, 'instagram', ?, ?)", id, 'chat:' + thread, t);
    return id;
  };
  const plain = await mk('Chat Only', 'c_1');
  const noted = await mk('Chat With Notes', 'c_2');
  await db.runAsync("UPDATE people SET notes = 'met at a party' WHERE id = ?", noted);
  const ranked = await mk('Chat Ranked', 'c_3');
  await setPlacement(db, ranked, 7, 2);
  const follower = await createPerson(db, { name: 'Real Follower' });
  await db.runAsync("INSERT INTO sources (person_id, source, external_id, handle, first_seen) VALUES (?, 'instagram', 'real.f', '@real.f', ?)", follower, t);
  await db.runAsync("INSERT INTO sources (person_id, source, external_id, first_seen) VALUES (?, 'instagram', 'chat:c_4', ?)", follower, t);
  const bare = await createPerson(db, { name: 'Typed In, Nothing Else' });
  const withPhone = await createPerson(db, { name: 'Typed In With Phone' });
  await db.runAsync("UPDATE people SET phone = '3105550100' WHERE id = ?", withPhone);
  const r = await unlinkedPeople(db);
  assert.deepEqual(r.sort(), [plain, noted, ranked, bare].sort());
  await deletePeople(db, r);
  assert.deepEqual((await db.getAllAsync('SELECT name FROM people ORDER BY id')).map((x: any) => x.name), ['Real Follower', 'Typed In With Phone']);
  assert.equal((await db.getFirstAsync("SELECT COUNT(*) n FROM sources WHERE external_id = 'chat:c_1'")).n, 0);
});

test('nicknames: an English name matches a legal/Chinese name, and merging two real names keeps the other as a nickname', async () => {
  const pairs = findDuplicates([
    P(1, 'Wei Zhang', undefined, { nickname: 'David' }),
    P(2, 'David Zhang', 'davidzhang99'),
    P(3, 'Xiaoming Li', undefined, { nickname: 'Sean Li' }),
    P(4, 'seanli', 'seanli'),
  ]);
  const has = (a: number, b: number) => pairs.find((p) => p.a === a && p.b === b);
  assert.equal(has(1, 2)?.strong, true);
  assert.ok(has(3, 4));

  const db = fakeDb();
  await migrate(db);
  const keep = await createPerson(db, { name: 'Wei Zhang' });
  const drop = await createPerson(db, { name: 'David Zhang' });
  await mergePeople(db, keep, drop);
  assert.deepEqual(await db.getFirstAsync('SELECT name, nickname FROM people WHERE id = ?', keep), { name: 'Wei Zhang', nickname: 'David' });

  const { listPeople } = await import('../src/db/people.ts');
  assert.deepEqual((await listPeople(db, { search: 'david' })).map((p) => p.name), ['Wei Zhang']);

  const a = await createPerson(db, { name: 'Kevin Lee' });
  const b = await createPerson(db, { name: 'Kevin Li' });
  await mergePeople(db, a, b);
  assert.equal((await db.getFirstAsync('SELECT nickname FROM people WHERE id = ?', a)).nickname, null);
});

test('Facebook friend-links file: real profile links replace the name search, matched by name', async () => {
  const { sourceLinks } = await import('../src/lib/sourceLinks.ts');
  const { getSources } = await import('../src/db/people.ts');
  const { parseFacebook, parseExportFile, parseMany, parseFacebookUrl, FB_LINKS_MARK } = await import('../src/sync/parsers.ts');
  assert.equal(parseFacebookUrl('https://m.facebook.com/jane.doe?ref=bookmarks'), 'https://www.facebook.com/jane.doe');
  assert.equal(parseFacebookUrl('facebook.com/profile.php?id=100012345678'), 'https://www.facebook.com/profile.php?id=100012345678');
  assert.equal(parseFacebookUrl('jane.doe'), null);

  const db = fakeDb();
  await migrate(db);
  await ingest(db, 'facebook', parseFacebook({ friends_v2: [{ name: 'Jane Doe', timestamp: 1600000000 }, { name: 'Bob Ng', timestamp: 1600000000 }] }));
  const jane = (await db.getFirstAsync("SELECT id FROM people WHERE name = 'Jane Doe'")).id;
  assert.match(sourceLinks(await getSources(db, jane)).facebook!, /search/);

  const file = JSON.stringify({ kind: FB_LINKS_MARK, friends: [{ name: 'Jane Doe', url: 'https://www.facebook.com/jane.doe.77' }, { name: 'Bob Ng', url: 'https://www.facebook.com/profile.php?id=42' }] });
  const r = parseExportFile('facebook_friend_links.json', file);
  assert.equal(r.kind, 'facebook');
  const res = await ingest(db, 'facebook', r.candidates);
  assert.equal(res.added, 0);
  assert.equal(res.maybeRenamed, 0);
  assert.equal((await db.getFirstAsync('SELECT COUNT(*) n FROM people')).n, 2);
  assert.equal(sourceLinks(await getSources(db, jane)).facebook, 'https://www.facebook.com/jane.doe.77');

  // Dropped together with the official export, the links still come through.
  const both = parseMany([
    { name: 'your_friends.json', text: JSON.stringify({ friends_v2: [{ name: 'Amy Tran', timestamp: 1600000000 }] }) },
    { name: 'facebook_friend_links.json', text: JSON.stringify({ kind: FB_LINKS_MARK, friends: [{ name: 'Amy Tran', url: 'https://facebook.com/amy.t' }] }) },
  ]).bySource.get('facebook')!;
  assert.deepEqual(both.map((c) => [c.handle, c.connectedOn]), [['https://www.facebook.com/amy.t', '2020-09-13']]);
});

test('Facebook birthdays page wording becomes a birthday', async () => {
  const { parseFbBirthdayText: p } = await import('../src/sync/parsers.ts');
  const saved = new Date(2026, 11, 4); // Friday, Dec 4 2026
  assert.equal(p('June Lee December 15', 'June Lee', 'December', saved), '12-15');
  assert.equal(p('Jane Doe (Dec 15)', 'Jane Doe', '', saved), '12-15');
  assert.equal(p('15 March', 'Amy', '', saved), '03-15');
  assert.equal(p('Amy 3/15', 'Amy', '', saved), '03-15');
  assert.equal(p('Today · turns 30', 'Amy', "Today's birthdays", saved), '1996-12-04');
  assert.equal(p('Tomorrow', 'Amy', 'Upcoming birthdays', saved), '12-05');
  assert.equal(p('Yesterday', 'Amy', 'Recent birthdays', saved), '12-03');
  assert.equal(p('Monday', 'Amy', 'Upcoming birthdays', saved), '12-07');
  assert.equal(p('Monday', 'Amy', 'Recent birthdays', saved), '11-30');
  assert.equal(p('January 2, turns 21', 'Amy', 'Upcoming birthdays', saved), '2006-01-02');
  assert.equal(p('Amy Chen', 'Amy Chen', '', saved), undefined);
  assert.equal(p('February 30', 'Amy', '', saved), undefined);
});

test('Facebook birthdays file fills in birthdays by name, never over one you typed', async () => {
  const { parseFacebook, parseExportFile, FB_BIRTHDAYS_MARK } = await import('../src/sync/parsers.ts');
  const db = fakeDb();
  await migrate(db);
  await ingest(db, 'facebook', parseFacebook({ friends_v2: [{ name: 'Jane Doe', timestamp: 1600000000 }, { name: 'Bob Ng', timestamp: 1600000000 }] }));
  await db.runAsync("UPDATE people SET birthday = '01-01' WHERE name = 'Bob Ng'");
  const file = JSON.stringify({
    kind: FB_BIRTHDAYS_MARK,
    saved_at: '2026-12-04T18:00:00.000Z',
    friends: [
      { name: 'Jane Doe', url: 'https://www.facebook.com/jane.doe.77', date: 'December 15', section: 'December' },
      { name: 'Bob Ng', url: 'https://www.facebook.com/bob', date: 'March 3', section: 'March' },
      { name: 'No Date', url: 'https://www.facebook.com/nodate', date: null, section: '' },
    ],
  });
  const r = parseExportFile('facebook_birthdays.json', file);
  assert.equal(r.kind, 'facebook');
  assert.equal(r.candidates.length, 2);
  const res = await ingest(db, 'facebook', r.candidates);
  assert.equal(res.added, 0);
  assert.equal(res.birthdays, 1);
  assert.equal((await db.getFirstAsync("SELECT birthday FROM people WHERE name = 'Jane Doe'")).birthday, '12-15');
  assert.equal((await db.getFirstAsync("SELECT birthday FROM people WHERE name = 'Bob Ng'")).birthday, '01-01');
  assert.throws(() => parseExportFile('facebook_birthdays.json', JSON.stringify({ kind: FB_BIRTHDAYS_MARK, friends: [{ name: 'X', date: null }] })), /no birthdays/);
});

test('Facebook birthdays: a tooltip saved under the wrong friend goes to the friend it names, and fixes the wrong date', async () => {
  const { parseFacebook, parseExportFile, FB_BIRTHDAYS_MARK } = await import('../src/sync/parsers.ts');
  const db = fakeDb();
  await migrate(db);
  const names = ['Jason Yang', 'Cindy Pang', 'Jeremy Zhang', 'Rex Gonzales', 'Sarah Liu', 'Lone Friend'];
  await ingest(db, 'facebook', parseFacebook({ friends_v2: names.map((name) => ({ name, timestamp: 1600000000 })) }));
  // What the first bookmark saved: each tooltip one friend late, a friend whose own tooltip was
  // never saved, and two friends both called Sarah Liu.
  const shifted = {
    kind: FB_BIRTHDAYS_MARK,
    saved_at: '2026-12-04T18:00:00.000Z',
    friends: [
      { name: 'Jason Yang', date: "Rahul Kayithi's Birthday is July 19", section: 'July' },
      { name: 'Cindy Pang', date: "Jason Yang's Birthday is July 19", section: 'July' },
      { name: 'Jeremy Zhang', date: "Cindy Pang's Birthday is July 20", section: 'July' },
      { name: 'Rex Gonzales', date: "Jeremy Zhang's Birthday is July 21", section: 'July' },
      { name: 'Lone Friend', date: "Rex Gonzales's Birthday is July 22", section: 'July' },
      { name: 'Sarah Liu', url: 'https://www.facebook.com/sarah.one', date: "Somebody's Birthday is May 30", section: 'May' },
      { name: 'Sarah Liu', url: 'https://www.facebook.com/sarah.two', date: "Sarah Liu's Birthday is June 25", section: 'June' },
    ],
  };
  // The wrong dates the first version put in, plus one you typed yourself.
  const wrong: Record<string, string> = { 'Jason Yang': '07-19', 'Cindy Pang': '07-19', 'Jeremy Zhang': '07-20', 'Rex Gonzales': '07-21', 'Lone Friend': '07-22', 'Sarah Liu': '05-30' };
  for (const [name, b] of Object.entries(wrong)) await db.runAsync('UPDATE people SET birthday = ? WHERE name = ?', b, name);
  await db.runAsync("UPDATE people SET birthday = '01-01' WHERE name = 'Jason Yang'");

  const res = await ingest(db, 'facebook', parseExportFile('facebook_birthdays.json', JSON.stringify(shifted)).candidates);
  const bday = async (name: string) => (await db.getFirstAsync('SELECT birthday FROM people WHERE name = ?', name)).birthday;
  assert.equal(await bday('Jeremy Zhang'), '07-21');
  assert.equal(await bday('Cindy Pang'), '07-20');
  assert.equal(await bday('Rex Gonzales'), '07-22');
  assert.equal(await bday('Jason Yang'), '01-01'); // typed by you: kept
  assert.equal(await bday('Lone Friend'), null); // their own date isn't in the file: wrong one removed
  assert.equal(await bday('Sarah Liu'), null); // two Sarah Lius: can't tell whose date is whose
  assert.equal(res.birthdays, 3);
  assert.equal(res.birthdaysCleared, 2);
});

test('the Facebook bookmarks are valid JavaScript', async () => {
  const { fbBirthdaysBookmarklet } = await import('../src/lib/fbBirthdays.ts');
  const { fbLinksBookmarklet } = await import('../src/lib/fbFriendLinks.ts');
  for (const b of [fbBirthdaysBookmarklet(), fbLinksBookmarklet()]) {
    assert.ok(b.startsWith('javascript:'));
    assert.doesNotThrow(() => new Function(decodeURIComponent(b.slice('javascript:'.length))));
  }
});

test('splitting off a wrongly merged Instagram makes it its own person again', async () => {
  const db = fakeDb();
  await migrate(db);
  await ingest(db, 'instagram', parseInstagram([{ string_list_data: [{ value: 'their.account' }] }, { string_list_data: [{ value: 'wrong.account' }] }]));
  const ids = (await db.getAllAsync('SELECT person_id, external_id FROM sources')) as { person_id: number; external_id: string }[];
  const person = ids.find((r) => r.external_id === 'their.account')!.person_id;
  const other = ids.find((r) => r.external_id === 'wrong.account')!.person_id;
  await db.runAsync("UPDATE people SET phone = '555-0100' WHERE id = ?", person);
  await db.runAsync("INSERT INTO sources (person_id, source, external_id, handle, first_seen) VALUES (?, 'linkedin', 'https://www.linkedin.com/in/someone', 'https://www.linkedin.com/in/someone', '2026-01-01')", person);
  await mergePeople(db, person, other);
  await db.runAsync("UPDATE people SET status = 'archived' WHERE id = ?", person); // archived after the bad merge
  // A chat that came along with the wrong merge.
  await db.runAsync("INSERT INTO sources (person_id, source, external_id, first_seen) VALUES (?, 'instagram', 'chat:x_1', '2026-01-01')", person);
  await db.runAsync("INSERT INTO interactions (person_id, day, source, messages) VALUES (?, '2026-02-01', 'instagram', 3)", person);

  // With another Instagram still on them, chats stay put.
  const wrong = (await db.getAllAsync("SELECT id FROM sources WHERE external_id = 'wrong.account'")) as { id: number }[];
  const n1 = await splitAccounts(db, person, wrong.map((r) => r.id), 'Someone Else');
  const where = async (ext: string) => ((await db.getFirstAsync('SELECT person_id FROM sources WHERE external_id = ?', ext)) as { person_id: number }).person_id;
  assert.equal(await where('wrong.account'), n1);
  assert.equal(await where('their.account'), person);
  assert.equal(await where('chat:x_1'), person);
  assert.equal(((await db.getFirstAsync('SELECT name, phone FROM people WHERE id = ?', n1)) as any).name, 'Someone Else');
  assert.equal(((await db.getFirstAsync('SELECT phone FROM people WHERE id = ?', person)) as any).phone, '555-0100');
  // They show up in People (and the Inbox, as someone new).
  assert.deepEqual((await listPeople(db, { status: ['new', 'backlog', 'reviewed'] })).filter((p) => p.id === n1).map((p) => [p.name, p.status]), [['Someone Else', 'new']]);
  assert.equal(((await db.getFirstAsync('SELECT status FROM people WHERE id = ?', person)) as any).status, 'backlog');
  // Not suggested as duplicates again.
  assert.ok(!(await listDuplicates(db)).some((d) => [d.a, d.b].includes(n1) && [d.a, d.b].includes(person)));

  // Splitting their last Instagram takes the Instagram chats and message history with it; LinkedIn stays.
  const real = (await db.getAllAsync("SELECT id FROM sources WHERE external_id = 'their.account'")) as { id: number }[];
  const n2 = await splitAccounts(db, person, real.map((r) => r.id), 'their.account');
  assert.equal(await where('chat:x_1'), n2);
  assert.equal(await where('https://www.linkedin.com/in/someone'), person);
  assert.equal(((await db.getFirstAsync("SELECT COUNT(*) AS n FROM interactions WHERE person_id = ?", n2)) as any).n, 1);
});

test('merging a LinkedIn with an Instagram makes them Both, even when one type was set by hand', async () => {
  const db = fakeDb();
  await migrate(db);
  const src = (id: number, source: string, ext: string) =>
    db.runAsync('INSERT INTO sources (person_id, source, external_id, first_seen) VALUES (?, ?, ?, ?)', id, source, ext, '2026-01-01');
  const circleOf = async (id: number) => (await db.getFirstAsync('SELECT circle FROM people WHERE id = ?', id)).circle;

  // Set by hand as professional, merged with an Instagram account: Both.
  const li = await createPerson(db, { name: 'Kai Ng', circle: 'professional' });
  await src(li, 'linkedin', 'kai-ng');
  const ig = await createPerson(db, { name: 'kai.ng' });
  await src(ig, 'instagram', 'kai.ng');
  await mergePeople(db, li, ig);
  assert.equal(await circleOf(li), 'both');

  // Both set by hand, different: Both.
  const a = await createPerson(db, { name: 'Ana Ruiz', circle: 'personal' });
  const b = await createPerson(db, { name: 'Ana Ruiz', circle: 'professional' });
  await mergePeople(db, a, b);
  assert.equal(await circleOf(a), 'both');

  // Same type stays; a plain phone contact doesn't change it.
  const c = await createPerson(db, { name: 'Bo Li', circle: 'personal' });
  const d = await createPerson(db, { name: 'Bo Li' });
  await src(d, 'phone', 'bo');
  await mergePeople(db, c, d);
  assert.equal(await circleOf(c), 'personal');

  // Neither set: stays unset, and the combined accounts guess Both.
  const e = await createPerson(db, { name: 'Cy Wu' });
  await src(e, 'linkedin', 'cy-wu');
  const f = await createPerson(db, { name: 'cy.wu' });
  await src(f, 'instagram', 'cy.wu');
  await mergePeople(db, e, f);
  assert.equal(await circleOf(e), null);
});
