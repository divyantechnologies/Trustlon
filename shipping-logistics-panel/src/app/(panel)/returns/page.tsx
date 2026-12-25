import { RequirePermission } from '@/components/AppShell';
import { ReturnsList } from '@/features/logistics/ReturnsPages';

export const metadata = { title: 'Returns' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <ReturnsList />
    </RequirePermission>
  );
}
