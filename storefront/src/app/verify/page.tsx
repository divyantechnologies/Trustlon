import type { Metadata } from 'next';
import { VerifyPage } from '@/features/verify/VerifyPage';

export const metadata: Metadata = {
  title: 'Verify a product',
  description: 'Check the code on your product is genuine, and report a fake.',
};

export default function Page() {
  return <VerifyPage />;
}
