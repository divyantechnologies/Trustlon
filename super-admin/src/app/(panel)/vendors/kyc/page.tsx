import { redirect } from 'next/navigation';

/** Old address of the KYC review queue. */
export default function Page() {
  redirect('/organizations/kyc');
}
