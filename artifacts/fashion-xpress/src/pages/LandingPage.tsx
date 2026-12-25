import React, { useEffect, useMemo, useState } from 'react';
import { useSEO } from '@/hooks/useSEO';
import { Link } from 'wouter';
import {
  ArrowRight,
  Clock,
  Shield,
  ShoppingBag,
  Star,
  Sparkles,
  Heart,
  CheckCircle2,
  Home,
  Users,
} from 'lucide-react';
import { SlikkTopBar, type TopCategoryTab } from '@/components/SlikkTopBar';
import { getApiBaseUrl } from '@/lib/api-config';
import { getCategoryImage } from '@/lib/category-images';
import { formatPrice, formatCategoryName } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/ui/use-toast';

interface Category {
  id: number;
  name: string;
  slug: string;
  imageUrl?: string | null;
}

interface Product {
  id: number;
  name: string;
  categoryId: number;
  brandName?: string;
  sellingPrice: number;
  mrp?: number;
  images?: string[];
}

const PERKS = [
  { icon: Clock, label: '45-Min Arrival', sub: 'Executive at your door fast' },
  { icon: ShoppingBag, label: 'Try & Buy', sub: 'Auto-refund returned items' },
  { icon: Shield, label: 'Prepaid Secure', sub: 'Razorpay UPI / Cards / Wallets' },
  { icon: Star, label: 'Expert Styling', sub: 'Trained fashion consultants' },
];

const HOW_IT_WORKS = [
  { n: '01', icon: Home, title: 'Select & Prepay', desc: 'Choose Try & Buy or Express Delivery and pay securely online via Razorpay (no COD).' },
  { n: '02', icon: Users, title: 'Executive Arrives', desc: 'Our Fashion Executive brings your curated outfits in 45–60 minutes.' },
  { n: '03', icon: ShoppingBag, title: 'Try at Home', desc: 'Try everything in comfort. Keep what you love, hand back the rest.' },
  { n: '04', icon: CheckCircle2, title: 'OTP & Auto-Refund', desc: 'Share your 4-digit Trial OTP to lock kept items. Returns auto-refund instantly.' },
];

export function LandingPage() {
  useSEO({
    title: 'The Fashion Xpress — 45-Min Fashion Delivery & Try & Buy in Adilabad',
    description: 'Shop curated ethnic wear, bridal lehengas, sarees & western fashion delivered in 45 minutes with Try & Buy and instant auto-refunds on returns.',
    path: '/',
  });

  const apiBase = getApiBaseUrl();
  const { token, isAuthenticated } = useAuth();
  const { toast } = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [activeTab, setActiveTab] = useState<string>('for-you');
  const [wishlistedIds, setWishlistedIds] = useState<Set<number>>(new Set());
  const [isLoadingFeed, setIsLoadingFeed] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch(`${apiBase}/api/categories`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch(`${apiBase}/api/products`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]).then(([cats, prodsRaw]) => {
      setCategories(Array.isArray(cats) ? cats : []);
      const prods = Array.isArray(prodsRaw)
        ? prodsRaw
        : Array.isArray(prodsRaw?.items)
          ? prodsRaw.items
          : Array.isArray(prodsRaw?.products)
            ? prodsRaw.products
            : [];
      // Dedupe identical listings (same name+price+image) from duplicate data rows
      const seen = new Set<string>();
      setProducts(prods.filter((pr: Product) => { const k = `${pr.name}|${pr.sellingPrice}|${pr.images?.[0] ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; }));
    }).finally(() => setIsLoadingFeed(false));
  }, [apiBase]);

  useEffect(() => {
    try {
      if (isAuthenticated && token) {
        fetch(`${apiBase}/api/wishlist`, {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then((r) => (r.ok ? r.json() : []))
          .then((data) => {
            if (Array.isArray(data)) {
              setWishlistedIds(new Set(data.map((it: any) => Number(it.productId || it.product?.id || it.id))));
            }
          })
          .catch(() => {});
      } else {
        const guest = JSON.parse(localStorage.getItem('guest_wishlist') || '[]');
        setWishlistedIds(new Set(guest.map((it: any) => Number(it.productId || it.product?.id || it.id))));
      }
    } catch {
      /* ignore */
    }
  }, [apiBase, isAuthenticated, token]);

  const topTabs: TopCategoryTab[] = useMemo(() => {
    return [
      {
        key: 'for-you',
        label: 'For you',
        imageUrl: products.find((p) => p.images?.[0])?.images?.[0] || '/categories/womens-ethnic.jpg',
      },
      ...categories.map((c) => ({
        key: String(c.id),
        label: formatCategoryName(c.name),
        imageUrl: getCategoryImage(c),
      })),
    ];
  }, [categories, products]);

  const filteredProducts = useMemo(() => {
    if (activeTab === 'for-you') return products.slice(0, 12);
    return products.filter((p) => String(p.categoryId) === activeTab).slice(0, 12);
  }, [products, activeTab]);

  const toggleWishlist = async (e: React.MouseEvent, product: Product) => {
    e.preventDefault();
    e.stopPropagation();
    const isSaved = wishlistedIds.has(product.id);
    const next = new Set(wishlistedIds);
    if (isSaved) next.delete(product.id);
    else next.add(product.id);
    setWishlistedIds(next);

    if (isAuthenticated && token) {
      try {
        await fetch(
          isSaved
            ? `${apiBase}/api/wishlist/${product.id}`
            : `${apiBase}/api/wishlist`,
          {
            method: isSaved ? 'DELETE' : 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: isSaved ? undefined : JSON.stringify({ productId: product.id }),
          },
        );
      } catch {
        /* ignore */
      }
    } else {
      try {
        const guest = JSON.parse(localStorage.getItem('guest_wishlist') || '[]');
        const updated = isSaved
          ? guest.filter((it: any) => Number(it.productId || it.product?.id || it.id) !== product.id)
          : [...guest, { productId: product.id, product }];
        localStorage.setItem('guest_wishlist', JSON.stringify(updated));
      } catch {
        /* ignore */
      }
    }

    window.dispatchEvent(new Event('tfx-cart-updated'));
    toast({ title: isSaved ? 'Removed from Wishlist' : 'Saved to Wishlist' });
  };

  return (
    <div className="flex flex-col min-h-screen bg-background overflow-x-hidden pb-28">
      {/* ── TFX SIGNATURE TOP BAR (Royal Emerald + Champagne Gold) ── */}
      <SlikkTopBar
        variant="emerald"
        ctaLabel="Instant Refund"
        ctaHref="/home-visit-cart"
        searchPlaceholder='Search for "Jackets", "Sarees"'
        tabs={topTabs}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
      />

      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4 space-y-5">
        {/* ── BANNER 1: First-2-Orders Offer Banner (Royal Burgundy & Champagne Gold) ── */}
        <Link href="/home-visit-cart">
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#3f0e1f] via-[#5e1730] to-[#2b0915] border border-[#d4af63]/35 text-[#faf7f2] p-5 sm:p-8 shadow-lg hover:shadow-xl transition-all cursor-pointer flex items-center justify-between gap-4 min-h-[136px] sm:min-h-[180px]">
            <div className="flex items-center gap-3 sm:gap-5 z-10">
              <div className="hidden sm:flex w-20 h-20 rounded-2xl bg-[#0e261c] border border-[#d4af63]/60 flex-col items-center justify-center shadow-xl rotate-[-4deg] shrink-0">
                <span className="font-brand font-black text-base tracking-widest text-[#f7eed9]">TFX</span>
                <span className="text-[8px] uppercase tracking-widest text-[#d4af63]">FIRST50</span>
              </div>
              <div className="sm:hidden w-14 h-16 rounded-xl bg-[#0e261c] border border-[#d4af63]/60 flex flex-col items-center justify-center shadow-lg rotate-[-5deg] shrink-0">
                <span className="font-brand font-black text-xs tracking-wider text-[#f7eed9]">TFX</span>
                <span className="text-[7px] uppercase text-[#d4af63] font-bold">VIP</span>
              </div>
            </div>

            <div className="flex-1 text-right sm:text-center z-10">
              <div className="text-2xl sm:text-4xl font-serif font-black tracking-tight leading-tight text-[#f7eed9]">
                Get ₹250 off
              </div>
              <div className="text-sm sm:text-lg text-[#faf7f2]/90 mt-0.5">
                on your{' '}<span className="font-extrabold text-[#e6c882]">first 2 orders</span>
              </div>
              <div className="inline-flex items-center gap-1.5 mt-2 px-3 py-1 rounded-full bg-[#d4af63] text-[#1f0a12] text-[11px] font-black tracking-wider uppercase shadow-sm">
                Use Code: FIRST50 <ArrowRight className="w-3 h-3" />
              </div>
            </div>

            <div className="absolute -right-8 -top-10 w-44 h-44 rounded-full bg-[#d4af63]/15 blur-xl pointer-events-none" />
            <div className="absolute -left-6 -bottom-10 w-36 h-36 rounded-full bg-[#d4af63]/10 blur-xl pointer-events-none" />
          </div>
        </Link>

        {/* ── BANNER 2: Featured Try & Buy Campaign Card (Emerald Obsidian + Gold) ── */}
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1712] border border-[#d4af63]/25 text-[#faf7f2] min-h-[210px] sm:min-h-[280px] shadow-xl flex items-center">
          <picture className="absolute inset-0">
            <source srcSet="/hero.webp" type="image/webp" />
            <img
              src="/hero.jpg"
              alt="The Fashion Xpress Collection"
              className="w-full h-full object-cover opacity-55"
            />
          </picture>
          <div className="absolute inset-0 bg-gradient-to-r from-[#0a1d15]/95 via-[#0f2f22]/75 to-transparent" />

          <div className="relative z-10 p-6 sm:p-10 max-w-md space-y-3">
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.2em] text-[#e6c882] font-bold">
              <Sparkles className="w-3.5 h-3.5" /> Try &amp; Buy · Auto-Refund
            </div>
            <h1 className="text-2xl sm:text-4xl font-serif font-black leading-tight text-[#faf7f2]">
              The Store Comes To You
            </h1>
            <p className="text-xs sm:text-sm text-[#faf7f2]/80 leading-relaxed">
              Pay securely via Razorpay (UPI, Cards &amp; Wallets). Return anything you don’t keep for an instant auto-refund.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Link href="/products">
                <button className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#e2c27a] to-[#c49b49] hover:from-[#ebd090] hover:to-[#d1a954] text-[#0e2018] font-black text-xs sm:text-sm shadow-lg transition-all">
                  Shop Collection
                </button>
              </Link>
              <Link href="/categories">
                <button className="px-5 py-2.5 rounded-full bg-[#faf7f2]/12 hover:bg-[#faf7f2]/20 backdrop-blur-sm border border-[#d4af63]/45 text-[#faf7f2] font-semibold text-xs sm:text-sm transition-colors">
                  Explore Categories
                </button>
              </Link>
            </div>
          </div>
        </div>

        {/* ── LIVE PRODUCT FEED (Filtered by top circular category tab) ── */}
        <section className="pt-2 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg sm:text-2xl font-serif font-bold text-foreground">
              {activeTab === 'for-you'
                ? 'Picked For You'
                : formatCategoryName(categories.find((c) => String(c.id) === activeTab)?.name) || 'Trending'}
            </h2>
            <Link
              href={activeTab === 'for-you' ? '/products' : `/products?categoryId=${activeTab}`}
              className="text-xs font-bold text-primary flex items-center gap-1 hover:underline"
            >
              See all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {isLoadingFeed ? (
            <div className="text-center py-12 border border-dashed border-border rounded-2xl bg-card/30 text-sm text-muted-foreground">Loading styles for you…</div>
          ) : filteredProducts.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-border rounded-2xl bg-card/30 text-sm text-muted-foreground">
              No products found here yet.{' '}
              <Link href="/products" className="text-primary font-bold hover:underline">
                Browse all styles
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
              {filteredProducts.map((product) => {
                const img = product.images?.[0] || '/hero.jpg';
                const saved = wishlistedIds.has(product.id);
                const discountPct =
                  product.mrp && product.mrp > product.sellingPrice
                    ? Math.round(((product.mrp - product.sellingPrice) / product.mrp) * 100)
                    : 0;
                return (
                  <Link
                    key={product.id}
                    href={`/products/${product.id}`}
                    className="group rounded-2xl border border-border bg-card overflow-hidden hover:shadow-xl transition-all flex flex-col"
                  >
                    <div className="relative aspect-[3/4] bg-muted overflow-hidden">
                      <img
                        src={img}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                      <button
                        type="button"
                        onClick={(e) => toggleWishlist(e, product)}
                        aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/90 text-neutral-900 flex items-center justify-center shadow-md hover:scale-110 transition-transform"
                      >
                        <Heart
                          className={`w-4 h-4 ${saved ? 'fill-red-500 text-red-500' : 'text-neutral-700'}`}
                        />
                      </button>
                      {discountPct > 0 && (
                        <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-[#0d3b29] border border-[#d4af63]/50 text-[#f7eed9] text-[10px] font-bold">
                          {discountPct}% OFF
                        </span>
                      )}
                    </div>
                    <div className="p-3 space-y-1 flex-1 flex flex-col justify-between">
                      <div>
                        {product.brandName && (
                          <div className="text-[10px] font-bold uppercase tracking-wider text-primary truncate">
                            {product.brandName}
                          </div>
                        )}
                        <div className="text-xs sm:text-sm font-semibold text-foreground line-clamp-1">
                          {product.name}
                        </div>
                      </div>
                      <div className="flex items-baseline gap-2 pt-1">
                        <span className="text-sm font-black text-foreground">
                          {formatPrice(product.sellingPrice)}
                        </span>
                        {product.mrp && product.mrp > product.sellingPrice && (
                          <span className="text-[11px] text-muted-foreground line-through">
                            {formatPrice(product.mrp)}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* ── PERKS STRIP ── */}
        <section className="pt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {PERKS.map(({ icon: Icon, label, sub }, i) => (
            <div
              key={i}
              className="rounded-2xl border border-border bg-card/60 p-4 flex items-start gap-3"
            >
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-foreground">{label}</div>
                <div className="text-[11px] text-muted-foreground">{sub}</div>
              </div>
            </div>
          ))}
        </section>

        {/* ── HOW IT WORKS ── */}
        <section className="pt-4 pb-6">
          <h2 className="text-lg sm:text-2xl font-serif font-bold text-foreground mb-4">
            How Try &amp; Buy Works
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {HOW_IT_WORKS.map(({ n, icon: Icon, title, desc }) => (
              <div key={n} className="rounded-2xl border border-border bg-card/40 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="w-8 h-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="font-mono text-xs font-bold text-muted-foreground">{n}</span>
                </div>
                <h3 className="text-sm font-bold text-foreground">{title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
