import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Loader2, ArrowRight } from 'lucide-react';
import { SlikkTopBar, type TopCategoryTab } from '@/components/SlikkTopBar';
import { getApiBaseUrl } from '@/lib/api-config';
import { getCategoryImage } from '@/lib/category-images';
import { formatPrice, formatCategoryName } from '@/lib/utils';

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
  categoryName?: string;
  brandName?: string;
  sellingPrice: number;
  mrp?: number;
  images?: string[];
  occasion?: string;
}

export function CategoriesPage() {
  const apiBase = getApiBaseUrl();
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTopKey, setActiveTopKey] = useState<string>('all');
  const [activeSideKey, setActiveSideKey] = useState<string>('all');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [catRes, prodRes] = await Promise.all([
          fetch(`${apiBase}/api/categories`),
          fetch(`${apiBase}/api/products`),
        ]);
        const cats = catRes.ok ? await catRes.json() : [];
        const prodsRaw = prodRes.ok ? await prodRes.json() : [];
        const prods = Array.isArray(prodsRaw)
          ? prodsRaw
          : Array.isArray(prodsRaw?.items)
            ? prodsRaw.items
            : Array.isArray(prodsRaw?.products)
              ? prodsRaw.products
              : [];
        setCategories(Array.isArray(cats) ? cats : []);
        setProducts(prods);
      } catch {
        setCategories([]);
        setProducts([]);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [apiBase]);

  // Top horizontal circular tabs (Slikk screenshot 2: Women, Men, Ethnic, etc.)
  const topTabs: TopCategoryTab[] = useMemo(() => {
    const list: TopCategoryTab[] = [
      {
        key: 'all',
        label: 'All',
        imageUrl: products.find((p) => p.images?.[0])?.images?.[0] || '/categories/womens-ethnic.jpg',
      },
      ...categories.map((c) => ({
        key: String(c.id),
        label: formatCategoryName(c.name),
        imageUrl: getCategoryImage(c),
      })),
    ];
    return list;
  }, [categories, products]);

  // Products scoped to the active top category tab
  const scopedProducts = useMemo(() => {
    if (activeTopKey === 'all') return products;
    return products.filter((p) => String(p.categoryId) === activeTopKey);
  }, [products, activeTopKey]);

  // Left vertical rail groups (sub-groups by occasion when a category is selected, or categories when 'All' is selected)
  const sidebarItems = useMemo(() => {
    if (activeTopKey === 'all') {
      return [
        {
          key: 'all',
          label: 'Featured',
          image: products.find((p) => p.images?.[0])?.images?.[0] || '/hero.jpg',
        },
        ...categories.map((c) => ({
          key: `cat-${c.id}`,
          label: formatCategoryName(c.name),
          image: getCategoryImage(c),
        })),
      ];
    }

    const occMap = new Map<string, string>();
    for (const p of scopedProducts) {
      const occ = (p.occasion || 'Everyday').trim();
      if (!occMap.has(occ)) {
        occMap.set(occ, p.images?.[0] || '/hero.jpg');
      }
    }
    return [
      {
        key: 'all',
        label: 'All Items',
        image: scopedProducts.find((p) => p.images?.[0])?.images?.[0] || '/hero.jpg',
      },
      ...Array.from(occMap.entries()).map(([occ, img]) => ({
        key: `occ-${occ}`,
        label: occ,
        image: img,
      })),
    ];
  }, [activeTopKey, categories, products, scopedProducts]);

  useEffect(() => {
    setActiveSideKey('all');
  }, [activeTopKey]);

  // Right 3-column tile grid
  const visibleItems = useMemo(() => {
    if (activeSideKey === 'all') return scopedProducts;
    if (activeSideKey.startsWith('cat-')) {
      const id = activeSideKey.replace('cat-', '');
      return products.filter((p) => String(p.categoryId) === id);
    }
    if (activeSideKey.startsWith('occ-')) {
      const occ = activeSideKey.replace('occ-', '');
      return scopedProducts.filter((p) => (p.occasion || 'Everyday').trim() === occ);
    }
    return scopedProducts;
  }, [activeSideKey, products, scopedProducts]);

  const activeCategoryName = useMemo(() => {
    if (activeSideKey.startsWith('cat-')) {
      const id = activeSideKey.replace('cat-', '');
      return categories.find((c) => String(c.id) === id)?.name || 'Collection';
    }
    if (activeTopKey !== 'all') {
      return categories.find((c) => String(c.id) === activeTopKey)?.name || 'Collection';
    }
    return 'All Categories';
  }, [activeSideKey, activeTopKey, categories]);

  return (
    <div className="min-h-screen bg-background pb-28">
      <SlikkTopBar
        variant="plum"
        ctaLabel="TRY & BUY"
        ctaHref="/home-visit-cart"
        searchPlaceholder='Search for "T-Shirt", "Saree", "Kurta"'
        tabs={topTabs}
        activeTab={activeTopKey}
        onSelectTab={setActiveTopKey}
      />

      {loading ? (
        <div className="py-24 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
          <p className="text-xs text-muted-foreground">Loading categories…</p>
        </div>
      ) : (
        <div className="max-w-7xl mx-auto flex min-h-[70vh]">
          {/* ── LEFT SIDEBAR RAIL (Slikk screenshot 2) ── */}
          <aside className="w-[88px] sm:w-[116px] shrink-0 bg-muted/40 border-r border-border/70 py-3 space-y-2 overflow-y-auto max-h-[calc(100vh-190px)] sticky top-0">
            {sidebarItems.map((item) => {
              const active = activeSideKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveSideKey(item.key)}
                  className={`w-full px-2 py-2 flex flex-col items-center gap-1.5 relative transition-colors ${
                    active ? 'text-primary font-bold' : 'text-foreground/75 hover:text-foreground'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-primary" />
                  )}
                  <div
                    className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border-2 transition-all bg-background ${
                      active
                        ? 'border-primary shadow-md bg-primary/10'
                        : 'border-border/60'
                    }`}
                  >
                    <img
                      src={item.image}
                      alt={item.label}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="text-[10px] sm:text-[11px] leading-tight text-center line-clamp-2">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </aside>

          {/* ── RIGHT 3-COLUMN TILE GRID ── */}
          <main className="flex-1 p-3 sm:p-6 min-w-0">
            <div className="flex items-center justify-between mb-4">
              <h1 className="text-sm sm:text-lg font-bold text-foreground">
                {activeCategoryName}
              </h1>
              <Link
                href={
                  activeTopKey !== 'all'
                    ? `/products?categoryId=${activeTopKey}`
                    : activeSideKey.startsWith('cat-')
                      ? `/products?categoryId=${activeSideKey.replace('cat-', '')}`
                      : '/products'
                }
                className="text-xs font-bold text-primary flex items-center gap-1 hover:underline"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {visibleItems.length === 0 ? (
              <div className="text-center py-16 border border-dashed border-border rounded-2xl bg-card/30">
                <p className="text-sm text-muted-foreground">No items found in this category yet.</p>
                <Link href="/products" className="text-xs font-bold text-primary mt-2 inline-block hover:underline">
                  Explore full collection
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-5">
                {visibleItems.map((product) => (
                  <Link
                    key={product.id}
                    href={`/products/${product.id}`}
                    className="group flex flex-col items-center text-center"
                  >
                    <div className="w-full aspect-square rounded-2xl bg-muted/60 border border-border/60 overflow-hidden mb-1.5 group-hover:border-primary/40 transition-all">
                      <img
                        src={product.images?.[0] || '/hero.jpg'}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                    </div>
                    <span className="text-[11px] sm:text-xs font-medium text-foreground line-clamp-1 w-full">
                      {product.name}
                    </span>
                    <span className="text-[10px] font-bold text-muted-foreground">
                      {formatPrice(product.sellingPrice)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
