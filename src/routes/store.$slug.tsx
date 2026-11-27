import { createFileRoute } from '@tanstack/react-router';
import { Counter } from '@/components/cbt/counter';
import { meta } from '@/lib/cbt';
export const Route = createFileRoute('/store/$slug')({ validateSearch: (s: Record<string,unknown>): { pin?: string } => typeof s['pin'] === 'string' ? { pin: s['pin'] } : {}, head: () => meta('Quầy nhận túi', 'Quầy đối tác Vừa Ngon Vừa Hời: quản lý số túi, đăng túi mới và xác nhận giao đồ.'), component: StorePage });
function StorePage() { const { slug } = Route.useParams(); const { pin } = Route.useSearch(); return <Counter slug={slug} urlPin={pin}/>; }
