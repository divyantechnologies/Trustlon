import { RequirePermission } from '@/components/AppShell';
import { ReportsPage } from '@/features/trust/ReportsPage';
import { ReviewModeration } from '@/features/trust/ReviewModeration';

export const metadata = { title: 'Review moderation' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <ReviewModeration />
      <div className="mt-10 border-t border-slate-200 pt-8">
        <ReportsPage />
      </div>
    </RequirePermission>
  );
}
