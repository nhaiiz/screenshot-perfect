import { createFileRoute } from '@tanstack/react-router';
import { Admin } from '@/components/cbt/admin';
import { meta } from '@/lib/cbt';
export const Route = createFileRoute('/_admin/admin')({ head: () => meta('Kế toán & quản lý', 'Quản trị Cứu Bữa Tối: duyệt túi, xác nhận thanh toán, sổ cái và đối soát đối tác.'), component: Admin });
