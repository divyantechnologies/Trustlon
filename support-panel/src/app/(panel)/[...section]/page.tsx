import { notFound } from 'next/navigation';
import { RequirePermission } from '@/components/AppShell';
import { ComingSoon } from '@/components/ComingSoon';
import { findPlanned } from '@/components/nav';

type Props = { params: Promise<{ section: string[] }> };

export async function generateMetadata({ params }: Props) {
  const { section } = await params;
  return { title: findPlanned(`/${section.join('/')}`)?.label ?? 'Not found' };
}

/** Sidebar pages that are planned but not built yet (components/nav.ts). */
export default async function Page({ params }: Props) {
  const { section } = await params;
  const item = findPlanned(`/${section.join('/')}`);
  if (!item) return notFound();
  return (
    <RequirePermission permission={item.permission}>
      <ComingSoon item={item} />
    </RequirePermission>
  );
}
