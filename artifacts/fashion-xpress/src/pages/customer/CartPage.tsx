import React, { useState, useEffect, useMemo } from 'react';
import { formatPrice } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Link, useLocation } from 'wouter';
import {
  Trash2, Loader2, ArrowRight, ArrowLeft, ShoppingBag, Sparkles,
  Tag, ChevronRight, X, CheckCircle2, Info, ChevronDown, ChevronUp,
  HelpCircle, ShieldCheck, Lock, Heart, Home, Plus
} from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/context/AuthContext';
import { usePincode } from '@/context/PincodeContext';
import { getApiBaseUrl } from '@/lib/api-config';

const EXPRESS_ABOVE_300_CHARGE = 40;
const EXPRESS_UNDER_300_CHARGE = 100;
const TRY_BUY_FEE = 100;
const FEE_RULE_TEXT = '₹40 for orders above ₹300, ₹100 for orders under ₹300. Try & Buy: ₹100 fee included upfront — adjusted in your final payment if you keep 1+ item, charged only if you keep nothing.';

function computeDeliveryCharge(mode: DeliveryMode, itemTotal: number): number {
  if (mode === 'try-buy') return TRY_BUY_FEE;
  return itemTotal >= 300 ? EXPRESS_ABOVE_300_CHARGE : EXPRESS_UNDER_300_CHARGE;
}

export interface CouponOption {
  code: string;
  title: string;
  savings: string;
  discountType: 'flat' | 'percent';
  discountValue: number;
  maxDiscount: number | null;
  minOrder: number;
  terms: string[];
}

const TOP_UP_CHIPS = [
  { key: 'all', label: 'Trending', keyword: '' },
  { key: 'ethnic', label: 'Ethnic', keyword: 'ethnic' },
  { key: 'jewellery', label: 'Jewellery', keyword: 'jewel' },
  { key: 'accessories', label: 'Accessories', keyword: 'access' },
  { key: 'tops', label: 'Tops', keyword: 'top' },
  { key: 'kurtas', label: 'Kurtas', keyword: 'kurta' },
];

type DeliveryMode = 'try-buy' | 'express';

/* ── How Try & Buy Works Modal ────────────────────────────────── */
function HowItWorksModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const steps = [
    { n: '1', title: 'Pay Online via Razorpay', desc: 'Prepay your order plus the ₹100 Try & Buy fee. Keep 1+ item and the ₹100 is adjusted in your final payment — no extra charge. (No COD available.)' },
    { n: '2', title: 'Try at Home in 45 Mins', desc: 'Our Fashion Executive brings your outfits and waits while you try everything on.' },
    { n: '3', title: 'Hand Back Unwanted Items', desc: 'Return any item you don’t love on the spot. Keep 1+ item and the ₹100 fee is adjusted; not keeping anything? Only the ₹100 fee applies.' },
    { n: '4', title: 'Share OTP & Get Auto-Refund', desc: 'Share your 4-digit Trial OTP to confirm kept items. Returned items and the adjusted ₹100 fee auto-refund via Razorpay.' },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-card border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold font-serif text-foreground">How Try &amp; Buy Works</h2>
            <p className="text-xs text-muted-foreground">Prepaid with instant auto-refund on returns</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
            <X className="w-4 h-4 text-foreground" />
          </button>
        </div>
        <div className="space-y-3.5">
          {steps.map(s => (
            <div key={s.n} className="flex gap-3">
              <div className="w-7 h-7 rounded-full bg-primary/15 text-primary font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                {s.n}
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">{s.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground bg-muted/60 rounded-xl p-3">
          OTP confirms final acceptance. Once shared with the delivery partner after trying all items, the order cannot be reversed, returned, or exchanged.
        </p>
        <Button onClick={onClose} className="w-full h-11 rounded-xl text-xs font-bold uppercase tracking-wider">
          Got it
        </Button>
      </div>
    </div>
  );
}

/* ── Coupons Modal ────────────────────────────────────────────── */
function CouponsModal({
  open, onClose, onApply, applied, total, coupons, token, loading, error, onRetry, items,
}: {
  open: boolean; onClose: () => void;
  onApply: (code: string, discount: number) => void;
  applied: string | null; total: number;
  coupons: CouponOption[]; token: string | null;
  loading: boolean; error: string; onRetry: () => void; items?: { productId: number; quantity: number }[];
}) {
  const [expandedTerms, setExpandedTerms] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [validating, setValidating] = useState(false);
  const { toast } = useToast();
  const apiBase = getApiBaseUrl();

  if (!open) return null;

  const tryApply = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setValidating(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${apiBase}/api/coupons/validate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: clean, subtotal: total, items: items ?? [] }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast({ title: 'Cannot apply coupon', description: json?.error || 'Invalid coupon', variant: 'destructive' });
        return;
      }
      onApply(json.code, Number(json.discount || 0));
      onClose();
    } catch {
      const c = coupons.find(x => x.code === clean);
      if (!c) { toast({ title: 'Invalid coupon', variant: 'destructive' }); return; }
      if (total < c.minOrder) {
        toast({ title: 'Cannot apply', description: `Min order ₹${c.minOrder}.`, variant: 'destructive' });
        return;
      }
      const discount =
        c.discountType === 'flat'
          ? c.discountValue
          : Math.min(Math.round((total * c.discountValue) / 100), c.maxDiscount || 99999);
      onApply(c.code, discount);
      onClose();
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg bg-card border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl z-10 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 className="text-lg font-bold font-serif text-foreground">Savings</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Apply a coupon to save more</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
            <X className="w-4 h-4 text-foreground" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-3 flex gap-2">
          <input
            type="text" value={manualCode}
            onChange={e => setManualCode(e.target.value.toUpperCase())}
            placeholder="Enter coupon code"
            className="flex-1 h-11 rounded-xl border border-border bg-background px-4 text-sm font-mono tracking-wider text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          <button
            onClick={() => tryApply(manualCode)} disabled={!manualCode || validating}
            className="h-11 px-5 rounded-xl bg-primary text-primary-foreground text-sm font-bold uppercase tracking-wider disabled:opacity-40"
          >
            {validating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'APPLY'}
          </button>
        </div>

        <p className="px-5 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Available Coupons</p>

        <div className="px-5 pb-6 space-y-3 max-h-72 overflow-y-auto no-scrollbar">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin text-primary" /> Loading coupons…
            </div>
          ) : error ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-destructive">{error}</p>
              <button type="button" onClick={onRetry} className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold">Try again</button>
            </div>
          ) : coupons.length === 0 ? (
            <div className="py-8 text-center space-y-1">
              <Tag className="w-8 h-8 mx-auto text-muted-foreground" />
              <p className="text-sm font-semibold text-foreground">No coupons available right now</p>
              <p className="text-xs text-muted-foreground">New offers will appear here. You can still enter a code above.</p>
            </div>
          ) : coupons.map(c => {
            const isApplied = applied === c.code;
            const eligible = total >= c.minOrder;
            return (
              <div key={c.code} className={`border rounded-2xl overflow-hidden transition-all ${isApplied ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-border bg-background'}`}>
                <div className="flex items-center justify-between px-4 pt-3 pb-2">
                  <div className={`border-2 border-dashed rounded-xl px-3 py-1.5 font-mono font-bold text-sm tracking-widest ${isApplied ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400' : 'border-primary text-primary'}`}>
                    {c.code}
                  </div>
                  {isApplied ? (
                    <span className="text-emerald-600 dark:text-emerald-400 text-xs font-bold flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> APPLIED</span>
                  ) : (
                    <button onClick={() => tryApply(c.code)} disabled={!eligible || validating} className="text-primary text-xs font-bold hover:opacity-70 disabled:opacity-30">APPLY</button>
                  )}
                </div>
                <p className="px-4 pb-2 text-xs text-foreground/70">{c.title}</p>
                <div className="border-t border-dashed border-border mx-4" />
                <p className="px-4 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">{c.savings}</p>
                <div className="border-t border-dashed border-border mx-4" />
                <button
                  className="flex items-center gap-1.5 px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground w-full"
                  onClick={() => setExpandedTerms(expandedTerms === c.code ? null : c.code)}
                >
                  Terms &amp; Conditions
                  {expandedTerms === c.code ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {expandedTerms === c.code && (
                  <ul className="px-4 pb-3 space-y-1">
                    {c.terms.map((t, i) => <li key={i} className="text-xs text-muted-foreground">• {t}</li>)}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ── Main Cart Page ───────────────────────────────────────────── */
export function CartPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { token, isAuthenticated } = useAuth();
  const { selectedPincode, selectedPincodeInfo } = usePincode();
  const apiBase = getApiBaseUrl();

  const [cartItems, setCartItems] = useState<any[]>([]);
  const [topUpProducts, setTopUpProducts] = useState<any[]>([]);
  const [topUpFilter, setTopUpFilter] = useState<string>('all');
  const [addingTopUpId, setAddingTopUpId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [coupons, setCoupons] = useState<CouponOption[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(true);
  const [couponsError, setCouponsError] = useState('');
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [showFeeTooltip, setShowFeeTooltip] = useState(false);

  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(() => {
    try { return JSON.parse(sessionStorage.getItem('checkout_draft') || '{}').couponCode || null; } catch { return null; }
  });
  const [validatedDiscount, setValidatedDiscount] = useState<number>(() => {
    try { return Number(JSON.parse(sessionStorage.getItem('checkout_draft') || '{}').discountAmount || 0); } catch { return 0; }
  });
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(() => {
    try {
      const m = JSON.parse(sessionStorage.getItem('checkout_draft') || '{}').deliveryMode;
      return m === 'express' ? 'express' : 'try-buy';
    } catch { return 'try-buy'; }
  });

  useEffect(() => {
    sessionStorage.setItem('checkout_draft', JSON.stringify({
      deliveryMode,
      couponCode: appliedCoupon,
      discountAmount: validatedDiscount,
    }));
  }, [deliveryMode, appliedCoupon, validatedDiscount]);

  const fetchCoupons = async () => {
    setCouponsLoading(true);
    setCouponsError('');
    try {
      const res = await fetch(`${apiBase}/api/coupons`);
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not load coupons. Please try again.');
      setCoupons(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setCoupons([]);
      setCouponsError(err?.message || 'Could not load coupons. Please try again.');
    } finally {
      setCouponsLoading(false);
    }
  };

  useEffect(() => {
    fetchCoupons();
    fetch(`${apiBase}/api/products`)
      .then(r => (r.ok ? r.json() : null))
      .then(raw => {
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
        setTopUpProducts(list);
      })
      .catch(() => {});
  }, [apiBase]);

  const fetchCart = async () => {
    setIsLoading(true);
    if (!isAuthenticated || !token) {
      try {
        const guestCart = JSON.parse(localStorage.getItem('guest_cart') || '[]');
        setCartItems(guestCart);
      } catch {
        setCartItems([]);
      }
      setIsLoading(false);
      return;
    }
    try {
      const res = await fetch(`${apiBase}/api/home-visit-cart`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setCartItems(Array.isArray(data) ? data : []);
      } else {
        setCartItems([]);
      }
    } catch {
      setCartItems([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { fetchCart(); }, [isAuthenticated, token]);

  const handleRemove = async (productId: number, size?: string) => {
    setRemovingId(productId);
    try {
      if (isAuthenticated && token) {
        await fetch(`${apiBase}/api/home-visit-cart/${productId}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
        });
      } else {
        const updated = cartItems.filter(item => {
          const id = item.productId || item.product?.id || item.id;
          return !(id === productId && (!size || item.size === size));
        });
        localStorage.setItem('guest_cart', JSON.stringify(updated));
      }
      setCartItems(prev => prev.filter(item => {
        const id = item.productId || item.product?.id || item.id;
        return !(id === productId && (!size || item.size === size));
      }));
      window.dispatchEvent(new Event('tfx-cart-updated'));
      toast({ title: 'Removed from cart' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message || 'Failed to remove', variant: 'destructive' });
    } finally {
      setRemovingId(null);
    }
  };

  const handleClearCart = async () => {
    if (cartItems.length === 0) return;
    if (isAuthenticated && token) {
      await fetch(`${apiBase}/api/home-visit-cart`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    } else {
      localStorage.removeItem('guest_cart');
    }
    setCartItems([]);
    setAppliedCoupon(null);
    setValidatedDiscount(0);
    window.dispatchEvent(new Event('tfx-cart-updated'));
    toast({ title: 'Cart cleared' });
  };

  const handleQuickAddTopUp = async (product: any) => {
    setAddingTopUpId(product.id);
    const defaultSize = Array.isArray(product.sizes) && product.sizes[0] ? product.sizes[0] : 'M';
    try {
      if (isAuthenticated && token) {
        const res = await fetch(`${apiBase}/api/home-visit-cart`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ productId: product.id, size: defaultSize, quantity: 1 }),
        });
        if (!res.ok) throw new Error('Could not add item');
        await fetchCart();
      } else {
        const existing = JSON.parse(localStorage.getItem('guest_cart') || '[]');
        const next = [...existing, { productId: product.id, product, size: defaultSize, quantity: 1 }];
        localStorage.setItem('guest_cart', JSON.stringify(next));
        setCartItems(next);
      }
      window.dispatchEvent(new Event('tfx-cart-updated'));
      toast({ title: `Added ${product.name}`, description: `Size ${defaultSize}` });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setAddingTopUpId(null);
    }
  };

  const itemTotal = useMemo(() => cartItems.reduce((sum, item) => {
    const product = item.product || item;
    return sum + (Number(product.sellingPrice) || 0) * (Number(item.quantity) || 1);
  }, 0), [cartItems]);

  const coupon = coupons.find(c => c.code === appliedCoupon);
  const couponDiscount = useMemo(() => {
    if (!appliedCoupon) return 0;
    if (coupon && itemTotal < coupon.minOrder) return 0;
    if (validatedDiscount > 0) return Math.min(validatedDiscount, itemTotal);
    if (!coupon) return 0;
    if (coupon.discountType === 'flat') return Math.min(coupon.discountValue, itemTotal);
    const pct = Math.round((itemTotal * coupon.discountValue) / 100);
    return Math.min(pct, coupon.maxDiscount || pct, itemTotal);
  }, [appliedCoupon, coupon, itemTotal, validatedDiscount]);

  const deliveryCharge = computeDeliveryCharge(deliveryMode, itemTotal);
  const finalTotal = Math.max(0, itemTotal - couponDiscount + deliveryCharge);

  const visibleTopUps = useMemo(() => {
    const cartIds = new Set(cartItems.map(it => Number(it.productId || it.product?.id || it.id)));
    const chip = TOP_UP_CHIPS.find(c => c.key === topUpFilter);
    const pool = topUpProducts.filter(p => !cartIds.has(p.id));
    if (!chip || !chip.keyword) return pool.slice(0, 10);
    const matched = pool.filter(p =>
      `${p.name} ${p.categoryName || ''} ${p.brandName || ''}`
        .toLowerCase()
        .includes(chip.keyword),
    );
    return (matched.length > 0 ? matched : pool).slice(0, 10);
  }, [topUpProducts, cartItems, topUpFilter]);

  const handleApplyCoupon = (code: string, discount: number) => {
    setAppliedCoupon(code);
    setValidatedDiscount(discount);
    toast({ title: `Coupon "${code}" applied!`, description: `You save ${formatPrice(discount)}.` });
  };

  const handleProceedToCheckout = () => {
    sessionStorage.setItem('checkout_draft', JSON.stringify({
      deliveryMode,
      couponCode: couponDiscount > 0 ? appliedCoupon : null,
      discountAmount: couponDiscount,
    }));
    if (!isAuthenticated) {
      toast({
        title: 'Verify with WhatsApp OTP',
        description: 'Sign in quickly with your WhatsApp number to complete prepaid checkout.',
      });
      setLocation('/login?next=/checkout');
      return;
    }
    setLocation('/checkout');
  };

  const addressLabel = selectedPincodeInfo
    ? `${selectedPincodeInfo.area}, ${selectedPincodeInfo.city}`
    : selectedPincode
      ? `Pincode ${selectedPincode}`
      : 'Select delivery address';

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading your checkout…</p>
      </div>
    );
  }

  return (
    <>
      <CouponsModal
        open={couponModalOpen} onClose={() => setCouponModalOpen(false)}
        onApply={handleApplyCoupon} applied={appliedCoupon} total={itemTotal}
        coupons={coupons} token={token}
        loading={couponsLoading} error={couponsError} onRetry={fetchCoupons} items={cartItems.map((it:any)=>({productId:Number(it.productId||it.product?.id||it.id),quantity:Number(it.quantity||1)}))}
      />
      <HowItWorksModal open={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} />

      {/* ── Top Checkout Sub-header (matching screenshot 1) ── */}
      <div className="sticky top-20 z-30 bg-background/95 backdrop-blur-lg border-b border-border">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="w-8 h-8 rounded-full hover:bg-muted flex items-center justify-center">
              <ArrowLeft className="w-4 h-4 text-foreground" />
            </Link>
            <div className="w-9 h-9 rounded-xl bg-[#0c3b29] border border-[#d4af63]/50 text-[#f7eed9] font-brand font-black text-xs flex items-center justify-center shrink-0">
              TFX
            </div>
            <h1 className="text-lg font-serif font-bold text-foreground">Checkout</h1>
          </div>
          <div className="flex items-center gap-1.5">
            {cartItems.length > 0 && (
              <button
                onClick={handleClearCart}
                aria-label="Clear cart"
                className="w-9 h-9 rounded-full hover:bg-destructive/10 text-destructive flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <Link
              href="/wishlist"
              aria-label="Wishlist"
              className="w-9 h-9 rounded-full hover:bg-muted text-foreground flex items-center justify-center transition-colors"
            >
              <Heart className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-40">
        {cartItems.length === 0 ? (
          <div className="text-center py-24 border border-border rounded-3xl bg-card/30 max-w-lg mx-auto p-12">
            <div className="w-16 h-16 rounded-2xl bg-foreground/5 flex items-center justify-center mx-auto mb-4 border border-border">
              <ShoppingBag className="w-8 h-8 text-muted-foreground" />
            </div>
            <h3 className="text-2xl font-serif text-foreground mb-2">Your cart is empty</h3>
            <p className="text-muted-foreground text-sm mb-6">Browse our collection and add pieces for Express Delivery or Try &amp; Buy at home.</p>
            <Link href="/categories">
              <Button className="tracking-widest uppercase text-xs font-bold gap-2">
                Explore Categories <ArrowRight className="w-4 h-4" />
              </Button>
            </Link>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row gap-8">

            {/* ── Left Column: items + savings + delivery + top-ups ── */}
            <div className="flex-1 space-y-5 min-w-0">

              {/* Cart items */}
              <div className="space-y-3">
                {cartItems.map((item, index) => {
                  const product = item.product || item;
                  const productId = item.productId || product.id;
                  const images = Array.isArray(product.images) && product.images.length > 0
                    ? product.images : [product.imageUrl || '/hero.jpg'];
                  return (
                    <div key={item.id || `${productId}-${index}`} className="flex gap-4 p-3.5 rounded-2xl border border-border bg-card shadow-sm">
                      <Link href={`/products/${productId}`} className="w-20 h-24 rounded-xl overflow-hidden bg-muted shrink-0 block">
                        <img src={images[0]} alt={product.name} className="w-full h-full object-cover" />
                      </Link>
                      <div className="flex-1 flex flex-col justify-between min-w-0">
                        <div>
                          {product.brandName && (
                            <span className="text-[10px] font-bold text-primary uppercase tracking-wider block">{product.brandName}</span>
                          )}
                          <Link href={`/products/${productId}`} className="text-sm font-serif font-bold text-foreground hover:text-primary transition-colors line-clamp-1">
                            {product.name}
                          </Link>
                          <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-3">
                            <span>Size: <strong className="text-foreground">{item.size || 'M'}</strong></span>
                            <span>Qty: <strong className="text-foreground">{item.quantity || 1}</strong></span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2">
                          <div className="text-sm font-black text-foreground">{formatPrice((Number(product.sellingPrice) || 0) * (Number(item.quantity) || 1))}</div>
                          <button
                            onClick={() => handleRemove(productId, item.size)} disabled={removingId === productId}
                            className="text-xs text-muted-foreground hover:text-destructive transition-colors flex items-center gap-1 font-semibold p-1"
                          >
                            {removingId === productId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><Trash2 className="w-3.5 h-3.5" /> Remove</>}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* ── Savings ── */}
              <div className="rounded-2xl border border-border bg-card overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h3 className="font-bold text-foreground text-xs uppercase tracking-wider">Savings</h3>
                </div>
                <button
                  type="button"
                  id="view-coupons-btn"
                  onClick={() => { setCouponModalOpen(true); fetchCoupons(); }}
                  className="flex items-center gap-3 w-full px-4 py-3.5 hover:bg-muted/40 transition-colors group"
                >
                  <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center shrink-0">
                    <Tag className="w-4 h-4 text-primary" />
                  </div>
                  <span className="flex-1 text-left text-sm font-semibold text-foreground">
                    {appliedCoupon && couponDiscount > 0 ? `Coupon: ${appliedCoupon}` : 'View All Coupons'}
                  </span>
                  {appliedCoupon && couponDiscount > 0
                    ? <span className="text-xs text-emerald-600 dark:text-emerald-400 font-bold">-{formatPrice(couponDiscount)}</span>
                    : <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />}
                </button>
                {appliedCoupon && couponDiscount > 0 && (
                  <div className="px-4 py-3 flex items-center justify-between bg-emerald-500/5 border-t border-border">
                    <div className="flex items-center gap-2.5">
                      <div className="border-2 border-dashed border-emerald-500 rounded-lg px-2.5 py-1 font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400">
                        {appliedCoupon}
                      </div>
                      <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                        You saved {formatPrice(couponDiscount)}!
                      </span>
                    </div>
                    <button onClick={() => { setAppliedCoupon(null); setValidatedDiscount(0); }} className="w-6 h-6 rounded-full bg-muted flex items-center justify-center">
                      <X className="w-3 h-3 text-muted-foreground" />
                    </button>
                  </div>
                )}
              </div>

              {/* ── DELIVERY OPTION (Exact screenshot 1 structure, TFX Emerald/Gold theme) ── */}
              <div className="space-y-3">
                <h2 className="font-black text-foreground text-sm uppercase tracking-wider px-1">Delivery Option</h2>

                {/* Try & Buy */}
                <div
                  role="button"
                  tabIndex={0}
                  id="delivery-try-buy"
                  onClick={() => setDeliveryMode('try-buy')}
                  onKeyDown={e => e.key === 'Enter' && setDeliveryMode('try-buy')}
                  className={`w-full text-left rounded-2xl border-2 p-4 transition-all duration-200 cursor-pointer bg-card ${deliveryMode === 'try-buy' ? 'border-primary shadow-md' : 'border-border'}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${deliveryMode === 'try-buy' ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground'}`}>
                        {deliveryMode === 'try-buy' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      </div>
                      <span className="font-bold text-foreground text-sm">Try &amp; Buy</span>
                    </div>
                    <span className="text-xs font-bold text-primary">{formatPrice(TRY_BUY_FEE)} Fee</span>
                  </div>
                  <ul className="pl-7 space-y-1 text-xs text-muted-foreground leading-relaxed">
                    <li>• Look for Try &amp; Buy eligible products in your cart.</li>
                    <li>• Our delivery partner will bring the products and you can try and buy the ones you like.</li>
                    <li>• <strong className="text-foreground">OTP confirms final acceptance.</strong> Once shared with the delivery partner after trying all items, the order cannot be reversed, returned, or exchanged.</li>
                    <li>• Returned items are automatically refunded via Razorpay (prepaid only, no COD).</li>
                    <li>• Keep 1+ item and the ₹100 fee is <strong className="text-foreground">adjusted in your final payment</strong> — you pay only for the items you keep.</li>
                    <li>• Not keeping anything? No worries — only the <strong className="text-foreground">₹100</strong> Try &amp; Buy fee will be charged.</li>
                  </ul>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setHowItWorksOpen(true); }}
                    className="mt-3 ml-7 flex items-center justify-between gap-3 text-xs font-bold text-foreground bg-muted/80 hover:bg-muted px-4 py-3 rounded-xl w-[calc(100%-1.75rem)] transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <HelpCircle className="w-4 h-4 text-primary" /> How It Works?
                    </span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </button>
                </div>

                {/* EXPRESS */}
                <div
                  role="button"
                  tabIndex={0}
                  id="delivery-express"
                  onClick={() => setDeliveryMode('express')}
                  onKeyDown={e => e.key === 'Enter' && setDeliveryMode('express')}
                  className={`w-full text-left rounded-2xl border-2 p-4 transition-all duration-200 cursor-pointer bg-card ${deliveryMode === 'express' ? 'border-primary shadow-md' : 'border-border'}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${deliveryMode === 'express' ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground'}`}>
                        {deliveryMode === 'express' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      </div>
                      <span className="font-bold text-foreground text-sm tracking-wider">Express Delivery</span>
                    </div>
                    <span className="text-xs font-bold text-foreground">
                      {formatPrice(itemTotal >= 300 ? EXPRESS_ABOVE_300_CHARGE : EXPRESS_UNDER_300_CHARGE)}
                    </span>
                  </div>
                  <ul className="pl-7 space-y-1 text-xs text-muted-foreground">
                    <li>• Our delivery partner will deliver the products at your location.</li>
                    <li>• Exchange/returns allowed up to 7 days from date of delivery.</li>
                  </ul>
                </div>
              </div>

              {/* ── LAST MINUTE TOP-UP (matching screenshot 3) ── */}
              {visibleTopUps.length > 0 && (
                <div className="pt-2 space-y-4">
                  <div className="text-center">
                    <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-foreground">
                      Last Minute Top-Up
                    </h2>
                    <p className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                      Little things you might need
                    </p>
                  </div>

                  {/* Circular quick category chips */}
                  <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
                    {TOP_UP_CHIPS.map((chip, idx) => {
                      const img = topUpProducts[idx % topUpProducts.length]?.images?.[0] || '/hero.jpg';
                      const active = topUpFilter === chip.key;
                      return (
                        <button
                          key={chip.key}
                          type="button"
                          onClick={() => setTopUpFilter(chip.key)}
                          className="flex flex-col items-center gap-1.5 shrink-0 w-16"
                        >
                          <div className={`w-14 h-14 rounded-full overflow-hidden border-2 bg-muted transition-all ${active ? 'border-primary ring-2 ring-primary/25' : 'border-border'}`}>
                            <img src={img} alt={chip.label} className="w-full h-full object-cover" />
                          </div>
                          <span className={`text-[10px] truncate w-full text-center ${active ? 'font-bold text-primary' : 'text-muted-foreground font-medium'}`}>
                            {chip.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Horizontal add-on product carousel */}
                  <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2">
                    {visibleTopUps.map((p) => (
                      <div key={p.id} className="w-36 sm:w-40 shrink-0 rounded-2xl border border-border bg-card overflow-hidden flex flex-col">
                        <Link href={`/products/${p.id}`} className="aspect-square bg-muted block overflow-hidden">
                          <img src={p.images?.[0] || '/hero.jpg'} alt={p.name} className="w-full h-full object-cover" loading="lazy" />
                        </Link>
                        <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold text-foreground line-clamp-1">{p.name}</div>
                            <div className="text-xs font-black text-foreground">{formatPrice(p.sellingPrice)}</div>
                          </div>
                          <button
                            type="button"
                            disabled={addingTopUpId === p.id}
                            onClick={() => handleQuickAddTopUp(p)}
                            className="w-full h-8 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center gap-1 hover:opacity-90 transition-opacity"
                          >
                            {addingTopUpId === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <><Plus className="w-3.5 h-3.5" /> Add</>}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ── Right Column: BILL DETAILS with exact Delivery Charge tooltip ── */}
            <div className="w-full lg:w-96 shrink-0">
              <div className="bg-card border border-border rounded-3xl p-6 lg:sticky lg:top-36 shadow-xl space-y-5">

                <div>
                  <h3 className="font-black text-foreground text-sm uppercase tracking-wider mb-4">Bill Details</h3>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-medium">Item Total</span>
                      <span className="font-bold text-foreground">{formatPrice(itemTotal)}</span>
                    </div>
                    {couponDiscount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground font-medium">Coupon Discount</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">-{formatPrice(couponDiscount)}</span>
                      </div>
                    )}
                    <div className="border-t border-dashed border-border" />
                    <div className="relative flex justify-between items-center">
                      <button
                        type="button"
                        onClick={() => setShowFeeTooltip(v => !v)}
                        onMouseEnter={() => setShowFeeTooltip(true)}
                        onMouseLeave={() => setShowFeeTooltip(false)}
                        className="text-muted-foreground font-medium flex items-center gap-1.5 hover:text-foreground transition-colors"
                      >
                        Delivery Charges <Info className="w-3.5 h-3.5 text-primary" />
                      </button>
                      <span className="font-bold text-foreground">{formatPrice(deliveryCharge)}</span>

                      {/* Dark floating tooltip matching screenshot 2 */}
                      {showFeeTooltip && (
                        <div className="absolute left-0 right-0 bottom-8 z-20 rounded-xl bg-neutral-950 text-[#faf7f2] border border-[#d4af63]/40 px-3.5 py-2.5 text-[11px] leading-relaxed shadow-2xl">
                          {FEE_RULE_TEXT}
                        </div>
                      )}
                    </div>
                    <div className="border-t border-dashed border-border pt-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <p className="font-black text-foreground">Final Total</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">Inc. all taxes and charges</p>
                        </div>
                        <span className="font-black text-foreground text-base">{formatPrice(finalTotal)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-primary/5 border border-primary/15 rounded-2xl p-3.5 text-xs text-foreground/80 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-primary">
                    <Sparkles className="w-4 h-4" />
                    {deliveryMode === 'try-buy' ? 'Prepaid Try & Buy · Auto-Refund' : 'Express Delivery'}
                  </div>
                  <p className="leading-relaxed">
                    {deliveryMode === 'try-buy'
                      ? 'Pay online now via Razorpay. Keep 1+ item and the ₹100 fee is adjusted in your final payment; returned items auto-refund after Trial OTP verification.'
                      : 'Prepaid online order with fast delivery and 7-day easy returns/exchanges.'}
                  </p>
                </div>

                <Button
                  onClick={handleProceedToCheckout}
                  className="hidden lg:flex w-full h-12 text-xs tracking-widest uppercase font-bold rounded-xl gap-2 shadow-lg shadow-primary/20"
                >
                  <Lock className="w-4 h-4" />
                  {isAuthenticated ? `Pay ${formatPrice(finalTotal)}` : 'Verify WhatsApp & Pay'}
                </Button>

                <div className="flex items-center justify-center gap-4 text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                  <span className="flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> Razorpay Secure</span>
                  <span className="flex items-center gap-1"><Lock className="w-3.5 h-3.5 text-primary" /> Prepaid · No COD</span>
                </div>
              </div>
            </div>

          </div>
        )}
      </div>

      {/* ── Sticky Bottom Address + Pay Bar (matching screenshots 1–3) ── */}
      {cartItems.length > 0 && (
        <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-40 bg-card/98 backdrop-blur-lg border-t border-border shadow-[0_-6px_24px_rgba(0,0,0,0.12)]">
          <div className="max-w-5xl mx-auto px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Home className="w-4 h-4" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="text-xs font-extrabold text-foreground">Delivering in 45 mins</div>
                  <div className="text-[11px] text-muted-foreground truncate">{addressLabel}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleProceedToCheckout}
                className="text-xs font-black uppercase tracking-wider text-primary hover:underline shrink-0"
              >
                CHANGE
              </button>
            </div>
            <button
              type="button"
              onClick={handleProceedToCheckout}
              className="w-full h-12 rounded-xl bg-gradient-to-r from-[#0c3b29] to-[#13543b] border border-[#d4af63]/50 text-[#f7eed9] font-black text-sm tracking-wide shadow-lg hover:opacity-95 transition-opacity"
            >
              {isAuthenticated ? `Pay ${formatPrice(finalTotal)}` : `Continue to Pay ${formatPrice(finalTotal)}`}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
