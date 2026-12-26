import React from 'react';
import { Link, useLocation, Redirect } from 'wouter';
import {
  ClipboardList,
  CreditCard,
  RotateCcw,
  LogOut,
  Sun,
  Moon,
  LayoutDashboard,
  Package,
  TrendingUp,
  UserCircle,
  LifeBuoy,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { OrderAlarm } from '@/components/OrderAlarm';

export function ExecutiveLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { logout, isAuthenticated, isLoading, user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) return <Redirect to="/login" />;
  if (user && user.role !== 'executive') {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-4 border border-border rounded-2xl p-8 bg-card"><h1 className="text-2xl font-serif">Unauthorized access</h1><p className="text-sm text-muted-foreground">This area needs a delivery executive account. Sign out and sign in with the correct account.</p><div className="flex flex-col sm:flex-row gap-3 justify-center pt-2"><button onClick={logout} className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-xl text-xs uppercase tracking-widest font-semibold">Sign out</button><Link href="/" className="flex-1 px-4 py-2.5 border border-border rounded-xl text-xs uppercase tracking-widest font-semibold text-center">Go home</Link></div></div>
      </div>
    );
  }

  const links = [
    { label: 'Dashboard', href: '/executive', icon: LayoutDashboard },
    { label: 'Assigned Orders', href: '/executive/orders', icon: Package },
    { label: 'Assigned Leads', href: '/executive/leads', icon: ClipboardList },
    { label: 'On-Visit Checkout', href: '/executive/checkout', icon: CreditCard },
    { label: 'Cash & Returns', href: '/executive/reconciliation', icon: RotateCcw },
    { label: 'Performance', href: '/executive/performance', icon: TrendingUp },
    { label: 'My Profile', href: '/executive/profile', icon: UserCircle },
    { label: 'Support & Help', href: '/executive/support', icon: LifeBuoy },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      {/* Sidebar / Navigation */}
      <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-border bg-card backdrop-blur-md flex flex-col shrink-0">
        {/* Header Branding */}
        <div className="h-20 flex items-center justify-between px-6 border-b border-border">
          <Link href="/executive" className="flex items-center gap-2.5">
            <img
              src="/logo.webp"
              alt="TFX Logo"
              className="h-9 w-auto object-contain rounded-lg"
            />
            <div>
              <span className="font-brand font-bold text-xs tracking-widest uppercase text-foreground block">
                The Fashion Xpress
              </span>
              <span className="text-[10px] text-primary font-mono tracking-widest uppercase font-bold">
                Style Executive
              </span>
            </div>
          </Link>
          <OrderAlarm href="/executive/orders" />
        </div>

        {/* Executive Profile Badge */}
        <div className="p-5 pb-3 bg-muted/40 border-b border-border">
          <p className="text-[11px] text-muted-foreground uppercase tracking-widest font-semibold">Active Executive</p>
          <p className="text-foreground font-semibold text-sm truncate">{user?.name}</p>
          <p className="text-xs text-muted-foreground font-mono truncate">{user?.email}</p>
        </div>

        {/* Navigation Menu */}
        <nav className="flex-1 py-4 px-3 space-y-1.5 overflow-y-auto">
          {links.map((link) => {
            const Icon = link.icon;
            const isActive =
              location === link.href ||
              (link.href === '/executive' && location === '/executive/') ||
              (link.href === '/executive/orders' && location === '/executive/visits');

            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs sm:text-sm font-semibold tracking-wide transition-all ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                    : 'text-foreground/80 hover:text-foreground hover:bg-muted'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Footer Actions */}
        <div className="p-4 border-t border-border space-y-1.5">
          <button
            onClick={toggleTheme}
            className="flex items-center gap-3 px-3.5 py-2.5 w-full rounded-xl text-xs font-semibold text-foreground/80 hover:text-foreground hover:bg-muted transition-colors"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-4 h-4 text-amber-400" /> Switch to Light Mode
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-blue-500" /> Switch to Dark Mode
              </>
            )}
          </button>
          <button
            onClick={logout}
            className="flex items-center gap-3 px-3.5 py-2.5 w-full rounded-xl text-xs font-semibold text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Pane */}
      <main className="flex-1 overflow-y-auto min-h-screen bg-background">
        {children}
      </main>
    </div>
  );
}
