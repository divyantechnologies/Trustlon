import type { Metadata } from 'next';
import { FeedbackPage } from '@/features/feedback/FeedbackPage';

export const metadata: Metadata = {
  title: 'Rate your support conversation',
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <FeedbackPage token={token} />;
}
