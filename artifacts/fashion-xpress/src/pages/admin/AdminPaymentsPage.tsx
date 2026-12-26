import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Loader2, RefreshCw, Search, IndianRupee, Clock, Undo2, Wallet } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { formatPrice } from '@/lib/utils';
import { getApiBaseUrl } from '@/lib/api-config';

const API_BASE = getApiBaseUrl();

interface Payment {
  id: number;
  orderNumber: string;
  orderStatus: string;
  deliveryType: string;
  totalAmount: string;
  heldAmount: string | null;
  keptAmount: string | null;
  releasedAmount: string | null;
  trialFee: string;
  deliveryFee: string;
  paymentMethod: string;
  paymentStatus: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  refundStatus: string;
  refundAmount: string;
  razorpayRefundId: string | null;
  createdAt: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  keptItems?: Array<{ id: number; name: string; image: string | null; size: string; color: string; quantity: number; priceAtSale: number; lineTotal: number }>;
}

interface Totals { collected: number; pending: number; refunded: number; released: number; trialFees: number; count: number; }

const STATUS_STYLES: Record<string, string> = {
  paid: 'bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400',
  captured: 'bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400',
  partially_captured: 'bg-teal-500/10 border-teal-500/30 text-teal-600 dark:text-teal-400',
  authorised: 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400',
  pending: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-700 dark:text-yellow-400',
  unpaid: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-700 dark:text-yellow-400',
  failed: 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400',
  refunded: 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400',
  partially_refunded: 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400',
  refund_pending: 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400',
  released: 'bg-muted border-border text-muted-foreground',
  not_configured: 'bg-muted border-border text-muted-foreground',
};

const pretty = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const num = (v: string | null) => (v == null ? 0 : Number(v) || 0);

export function AdminPaymentsPage() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [payoutError, setPayoutError] = useState('');
  const [payForm, setPayForm] = useState<Record<string, { date: string; utr: string }>>({});
  const [payingKey, setPayingKey] = useState<string | null>(null);

  const fetchPayouts = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/merchant-payouts`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed to load merchant payouts (${res.status})`);
      setPayouts(data.payouts ?? []); setPayoutError('');
    } catch (err: any) { setPayoutError(err.message); }
  };
  const markPaid = async (payout: any) => {
    const key = `${payout.merchantId}:${payout.weekStart}`;
    const form = payForm[key] ?? { date: new Date().toISOString().slice(0, 10), utr: '' };
    if (!form.utr.trim()) { toast({ title: 'UTR required', description: 'Enter the UTR / transaction reference before marking paid.', variant: 'destructive' }); return; }
    if (!confirm(`Mark ${formatPrice(payout.payable)} paid to ${payout.merchantName} for week ${payout.weekStart} to ${payout.weekEnd}?`)) return;
    setPayingKey(key);
    try {
      const res = await fetch(`${API_BASE}/api/admin/merchant-payouts/mark-paid`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ merchantId: payout.merchantId, weekStart: payout.weekStart, paidAt: form.date, utr: form.utr.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Mark paid failed');
      toast({ title: 'Payout marked paid', description: `${payout.merchantName} · ${formatPrice(payout.payable)} · UTR ${form.utr.trim()}` });
      await fetchPayouts();
    } catch (err: any) { toast({ title: 'Mark paid failed', description: err.message, variant: 'destructive' }); }
    finally { setPayingKey(null); }
  };

  const fetchPayments = async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/api/admin/payments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Failed to load payments (${res.status}). The API may need the latest deploy.`);
      const data = await res.json();
      setPayments(data.payments ?? []);
      setTotals(data.totals ?? null);
    } catch (err: any) {
      setError(err.message);
      toast({ title: 'Error loading payments', description: err.message, variant: 'destructive' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { fetchPayments(); fetchPayouts(); }, []);

  const statuses = useMemo(() => Array.from(new Set([...Object.keys(STATUS_STYLES), ...payments.map((p) => p.paymentStatus)])).sort(), [payments]);
  const visible = useMemo(() => payments.filter((p) => {
    if (status !== 'all' && p.paymentStatus !== status) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [p.orderNumber, p.customerName, p.customerEmail, p.customerPhone, p.razorpayPaymentId, p.razorpayOrderId]
      .some((v) => v?.toLowerCase().includes(q));
  }), [payments, search, status]);

  const cards = [
    { label: 'Collected', value: totals?.collected ?? 0, icon: IndianRupee, color: 'bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400' },
    { label: 'Pending / Held', value: totals?.pending ?? 0, icon: Clock, color: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-700 dark:text-yellow-400' },
    { label: 'Refunded', value: totals?.refunded ?? 0, icon: Undo2, color: 'bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400' },
    { label: 'Released to Customer', value: totals?.released ?? 0, icon: Wallet, color: 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full min-w-0 space-y-6 text-foreground">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-serif mb-1 flex items-center gap-2"><CreditCard className="w-7 h-7 text-primary" /> Payments</h1>
          <p className="text-muted-foreground text-sm">Every order payment, hold, capture and refund. Read-only — refunds happen from the order flow.</p>
        </div>
        <button onClick={fetchPayments} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-card text-sm font-medium hover:bg-muted transition-colors">
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {cards.map((c) => (
          <div key={c.label} className="bg-card border border-border rounded-xl p-4 flex items-center gap-3 min-w-0">
            <div className={`w-11 h-11 shrink-0 aspect-square rounded-xl flex items-center justify-center border ${c.color}`}>
              <c.icon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xl font-bold leading-none truncate" title={formatPrice(c.value)}>{formatPrice(c.value)}</div>
              <div className="text-[11px] text-muted-foreground uppercase tracking-wider mt-1 truncate" title={c.label}>{c.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order no., customer, phone, Razorpay ID…"
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-border bg-card text-sm outline-none focus:ring-2 focus:ring-primary/40" />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2.5 rounded-lg border border-border bg-card text-sm outline-none focus:ring-2 focus:ring-primary/40">
          <option value="all">All payment statuses</option>
          {statuses.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
        </select>
      </div>

      {isLoading ? (
        <div className="p-16 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
      ) : error ? (
        <div className="border border-destructive/40 bg-destructive/5 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-destructive">{error}</p>
          <button onClick={fetchPayments} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold">Try again</button>
        </div>
      ) : visible.length === 0 ? (
        <div className="border border-border bg-card rounded-xl p-12 text-center space-y-2">
          <CreditCard className="w-10 h-10 mx-auto text-muted-foreground" />
          <p className="font-medium">{payments.length === 0 ? 'No payments yet' : 'No payments match your search'}</p>
          <p className="text-sm text-muted-foreground">
            {payments.length === 0
              ? 'Payments appear here as soon as a customer starts checkout. Pending holds, captures and refunds will all show in this list.'
              : 'Try a different order number, customer, or status filter.'}
          </p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden min-w-0 max-w-full">
          <div className="w-full max-w-full overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-muted/40 border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                <tr>
                  <th className="whitespace-nowrap p-4">Date</th>
                  <th className="whitespace-nowrap p-4">Order</th>
                  <th className="whitespace-nowrap p-4">Customer</th>
                  <th className="whitespace-nowrap p-4 text-right">Amount</th>
                  <th className="whitespace-nowrap p-4 text-right">Held / Kept</th>
                  <th className="whitespace-nowrap p-4 text-right">Trial Fee Retained</th>
                  <th className="whitespace-nowrap p-4">Method</th>
                  <th className="whitespace-nowrap p-4">Payment Status</th>
                  <th className="whitespace-nowrap p-4">Razorpay ID</th>
                  <th className="whitespace-nowrap p-4 text-right">Refund</th>
                  <th className="whitespace-nowrap p-4">Kept Items</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((p) => (
                  <React.Fragment key={p.id}>
                  <tr className="hover:bg-muted/40">
                    <td className="p-4 whitespace-nowrap text-muted-foreground">{new Date(p.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="p-4 whitespace-nowrap">
                      <div className="font-medium">{p.orderNumber}</div>
                      <div className="text-xs text-muted-foreground">{pretty(p.deliveryType)} · {pretty(p.orderStatus)}</div>
                    </td>
                    <td className="p-4">
                      <div className="font-medium whitespace-nowrap">{p.customerName ?? '—'}</div>
                      <div className="text-xs text-muted-foreground whitespace-nowrap">{p.customerPhone ?? p.customerEmail ?? ''}</div>
                    </td>
                    <td className="p-4 text-right font-semibold whitespace-nowrap">{formatPrice(num(p.totalAmount))}</td>
                    <td className="p-4 text-right whitespace-nowrap text-muted-foreground">
                      {p.keptAmount != null ? formatPrice(num(p.keptAmount)) : p.heldAmount != null ? formatPrice(num(p.heldAmount)) : '—'}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap text-muted-foreground">{num(p.trialFee) ? formatPrice(num(p.trialFee)) : '—'}</td>
                    <td className="p-4 whitespace-nowrap capitalize">{p.paymentMethod}</td>
                    <td className="p-4 whitespace-nowrap">
                      <span className={`inline-flex px-2.5 py-1 rounded-full border text-xs font-medium ${STATUS_STYLES[p.paymentStatus] ?? STATUS_STYLES.released}`}>
                        {pretty(p.paymentStatus)}
                      </span>
                    </td>
                    <td className="p-4 whitespace-nowrap text-xs text-muted-foreground" title={p.razorpayPaymentId ?? p.razorpayOrderId ?? ''}>
                      {p.razorpayPaymentId ?? p.razorpayOrderId ?? '—'}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {num(p.refundAmount) ? (
                        <span className="text-purple-600 dark:text-purple-400 font-medium">{formatPrice(num(p.refundAmount))}</span>
                      ) : '—'}
                      {p.refundStatus !== 'none' && <div className="text-xs text-muted-foreground">{pretty(p.refundStatus)}</div>}
                    </td>
                    <td className="p-4 whitespace-nowrap">
                      {(p.keptItems?.length ?? 0) > 0 ? (
                        <button onClick={() => setExpanded(expanded === p.id ? null : p.id)}
                          className="text-xs font-semibold text-primary hover:underline">
                          {expanded === p.id ? 'Hide' : `View ${p.keptItems!.length} kept item${p.keptItems!.length > 1 ? 's' : ''}`}
                        </button>
                      ) : <span className="text-xs text-muted-foreground">—</span>}
                    </td>
                  </tr>
                  {expanded === p.id && (p.keptItems?.length ?? 0) > 0 && (
                    <tr className="bg-muted/20">
                      <td colSpan={11} className="p-4">
                        <div className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-2">Kept by customer — payment details</div>
                        <div className="space-y-2">
                          {p.keptItems!.map((item) => (
                            <div key={item.id} className="flex items-center gap-3">
                              {item.image
                                ? <img src={item.image} alt={item.name} className="w-11 h-14 rounded-lg object-cover border border-border shrink-0" />
                                : <div className="w-11 h-14 rounded-lg bg-muted border border-border shrink-0 flex items-center justify-center text-[10px] text-muted-foreground">No photo</div>}
                              <div className="flex-1 min-w-0">
                                <div className="font-medium truncate">{item.name}</div>
                                <div className="text-xs text-muted-foreground">Size {item.size} · {item.color} × {item.quantity} · {formatPrice(item.priceAtSale)} each</div>
                              </div>
                              <b>{formatPrice(item.lineTotal)}</b>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-border text-xs text-muted-foreground">
            Showing {visible.length} of {payments.length} payments{totals ? ` · Trial fees retained (keep-nothing only): ${formatPrice(totals.trialFees)}` : ''}
          </div>
        </div>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-2xl font-serif">Weekly Merchant Payments</h2>
          <p className="text-muted-foreground text-sm">Monday–Sunday (IST) kept sales per merchant. Commission uses the rate saved at order time; marking paid freezes the week with date + UTR.</p>
        </div>
        {payoutError ? (
          <div className="border border-destructive/40 bg-destructive/5 rounded-xl p-5 text-sm text-destructive">{payoutError} <button onClick={fetchPayouts} className="font-semibold underline ml-2">Retry</button></div>
        ) : payouts.length === 0 ? (
          <div className="border border-border bg-card rounded-xl p-8 text-center text-sm text-muted-foreground">No merchant payout weeks yet. Kept sales will appear here grouped by week.</div>
        ) : (
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="bg-muted/40 border-b border-border text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                  <tr>{['Week','Merchant','Orders','Kept Sales','Coupon','Commission','Payable','Status','Paid Date / UTR','Action'].map(h => <th key={h} className="p-4 whitespace-nowrap">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {payouts.map((payout: any) => {
                    const key = `${payout.merchantId}:${payout.weekStart}`;
                    const form = payForm[key] ?? { date: new Date().toISOString().slice(0, 10), utr: '' };
                    return (
                      <tr key={key} className="hover:bg-muted/40">
                        <td className="p-4 whitespace-nowrap">{payout.weekStart} → {payout.weekEnd}</td>
                        <td className="p-4 font-medium whitespace-nowrap">{payout.merchantName}</td>
                        <td className="p-4">{payout.orderCount}</td>
                        <td className="p-4 whitespace-nowrap">{formatPrice(payout.grossKept)}</td>
                        <td className="p-4 whitespace-nowrap">-{formatPrice(payout.couponDiscount || 0)}</td>
                        <td className="p-4 whitespace-nowrap">-{formatPrice(payout.commission)}{payout.commissionRates?.length ? <span className="block text-xs text-muted-foreground">{payout.commissionRates.join('%, ')}%</span> : null}</td>
                        <td className="p-4 font-bold whitespace-nowrap">{formatPrice(payout.payable)}</td>
                        <td className="p-4 whitespace-nowrap"><span className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${payout.status === 'paid' ? 'bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400' : 'bg-yellow-500/10 border-yellow-500/30 text-yellow-700 dark:text-yellow-400'}`}>{payout.status === 'paid' ? 'Paid' : 'Pending'}</span></td>
                        <td className="p-4 whitespace-nowrap text-xs text-muted-foreground">{payout.status === 'paid' ? <>{payout.paidAt ? new Date(payout.paidAt).toLocaleDateString('en-IN') : ''}<span className="block font-mono">UTR {payout.utr}</span></> : '—'}</td>
                        <td className="p-4 whitespace-nowrap">
                          {payout.status === 'paid' ? <span className="text-xs text-muted-foreground">History saved</span> : (
                            <div className="flex gap-2 items-center">
                              <input type="date" value={form.date} onChange={e => setPayForm({ ...payForm, [key]: { ...form, date: e.target.value } })} className="px-2 py-2 rounded-lg border border-border bg-background text-xs" />
                              <input value={form.utr} onChange={e => setPayForm({ ...payForm, [key]: { ...form, utr: e.target.value } })} placeholder="UTR" className="w-32 px-2 py-2 rounded-lg border border-border bg-background text-xs" />
                              <button disabled={payingKey === key} onClick={() => markPaid(payout)} className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50">{payingKey === key ? 'Saving…' : 'Mark Paid'}</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
