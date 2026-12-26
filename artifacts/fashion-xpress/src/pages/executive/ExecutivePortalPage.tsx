import React, { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Bell, IndianRupee, Loader2, Package, Star, TriangleAlert, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { formatPrice } from '@/lib/utils';
import { getApiBaseUrl } from '@/lib/api-config';

const API = getApiBaseUrl();
const inputCls = 'w-full px-3 py-2.5 rounded-lg border border-border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/40';
const labelCls = 'block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1';

function useApi(token: string | null) {
  return async (path: string, options: RequestInit = {}) => {
    const res = await fetch(`${API}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers || {}) },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}). API may need latest deploy.`);
    return data;
  };
}

export function OnlineToggle({ isOnline, onChange, busy }: { isOnline: boolean; onChange: (v: boolean) => void; busy?: boolean }) {
  return (
    <button
      disabled={busy}
      onClick={() => onChange(!isOnline)}
      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold border disabled:opacity-50 ${
        isOnline
          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
          : 'bg-red-500/10 text-red-400 border-red-500/40'
      }`}
    >
      {isOnline ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
      {isOnline ? 'Online — orders milenge' : 'Offline — tap to go online'}
    </button>
  );
}

export function ExecutivePortalPage({ view }: { view: 'dashboard' | 'performance' | 'profile' | 'support' }) {
  const { token } = useAuth();
  const { toast } = useToast();
  const api = useApi(token);
  const [data, setData] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [support, setSupport] = useState({ subject: '', message: '' });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      if (view === 'profile') setProfile(await api('/api/executives/me/profile'));
      else if (view === 'support') setTickets((await api('/api/executives/me/support')).tickets ?? []);
      else setData(await api('/api/executives/me/dashboard'));
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [view]);

  const setOnline = async (v: boolean) => {
    setBusy(true);
    try {
      const r = await api('/api/executives/me/availability', { method: 'PATCH', body: JSON.stringify({ isOnline: v }) });
      setData((d: any) => (d ? { ...d, profile: { ...d.profile, isOnline: r.isOnline, lastOnlineAt: r.lastOnlineAt } } : d));
      setProfile((p: any) => (p ? { ...p, isOnline: r.isOnline } : p));
      toast({ title: v ? 'You are ONLINE — new orders will be assigned to you' : 'You are OFFLINE — no new orders' });
    } catch (e: any) { toast({ title: 'Could not change availability', description: e.message, variant: 'destructive' }); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="p-10 flex items-center gap-2 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /> Loading…</div>;
  if (error) return (
    <div className="p-6 md:p-10"><div className="border border-destructive/40 rounded-2xl p-6">
      <p className="font-semibold">Could not load</p><p className="text-sm text-muted-foreground mt-1">{error}</p>
      <button onClick={load} className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm">Retry</button>
    </div></div>
  );

  if (view === 'support') {
    const send = async () => {
      try {
        await api('/api/executives/me/support', { method: 'POST', body: JSON.stringify(support) });
        setSupport({ subject: '', message: '' }); toast({ title: 'Support request sent' }); load();
      } catch (e: any) { toast({ title: 'Could not send', description: e.message, variant: 'destructive' }); }
    };
    return (
      <div className="p-6 md:p-10 space-y-6 max-w-3xl">
        <div><h1 className="font-serif text-3xl">Support & Help</h1>
          <p className="text-sm text-muted-foreground mt-1">Order, payout, customer ya shop problem yahan bhejein. Admin ko alert jayega.</p></div>
        <div className="border border-border rounded-2xl p-5 bg-card space-y-4">
          <div><label className={labelCls}>Subject</label>
            <input className={inputCls} value={support.subject} onChange={(e) => setSupport({ ...support, subject: e.target.value })} placeholder="Payout / order / customer issue" /></div>
          <div><label className={labelCls}>Message</label>
            <textarea className={inputCls} rows={5} value={support.message} onChange={(e) => setSupport({ ...support, message: e.target.value })} /></div>
          <button onClick={send} className="px-4 py-3 bg-primary text-primary-foreground rounded-xl font-semibold w-full">Send to admin</button>
        </div>
        <div className="space-y-3">{tickets.map((t) => (
          <div key={t.id} className="border border-border rounded-2xl p-4 bg-card">
            <p className="font-semibold">{t.subject}
              <span className="text-xs capitalize bg-muted rounded-full px-2 py-1 ml-2">{String(t.status).replaceAll('_', ' ')}</span></p>
            <p className="text-sm text-muted-foreground mt-1">{t.message}</p>
            {t.adminReply && <p className="text-sm mt-2"><b>Admin:</b> {t.adminReply}</p>}
          </div>))}
        </div>
      </div>
    );
  }

  if (view === 'profile' && profile) {
    const save = async () => {
      setBusy(true);
      try {
        await api('/api/executives/me/profile', { method: 'PATCH', body: JSON.stringify({ name: profile.name, phone: profile.phone, photoUrl: profile.photoUrl }) });
        toast({ title: 'Profile saved' });
      } catch (e: any) { toast({ title: 'Save failed', description: e.message, variant: 'destructive' }); }
      finally { setBusy(false); }
    };
    const changePassword = async () => {
      try {
        await api('/api/executives/me/password', { method: 'POST', body: JSON.stringify(passwords) });
        setPasswords({ currentPassword: '', newPassword: '' }); toast({ title: 'Password changed' });
      } catch (e: any) { toast({ title: 'Password change failed', description: e.message, variant: 'destructive' }); }
    };
    return (
      <div className="p-6 md:p-10 space-y-6 max-w-3xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h1 className="font-serif text-3xl">My Profile</h1>
            <p className="text-sm text-muted-foreground mt-1">{profile.email} · Rating {profile.rating} ★</p></div>
          <OnlineToggle isOnline={!!profile.isOnline} onChange={setOnline} busy={busy} />
        </div>
        <div className="border border-border rounded-2xl p-5 bg-card grid sm:grid-cols-2 gap-4">
          <div><label className={labelCls}>Name</label>
            <input className={inputCls} value={profile.name ?? ''} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></div>
          <div><label className={labelCls}>Mobile</label>
            <input className={inputCls} value={profile.phone ?? ''} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className={labelCls}>Photo URL (optional)</label>
            <input className={inputCls} value={profile.photoUrl ?? ''} onChange={(e) => setProfile({ ...profile, photoUrl: e.target.value })} /></div>
          <button disabled={busy} onClick={save} className="sm:col-span-2 px-4 py-3 bg-primary text-primary-foreground rounded-xl font-semibold">Save profile</button>
        </div>
        <div className="border border-border rounded-2xl p-5 bg-card grid sm:grid-cols-2 gap-4">
          <h2 className="font-serif text-xl sm:col-span-2">Change password</h2>
          <div><label className={labelCls}>Current password</label>
            <input type="password" className={inputCls} value={passwords.currentPassword} onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })} /></div>
          <div><label className={labelCls}>New password (min 8)</label>
            <input type="password" className={inputCls} value={passwords.newPassword} onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })} /></div>
          <button onClick={changePassword} className="sm:col-span-2 px-4 py-3 border border-border rounded-xl font-semibold">Change password</button>
        </div>
      </div>
    );
  }

  const s = data?.summary ?? {};
  const p = data?.profile ?? {};

  if (view === 'performance') {
    return (
      <div className="p-6 md:p-10 space-y-6 max-w-5xl">
        <h1 className="font-serif text-3xl">My Performance</h1>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            ['Rating', `${p.rating ?? '-'} ★`],
            ['Completed deliveries', s.totalCompleted],
            ['Completion rate', `${s.completionRate}%`],
            ['Cancelled', s.cancelled],
            ['Kept items', s.keptItems],
            ['Returned items', s.returnedItems],
            ['Customer keep rate', `${s.keepRate}%`],
            ['Unread alerts', s.unreadNotifications],
          ].map(([label, value]: any) => (
            <div key={label} className="border border-border rounded-2xl p-4 bg-card">
              <p className="text-2xl font-bold">{value}</p>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
            </div>
          ))}
        </div>
        <section className="border border-border rounded-2xl p-5 bg-card">
          <h2 className="font-serif text-xl mb-3">Recent completed</h2>
          {(data.recentCompleted ?? []).length === 0 && <p className="text-muted-foreground text-sm">No completed deliveries yet.</p>}
          {(data.recentCompleted ?? []).map((o: any) => (
            <div key={o.id} className="flex justify-between py-2 border-b border-border/60 text-sm">
              <span>{o.orderNumber}<span className="block text-xs text-muted-foreground">{o.completedAt ? new Date(o.completedAt).toLocaleString('en-IN') : ''}</span></span>
              <b>{o.keptAmount != null ? formatPrice(parseFloat(o.keptAmount)) : ''}</b>
            </div>
          ))}
        </section>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-10 space-y-6 max-w-6xl">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl">Delivery Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {p.name} · <Star className="w-3.5 h-3.5 inline text-yellow-400" /> {p.rating}
            {p.lastOnlineAt ? ` · Last online ${new Date(p.lastOnlineAt).toLocaleString('en-IN')}` : ''}
          </p>
        </div>
        <OnlineToggle isOnline={!!p.isOnline} onChange={setOnline} busy={busy} />
      </div>
      {!p.isOnline && (
        <div className="flex gap-2 items-center border border-amber-500/50 bg-amber-500/10 rounded-2xl p-4 font-medium">
          <TriangleAlert className="w-5 h-5 shrink-0" />
          Aap OFFLINE hain — naye orders assign nahi honge. Kaam shuru karne ke liye Online karein.
        </div>
      )}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Assigned today', s.assignedToday, Package],
          ['Active now', s.activeNow, Package],
          ['Completed today', s.completedToday, Package],
          ['Completed (7 days)', s.completedWeek, Package],
          ['Earnings today (estimate)', formatPrice(s.earningsTodayEstimate || 0), IndianRupee],
          ['Earnings 7 days (estimate)', formatPrice(s.earningsWeekEstimate || 0), IndianRupee],
          ['Earnings 30 days (estimate)', formatPrice(s.earningsMonthEstimate || 0), IndianRupee],
          ['Unread alerts', s.unreadNotifications, Bell],
        ].map(([label, value, Icon]: any) => (
          <div key={label} className="border border-border rounded-2xl p-4 bg-card">
            <Icon className="w-5 h-5 text-primary" />
            <p className="text-2xl font-bold mt-2">{value}</p>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Earnings estimate: {formatPrice(s.payoutPerDelivery || 0)} per completed delivery. Final payout admin manually karega.
      </p>
      <section className="border border-border rounded-2xl p-5 bg-card">
        <div className="flex justify-between items-center mb-3">
          <h2 className="font-serif text-xl">Active orders</h2>
          <Link href="/executive/orders" className="text-sm font-semibold text-primary">Open assigned orders →</Link>
        </div>
        {(data.activeOrders ?? []).length === 0 && <p className="text-muted-foreground text-sm">No active orders. Online rahein, naya order alarm ke saath aayega.</p>}
        {(data.activeOrders ?? []).map((o: any) => (
          <div key={o.id} className="flex justify-between gap-3 py-2 border-b border-border/60 text-sm">
            <span>{o.orderNumber}
              <span className="block text-xs text-muted-foreground capitalize">{String(o.status).replaceAll('_', ' ')} · {o.shippingAddress}{o.pincode ? ` (${o.pincode})` : ''}</span>
            </span>
            <Link href="/executive/orders" className="text-primary font-semibold shrink-0">Open</Link>
          </div>
        ))}
      </section>
    </div>
  );
}
