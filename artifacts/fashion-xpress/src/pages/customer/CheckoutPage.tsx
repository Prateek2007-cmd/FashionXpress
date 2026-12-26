import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation } from 'wouter';
import {
  MapPin, Plus, CheckCircle2, Loader2, ShieldCheck, Lock,
  Smartphone, CreditCard, Wallet, Building2, ArrowLeft,
  AlertCircle, Sparkles, RotateCcw, KeyRound, ShoppingBag, Home
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/context/AuthContext';
import { usePincode } from '@/context/PincodeContext';
import { getApiBaseUrl } from '@/lib/api-config';
import { formatPrice } from '@/lib/utils';

type DeliveryMode = 'try-buy' | 'express';
type PayMethod = 'upi' | 'card' | 'wallet' | 'netbanking';

interface SavedAddress {
  id: number;
  label: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  pincode: string;
  landmark?: string | null;
  lat?: number | null;
  lng?: number | null;
  isDefault?: boolean;
}

declare global {
  interface Window {
    Razorpay?: any;
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) { resolve(true); return; }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const PAYMENT_METHODS: Array<{ id: PayMethod; label: string; sub: string; icon: any }> = [
  { id: 'upi', label: 'UPI', sub: 'GPay, PhonePe, Paytm, BHIM & QR', icon: Smartphone },
  { id: 'card', label: 'Credit / Debit Card', sub: 'Visa, Mastercard, RuPay', icon: CreditCard },
  { id: 'wallet', label: 'Wallets', sub: 'Paytm Wallet, Amazon Pay & more', icon: Wallet },
  { id: 'netbanking', label: 'Netbanking', sub: 'All major Indian banks', icon: Building2 },
];

export function CheckoutPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { token, user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { availablePincodes, selectedPincode } = usePincode();
  const apiBase = getApiBaseUrl();

  const [cartItems, setCartItems] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [showNewAddress, setShowNewAddress] = useState(false);

  // New address form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrLine1, setAddrLine1] = useState('');
  const [addrLandmark, setAddrLandmark] = useState('');
  const [addrCity, setAddrCity] = useState('Adilabad');
  const [addrState, setAddrState] = useState('Telangana');
  const [addrPincode, setAddrPincode] = useState(selectedPincode || '');
  const [savingAddr, setSavingAddr] = useState(false);
  const [contactPhone, setContactPhone] = useState('');
  const [dropPin, setDropPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinning, setPinning] = useState(false);
  const pinMyLocation = () => {
    if (!navigator.geolocation) { toast({ title: 'Location not supported on this device' }); return; }
    setPinning(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setDropPin({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setPinning(false); toast({ title: '📍 Location pin saved', description: 'Delivery person ko exact location milegi.' }); },
      () => { setPinning(false); toast({ title: 'Location permission denied', description: 'Pin optional hai — address se bhi delivery hogi.', variant: 'destructive' }); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  // Checkout draft synced from CartPage
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>(() => {
    try {
      const m = JSON.parse(sessionStorage.getItem('checkout_draft') || '{}').deliveryMode;
      return m === 'try-buy' ? 'try-buy' : 'express';
    } catch { return 'express'; }
  });
  const [couponCode, setCouponCode] = useState<string | null>(() => {
    try { return JSON.parse(sessionStorage.getItem('checkout_draft') || '{}').couponCode || null; } catch { return null; }
  });
  const [discountAmount, setDiscountAmount] = useState<number>(() => {
    try { return Number(JSON.parse(sessionStorage.getItem('checkout_draft') || '{}').discountAmount || 0); } catch { return 0; }
  });

  const [paymentMethod, setPaymentMethod] = useState<PayMethod>('upi');
  const [deliveryCharges, setDeliveryCharges] = useState<{
    expressAbove300: number;
    expressUnder300: number;
    try_buy: number;
    ruleText: string;
  }>({
    expressAbove300: 40,
    expressUnder300: 100,
    try_buy: 100,
    ruleText: '₹40 for orders above ₹300, ₹100 for orders under ₹300. Try & Buy: ₹100 fee included upfront — adjusted in your final payment if you keep 1+ item, charged only if you keep nothing.',
  });
  const [showFeeTooltip, setShowFeeTooltip] = useState(false);
  const [gatewayMode, setGatewayMode] = useState<'live' | 'test' | 'mock'>('mock');
  const [isLoading, setIsLoading] = useState(true);
  const [isPaying, setIsPaying] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Local Mock Razorpay Simulator state (only used when backend has no RAZORPAY_KEY_ID yet)
  const [mockSession, setMockSession] = useState<{
    order: any;
    razorpayOrder: any;
  } | null>(null);

  // Pending/failed order for Retry Recovery
  const [failedOrderId, setFailedOrderId] = useState<number | null>(null);

  // Success confirmation state
  const [confirmed, setConfirmed] = useState<{
    orderNumber: string;
    totalAmount: number;
    deliveryMode: string;
    paymentMethod: string;
    paymentId: string;
    deliveryOtpCode: string | null;
  } | null>(null);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      setLocation('/login?next=/checkout');
    }
  }, [authLoading, isAuthenticated, setLocation]);

  // Load checkout data ONCE per token. `toast` is intentionally NOT a dep:
  // it must never retrigger this fetch (that caused an infinite refetch loop
  // where isLoading kept resetting and the payment page never settled).
  const loadedForTokenRef = useRef<string | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => {
    if (!token) { setIsLoading(false); return; }
    if (loadedForTokenRef.current === token) return;
    loadedForTokenRef.current = token;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const loadAll = async () => {
      setIsLoading(true);
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const [cartR, addrR, cfgR] = await Promise.allSettled([
          fetch(`${apiBase}/api/home-visit-cart`, { headers, signal: controller.signal }),
          fetch(`${apiBase}/api/customers/me/addresses`, { headers, signal: controller.signal }),
          fetch(`${apiBase}/api/payments/config`, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
        if (cartR.status === 'fulfilled' && cartR.value.ok) {
          const items = await cartR.value.json();
          setCartItems(Array.isArray(items) ? items : []);
        }
        if (addrR.status === 'fulfilled' && addrR.value.ok) {
          const addrs: SavedAddress[] = await addrR.value.json();
          setAddresses(Array.isArray(addrs) ? addrs : []);
          if (Array.isArray(addrs) && addrs.length > 0) {
            const def = addrs.find(a => a.isDefault) || addrs[0];
            setSelectedAddressId(def.id);
          } else {
            setShowNewAddress(true);
          }
        } else {
          setShowNewAddress(true);
        }
        if (cfgR.status === 'fulfilled' && cfgR.value.ok) {
          const cfg = await cfgR.value.json();
          if (cfg?.deliveryCharges) {
            setDeliveryCharges({
              expressAbove300: cfg.deliveryCharges.expressAbove300 ?? 40,
              expressUnder300: cfg.deliveryCharges.expressUnder300 ?? 100,
              try_buy: cfg.deliveryCharges.try_buy ?? 100,
              ruleText:
                cfg.deliveryCharges.ruleText ||
                '₹40 for orders above ₹300, ₹100 for orders under ₹300. Try & Buy: ₹100 fee included upfront — adjusted in your final payment if you keep 1+ item, charged only if you keep nothing.',
            });
          }
          if (cfg?.mode) setGatewayMode(cfg.mode);
        }
        const failed = [cartR, addrR, cfgR].some(r => r.status === 'rejected');
        if (failed && !controller.signal.aborted) {
          toastRef.current({ title: 'Some checkout data could not load', description: 'You can still continue; pull to retry if items look wrong.', variant: 'destructive' });
        }
      } catch (err: any) {
        if (!controller.signal.aborted) {
          toastRef.current({ title: 'Could not load checkout data', description: err.message, variant: 'destructive' });
        }
      } finally {
        clearTimeout(timeout);
        // Always clear loading (even on timeout/abort) so page never spins forever.
        setIsLoading(false);
      }
    };
    loadAll();
    return () => { clearTimeout(timeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, apiBase]);

  const itemTotal = useMemo(() => cartItems.reduce((sum, item) => {
    const product = item.product || item;
    return sum + (Number(product.sellingPrice) || 0) * (Number(item.quantity) || 1);
  }, 0), [cartItems]);

  const deliveryCharge =
    deliveryMode === 'try-buy'
      ? deliveryCharges.try_buy
      : itemTotal >= 300
        ? deliveryCharges.expressAbove300
        : deliveryCharges.expressUnder300;
  const finalTotal = Math.max(1, itemTotal - discountAmount + deliveryCharge);

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addrLine1.trim().length < 8 || !/^\d{6}$/.test(addrPincode.trim()) || !addrCity.trim() || !addrState.trim()) {
      toast({ title: 'Enter full address and 6-digit pincode', variant: 'destructive' });
      return;
    }
    const matched = availablePincodes.find(p => p.pincode === addrPincode.trim() && p.isActive !== false);
    if (availablePincodes.length > 0 && !matched) {
      toast({
        title: `Pincode ${addrPincode} not serviceable yet`,
        description: 'Please enter a serviceable delivery pincode.',
        variant: 'destructive',
      });
      return;
    }
    setSavingAddr(true);
    try {
      const res = await fetch(`${apiBase}/api/customers/me/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          label: addrLabel,
          line1: addrLine1.trim(),
          landmark: addrLandmark.trim() || undefined,
          city: matched?.city || addrCity.trim(),
          state: addrState.trim(),
          pincode: addrPincode.trim(),
          isDefault: addresses.length === 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not save address');
      setAddresses(prev => [...prev, json]);
      setSelectedAddressId(json.id);
      setShowNewAddress(false);
      setAddrLine1('');
      setAddrLandmark('');
      toast({ title: 'Address saved!' });
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setSavingAddr(false);
    }
  };

  const verifyPaymentWithBackend = async (payload: {
    orderId: number;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    paymentMethod: PayMethod;
  }) => {
    const res = await fetch(`${apiBase}/api/payments/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error || 'Payment verification failed');
    setMockSession(null);
    setFailedOrderId(null);
    sessionStorage.removeItem('checkout_draft');
    setConfirmed({
      orderNumber: json.order.orderNumber,
      totalAmount: Number(json.order.totalAmount),
      deliveryMode: json.order.deliveryMode,
      paymentMethod: json.order.paymentMethod || payload.paymentMethod,
      paymentId: payload.razorpayPaymentId,
      deliveryOtpCode: json.deliveryOtpCode || null,
    });
    toast({ title: 'Payment Successful!', description: `Order ${json.order.orderNumber} confirmed.` });
  };

  const openRazorpayOrSimulator = async (session: {
    order: any;
    razorpayOrder: any;
    keyId: string;
    mode: string;
    prefill?: any;
  }) => {
    if (session.mode === 'mock') {
      setMockSession({ order: session.order, razorpayOrder: session.razorpayOrder });
      return;
    }

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      throw new Error('Could not load Razorpay checkout SDK. Check your internet connection.');
    }

    const options = {
      key: session.keyId,
      amount: session.razorpayOrder.amount,
      currency: session.razorpayOrder.currency || 'INR',
      name: 'The Fashion Xpress',
      description:
        deliveryMode === 'try-buy'
          ? 'Prepaid Try & Buy (Auto-refund on returns)'
          : 'Express Delivery',
      order_id: session.razorpayOrder.id,
      prefill: session.prefill || {
        name: user?.name || '',
        contact: (contactPhone || user?.phone || '').replace(/\D/g, '').slice(-10),
      },
      theme: { color: '#b59226' },
      handler: async (response: any) => {
        try {
          await verifyPaymentWithBackend({
            orderId: session.order.id,
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
            paymentMethod,
          });
        } catch (err: any) {
          setPaymentError(err.message);
          setFailedOrderId(session.order.id);
        }
      },
      
      config: { display: { blocks: { upi: { name: 'Pay using UPI', instruments: [{ method: 'upi', flows: ['collect', 'intent', 'qr'] }] } }, sequence: ['block.upi'], preferences: { show_default_blocks: true } } }, modal: {
        ondismiss: async () => {
          setFailedOrderId(session.order.id);
          setPaymentError('Payment was cancelled. Your cart is safe — you can retry anytime.');
          await fetch(`${apiBase}/api/payments/orders/${session.order.id}/mark-failed`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => {});
        },
      },
    };

    const rzp = new window.Razorpay(options);
    rzp.on('payment.failed', (resp: any) => {
      setFailedOrderId(session.order.id);
      setPaymentError(resp?.error?.description || 'Payment failed. Please retry.');
    });
    rzp.open();
  };

  const handlePayNow = async () => {
    setPaymentError(null);
    if (!isAuthenticated || !token) { toast({ title: 'Please login to pay', variant: 'destructive' }); setLocation('/login?next=/checkout'); return; }
    if (!selectedAddressId) { toast({ title: 'Please select or add a delivery address', variant: 'destructive' }); return; }
    const selectedAddr = addresses.find(a => a.id === selectedAddressId);
    if (!selectedAddr?.line1?.trim() || !/^\d{6}$/.test(selectedAddr.pincode || '')) { toast({ title: 'Selected address is incomplete', description: 'Please add a full address with 6-digit pincode.', variant: 'destructive' }); return; }
    const phoneDigits = (contactPhone || user?.phone || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) { toast({ title: 'Enter a valid 10-digit mobile number', description: 'Delivery executive will call this number.', variant: 'destructive' }); return; }
    if (cartItems.length === 0) { toast({ title: 'Your cart is empty', variant: 'destructive' }); return; }

    setIsPaying(true);
    try {
      const endpoint = failedOrderId
        ? `${apiBase}/api/payments/orders/${failedOrderId}/retry`
        : `${apiBase}/api/payments/create-order`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: failedOrderId
          ? undefined
          : JSON.stringify({
              deliveryMode: deliveryMode === 'try-buy' ? 'try_buy' : 'express',
              couponCode: couponCode || undefined,
              addressId: selectedAddressId,
              paymentMethod,
              contactPhone: phoneDigits,
              ...(dropPin ? { dropLat: dropPin.lat, dropLng: dropPin.lng } : {}),
            }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json?.error?.toLowerCase().includes('coupon')) {
          setCouponCode(null);
          setDiscountAmount(0);
        }
        throw new Error(json?.error || 'Could not start payment.');
      }

      await openRazorpayOrSimulator(json);
    } catch (err: any) {
      setPaymentError(err.message || 'Payment initialization failed.');
      toast({ title: 'Payment Error', description: err.message, variant: 'destructive' });
    } finally {
      setIsPaying(false);
    }
  };

  const handleMockSuccess = async () => {
    if (!mockSession) return;
    setIsPaying(true);
    try {
      await verifyPaymentWithBackend({
        orderId: mockSession.order.id,
        razorpayOrderId: mockSession.razorpayOrder.id,
        razorpayPaymentId: `mock_pay_${Date.now()}`,
        razorpaySignature: 'mock_verified',
        paymentMethod,
      });
    } catch (err: any) {
      setPaymentError(err.message);
      setFailedOrderId(mockSession.order.id);
    } finally {
      setIsPaying(false);
    }
  };

  const handleMockFail = async () => {
    if (!mockSession) return;
    const orderId = mockSession.order.id;
    setMockSession(null);
    setFailedOrderId(orderId);
    setPaymentError('Simulated payment failure. Your items are preserved — click Retry Payment to try again.');
    await fetch(`${apiBase}/api/payments/orders/${orderId}/mark-failed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  };

  // ── ORDER CONFIRMED SCREEN ─────────────────────────────────────
  if (confirmed) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-card border border-border rounded-3xl p-8 shadow-2xl text-center space-y-6">
          <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10 text-emerald-500" />
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-500 mb-2">Payment Verified</p>
            <h1 className="text-3xl font-serif font-bold text-foreground">Order Confirmed!</h1>
            <p className="text-sm text-muted-foreground mt-2">
              Thank you for shopping with The Fashion Xpress.
            </p>
          </div>

          <div className="bg-background border border-border rounded-2xl p-4 text-left space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Order Number</span>
              <span className="font-mono font-bold text-foreground">{confirmed.orderNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Delivery Mode</span>
              <span className="font-bold text-primary uppercase">
                {confirmed.deliveryMode === 'try_buy' ? 'Try & Buy (Prepaid)' : 'Express Delivery'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Paid via</span>
              <span className="font-semibold text-foreground uppercase">{confirmed.paymentMethod}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Payment ID</span>
              <span className="font-mono text-xs text-foreground">{confirmed.paymentId}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-dashed border-border">
              <span className="font-bold text-foreground">Amount Paid</span>
              <span className="font-black text-foreground">{formatPrice(confirmed.totalAmount)}</span>
            </div>
          </div>

          {confirmed.deliveryOtpCode && (
            <div className="bg-primary/10 border-2 border-dashed border-primary/40 rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
                <KeyRound className="w-4 h-4" /> Your Try &amp; Buy Trial OTP
              </div>
              <div className="text-4xl font-mono font-black tracking-[0.35em] text-foreground">
                {confirmed.deliveryOtpCode}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Try on your outfits when our executive arrives. Share this OTP <strong>only after</strong> choosing what to keep — returned items are automatically refunded via Razorpay.
              </p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Link href="/account" className="flex-1">
              <Button variant="outline" className="w-full h-11 rounded-xl text-xs font-bold uppercase tracking-wider">
                View My Orders
              </Button>
            </Link>
            <Link href="/products" className="flex-1">
              <Button className="w-full h-11 rounded-xl text-xs font-bold uppercase tracking-wider">
                Continue Shopping
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (authLoading || isLoading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Preparing secure checkout…</p>
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
        <ShoppingBag className="w-10 h-10 text-muted-foreground mx-auto" />
        <h1 className="text-2xl font-serif text-foreground">Checkout</h1>
        <h2 className="text-xl font-serif text-foreground">Your cart is empty</h2>
        <p className="text-sm text-muted-foreground">Add products before checking out.</p>
        <Link href="/products">
          <Button className="text-xs font-bold uppercase tracking-wider">Browse Collection</Button>
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <Link href="/home-visit-cart" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-5">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Cart
        </Link>

        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl sm:text-4xl font-serif text-foreground">Secure Checkout</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Prepaid online payments via Razorpay · <span className="font-semibold text-foreground">No Cash on Delivery</span>
            </p>
          </div>
          {gatewayMode === 'mock' && (
            <span className="px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-500 border border-amber-500/30">
              Local Test Mode
            </span>
          )}
        </div>

        {paymentError && (
          <div className="mb-6 flex items-start gap-3 p-4 rounded-2xl border border-red-500/30 bg-red-500/10 text-xs text-red-400">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">{paymentError}</p>
            </div>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-8">
          {/* ── LEFT COLUMN ── */}
          <div className="flex-1 space-y-5 min-w-0">

            {/* 1. Delivery Address */}
            <div className="rounded-2xl border border-border bg-card/60 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-foreground text-sm uppercase tracking-wider flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-primary" /> 1. Delivery Address
                </h2>
                {addresses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowNewAddress(v => !v)}
                    className="text-xs font-bold text-primary flex items-center gap-1 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> {showNewAddress ? 'Cancel' : 'Add New'}
                  </button>
                )}
              </div>

              {addresses.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {addresses.map(addr => {
                    const active = selectedAddressId === addr.id;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => setSelectedAddressId(addr.id)}
                        className={`text-left p-4 rounded-2xl border-2 transition-all ${active ? 'border-primary bg-primary/5' : 'border-border bg-background hover:border-border/80'}`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                            <Home className="w-3.5 h-3.5 text-primary" /> {addr.label}
                          </span>
                          {active && <CheckCircle2 className="w-4 h-4 text-primary" />}
                        </div>
                        <p className="text-xs text-foreground/80 leading-relaxed">{addr.line1}</p>
                        {addr.landmark && <p className="text-[11px] text-muted-foreground">Near {addr.landmark}</p>}
                        <p className="text-[11px] text-muted-foreground mt-0.5">{addr.city}, {addr.state} - {addr.pincode}</p>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={pinMyLocation} disabled={pinning}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-primary/40 bg-primary/5 text-primary text-xs font-bold disabled:opacity-50">
                  {pinning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
                  {dropPin ? '📍 Pin saved — tap to update' : 'Pin my exact location (optional)'}
                </button>
                {dropPin && (
                  <a href={`https://www.google.com/maps/search/?api=1&query=${dropPin.lat},${dropPin.lng}`} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline">View pin on Maps</a>
                )}
                {!dropPin && addresses.find(a => a.id === selectedAddressId)?.lat != null && (
                  <span className="text-xs text-emerald-500 font-semibold">📍 Saved address pin will be used</span>
                )}
              </div>
              <div className="space-y-1.5"><label className="text-xs font-bold uppercase tracking-wider text-foreground">Mobile number for delivery *</label><Input inputMode="numeric" maxLength={10} placeholder="10-digit mobile number" value={contactPhone || (user?.phone || '').replace(/\D/g, '').slice(-10)} onChange={e => setContactPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} className="h-11 rounded-xl bg-background" /></div>
              {showNewAddress && (
                <form onSubmit={handleSaveAddress} className="space-y-3 pt-2 border-t border-border/60">
                  <div className="flex gap-2">
                    {['Home', 'Work', 'Other'].map(lbl => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setAddrLabel(lbl)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${addrLabel === lbl ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <Input
                    placeholder="House / Flat / Street / Area *"
                    value={addrLine1}
                    onChange={e => setAddrLine1(e.target.value)}
                    required
                    className="h-11 rounded-xl bg-background"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      placeholder="Landmark (optional)"
                      value={addrLandmark}
                      onChange={e => setAddrLandmark(e.target.value)}
                      className="h-11 rounded-xl bg-background"
                    />
                    <Input
                      placeholder="6-digit Pincode *"
                      maxLength={6}
                      value={addrPincode}
                      onChange={e => setAddrPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      className="h-11 rounded-xl bg-background"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Input value={addrCity} onChange={e => setAddrCity(e.target.value)} placeholder="City" className="h-11 rounded-xl bg-background" />
                    <Input value={addrState} onChange={e => setAddrState(e.target.value)} placeholder="State" className="h-11 rounded-xl bg-background" />
                  </div>
                  <Button type="submit" size="sm" disabled={savingAddr} className="rounded-xl text-xs font-bold uppercase tracking-wider">
                    {savingAddr ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Address'}
                  </Button>
                </form>
              )}
            </div>

            {/* 2. Delivery Mode Summary */}
            <div className="rounded-2xl border border-border bg-card/60 p-5 space-y-3">
              <h2 className="font-bold text-foreground text-sm uppercase tracking-wider">2. Delivery Mode</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDeliveryMode('try-buy')}
                  className={`p-4 rounded-2xl border-2 text-left transition-all ${deliveryMode === 'try-buy' ? 'border-primary bg-primary/5' : 'border-border bg-background'}`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-bold text-sm text-foreground">Try &amp; Buy</span>
                    <span className="text-[11px] font-bold text-primary">{formatPrice(deliveryCharges.try_buy)} Fee</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Prepay now · OTP locks kept items &amp; returns auto-refund via Razorpay. Keep 1+ item and the ₹100 fee is adjusted in your final payment.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMode('express')}
                  className={`p-4 rounded-2xl border-2 text-left transition-all ${deliveryMode === 'express' ? 'border-primary bg-primary/5' : 'border-border bg-background'}`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-bold text-sm text-foreground">Express Delivery</span>
                    <span className="text-[11px] font-bold text-foreground">
                      {formatPrice(itemTotal >= 300 ? deliveryCharges.expressAbove300 : deliveryCharges.expressUnder300)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">45-min delivery · 7-day easy returns &amp; exchanges.</p>
                </button>
              </div>
            </div>

            {/* 3. Online Payment Method (Strictly NO COD) */}
            <div className="rounded-2xl border border-border bg-card/60 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-foreground text-sm uppercase tracking-wider">3. Payment Method (Prepaid Only)</h2>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted px-2 py-1 rounded-md">
                  No COD
                </span>
              </div>

              <div className="space-y-2.5">
                {PAYMENT_METHODS.map(pm => {
                  const Icon = pm.icon;
                  const active = paymentMethod === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`w-full flex items-center gap-3.5 p-3.5 rounded-2xl border-2 transition-all text-left ${active ? 'border-primary bg-primary/5' : 'border-border bg-background hover:border-border/80'}`}
                    >
                      <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${active ? 'border-primary' : 'border-muted-foreground'}`}>
                        {active && <div className="w-2.5 h-2.5 rounded-full bg-primary" />}
                      </div>
                      <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-foreground">{pm.label}</p>
                        <p className="text-xs text-muted-foreground">{pm.sub}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-muted-foreground pt-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                Powered by Razorpay · Cash on Delivery is not available on The Fashion Xpress.
              </p>
            </div>
          </div>

          {/* ── RIGHT COLUMN: Summary & Pay CTA ── */}
          <div className="w-full lg:w-96 shrink-0">
            <div className="bg-card border border-border rounded-3xl p-6 sticky top-24 shadow-2xl space-y-5">
              <h3 className="font-bold text-foreground text-sm uppercase tracking-wider">Order Summary ({cartItems.length} item{cartItems.length !== 1 ? 's' : ''})</h3>

              <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
                {cartItems.map((it, idx) => {
                  const p = it.product || it;
                  return (
                    <div key={it.id || idx} className="flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{p.name}</p>
                        <p className="text-muted-foreground">Size {it.size || 'M'} · Qty {it.quantity || 1}</p>
                      </div>
                      <span className="font-bold text-foreground shrink-0">{formatPrice((Number(p.sellingPrice) || 0) * (Number(it.quantity) || 1))}</span>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-border pt-4 space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Item Total</span>
                  <span className="font-bold text-foreground">{formatPrice(itemTotal)}</span>
                </div>
                {discountAmount > 0 && couponCode && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Coupon ({couponCode})</span>
                    <span className="font-bold text-emerald-500">-{formatPrice(discountAmount)}</span>
                  </div>
                )}
                <div className="relative flex justify-between items-center">
                  <button
                    type="button"
                    onClick={() => setShowFeeTooltip(v => !v)}
                    onMouseEnter={() => setShowFeeTooltip(true)}
                    onMouseLeave={() => setShowFeeTooltip(false)}
                    className="text-muted-foreground hover:text-foreground flex items-center gap-1"
                  >
                    Delivery Charges <span className="text-[10px] w-4 h-4 rounded-full border border-muted-foreground/50 inline-flex items-center justify-center">i</span>
                  </button>
                  <span className="font-bold text-foreground">{formatPrice(deliveryCharge)}</span>
                  {showFeeTooltip && (
                    <div className="absolute left-0 right-0 bottom-7 z-20 rounded-xl bg-neutral-950 text-[#faf7f2] border border-[#d4af63]/40 px-3 py-2 text-[11px] leading-relaxed shadow-2xl">
                      {deliveryCharges.ruleText}
                    </div>
                  )}
                </div>
                <div className="flex justify-between pt-3 border-t border-dashed border-border">
                  <span className="font-black text-foreground">Total Payable</span>
                  <span className="font-black text-lg text-foreground">{formatPrice(finalTotal)}</span>
                </div>
              </div>

              {deliveryMode === 'try-buy' && (
                <div className="bg-primary/5 border border-primary/20 rounded-2xl p-3 text-[11px] text-foreground/80 flex gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>
                    <strong>Try &amp; Buy:</strong> Keep 1+ item and the ₹100 fee is adjusted in your final payment — you pay only for what you keep. Return any piece on the spot; auto-refund goes back to your original payment method after Trial OTP verification. Keep nothing and only the ₹100 fee is charged.
                  </span>
                </div>
              )}
              {deliveryMode === 'express' && (
                <div className="bg-primary/5 border border-primary/20 rounded-2xl p-3 text-[11px] text-foreground/80 flex gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>
                    <strong>Express Delivery:</strong> 45-min delivery with 7-day easy returns &amp; exchanges. No home trial — choose Try &amp; Buy if you want to try items at home first.
                  </span>
                </div>
              )}

              <Button
                onClick={handlePayNow}
                disabled={isPaying || !selectedAddressId || !/^[6-9]\d{9}$/.test((contactPhone || user?.phone || '').replace(/\D/g, '').slice(-10))}
                className="w-full h-12 rounded-xl text-xs font-bold uppercase tracking-widest shadow-lg shadow-primary/20 gap-2"
              >
                {isPaying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Processing…
                  </>
                ) : failedOrderId ? (
                  <>
                    <RotateCcw className="w-4 h-4" /> Retry Payment · {formatPrice(finalTotal)}
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" /> Pay {formatPrice(finalTotal)} Now
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Local Mock Razorpay Simulator Modal (when RAZORPAY_KEY_ID isn't configured) ── */}
      {mockSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-3xl max-w-md w-full overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#1a2b49] to-[#243b61] text-white p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-widest opacity-80">Razorpay Test Simulator (Local)</p>
                  <h3 className="text-lg font-bold">The Fashion Xpress</h3>
                </div>
                <div className="text-right">
                  <p className="text-[10px] opacity-80">Amount</p>
                  <p className="text-xl font-black">{formatPrice(mockSession.order.totalAmount)}</p>
                </div>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-500">
                No live <code>RAZORPAY_KEY_ID</code> is set in <code>.env</code> yet, so this simulates Razorpay checkout on localhost so you can test the full order + Try &amp; Buy auto-refund flow.
              </div>
              <div className="text-xs space-y-1.5 text-muted-foreground">
                <div className="flex justify-between"><span>Order #</span><span className="font-mono text-foreground">{mockSession.order.orderNumber}</span></div>
                <div className="flex justify-between"><span>Selected Method</span><span className="uppercase font-bold text-foreground">{paymentMethod}</span></div>
                <div className="flex justify-between"><span>COD Allowed</span><span className="font-bold text-red-400">NO</span></div>
              </div>
              <div className="space-y-2.5 pt-2">
                <Button
                  onClick={handleMockSuccess}
                  disabled={isPaying}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-wider"
                >
                  {isPaying ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Simulate Payment Success'}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleMockFail}
                  disabled={isPaying}
                  className="w-full h-11 rounded-xl text-xs font-bold uppercase tracking-wider border-red-500/40 text-red-400 hover:bg-red-500/10"
                >
                  Simulate Payment Failure (Test Retry)
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
