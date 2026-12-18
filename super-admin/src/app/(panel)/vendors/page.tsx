import { redirect } from 'next/navigation';

/** Old address of the partner directory. */
export default function Page() {
  redirect('/organizations/partners');
}
