import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Home, LayoutGrid, Heart, ChevronRight } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getApiBaseUrl } from '@/lib/api-config';

interface CartPreviewItem {
  id?: number;
  productId?: number;
  image: string;
}

export function FloatingCartAndNav() {
  const [location] = useLocation();
  const { user, token } = useAuth();
  const [cartItems, setCartItems] = useState<CartPreviewItem[]>([]);
  const [wishlistCount, setWishlistCount] = useState(0);

  useEffect(() => {
    const apiBase = getApiBaseUrl();

    const loadCounts = () => {
      try {
        const guestCart = JSON.parse(localStorage.getItem('guest_cart') || '[]');
        const guestWishlist = JSON.parse(localStorage.getItem('guest_wishlist') || '[]');

        const mapCart = (rows: any[]): CartPreviewItem[] =>
          rows.map((it) => {
            const p = it.product || it;
            const img =
              (Array.isArray(p.images) && p.images[0]) ||
              p.imageUrl ||
              '/hero.jpg';
            return { id: it.id, productId: it.productId || p.id, image: img };
          });

        if (user && token) {
          fetch(`${apiBase}/api/home-visit-cart`, {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((r) => (r.ok ? r.json() : []))
            .then((data) => {
              if (Array.isArray(data)) setCartItems(mapCart(data));
              else setCartItems(mapCart(guestCart));
            })
            .catch(() => setCartItems(mapCart(guestCart)));

          fetch(`${apiBase}/api/wishlist`, {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((r) => (r.ok ? r.json() : []))
            .then((data) => {
              setWishlistCount(Array.isArray(data) ? data.length : guestWishlist.length);
            })
            .catch(() => setWishlistCount(guestWishlist.length));
        } else {
          setCartItems(mapCart(guestCart));
          setWishlistCount(guestWishlist.length);
        }
      } catch {
        /* ignore storage errors */
      }
    };

    loadCounts();
    const interval = setInterval(loadCounts, 3500);
    window.addEventListener('tfx-cart-updated', loadCounts);
    window.addEventListener('storage', loadCounts);
    return () => {
      clearInterval(interval);
      window.removeEventListener('tfx-cart-updated', loadCounts);
      window.removeEventListener('storage', loadCounts);
    };
  }, [user, token, location]);

  const hideAll =
    location === '/login' ||
    location === '/register' ||
    location === '/checkout';

  const hideCartPill =
    hideAll ||
    location === '/home-visit-cart' ||
    location === '/cart' ||
    location === '/book-visit';

  if (hideAll) return null;

  const navItems = [
    { label: 'Home', href: '/', icon: Home, match: (p: string) => p === '/' },
    {
      label: 'Categories',
      href: '/categories',
      icon: LayoutGrid,
      match: (p: string) => p.startsWith('/categories'),
    },
    {
      label: 'Wishlist',
      href: '/wishlist',
      icon: Heart,
      match: (p: string) => p.startsWith('/wishlist'),
      badge: wishlistCount,
    },
  ];

  const previewThumbs = cartItems.slice(0, 2);

  return (
    <>
      {/* ── Floating Royal Emerald & Champagne Gold "View Cart" Pill ── */}
      {!hideCartPill && cartItems.length > 0 && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-[76px] md:bottom-6 z-40">
          <Link href="/home-visit-cart">
            <div className="flex items-center gap-3 pl-2 pr-4 py-1.5 rounded-full bg-gradient-to-r from-[#0c3b29] to-[#12523a] text-[#faf7f2] shadow-[0_10px_30px_rgba(12,59,41,0.5)] border border-[#d4af63]/60 hover:scale-[1.03] active:scale-[0.98] transition-transform cursor-pointer">
              <div className="flex -space-x-2.5">
                {previewThumbs.map((it, idx) => (
                  <img
                    key={it.id || `${it.productId}-${idx}`}
                    src={it.image}
                    alt=""
                    className="w-9 h-9 rounded-full object-cover border-2 border-[#d4af63] bg-[#0a2a1e]"
                  />
                ))}
              </div>
              <div className="leading-tight pr-1">
                <div className="text-xs font-bold tracking-tight whitespace-nowrap text-[#f7eed9]">
                  View Cart
                </div>
                <div className="text-[10px] text-[#e6c882] whitespace-nowrap font-semibold">
                  {cartItems.length} {cartItems.length === 1 ? 'Item' : 'Items'}
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-[#d4af63]" />
            </div>
          </Link>
        </div>
      )}

      {/* ── Fixed Mobile Bottom Navigation Bar ── */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/95 backdrop-blur-lg border-t border-border shadow-[0_-4px_24px_rgba(0,0,0,0.12)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-3 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.match(location);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 relative transition-colors ${
                  active
                    ? 'text-primary font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-[3px] rounded-b-full bg-primary" />
                )}
                <div className="relative">
                  <Icon
                    className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.7]'}`}
                  />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center">
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                <span className="text-[10px] leading-none">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
