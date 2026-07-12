import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { isAdminRequest } from '@/lib/admin-auth';
import { AdminLoginForm } from '@/components/admin-login-form';

export const metadata: Metadata = {
  title: 'Admin login',
  robots: { index: false, follow: false },
};

/** /admin/login — already-authenticated admins skip straight to the queue. */
export default async function AdminLoginPage() {
  if (await isAdminRequest()) redirect('/admin');

  return (
    <div className="mx-auto max-w-sm px-6 pt-20 pb-24">
      <h1 className="font-serif text-3xl tracking-tight">Admin</h1>
      <AdminLoginForm />
    </div>
  );
}
