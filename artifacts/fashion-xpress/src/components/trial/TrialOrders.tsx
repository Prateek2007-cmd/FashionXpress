import React, { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { formatPrice } from '@/lib/utils';
import { Loader2, MapPin, Phone, Check, X, Navigation, Store, Home, Route } from 'lucide-react';
import { mapsUrl, routeUrl } from '@/lib/maps';

import { getApiBaseUrl } from '@/lib/api-config';
const API_BASE = getApiBaseUrl();

export const STATUS_LABELS: Record<string, string> = {
  payment_pending: 'Payment pending (hold not completed)',
  payment_failed: 'Payment failed',
  merchant_verification: 'Merchant verifying pieces',
  merchant_rejected: 'Merchant could not fulfil — amount released',
  ready_for_pickup: 'Ready for pickup — delivery being assigned',
  delivery_assigned: 'Delivery person assigned',
  picked_up: 'Picked up from shop, on the way',
  trial_in_progress: 'Home trial in progress',
  selection_done: 'Selection done',
  returning_to_merchant: 'Returning pieces to shop',
  delivered: 'Delivered — 7-day return/exchange open',
  return_requested: 'Return/exchange requested',
  return_completed: 'Return/exchange completed',
  completed: 'Completed',
  cancelled: 'Cancelled — amount released/refunded',
};

export function statusLabel(s: string) {
  return STATUS_LABELS[s] ?? s.replace(/_/g, ' ');
}

async function api(token: string | null, path: string, body?: unknown) {
  const res = await fetch(`${API_BASE}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function PlaceRow({ icon, label, place, phone }: { icon: React.ReactNode; label: string; place: any; phone?: string | null }) {
  const url = mapsUrl(place);
  if (!place?.address && !place?.name) return null;
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-black/20 p-3">
      <div className="text-sm min-w-0">
        <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-widest text-muted-foreground font-bold">{icon} {label}</div>
        <div className="text-white/90 font-medium truncate">{place.name || '—'}{phone ? ` · ${phone}` : ''}</div>
        <div className="text-muted-foreground text-xs">{[place.address, place.pincode].filter(Boolean).join(' · ') || 'Address not saved'}</div>
        {place.lat != null && place.lng != null && <div className="text-[11px] text-emerald-400">📍 Location pin saved</div>}
      </div>
      {url && (
        <a href={url} target="_blank" rel="noreferrer"
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-bold">
          <Navigation className="w-3.5 h-3.5" /> Navigate
        </a>
      )}
    </div>
  );
}

const DELIVERY_STEPS = [
  { key: 'pickup', label: '1. Pickup from shop (merchant OTP)' },
  { key: 'arrive', label: '2. Reach customer (arrival OTP)' },
  { key: 'selection', label: '3. Trial + kept/return selection OTP' },
  { key: 'return', label: '4. Return pieces to shop (return OTP)' },
];
function stepIndex(status: string, deliveryType?: string) {
  if (status === 'delivery_assigned' || status === 'ready_for_pickup') return 0;
  if (status === 'picked_up') return 1;
  if (status === 'trial_in_progress') return 2;
  if (status === 'returning_to_merchant') return 3;
  if (['completed', 'delivered'].includes(status)) return 4;
  return -1;
}
export function DeliveryChecklist({ order }: { order: any }) {
  const idx = stepIndex(order.status, order.deliveryType);
  if (idx < 0) return null;
  const steps = order.deliveryType === 'regular'
    ? DELIVERY_STEPS.slice(0, 2).map((s, i) => i === 1 ? { ...s, label: '2. Deliver to customer (delivery OTP)' } : s)
    : DELIVERY_STEPS;
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-3 space-y-1.5">
      <div className="text-[11px] uppercase tracking-widest text-muted-foreground font-bold">Delivery checklist</div>
      {steps.map((s, i) => (
        <div key={s.key} className={`flex items-center gap-2 text-sm ${i < idx ? 'text-emerald-400' : i === idx ? 'text-white font-semibold' : 'text-white/40'}`}>
          <span className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] ${i < idx ? 'border-emerald-400 bg-emerald-500/15' : i === idx ? 'border-primary bg-primary/15' : 'border-white/20'}`}>
            {i < idx ? <Check className="w-3 h-3" /> : i + 1}
          </span>
          {s.label.replace(/^\d+\. /, '')}{i === idx && idx < steps.length ? ' — now' : ''}
        </div>
      ))}
    </div>
  );
}

export function TrialItemRow({ item, badge }: { item: any; badge?: string }) {
  const img = item.product?.images?.[0] || item.product?.imageUrl || item.imageUrl || item.image;
  return (
    <div className="py-2 flex items-center gap-3 text-sm">
      {img
        ? <img src={img} alt={item.product?.name || 'Product'} className="w-12 h-14 rounded-lg object-cover shrink-0 border border-white/10" />
        : <div className="w-12 h-14 rounded-lg bg-white/5 border border-white/10 shrink-0 flex items-center justify-center text-[10px] text-muted-foreground">No photo</div>}
      <div className="flex-1 min-w-0">
        <div className="text-white/90 font-medium truncate">{item.product?.name || item.name || 'Product'}</div>
        <div className="text-xs text-muted-foreground">Size {item.size} · {item.color} × {item.quantity}{badge ? ` · ${badge}` : ''}</div>
      </div>
      <span className="text-white/80 font-medium">{formatPrice(parseFloat(item.priceAtSale) * item.quantity)}</span>
    </div>
  );
}

function OrderCard({ order, children, showLocations = true, hideItems = false }: { order: any; children?: React.ReactNode; showLocations?: boolean; hideItems?: boolean }) {
  return (
    <div className="bg-card border border-white/5 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <div className="font-mono font-bold text-white">{order.orderNumber}</div>
          <div className="text-xs text-muted-foreground">
            {new Date(order.createdAt).toLocaleString()}
          </div>
        </div>
        <div className="text-right">
          <div className="text-primary font-medium">{formatPrice(parseFloat(order.heldAmount ?? order.totalAmount))} {order.deliveryType === 'regular' ? 'paid' : 'held'}</div>
          <div className="text-xs text-muted-foreground">{order.deliveryType === 'regular' ? `Regular · delivery fee ${formatPrice(parseFloat(order.deliveryFee ?? '0'))} · 7-day return/exchange` : `Try & Buy · ₹100 fee adjusted if customer keeps 1+ item (charged only if they keep nothing)`} {order.pincode ? `· ${order.pincode}` : ''}</div>
          <div className="text-xs text-amber-400">{statusLabel(order.status)}</div>
          {order.keptAmount != null && (
            <div className="text-xs text-muted-foreground">
              Kept {formatPrice(parseFloat(order.keptAmount))} · Released{' '}
              {formatPrice(parseFloat(order.releasedAmount ?? '0'))}
            </div>
          )}
        </div>
      </div>
      {(order.merchant?.name || order.pickup?.name) && (
        <div className="text-sm text-white/80 flex items-center gap-1.5">
          <Store className="w-4 h-4 text-primary" /> Merchant: <span className="font-semibold text-white">{order.merchant?.name || order.pickup?.name}</span>
          {(order.merchant?.phone || order.pickup?.phone) ? <span className="text-muted-foreground">· {order.merchant?.phone || order.pickup?.phone}</span> : null}
        </div>
      )}
      {order.customer && (
        <div className="text-sm text-white/80 space-y-1">
          <div>{order.customer.name} {order.customer.phone ? `· ${order.customer.phone}` : ''}</div>
          <div className="flex items-start gap-1 text-muted-foreground">
            <MapPin className="w-3.5 h-3.5 mt-0.5" /> {order.shippingAddress}
          </div>
        </div>
      )}
      {showLocations && (order.pickup || order.drop) && (
        <div className="space-y-2">
          <PlaceRow icon={<Store className="w-3.5 h-3.5" />} label="Pickup — merchant shop" place={order.pickup} phone={order.pickup?.phone} />
          <PlaceRow icon={<Home className="w-3.5 h-3.5" />} label="Drop — customer" place={order.drop} phone={order.drop?.phone} />
          {routeUrl(order.pickup, order.drop) && (
            <a href={routeUrl(order.pickup, order.drop)!} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline">
              <Route className="w-3.5 h-3.5" /> Full route: shop → customer
            </a>
          )}
          {order.executive && (
            <div className="text-xs text-muted-foreground">
              Delivery: <span className="text-white/90 font-medium">{order.executive.name}</span>
              {order.executive.phone ? ` · ${order.executive.phone}` : ''}
              {' · '}<span className={order.executive.isOnline ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                {order.executive.isOnline ? '● Online' : '○ Offline'}
              </span>
            </div>
          )}
        </div>
      )}
      {!hideItems && (
        <div className="divide-y divide-white/5">
          {order.items?.map((item: any) => (
            <TrialItemRow key={item.id} item={item}
              badge={item.trialStatus && item.trialStatus !== 'pending' ? item.trialStatus : undefined} />
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

function OtpBox({ label, otp, hint }: { label: string; otp?: string; hint: string }) {
  if (!otp) return null;
  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-center">
      <div className="text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="text-3xl font-mono font-bold text-primary tracking-[0.3em]">{otp}</div>
      <div className="text-xs text-muted-foreground mt-1">{hint}</div>
    </div>
  );
}

/** Merchant: verify pieces, confirm/reject, show pickup + return OTPs. */
export function MerchantTrialOrders() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);

  const load = async () => {
    try {
      setOrders(await api(token, '/trial-orders/merchant'));
    } catch (e: any) {
      toast({ title: 'Error loading trial orders', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { if (token) load(); }, [token]);

  const approve = async (id: number) => { setBusy(id); try { const r = await fetch(`${API_BASE}/api/orders/${id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token') || ''}` }, body: JSON.stringify({ status: 'approved' }) }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Approve failed'); toast({ title: 'Order approved' }); load(); } catch (e: any) { toast({ title: 'Error', description: e.message, variant: 'destructive' }); } finally { setBusy(null); } }; const confirm = async (id: number, accept: boolean) => {
    setBusy(id);
    try {
      await api(token, `/trial-orders/${id}/merchant/confirm`, { accept });
      toast({ title: accept ? 'Confirmed — keep pieces ready for pickup' : 'Rejected — customer amount released' });
      await load();
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (orders.length === 0)
    return <p className="text-muted-foreground text-sm">No trial orders yet. Paid trial orders from your shop will appear here for verification.</p>;

  return (
    <div className="space-y-6">
      {orders.map((order) => {
        const keptItems = (order.items ?? []).filter((i: any) => i.trialStatus === 'kept' || i.itemStatus === 'kept');
        const returningItems = (order.items ?? []).filter((i: any) => i.trialStatus === 'returned' || i.itemStatus === 'returned');
        const pendingItems = (order.items ?? []).filter((i: any) => !keptItems.includes(i) && !returningItems.includes(i));
        const st = order.merchantSettlement;
        const sale = st?.saleAmount ?? keptItems.reduce((s: number, i: any) => s + parseFloat(i.priceAtSale) * i.quantity, 0);
        const commission = st?.commissionAmount ?? 0;
        const payable = st?.merchantPayable ?? Math.max(0, sale - commission);
        return (
        <OrderCard key={order.id} order={order} hideItems>
          {pendingItems.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-widest text-muted-foreground font-bold mb-1">Pieces to verify</div>
              <div className="divide-y divide-white/5">{pendingItems.map((item: any) => <TrialItemRow key={item.id} item={item} />)}</div>
            </div>
          )}
          {keptItems.length > 0 && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="text-xs uppercase tracking-widest text-emerald-400 font-bold mb-1">Kept by customer</div>
              <div className="divide-y divide-white/5">{keptItems.map((item: any) => <TrialItemRow key={item.id} item={item} badge="kept" />)}</div>
              <div className="text-sm space-y-1 pt-2 border-t border-white/10 mt-1">
                <div className="flex justify-between"><span className="text-muted-foreground">Sale amount</span><b>{formatPrice(sale)}</b></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Commission{st?.commissionRate != null ? ` (${st.commissionRate}%)` : ''}</span><span>-{formatPrice(commission)}</span></div>
                <div className="flex justify-between text-emerald-400 font-bold"><span>Merchant payable</span><span>{formatPrice(payable)}</span></div>
              </div>
            </div>
          )}
          {returningItems.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="text-xs uppercase tracking-widest text-amber-400 font-bold mb-1">Returning to shop</div>
              <div className="divide-y divide-white/5">{returningItems.map((item: any) => <TrialItemRow key={item.id} item={item} badge="returning" />)}</div>
            </div>
          )}
          {['pending','pending_approval','merchant_verification'].includes(order.status) && (<div className="flex gap-3"><button disabled={busy === order.id} onClick={() => approve((order as any).orderId ?? order.id)} className="flex-1 py-3 rounded-md bg-emerald-500 text-white font-semibold">Approve Order</button></div>)} {order.status === 'merchant_verification' && (
            <div className="flex gap-3">
              <button disabled={busy === order.id} onClick={() => approve((order as any).orderId ?? order.id)} className="flex-1 py-3 rounded-md bg-emerald-500 text-white font-semibold">Approve Order</button><button disabled={busy === order.id} onClick={() => confirm(order.id, true)}
                className="flex-1 py-3 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-sm font-medium disabled:opacity-50">
                <Check className="w-4 h-4 inline mr-1" /> Approve Order — ready for pickup
              </button>
              <button disabled={busy === order.id} onClick={() => confirm(order.id, false)}
                className="px-5 py-3 rounded-md bg-red-500/10 text-red-400 border border-red-500/30 text-sm font-medium disabled:opacity-50">
                <X className="w-4 h-4 inline mr-1" /> Cannot fulfil
              </button>
            </div>
          )}
          {['delivery_assigned', 'ready_for_pickup'].includes(order.status) && (
            <OtpBox label="Pickup OTP" otp={order.pickupOtp}
              hint="Give this OTP to the delivery person only when handing over all pieces." />
          )}
          {order.status === 'returning_to_merchant' && (
            <OtpBox label="Return OTP" otp={order.returnOtp}
              hint="Give this OTP after checking returned pieces are back in your shop." />
          )}
        </OrderCard>
        );
      })}
    </div>
  );
}

/** Delivery: pickup OTP -> arrival OTP -> kept/return + selection OTP -> return OTP. */
export function DeliveryTrialOrders() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [otp, setOtp] = useState<Record<number, string>>({});
  const [kept, setKept] = useState<Record<number, number[]>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [stepError, setStepError] = useState<Record<string, string>>({});

  const load = async () => {
    try {
      setOrders(await api(token, '/trial-orders/delivery'));
    } catch (e: any) {
      toast({ title: 'Error loading trial orders', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { if (token) load(); }, [token]);

  const act = async (id: number, step: string, body: unknown, done: string) => {
    const key = `${id}:${step}`;
    const code = String((body as any)?.otp ?? '');
    if (!/^\d{6}$/.test(code)) {
      const msg = step === 'return'
        ? 'Enter the 6-digit return OTP from the merchant, then tap Confirm.'
        : 'Enter the 6-digit OTP, then tap Confirm.';
      setStepError((s) => ({ ...s, [key]: msg }));
      toast({ title: 'OTP incomplete', description: msg, variant: 'destructive' });
      return;
    }
    setBusy(id);
    setStepError((s) => ({ ...s, [key]: '' }));
    try {
      const data = await api(token, `/trial-orders/${id}/delivery/${step}`, body);
      toast({ title: done, description: data.releasedAmount ? `Released to customer: ${formatPrice(parseFloat(data.releasedAmount))}` : undefined });
      setOtp((o) => ({ ...o, [id]: '' }));
      await load();
    } catch (e: any) {
      const msg = e.message || 'Confirm failed. Please try again.';
      setStepError((s) => ({ ...s, [key]: msg }));
      toast({ title: 'Confirm failed', description: msg, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (orders.length === 0)
    return <p className="text-muted-foreground text-sm p-6">No trial orders assigned to you.</p>;

  const otpInput = (order: any, label: string, step: string, done: string, extra?: object) => (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          value={otp[order.id] ?? ''}
          onChange={(e) => { setOtp((o) => ({ ...o, [order.id]: e.target.value.replace(/\D/g, '').slice(0, 6) })); setStepError((s) => ({ ...s, [`${order.id}:${step}`]: '' })); }}
          placeholder={label}
          inputMode="numeric"
          aria-label={label}
          className="flex-1 bg-black/40 border border-white/10 rounded-md px-4 py-3 text-white font-mono tracking-widest"
        />
        <button disabled={busy === order.id}
          onClick={() => act(order.id, step, { otp: otp[order.id] ?? '', ...extra }, done)}
          className="px-5 py-3 rounded-md bg-primary text-black text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2">
          {busy === order.id && <Loader2 className="w-4 h-4 animate-spin" />}
          {busy === order.id ? 'Confirming…' : 'Confirm'}
        </button>
      </div>
      {stepError[`${order.id}:${step}`] && (
        <p role="alert" className="text-sm text-red-400 border border-red-500/30 bg-red-500/10 rounded-md px-3 py-2">
          {stepError[`${order.id}:${step}`]}
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-6 p-6 overflow-y-auto">
      <h2 className="text-xl font-serif text-white">Trial Orders</h2>
      {orders.map((order) => (
        <OrderCard key={order.id} order={order}>
          <DeliveryChecklist order={order} />
          {order.customer?.phone && (
            <a href={`tel:${order.customer.phone}`} className="text-sm text-emerald-400 flex items-center gap-1">
              <Phone className="w-3.5 h-3.5" /> Call customer
            </a>
          )}
          {order.status === 'delivery_assigned' && (
            <>
              <p className="text-sm text-muted-foreground">Collect all pieces from the merchant shop, then enter the merchant's pickup OTP.</p>
              {otpInput(order, 'Pickup OTP (from merchant)', 'pickup', 'Picked up')}
            </>
          )}
          {order.status === 'picked_up' && (
            <>
              <p className="text-sm text-muted-foreground">{order.deliveryType === 'regular' ? "At the customer's location, enter the customer's delivery OTP to complete delivery." : "At the customer's location, enter the customer's arrival OTP. The 15–30 minute trial timer starts."}</p>
              {otpInput(order, order.deliveryType === 'regular' ? 'Delivery OTP (from customer)' : 'Arrival OTP (from customer)', 'arrive', order.deliveryType === 'regular' ? 'Delivered' : 'Trial started')}
            </>
          )}
          {order.status === 'trial_in_progress' && (
            <>
              <p className="text-sm text-muted-foreground">
                Trial ends {order.trialEndsAt ? new Date(order.trialEndsAt).toLocaleTimeString() : ''}.
                Mark what the customer keeps; the rest returns to the shop.
              </p>
              <div className="space-y-2">
                {order.items?.map((item: any) => {
                  const isKept = (kept[order.id] ?? []).includes(item.id);
                  const img = item.product?.images?.[0] || item.product?.imageUrl || item.imageUrl;
                  return (
                    <div key={item.id} className={`rounded-lg border p-3 space-y-2 ${isKept ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-white/10 bg-black/20'}`}>
                      <div className="flex gap-3 items-center">
                        {img
                          ? <img src={img} alt={item.product?.name || 'Product'} className="w-14 h-16 rounded-lg object-cover shrink-0 border border-white/10" />
                          : <div className="w-14 h-16 rounded-lg bg-white/5 border border-white/10 shrink-0 flex items-center justify-center text-[10px] text-muted-foreground">No photo</div>}
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{item.product?.name || 'Product'}</div>
                          <div className="text-xs text-muted-foreground">Size {item.size} · {item.color} × {item.quantity}</div>
                          <div className="text-sm font-bold text-primary">{formatPrice(parseFloat(item.priceAtSale) * item.quantity)}</div>
                        </div>
                        <span className={`text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-full border ${isKept ? 'text-emerald-300 border-emerald-500/40' : 'text-amber-300 border-amber-500/40'}`}>{isKept ? 'Kept' : 'Return'}</span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setKept((k) => ({ ...k, [order.id]: Array.from(new Set([...(k[order.id] ?? []), item.id])) }))}
                          className={`flex-1 py-2.5 rounded text-xs uppercase tracking-widest border font-bold ${isKept ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'border-white/10 text-white/60'}`}>
                          Keep
                        </button>
                        <button
                          onClick={() => setKept((k) => ({ ...k, [order.id]: (k[order.id] ?? []).filter((x) => x !== item.id) }))}
                          className={`flex-1 py-2.5 rounded text-xs uppercase tracking-widest border font-bold ${!isKept ? 'bg-amber-500/15 text-amber-300 border-amber-500/40' : 'border-white/10 text-white/60'}`}>
                          Return
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {otpInput(order, 'Selection OTP (from customer)', 'selection', 'Selection confirmed — kept amount debited, balance released', { keptItemIds: kept[order.id] ?? [] })}
            </>
          )}
          {order.status === 'returning_to_merchant' && (
            <>
              <p className="text-sm text-muted-foreground">Return these pieces to the merchant shop, then enter the merchant's return OTP and tap Confirm to close the order.</p>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                <div className="text-xs uppercase tracking-widest text-amber-400 font-bold mb-1">Returning to shop</div>
                <div className="divide-y divide-white/5">
                  {(order.items ?? []).filter((i: any) => i.trialStatus === 'returned' || i.itemStatus === 'returned')
                    .map((item: any) => <TrialItemRow key={item.id} item={item} badge="returning" />)}
                </div>
              </div>
              {otpInput(order, 'Return OTP (from merchant)', 'return', 'Order completed')}
            </>
          )}
        </OrderCard>
      ))}
    </div>
  );
}

/** Customer: my trial orders with arrival + selection OTPs. */
export function CustomerTrialOrders() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setOrders(await api(token, '/trial-orders/mine'));
    } catch (e: any) {
      toast({ title: 'Error loading your trial orders', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { if (token) load(); }, [token]);

  if (loading) return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (orders.length === 0) return null;

  return (
    <div className="space-y-6 mt-12">
      <h2 className="text-2xl font-serif text-white">My Orders</h2>
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} showLocations={false}>
          {['delivery_assigned', 'picked_up'].includes(order.status) && (
            <OtpBox label={order.deliveryType === 'regular' ? 'Delivery OTP' : 'Arrival OTP'} otp={order.arrivalOtp}
              hint={order.deliveryType === 'regular' ? 'Give this OTP to the delivery person when you receive your order.' : 'Give this OTP to the delivery person when they reach your home. Your 15–30 minute trial starts then.'} />
          )}
          {order.deliveryType === 'regular' && order.status === 'delivered' && (
            <div className="flex gap-2">
              {(['return', 'exchange'] as const).map((rt) => (
                <button key={rt} className="text-sm text-amber-300 border border-amber-500/30 rounded-md px-4 py-2 capitalize"
                  onClick={async () => {
                    try {
                      await api(token, `/trial-orders/${order.id}/return-request`, { returnType: rt });
                      toast({ title: `${rt} requested — we will arrange pickup` });
                      await load();
                    } catch (e: any) { toast({ title: 'Error', description: e.message, variant: 'destructive' }); }
                  }}>
                  Request {rt} (within 7 days)
                </button>
              ))}
            </div>
          )}
          {order.status === 'trial_in_progress' && (
            <OtpBox label="Selection OTP" otp={order.selectionOtp}
              hint="After choosing what to keep, give this OTP to confirm. Kept amount is debited and the balance released to you." />
          )}
          {['payment_pending', 'merchant_verification', 'ready_for_pickup', 'delivery_assigned'].includes(order.status) && (
            <button
              onClick={async () => {
                try {
                  await api(token, `/trial-orders/${order.id}/cancel`, {});
                  toast({ title: 'Order cancelled — held amount released' });
                  await load();
                } catch (e: any) {
                  toast({ title: 'Error', description: e.message, variant: 'destructive' });
                }
              }}
              className="text-sm text-red-400 border border-red-500/30 rounded-md px-4 py-2">
              Cancel order
            </button>
          )}
        </OrderCard>
      ))}
    </div>
  );
}

/** Admin: all trial orders, assign delivery, see every OTP/status. */
export function AdminTrialOrders() {
  const { token } = useAuth();
  const { toast } = useToast();
  const [orders, setOrders] = useState<any[]>([]);
  const [executives, setExecutives] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setOrders(await api(token, '/trial-orders/admin'));
      const res = await fetch(`${API_BASE}/api/executives`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) setExecutives(await res.json());
    } catch (e: any) {
      toast({ title: 'Error loading trial orders', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { if (token) load(); }, [token]);

  if (loading) return <div className="p-8 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-6 mb-10">
      <h2 className="font-serif text-xl text-white">Orders (Regular + Try &amp; Buy)</h2>
      {orders.length === 0 && <p className="text-muted-foreground text-sm">No trial orders yet.</p>}
      {orders.map((order) => (
        <OrderCard key={order.id} order={order}>
          <div className="text-xs text-muted-foreground">
            Payment: {order.paymentStatus}
            {order.executiveId ? ` · Executive #${order.executiveId}` : ' · No executive assigned'}
          </div>
          {order.status === 'return_requested' && (
            <button className="px-4 py-2 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-sm"
              onClick={async () => {
                try {
                  await api(token, `/trial-orders/${order.id}/return/complete`, {});
                  toast({ title: 'Return/exchange completed' });
                  await load();
                } catch (e: any) { toast({ title: 'Error', description: e.message, variant: 'destructive' }); }
              }}>
              Pieces received — complete {order.returnType ?? 'return'}{order.returnType === 'return' ? ' + refund items' : ''}
            </button>
          )}
          {['ready_for_pickup', 'delivery_assigned', 'merchant_verification'].includes(order.status) && executives.length > 0 && (
            <div className="flex gap-2 items-center">
              <select id={`exec-${order.id}`} className="bg-black/40 border border-white/10 rounded-md px-3 py-2 text-white text-sm">
                {executives.map((e: any) => (
                  <option key={e.id} value={e.id}>{e.name ?? `Executive #${e.id}`} — {e.isOnline ? '● Online' : '○ Offline'}</option>
                ))}
              </select>
              <button
                onClick={async () => {
                  const sel = document.getElementById(`exec-${order.id}`) as HTMLSelectElement;
                  try {
                    const r = await api(token, `/trial-orders/${order.id}/assign`, { executiveId: Number(sel.value) });
                    toast({ title: 'Delivery person assigned', description: r.warning || undefined, variant: r.warning ? 'destructive' : undefined });
                    await load();
                  } catch (e: any) {
                    toast({ title: 'Error', description: e.message, variant: 'destructive' });
                  }
                }}
                className="px-4 py-2 rounded-md bg-primary text-black text-sm font-semibold">
                Assign delivery
              </button>
            </div>
          )}
        </OrderCard>
      ))}
    </div>
  );
}
