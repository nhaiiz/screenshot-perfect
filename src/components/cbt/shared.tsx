import { Link } from '@tanstack/react-router';
import { Leaf, MapPin, ArrowUpRight, Copy, X, ShoppingBag } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import type { ReactNode } from 'react';
import bakery from '@/assets/bakery.jpg';
import dinner from '@/assets/dinner.jpg';
import cafe from '@/assets/cafe.jpg';
import vegetarian from '@/assets/vegetarian.jpg';
import type { Store } from '@/lib/cbt';

export function foodImage(s: Store) { return s.slug === 'an-nhien' || /chay/i.test(s.name) ? vegetarian : s.category === 'bakery' ? bakery : s.category === 'fresh' ? cafe : dinner; }
export function Header({ right, label }: { right?: ReactNode; label?: string }) { return <header className="site-header"><div className="header-inner"><Link to="/" className="brand"><span className="brand-icon"><ShoppingBag size={21}/><Leaf className="brand-leaf" size={12}/></span><span>Vừa Ngon Vừa Hời<span className="brand-dot">.</span></span></Link>{label && <span className="header-label">{label}</span>}<div className="header-right">{right || <span className="location"><MapPin size={15}/> Quận 1, TP. Hồ Chí Minh <span className="location-radius">• 1.5km</span></span>}</div></div></header>; }
export function Footer() { return <footer className="site-footer"><div className="brand small"><Leaf size={16}/> Vừa Ngon Vừa Hời</div><span>Một chiếc túi nhỏ. Một thay đổi lớn.</span><span className="footer-note">Thêm ngon, bớt lãng phí <Leaf size={13}/></span></footer>; }
export function Modal({ title, description, children, onClose, wide = false, ticket = false }: { title: string; description?: string | undefined; children: ReactNode; onClose: () => void; wide?: boolean; ticket?: boolean }) { return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className={`cbt-modal ${wide ? 'wide-modal' : ''} ${ticket ? 'ticket-modal' : ''}`} showCloseButton={false}><div className="modal-heading"><div><DialogTitle>{title}</DialogTitle><DialogDescription className={description ? 'modal-description' : 'sr-only'}>{description || title}</DialogDescription></div><Button size="icon" variant="ghost" aria-label="Đóng" onClick={onClose}><X/></Button></div>{children}</DialogContent></Dialog>; }
export function Maps({ store }: { store: Store }) { return <Button variant="secondary" asChild><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.name + ' ' + store.address)}`} target="_blank" rel="noopener noreferrer"><MapPin/> Google Maps <ArrowUpRight/></a></Button>; }
export function CopyButton({ value, label }: { value: string; label: string }) { return <Button variant="ghost" size="icon" aria-label={`Sao chép ${label}`} title={`Sao chép ${label}`} onClick={async () => { try { await navigator.clipboard.writeText(value); toast.success(`Đã chép ${label.toLowerCase()}`); } catch { toast.error('Không thể sao chép. Bạn có thể chọn và chép nội dung.'); } }}><Copy/></Button>; }
export function Empty({ title, children }: { title: string; children?: ReactNode }) { return <div className="empty-state"><ShoppingBag size={30}/><h3>{title}</h3>{children}</div>; }