import React from 'react';
import { useLocation } from 'wouter';
import { CustomerNavbar } from './CustomerNavbar';
import { CustomerFooter } from './CustomerFooter';
import { FloatingCartAndNav } from './FloatingCartAndNav';
import { MessageCircle } from 'lucide-react';

export function CustomerLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  // On Home, Categories, and Login pages on mobile, SlikkTopBar replaces the standard navbar cleanly
  const usesSlikkMobileTop =
    location === '/' ||
    location === '/categories' ||
    location === '/login';

  return (
    <div className="min-h-screen flex flex-col font-sans relative">
      <div className={usesSlikkMobileTop ? 'hidden md:block' : 'block'}>
        <CustomerNavbar />
      </div>
      <main className={`flex-grow ${usesSlikkMobileTop ? 'pt-0 md:pt-20' : 'pt-20'} pb-16 md:pb-0`}>
        {children}
      </main>
      <div className="hidden md:block">
        <CustomerFooter />
      </div>

      {/* Floating Slikk-style "View Cart" pill + mobile 4-tab bottom navigation */}
      <FloatingCartAndNav />

      {/* Floating WhatsApp Button (kept above mobile bottom bar on desktop/non-Slikk views) */}
      <a
        href="https://wa.me/916304847223?text=Hello%20Fashion%20Xpress%2C%20I%20would%20like%20to%20know%20more%20about%20your%20services."
        target="_blank"
        rel="noreferrer"
        aria-label="Chat with The Fashion Xpress on WhatsApp"
        className="hidden md:flex fixed bottom-6 right-6 z-50 w-14 h-14 bg-green-500 rounded-full items-center justify-center text-white shadow-[0_0_20px_rgba(34,197,94,0.4)] hover:scale-110 transition-transform hover:shadow-[0_0_30px_rgba(34,197,94,0.6)]"
      >
        <MessageCircle className="w-7 h-7" />
      </a>
    </div>
  );
}
