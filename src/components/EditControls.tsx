import { useStore } from '@/lib/store';

/** Phones: turn Edit mode on, or save/discard the changes made while it's on. Scrolls with the page. Computers use EditSwitch in the menu. */
export function EditControls() {
  const { db, editing, hasEdits, beginEdit, saveEdit, discardEdit } = useStore();
  if (db.live) return null; // live mode: changes save on their own
  return (
    <section className={`card edit-bar mobile-only${editing ? ' on' : ''}`} aria-label="Edit mode">
      {editing ? (
        <>
          <span className="grow small">
            <strong>Editing.</strong> {hasEdits ? 'Your changes aren’t saved until you press Save.' : 'Make your changes, then press Save.'}
          </span>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              if (hasEdits && !confirm('Throw away every change since you turned on Edit mode?')) return;
              discardEdit();
            }}
          >
            {hasEdits ? 'Discard' : 'Cancel'}
          </button>
          <button type="button" className="btn primary small" onClick={() => void saveEdit()}>
            Save
          </button>
        </>
      ) : (
        <>
          <span className="grow small muted">View only</span>
          <button type="button" className="btn secondary small" onClick={beginEdit}>
            ✎ Edit
          </button>
        </>
      )}
    </section>
  );
}

/**
 * The computer layout's Edit switch, at the bottom of the menu: flip it on to edit, flip it off to
 * save. While editing with unsaved changes, you can also throw them away.
 */
export function EditSwitch() {
  const { db, editing, hasEdits, beginEdit, saveEdit, discardEdit } = useStore();
  if (db.live) return null;
  return (
    <div className={`edit-switch${editing ? ' on' : ''}`}>
      <button
        type="button"
        role="switch"
        aria-checked={editing}
        className="switch-row"
        onClick={() => (editing ? void saveEdit() : beginEdit())}
        title={editing ? 'Turn off to save your changes' : 'Turn on to make changes'}
      >
        <span className="switch-text">
          <span className="switch-label">Edit</span>
          <span className="switch-state">{editing ? (hasEdits ? 'Unsaved changes · off to save' : 'On · off to save') : 'Off · view only'}</span>
        </span>
        <span className="switch-track" aria-hidden="true">
          <span className="switch-knob" />
        </span>
      </button>
      {editing && hasEdits && (
        <button
          type="button"
          className="link-btn small switch-discard"
          onClick={() => {
            if (confirm('Throw away every change since you turned on Edit mode?')) discardEdit();
          }}
        >
          Discard changes
        </button>
      )}
    </div>
  );
}
