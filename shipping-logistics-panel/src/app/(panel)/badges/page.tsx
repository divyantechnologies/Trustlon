import { RequirePermission } from '@/components/AppShell';
import { BadgesPage } from '@/features/logistics/BadgesCodPages';

export const metadata = { title: 'Badges' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <BadgesPage />
    </RequirePermission>
  );
}
