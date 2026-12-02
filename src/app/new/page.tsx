import { PageHeader } from '@/components/shared/page-header';
import { NewTextWorkspace } from '@/components/humanizer/new-text-workspace';

export default function NewTextPage() {
  return (
    <>
      <PageHeader
        title="Humanize a text"
        subtitle="Paste or upload AI-generated text. It is rewritten to read naturally while keeping its meaning, facts, numbers, quotes and citations."
      />
      <NewTextWorkspace />
    </>
  );
}
