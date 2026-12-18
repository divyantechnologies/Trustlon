import { RequirePermission } from '@/components/AppShell';
import { SupportTools } from '@/features/support/SupportTools';

export const metadata = { title: 'Support tools' };

export default function Page() {
  return (
    <RequirePermission permission="customers:view">
      <SupportTools />
    </RequirePermission>
  );
}
