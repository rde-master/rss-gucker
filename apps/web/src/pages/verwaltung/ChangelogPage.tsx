import { releaseNotes } from '@rss-gucker/shared';
import { ReleaseNotesList } from '../../components/releaseNotes/ReleaseNotesList';
import { Card, PageHeader } from '../../components/ui';

export function ChangelogPage() {
  return (
    <section>
      <PageHeader
        title="Changelog"
        description="Was sich in den einzelnen Versionen geändert hat."
      />
      <Card className="p-5">
        <ReleaseNotesList notes={releaseNotes} />
      </Card>
    </section>
  );
}
