import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { db } from '@/lib/cbt';
import { toast } from 'sonner';

export function useNow() { const [now, setNow] = useState(0); useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []); return now; }
export function useLive(tables: string[], key: string) {
  const queryClient = useQueryClient();
  useEffect(() => { let channel = db().channel(`cbt-${key}`); for (const table of tables) channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => { void queryClient.invalidateQueries({ queryKey: [key] }); }); channel.subscribe(); const timer = setInterval(() => { void queryClient.invalidateQueries({ queryKey: [key] }); }, 15000); return () => { void db().removeChannel(channel); clearInterval(timer); }; }, [key, queryClient, tables.join(',')]);
}
export function useAction() { const [busy, setBusy] = useState(false); return { busy, run: async (fn: () => Promise<unknown>, success?: string) => { setBusy(true); try { await fn(); if (success) toast.success(success); } catch (e) { toast.error(e instanceof Error ? e.message : (e as { message?: string })?.message || 'Chưa thực hiện được. Bạn thử lại nhé.'); } finally { setBusy(false); } } }; }