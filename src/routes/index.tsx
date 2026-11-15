import { createFileRoute } from '@tanstack/react-router';
import { Customer } from '@/components/cbt/customer';
import { meta } from '@/lib/cbt';
export const Route = createFileRoute('/')({ head: () => meta('Túi ngon hôm nay', 'Giải cứu túi bánh, cơm tối và đồ ăn trong ngày từ quán gần bạn. Bữa tối ngon, giá dễ thương.'), component: Customer });
