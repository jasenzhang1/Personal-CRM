import { createHashRouter, Navigate, NavLink, Outlet, RouterProvider, ScrollRestoration } from 'react-router';
import { useStore } from './lib/store';
import { cloud, useCloud } from './lib/cloud';
import { autoContacts, useAutoContacts } from './lib/autoContacts';
import { Inbox } from './pages/Inbox';
import { People } from './pages/People';
import { PersonPage } from './pages/Person';
import { Pipeline } from './pages/Pipeline';
import { Rank } from './pages/Rank';
import { Names } from './pages/Names';
import { Duplicates } from './pages/Duplicates';
import { Followers } from './pages/Followers';
import { Trash } from './pages/Trash';
import { Birthdays } from './pages/Birthdays';
import { PhotoRound } from './pages/PhotoRound';
import { Timeline } from './pages/Timeline';
import { MapPage } from './pages/Map';
import { EditSwitch } from './components/EditControls';
import { Reminders } from './pages/Reminders';
import { Sync } from './pages/Sync';

function Layout() {
  const { inboxCount, proMode, saveError, editing, beginEdit, blocked, dismissBlocked } = useStore();
  const sync = useCloud();
  const auto = useAutoContacts();
  // The daily phone-contacts check needs a Google sign-in now and then.
  const askContacts = auto.status === 'signin';
  const links = [
    { to: '/', label: 'Inbox', icon: '📥', badge: inboxCount },
    { to: '/personal', label: 'Personal', icon: '👥' },
    { to: '/professional', label: 'Professional', short: 'Work', icon: '💼' },
    { to: '/timeline', label: 'Timeline', icon: '🗓' },
    { to: '/map', label: 'Map', icon: '🗺' },
    { to: '/rank', label: 'Rank', icon: '🏆' },
    { to: '/reminders', label: 'Reminders', icon: '⏰' },
    { to: '/birthdays', label: 'Birthdays', icon: '🎂' },
    { to: '/followers', label: 'Followers', icon: '📸' },
    ...(proMode ? [{ to: '/pipeline', label: 'Pipeline', icon: '📊' }] : []),
    { to: '/archived', label: 'Archived', icon: '🗄' },
    { to: '/trash', label: 'Recycle bin', short: 'Bin', icon: '🗑' },
    { to: '/sync', label: 'Import & settings', short: 'Import', icon: '🔄' },
  ];
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand-mark">◉</span> Personal CRM
        </div>
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'} className="nav-link">
            <span className="nav-icon">{l.icon}</span>
            <span className="nav-label">{l.label}</span>
            {!!l.badge && <span className="badge">{l.badge}</span>}
          </NavLink>
        ))}
        <EditSwitch />
      </nav>
      <main className="main">
        {saveError && (
          <p className="notice err save-error" role="alert">
            ⚠ This browser refused to save your latest changes ({saveError}). They're kept while this tab stays open. Download a backup from
            Import & settings, and check you're not in a private window.
          </p>
        )}
        {askContacts && (
          <p className="notice cloud-notice row-gap">
            <span className="grow">
              📱 Check for contacts you’ve added on your phone.
            </span>
            <button className="btn primary small" onClick={() => void autoContacts.check(true)}>
              Check now
            </button>
          </p>
        )}
        {auto.status === 'error' && auto.error && (
          <p className="notice err cloud-notice row-gap">
            <span className="grow">📱 New phone contacts: {auto.error}</span>
            <button className="btn danger small" onClick={() => void autoContacts.check(true)}>
              Try again
            </button>
          </p>
        )}
        {sync.status === 'error' && sync.error && (
          <p className="notice err cloud-notice row-gap">
            <span className="grow">☁ GitHub sync: {sync.error}</span>
            <button className="btn danger small" onClick={() => void cloud.sync()}>
              Try again
            </button>
          </p>
        )}
        <Outlet />
      </main>
      <nav className="tabbar" aria-label="Main">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.to === '/'} className="tab-link">
            <span className="tab-icon">
              {l.icon}
              {!!l.badge && <span className="badge badge-dot">{l.badge}</span>}
            </span>
            <span>{l.short ?? l.label}</span>
          </NavLink>
        ))}
      </nav>
      {blocked && !editing && (
        <div className="edit-toast" role="alert">
          <span className="grow">Edit mode is off, so that change wasn’t made.</span>
          <button type="button" className="btn primary small" onClick={beginEdit}>
            Turn on Edit mode
          </button>
          <button type="button" className="btn ghost small" onClick={dismissBlocked} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      <ScrollRestoration />
    </div>
  );
}

// Hash routing so the built site works on any static host without server rewrites.
const router = createHashRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Inbox /> },
      { path: '/personal', element: <People key="personal" section="personal" /> },
      { path: '/professional', element: <People key="professional" section="professional" /> },
      { path: '/both', element: <People key="both" section="both" /> },
      // Old link: People is now split into Personal and Professional.
      { path: '/people', element: <Navigate to="/personal" replace /> },
      { path: '/archived', element: <People key="archived" archived /> },
      { path: '/rank', element: <Rank key="personal" kind="personal" /> },
      { path: '/rank/professional', element: <Rank key="professional" kind="professional" /> },
      { path: '/names', element: <Names /> },
      { path: '/duplicates', element: <Duplicates /> },
      { path: '/followers', element: <Followers /> },
      { path: '/trash', element: <Trash /> },
      { path: '/birthdays', element: <Birthdays /> },
      { path: '/photos', element: <PhotoRound /> },
      { path: '/timeline', element: <Timeline /> },
      { path: '/map', element: <MapPage /> },
      { path: '/reminders', element: <Reminders /> },
      { path: '/pipeline', element: <Pipeline /> },
      { path: '/sync', element: <Sync /> },
      { path: '/person/:id', element: <PersonPage /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
