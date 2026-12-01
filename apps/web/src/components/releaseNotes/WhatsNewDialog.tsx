import { latestReleaseNotesVersion, unseenReleaseNotes } from '@rss-gucker/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useMarkReleaseNotesSeen, useMe } from '../../lib/queries';
import { Button, Dialog } from '../ui';
import { ReleaseNotesList } from './ReleaseNotesList';

/** Einmal nach einem Update: Was hat sich seit dem letzten Besuch geändert? */
export function WhatsNewDialog() {
  const me = useMe();
  const markSeen = useMarkReleaseNotesSeen();
  const [closed, setClosed] = useState(false);
  if (!me.data) return null;
  const notes = unseenReleaseNotes(me.data.settings.releaseNotesSeen);
  const open = notes.length > 0 && !closed;

  const close = () => {
    setClosed(true);
    markSeen.mutate(latestReleaseNotesVersion);
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Was ist neu"
      wide
      footer={
        <>
          <Link
            to="/verwaltung/changelog"
            onClick={close}
            className="mr-auto self-center text-sm font-medium text-brand-700 hover:underline dark:text-brand-500"
          >
            Alle Versionen
          </Link>
          <Button variant="primary" onClick={close} autoFocus>
            Verstanden
          </Button>
        </>
      }
    >
      <ReleaseNotesList notes={notes.slice(0, 5)} headingLevel={3} />
    </Dialog>
  );
}
