import React, { useState } from 'react';
import { Link, useLocation, Redirect } from 'wouter';
import { LayoutDashboard, BarChart3, ClipboardList, CalendarCheck, UserCheck, Shirt, LayoutGrid, Users, Store, FileText, MapPin, CreditCard, Tag, ExternalLink, LogOut, Menu, X, Sun, Moon } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { logout, isAuthenticated, isLoading, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  if (isLoading) return <div className="min-h-screen bg-background flex items-center justify-center"><div className="w-8 h-8 rounded-full border-4 border-primary border-t-transparent animate-spin"></div></div>;
  if (!isAuthenticated) return <Redirect to="/login" />;
  if (user && user.role !== 'admin') return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center space-y-4 border border-border rounded-2xl p-8 bg-card">
        <h1 className="text-2xl font-serif">Unauthorized access</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">You are signed in with a different role. This area needs an admin account. Sign out and sign in with the correct account.</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <button onClick={logout} className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-xl text-xs uppercase tracking-widest font-semibold">Sign out</button>
          <Link href="/" className="flex-1 px-4 py-2.5 border border-border rounded-xl text-xs uppercase tracking-widest font-semibold text-center">Go home</Link>
        </div>
      </div>
    </div>
  );

  // Grouped menu. Partner Requests and Brands & Commission live as tabs
  // inside Merchants (routes /admin/partners and /admin/brands still work).
  const groups = [
    { title: 'Overview', links: [
      { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
      { label: 'Analytics', href: '/admin/analytics', icon: BarChart3 },
    ]},
    { title: 'Operations', links: [
      { label: 'Orders', href: '/admin/orders', icon: ClipboardList },
      { label: 'Bookings', href: '/admin/bookings', icon: CalendarCheck },
      { label: 'Executives', href: '/admin/executives', icon: UserCheck },
      { label: 'Payments', href: '/admin/payments', icon: CreditCard },
    ]},
    { title: 'Catalog', links: [
      { label: 'Products', href: '/admin/products', icon: Shirt },
      { label: 'Categories', href: '/admin/categories', icon: LayoutGrid },
    ]},
    { title: 'People', links: [
      { label: 'Customers', href: '/admin/customers', icon: Users },
      { label: 'Merchants', href: '/admin/merchants', icon: Store, aliases: ['/admin/partners', '/admin/brands'] },
    ]},
    { title: 'Website', links: [
      { label: 'Coupons', href: '/admin/coupons', icon: Tag },
      { label: 'Website Content', href: '/admin/content', icon: FileText },
    ]},
    { title: 'System', links: [
      { label: 'Service Areas', href: '/admin/pincodes', icon: MapPin },
    ]},
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background text-foreground relative">
      {/* Mobile Header */}
      <header className="h-14 border-b border-border bg-card flex items-center justify-between px-4 md:hidden z-40 w-full shrink-0">
        <div className="flex items-center gap-2">
          <img
            src="/logo.webp"
            alt="The Fashion Xpress"
            className="h-9 w-9 object-contain rounded-lg shrink-0"
          />
          <span className="font-brand text-xs text-foreground font-bold tracking-[0.15em] uppercase">The Fashion Xpress</span>
        </div>
        <button
          onClick={() => setIsSidebarOpen(!isSidebarOpen)}
          className="text-foreground hover:text-primary transition-colors focus:outline-none"
        >
          {isSidebarOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </header>

      {/* Backdrop overlay for mobile when sidebar is open */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 md:hidden backdrop-blur-sm"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed top-0 bottom-0 left-0 w-60 lg:w-64 border-r border-border bg-card text-card-foreground shadow-xl md:shadow-none flex flex-col z-50 transition-transform duration-300 md:translate-x-0 md:sticky md:top-0 md:h-screen shrink-0 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
      >
        <div className="h-12 flex items-center justify-between px-4 border-b border-border shrink-0">
          <div className="flex items-center gap-3">
            <img
              src="/logo.webp"
              alt="The Fashion Xpress"
              className="h-9 w-9 object-contain rounded-lg shrink-0"
            />
            <span className="font-brand text-sm text-foreground font-bold tracking-[0.15em] uppercase leading-tight">
              The Fashion Xpress
            </span>
          </div>
          {/* Close button inside sidebar on mobile */}
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="text-muted-foreground hover:text-foreground md:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 min-h-0 py-1 px-2 overflow-y-auto [scrollbar-width:thin]">
          {groups.map((group) => (
            <div key={group.title} className="mb-1">
              <div className="px-3 pt-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{group.title}</div>
              {group.links.map((link: any) => {
                const Icon = link.icon;
                const isActive = location === link.href || (link.aliases ?? []).includes(location);
                return (
                  <Link key={link.href} href={link.href}
                    onClick={() => setIsSidebarOpen(false)}
                    className={`flex items-center gap-2.5 px-3 py-1.5 rounded-md text-[13px] font-medium whitespace-nowrap transition-colors ${isActive ? 'bg-primary text-primary-foreground' : 'text-foreground/80 hover:text-foreground hover:bg-muted'}`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{link.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-2 border-t border-border shrink-0 space-y-0.5">
          <Link href="/" onClick={() => setIsSidebarOpen(false)} className="flex items-center gap-2.5 px-3 py-1.5 w-full rounded-md text-[13px] font-medium text-foreground/80 hover:text-foreground hover:bg-muted transition-colors">
            <ExternalLink className="w-4 h-4 shrink-0" /> View Store
          </Link>
          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="flex items-center gap-2.5 px-3 py-1.5 w-full rounded-md text-[13px] font-medium whitespace-nowrap text-foreground/80 hover:text-foreground hover:bg-muted transition-colors"
          >
            {theme === 'dark' ? (
              <><Sun className="w-4 h-4 text-amber-400" /> Switch to Light Mode</>
            ) : (
              <><Moon className="w-4 h-4 text-blue-500" /> Switch to Dark Mode</>
            )}
          </button>
          <button
            onClick={() => {
              setIsSidebarOpen(false);
              logout();
            }}
            className="flex items-center gap-2.5 px-3 py-1.5 w-full rounded-md text-[13px] font-medium whitespace-nowrap text-foreground/80 hover:text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-x-auto overflow-y-auto bg-background">
        {children}
      </main>
    </div>
  );
}
