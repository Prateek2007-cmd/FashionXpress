import React, { useState } from 'react';
import { Link, useLocation, Redirect } from 'wouter';
import { Package, LogOut, ClipboardList, Menu, X, Sun, Moon, LayoutDashboard, IndianRupee, Tag, Bell, Store, BarChart3, Star, LifeBuoy } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { OrderAlarm } from '@/components/OrderAlarm';

export function MerchantLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { logout, isAuthenticated, isLoading, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  if (isLoading) return <div className="min-h-screen bg-background flex items-center justify-center"><div className="w-8 h-8 rounded-full border-4 border-primary border-t-transparent animate-spin"></div></div>;
  if (!isAuthenticated) return <Redirect to="/merchant/login" />;
  if (user && user.role !== 'merchant') return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center space-y-4 border border-border rounded-2xl p-8 bg-card">
        <h1 className="text-2xl font-serif">Unauthorized access</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">You are signed in with a different role. This area needs a merchant account. Sign out and sign in with the correct account.</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <button onClick={logout} className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-xl text-xs uppercase tracking-widest font-semibold">Sign out</button>
          <Link href="/" className="flex-1 px-4 py-2.5 border border-border rounded-xl text-xs uppercase tracking-widest font-semibold text-center">Go home</Link>
        </div>
      </div>
    </div>
  );

  const links = [
    { label: 'Dashboard', href: '/merchant', icon: LayoutDashboard },
    { label: 'My Catalog', href: '/merchant/catalog', icon: Package },
    { label: 'My Orders', href: '/merchant/orders', icon: ClipboardList },
    { label: 'Earnings & Payouts', href: '/merchant/earnings', icon: IndianRupee },
    { label: 'My Coupons', href: '/merchant/coupons', icon: Tag },
    { label: 'Alerts', href: '/merchant/alerts', icon: Bell },
    { label: 'Product Performance', href: '/merchant/performance', icon: BarChart3 },
    { label: 'Reviews', href: '/merchant/reviews', icon: Star },
    { label: 'Store Profile', href: '/merchant/profile', icon: Store },
    { label: 'Support & Help', href: '/merchant/support', icon: LifeBuoy },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background text-foreground relative">
      {/* Mobile Header */}
      <header className="h-16 border-b border-border bg-card flex items-center justify-between px-6 md:hidden z-40 w-full shrink-0">
        <div className="flex items-center gap-2">
          <img src="/logo.webp" alt="TFX Logo" className="h-7 w-auto object-contain"  />
          <span className="font-serif font-bold text-xs tracking-widest uppercase text-primary">MERCHANT</span>
        </div>
        <OrderAlarm href="/merchant/alerts" />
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
        className={`fixed top-0 bottom-0 left-0 w-64 border-r border-border bg-card flex flex-col z-50 transition-transform duration-300 md:translate-x-0 md:sticky md:top-0 md:h-screen shrink-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-20 flex items-center justify-between px-6 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <img src="/logo.webp" alt="TFX Logo" className="h-8 w-auto object-contain"  />
            <span className="font-serif font-bold text-sm tracking-widest uppercase text-primary">MERCHANT</span>
          </div>
          {/* Close button inside sidebar on mobile */}
          <button 
            onClick={() => setIsSidebarOpen(false)}
            className="text-muted-foreground hover:text-foreground md:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 pb-2 shrink-0 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground uppercase tracking-wider">Welcome,</p>
            <p className="text-foreground font-medium truncate">{user?.name}</p>
          </div>
          <div className="hidden md:block"><OrderAlarm href="/merchant/alerts" /></div>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
          {links.map((link) => {
            const Icon = link.icon;
            const isActive = location === link.href;
            return (
              <Link key={link.href} href={link.href} 
                onClick={() => setIsSidebarOpen(false)}
                className={`flex items-center gap-3 px-4 py-3 rounded-md text-sm font-medium transition-colors ${
                  isActive ? 'bg-primary text-primary-foreground' : 'text-foreground/80 hover:text-foreground hover:bg-muted'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {link.label}
              </Link>
            )
          })}
        </nav>

        <div className="p-4 border-t border-border shrink-0 space-y-2">
          <button
            onClick={toggleTheme}
            className="flex items-center gap-3 px-4 py-3 w-full rounded-md text-sm font-medium text-foreground/80 hover:text-foreground hover:bg-muted transition-colors"
          >
            {theme === 'dark' ? <><Sun className="w-4 h-4 text-amber-400" /> Switch to Light Mode</> : <><Moon className="w-4 h-4 text-blue-500" /> Switch to Dark Mode</>}
          </button>
          <button 
            onClick={() => {
              setIsSidebarOpen(false);
              logout();
            }}
            className="flex items-center gap-3 px-4 py-3 w-full rounded-md text-sm font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-y-auto bg-background">
        {children}
      </main>
    </div>
  );
}
