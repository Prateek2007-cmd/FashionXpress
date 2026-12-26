import React, { useEffect, useMemo, useState } from 'react';
import { Tag, Loader2, RefreshCw, Search, Plus, Pencil, Trash2, Power } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { formatPrice } from '@/lib/utils';
import { getApiBaseUrl } from '@/lib/api-config';

const API_BASE = getApiBaseUrl();

interface Coupon {
  id: number;
  code: string;
  title: string;
  description: string | null;
  discountType: 'flat' | 'percent';
  discountValue: number;
  maxDiscount: number | null;
  minOrder: number;
  maxOrdersForUser: number | null;
  usageLimit: number | null;
  usedCount: number;
  terms: string[];
  merchantId: number | null;
  approvalStatus: string;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

const emptyForm = {
  code: '', title: '', description: '', discountType: 'flat', discountValue: '',
  maxDiscount: '', minOrder: '0', maxOrdersForUser: '', usageLimit: '',
  expiresAt: '', terms: '', isActive: true,
};

const inputCls = 'w-full px-3 py-2.5 rounded-lg border border-border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/40';
const labelCls = 'block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1';

export function AdminCouponsPage() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const fetchCoupons = async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/api/admin/coupons`, { headers });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || `Failed to load coupons (${res.status}). The API may need the latest deploy.`);
      setCoupons(data.coupons ?? []);
    } catch (err: any) {
      setError(err.message);
      toast({ title: 'Error loading coupons', description: err.message, variant: 'destructive' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { fetchCoupons(); }, []);

  const visible = useMemo(() => coupons.filter((c) => {
    const expired = c.expiresAt && new Date(c.expiresAt).getTime() < Date.now();
    if (status === 'active' && (!c.isActive || expired)) return false;
    if (status === 'inactive' && c.isActive && !expired) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [c.code, c.title, c.description].some((v) => v?.toLowerCase().includes(q));
  }), [coupons, search, status]);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setFormOpen(true); };
  const openEdit = (c: Coupon) => {
    setEditing(c);
    setForm({
      code: c.code, title: c.title, description: c.description || '',
      discountType: c.discountType, discountValue: String(c.discountValue),
      maxDiscount: c.maxDiscount ? String(c.maxDiscount) : '', minOrder: String(c.minOrder),
      maxOrdersForUser: c.maxOrdersForUser ? String(c.maxOrdersForUser) : '',
      usageLimit: c.usageLimit ? String(c.usageLimit) : '',
      expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : '',
      terms: (c.terms || []).join('\n'), isActive: c.isActive,
    });
    setFormOpen(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        code: form.code, title: form.title, description: form.description || null,
        discountType: form.discountType, discountValue: Number(form.discountValue),
        maxDiscount: form.maxDiscount ? Number(form.maxDiscount) : null,
        minOrder: Number(form.minOrder || 0),
        maxOrdersForUser: form.maxOrdersForUser ? Number(form.maxOrdersForUser) : null,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : null,
        expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).toISOString() : null,
        terms: form.terms.split('\n').map((t) => t.trim()).filter(Boolean),
        isActive: form.isActive,
      };
      const res = await fetch(editing ? `${API_BASE}/api/coupons/${editing.id}` : `${API_BASE}/api/coupons`, {
        method: editing ? 'PATCH' : 'POST', headers, body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not save coupon');
      toast({ title: editing ? 'Coupon updated' : 'Coupon created', description: `${data.code} is ${data.isActive ? 'active' : 'inactive'} for customers.` });
      setFormOpen(false);
      fetchCoupons();
    } catch (err: any) {
      toast({ title: 'Could not save coupon', description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (c: Coupon) => {
    try {
      const res = await fetch(`${API_BASE}/api/coupons/${c.id}`, {
        method: 'PATCH', headers, body: JSON.stringify({ isActive: !c.isActive }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not update coupon');
      toast({ title: c.isActive ? 'Coupon deactivated' : 'Coupon activated', description: c.code });
      fetchCoupons();
    } catch (err: any) {
      toast({ title: 'Could not update coupon', description: err.message, variant: 'destructive' });
    }
  };

  const setApproval = async (c: Coupon, approvalStatus: string) => {
    const res = await fetch(`${API_BASE}/api/coupons/${c.id}`, { method: 'PATCH', headers, body: JSON.stringify({ approvalStatus }) });
    const data = await res.json().catch(() => null);
    if (!res.ok) { toast({ title: 'Could not update approval', description: data?.error, variant: 'destructive' }); return; }
    toast({ title: approvalStatus === 'approved' ? 'Merchant coupon approved & active' : 'Merchant coupon rejected', description: c.code });
    fetchCoupons();
  };

  const remove = async (c: Coupon) => {
    if (!window.confirm(`Delete coupon ${c.code}? Customers will no longer be able to use it.`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/coupons/${c.id}`, { method: 'DELETE', headers });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not delete coupon');
      toast({ title: 'Coupon deleted', description: c.code });
      fetchCoupons();
    } catch (err: any) {
      toast({ title: 'Could not delete coupon', description: err.message, variant: 'destructive' });
    }
  };

  const set = (key: string, value: any) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full min-w-0 space-y-6 text-foreground">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif mb-1 flex items-center gap-2"><Tag className="w-7 h-7 text-primary" /> Coupons</h1>
          <p className="text-muted-foreground text-sm">Create offers customers see in View All Coupons and can apply at checkout.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={fetchCoupons} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card text-sm font-medium hover:bg-muted transition-colors">
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button onClick={openCreate} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold">
            <Plus className="w-4 h-4" /> Add Coupon
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code or title…"
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-border bg-card text-sm outline-none focus:ring-2 focus:ring-primary/40" />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2.5 rounded-lg border border-border bg-card text-sm outline-none focus:ring-2 focus:ring-primary/40">
          <option value="all">All coupons</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive / expired</option>
        </select>
      </div>

      {isLoading ? (
        <div className="p-16 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
      ) : error ? (
        <div className="border border-destructive/40 bg-destructive/5 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-destructive">{error}</p>
          <button onClick={fetchCoupons} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold">Try again</button>
        </div>
      ) : visible.length === 0 ? (
        <div className="border border-border bg-card rounded-xl p-12 text-center space-y-3">
          <Tag className="w-10 h-10 mx-auto text-muted-foreground" />
          <p className="font-medium">{coupons.length === 0 ? 'No coupons yet' : 'No coupons match your search'}</p>
          <p className="text-sm text-muted-foreground">Add a coupon and it will appear for customers in the cart.</p>
          <button onClick={openCreate} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold">Add Coupon</button>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden min-w-0 max-w-full">
          <div className="w-full max-w-full overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-muted/40 border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                <tr>
                  <th className="whitespace-nowrap p-4">Code</th>
                  <th className="whitespace-nowrap p-4">Offer</th>
                  <th className="whitespace-nowrap p-4 text-right">Discount</th>
                  <th className="whitespace-nowrap p-4 text-right">Min Order</th>
                  <th className="whitespace-nowrap p-4">Used</th>
                  <th className="whitespace-nowrap p-4">Expiry</th>
                  <th className="whitespace-nowrap p-4">Status</th>
                  <th className="whitespace-nowrap p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((c) => {
                  const expired = c.expiresAt && new Date(c.expiresAt).getTime() < Date.now();
                  return (
                    <tr key={c.id} className="hover:bg-muted/40">
                      <td className="p-4 whitespace-nowrap"><span className="border-2 border-dashed border-primary text-primary rounded-lg px-2.5 py-1 font-mono font-bold text-xs">{c.code}</span></td>
                      <td className="p-4 min-w-[220px]"><div className="font-medium">{c.title}</div>{c.description && <div className="text-xs text-muted-foreground">{c.description}</div>}</td>
                      <td className="p-4 text-right whitespace-nowrap font-semibold">
                        {c.discountType === 'flat' ? formatPrice(c.discountValue) : `${c.discountValue}%`}
                        {c.maxDiscount ? <div className="text-xs font-normal text-muted-foreground">up to {formatPrice(c.maxDiscount)}</div> : null}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">{c.minOrder ? formatPrice(c.minOrder) : '—'}</td>
                      <td className="p-4 whitespace-nowrap">{c.usedCount}{c.usageLimit ? ` / ${c.usageLimit}` : ''}{c.maxOrdersForUser ? <div className="text-xs text-muted-foreground">first {c.maxOrdersForUser} orders/user</div> : null}</td>
                      <td className="p-4 whitespace-nowrap text-muted-foreground">{c.expiresAt ? new Date(c.expiresAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'No expiry'}</td>
                      <td className="p-4 whitespace-nowrap">
                        <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${c.isActive && !expired ? 'bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400' : 'bg-muted border-border text-muted-foreground'}`}>
                          {c.merchantId ? `Merchant · ${c.approvalStatus}` : expired ? 'Expired' : c.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="p-4 whitespace-nowrap text-right">
                        <div className="inline-flex gap-1">
                          {c.merchantId && c.approvalStatus === 'pending' && <><button onClick={() => setApproval(c, 'approved')} className="px-2 py-1 rounded-lg bg-primary text-primary-foreground text-xs font-semibold">Approve</button><button onClick={() => setApproval(c, 'rejected')} className="px-2 py-1 rounded-lg border border-border text-xs">Reject</button></>}<button title="Edit" onClick={() => openEdit(c)} className="p-2 rounded-lg hover:bg-muted"><Pencil className="w-4 h-4" /></button>
                          <button title={c.isActive ? 'Deactivate' : 'Activate'} onClick={() => toggleActive(c)} className="p-2 rounded-lg hover:bg-muted"><Power className="w-4 h-4" /></button>
                          <button title="Delete" onClick={() => remove(c)} className="p-2 rounded-lg hover:bg-destructive/10 text-destructive"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-border text-xs text-muted-foreground">Showing {visible.length} of {coupons.length} coupons</div>
        </div>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setFormOpen(false)} />
          <div className="relative w-full sm:max-w-2xl bg-card border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4">
            <h2 className="text-xl font-serif">{editing ? `Edit ${editing.code}` : 'Add Coupon'}</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div><label className={labelCls}>Code *</label><input className={inputCls} value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="WELCOME100" /></div>
              <div><label className={labelCls}>Title *</label><input className={inputCls} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Get ₹100 off above ₹999" /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Description</label><input className={inputCls} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Save ₹100 off with this code" /></div>
              <div><label className={labelCls}>Discount type *</label>
                <select className={inputCls} value={form.discountType} onChange={(e) => set('discountType', e.target.value)}>
                  <option value="flat">Flat ₹ off</option><option value="percent">Percent % off</option>
                </select></div>
              <div><label className={labelCls}>Discount value *</label><input type="number" min="0" className={inputCls} value={form.discountValue} onChange={(e) => set('discountValue', e.target.value)} placeholder={form.discountType === 'flat' ? '100' : '10'} /></div>
              <div><label className={labelCls}>Max discount ₹ (percent only)</label><input type="number" min="0" className={inputCls} value={form.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} placeholder="300" /></div>
              <div><label className={labelCls}>Minimum order ₹</label><input type="number" min="0" className={inputCls} value={form.minOrder} onChange={(e) => set('minOrder', e.target.value)} /></div>
              <div><label className={labelCls}>Expiry date</label><input type="date" className={inputCls} value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} /></div>
              <div><label className={labelCls}>Total usage limit</label><input type="number" min="1" className={inputCls} value={form.usageLimit} onChange={(e) => set('usageLimit', e.target.value)} placeholder="Blank = unlimited" /></div>
              <div><label className={labelCls}>First N orders per user</label><input type="number" min="1" className={inputCls} value={form.maxOrdersForUser} onChange={(e) => set('maxOrdersForUser', e.target.value)} placeholder="Blank = all users" /></div>
              <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Active for customers</label>
              <div className="sm:col-span-2"><label className={labelCls}>Terms (one per line)</label><textarea rows={3} className={inputCls} value={form.terms} onChange={(e) => set('terms', e.target.value)} placeholder={'Minimum cart value ₹999.\nCannot be combined with other offers.'} /></div>
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setFormOpen(false)} className="flex-1 px-4 py-2.5 rounded-xl border border-border text-sm font-semibold">Cancel</button>
              <button onClick={save} disabled={saving || !form.code || !form.title || !form.discountValue} className="flex-1 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-40">
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create coupon'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
