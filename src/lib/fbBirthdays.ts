/**
 * "Save Facebook birthdays" bookmark.
 *
 * Facebook's "Download your information" has no friends' birthdays (that export was dropped in
 * 2019). Your birthdays page on facebook.com still lists them, so this bookmark (clicked by you, in
 * your own signed-in browser, on that page) scrolls through it and downloads
 * facebook_birthdays.json. Drop that file on the Import page to fill in everyone's birthday.
 *
 * The bookmark only grabs each friend's name, profile link and the text near them that looks like
 * a date ("December 15", "Tomorrow", "12/15"...). Turning that text into a date happens in the app
 * (parseFbBirthdayText in sync/parsers), where it can be tested and fixed without a new bookmark.
 * When a friend shows only as a photo, it hovers them and reads the tooltip Facebook shows, taking
 * only a tooltip that names them (the previous friend's can still be showing), and text that names
 * someone else ("Cindy Pang's Birthday is July 20") is never kept for this friend.
 */

import { FB_BIRTHDAYS_MARK } from '@/sync/parsers';

// Runs on facebook.com. Plain JS, no dependencies, no // comments (the lines get joined).
const SOURCE = String.raw`(async () => {
  if (!/(^|\.)facebook\.com$/.test(location.hostname)) { alert('Open facebook.com first, then click this bookmark.'); return; }
  if (!/^\/events\/birthdays/.test(location.pathname)) { if (confirm('This opens your friends’ birthdays page. Click the bookmark again once it has loaded.')) location.href = 'https://www.facebook.com/events/birthdays/'; return; }
  const RESERVED = /^(friends|groups|pages|events|watch|marketplace|gaming|search|messages|notifications|settings|bookmarks|photo|photos|reel|reels|stories|story\.php|help|policies|privacy|login|hashtag|me|profile\.php)$/i;
  const DATEISH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\s+(of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b\d{1,2}\/\d{1,2}\b|\b(today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const norm = (s) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const root = () => document.querySelector('[role="main"]') || document.body;
  const profileUrl = (a) => {
    let u;
    try { u = new URL(a.href); } catch (e) { return null; }
    if (!/(^|\.)facebook\.com$/.test(u.hostname) || u.searchParams.get('sk')) return null;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length === 1 && parts[0] === 'profile.php') { const id = u.searchParams.get('id'); return id && /^\d+$/.test(id) ? 'https://www.facebook.com/profile.php?id=' + id : null; }
    if (parts.length === 1 && !RESERVED.test(parts[0])) return 'https://www.facebook.com/' + parts[0];
    return null;
  };
  const nameOf = (a) => {
    const img = a.querySelector('[aria-label]');
    const raw = a.getAttribute('aria-label') || (a.innerText || '').trim() || (img && img.getAttribute('aria-label')) || '';
    const n = raw.split('\n')[0].replace(/\s*\(.*\)\s*$/, '').replace(/[’']s birthday.*$/i, '').trim();
    if (!n || n.length > 80 || !/\p{L}/u.test(n) || /mutual friend|birthday|^(add friend|message|follow|write|post|see all|see more)\b/i.test(n)) return '';
    return n;
  };
  const dated = (text, name) => {
    if (!text) return null;
    const t = name ? norm(text).split(norm(name)).join(' ') : norm(text);
    if (/\p{L}['’]s birthday is/iu.test(t)) return null;
    return DATEISH.test(t) ? text.replace(/\s+/g, ' ').trim().slice(0, 200) : null;
  };
  const found = new Map();
  const collect = () => {
    const r = root();
    let section = '';
    for (const el of r.querySelectorAll('a[href], h1, h2, h3, h4, [role="heading"]')) {
      if (el.tagName !== 'A') { const h = (el.innerText || '').trim().split('\n')[0]; if (h && h.length < 60) section = h; continue; }
      const url = profileUrl(el);
      if (!url) continue;
      const f = found.get(url) || { url, name: '', date: null, section: '', el: null };
      if (!found.has(url)) found.set(url, f);
      const name = nameOf(el);
      if (name && !f.name) f.name = name;
      f.el = el;
      if (!f.section) f.section = section;
      if (f.date) continue;
      const texts = [el.getAttribute('aria-label'), el.title, el.innerText];
      for (let p = el.parentElement, i = 0; p && p !== r && i < 7; p = p.parentElement, i++) {
        const others = [...p.querySelectorAll('a[href]')].some((b) => { const v = profileUrl(b); return v && v !== url; });
        if (others) break;
        texts.push(p.innerText);
      }
      for (const t of texts) { const d = dated(t, f.name || name); if (d) { f.date = d; break; } }
    }
  };
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;background:#1c2b33;color:#fff;font:14px system-ui,sans-serif;padding:12px 14px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.35);max-width:300px';
  const text = document.createElement('div');
  const stop = document.createElement('button');
  stop.textContent = 'Stop and download now';
  stop.style.cssText = 'margin-top:8px;padding:4px 10px;border-radius:6px;border:0;cursor:pointer';
  let stopped = false;
  stop.onclick = () => { stopped = true; };
  box.append(text, stop);
  document.body.append(box);
  const named = () => [...found.values()].filter((f) => f.name);
  const withDate = () => named().filter((f) => f.date).length;
  let last = -1, same = 0;
  const started = Date.now();
  while (!stopped && same < 8 && Date.now() - started < 20 * 60 * 1000) {
    collect();
    const n = found.size;
    text.textContent = 'Personal CRM: scrolling your birthdays page… ' + withDate() + ' birthdays so far. Keep this tab open.';
    same = n === last ? same + 1 : 0;
    last = n;
    window.scrollTo(0, document.documentElement.scrollHeight);
    await sleep(1200);
  }
  collect();
  const fire = (el, types) => { for (const t of types) { const E = t.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent; el.dispatchEvent(new E(t, { bubbles: !/enter|leave/.test(t), view: window })); } };
  const tips = () => [...document.querySelectorAll('[role="tooltip"]')].map((t) => (t.innerText || '').trim()).filter(Boolean);
  const missing = named().filter((f) => !f.date);
  for (let i = 0; i < missing.length && !stopped; i++) {
    const f = missing[i];
    let el = f.el;
    if (!el || !el.isConnected) el = [...root().querySelectorAll('a[href]')].find((a) => profileUrl(a) === f.url);
    if (!el) continue;
    text.textContent = 'Personal CRM: checking friends shown only as photos… ' + (i + 1) + ' of ' + missing.length + '. Keep this tab open.';
    el.scrollIntoView({ block: 'center' });
    const target = el.querySelector('img, svg, image') || el;
    fire(target, ['pointerover', 'pointerenter', 'mouseover', 'mouseenter']);
    let tip = null;
    for (let w = 0; w < 25 && !tip; w++) {
      await sleep(100);
      tip = tips().find((t) => norm(t).includes(norm(f.name))) || null;
    }
    fire(target, ['pointerout', 'pointerleave', 'mouseout', 'mouseleave']);
    for (let w = 0; w < 10 && tips().length; w++) await sleep(100);
    const d = dated(tip, f.name);
    if (d) f.date = d;
  }
  const friends = named().map((f) => ({ name: f.name, url: f.url, date: f.date, section: f.section }));
  box.remove();
  const n = friends.filter((f) => f.date).length;
  if (!friends.length) { alert('No friends found on this page. Open facebook.com/events/birthdays, scroll down a little, and try again.'); return; }
  const blob = new Blob([JSON.stringify({ kind: '${FB_BIRTHDAYS_MARK}', saved_at: new Date().toISOString(), friends }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'facebook_birthdays.json';
  document.body.append(a);
  a.click();
  a.remove();
  alert('Saved birthdays for ' + n + ' of ' + friends.length + ' friends to facebook_birthdays.json. Drop that file on the Import page in Personal CRM.');
})();`;

/** The bookmark's address: drag it to the bookmarks bar. */
export const fbBirthdaysBookmarklet = () => 'javascript:' + encodeURIComponent(SOURCE.replace(/\n\s*/g, ' '));
