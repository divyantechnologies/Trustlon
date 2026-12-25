import { RequirePermission } from '@/components/AppShell';
import { FulfilmentList } from '@/features/logistics/FulfilmentPages';

export const metadata = { title: 'Fulfilled by Trustlon' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <FulfilmentList />
    </RequirePermission>
  );
}
