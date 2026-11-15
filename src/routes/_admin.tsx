import { createFileRoute, Outlet } from '@tanstack/react-router';
import { db } from '@/lib/cbt';
import { AdminLogin } from '@/components/cbt/admin';
export const Route = createFileRoute('/_admin')({ ssr: false, beforeLoad: async () => { const { data } = await db().auth.getUser(); return { adminUser: data.user }; }, component: AdminGate });
function AdminGate() { const { adminUser } = Route.useRouteContext(); return adminUser ? <Outlet/> : <AdminLogin/>; }
