import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Search, User, ChevronRight, MapPin, Check, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePincode } from '@/context/PincodeContext';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export interface TopCategoryTab {
  key: string;
  label: string;
  imageUrl?: string | null;
}

interface SlikkTopBarProps {
  variant?: 'emerald' | 'plum' | 'pink' | 'blue';
  ctaLabel?: string;
  ctaHref?: string;
  searchPlaceholder?: string;
  tabs?: TopCategoryTab[];
  activeTab?: string;
  onSelectTab?: (key: string) => void;
  onSearch?: (query: string) => void;
  initialSearch?: string;
}

export function SlikkTopBar({
  variant = 'emerald',
  ctaLabel = 'Instant Refund',
  ctaHref = '/home-visit-cart',
  searchPlaceholder = 'Search for "Kurtas"',
  tabs = [],
  activeTab,
  onSelectTab,
  onSearch,
  initialSearch = '',
}: SlikkTopBarProps) {
  const [, setLocation] = useLocation();
  const { user, isAuthenticated } = useAuth();
  const {
    selectedPincode,
    selectedPincodeInfo,
    availablePincodes,
    loadingPincodes,
    setPincode,
  } = usePincode();

  const [query, setQuery] = useState(initialSearch);
  const [locOpen, setLocOpen] = useState(false);
  const [locSearch, setLocSearch] = useState('');
  const [manualPin, setManualPin] = useState('');

  useEffect(() => {
    setQuery(initialSearch);
  }, [initialSearch]);

  const isPlum = variant === 'plum' || variant === 'blue';
  const bgClass = isPlum
    ? 'bg-gradient-to-b from-[#2c1428] via-[#3c1b35] to-[#210f1e] text-[#faf7f2]'
    : 'bg-gradient-to-b from-[#0c3b29] via-[#115038] to-[#0a2f21] text-[#faf7f2]';

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSearch) {
      onSearch(query.trim());
    } else if (query.trim()) {
      setLocation(`/products?search=${encodeURIComponent(query.trim())}`);
    } else {
      setLocation('/products');
    }
  };

  const filteredPincodes = availablePincodes.filter(
    (p) =>
      p.pincode.includes(locSearch) ||
      p.area.toLowerCase().includes(locSearch.toLowerCase()) ||
      p.city.toLowerCase().includes(locSearch.toLowerCase()),
  );

  const locationText = selectedPincodeInfo
    ? selectedPincodeInfo.area.toLowerCase() === selectedPincodeInfo.city.toLowerCase() ? selectedPincodeInfo.city : `${selectedPincodeInfo.area}, ${selectedPincodeInfo.city}`
    : selectedPincode
      ? `Pincode ${selectedPincode}`
      : 'Select delivery area';

  return (
    <>
      <div className={`${bgClass} pt-3 ${tabs.length > 0 ? 'pb-0' : 'pb-4'} shadow-sm`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          {/* Row 1: 45 Mins badge + current location + Profile icon */}
          <div className="flex items-center justify-between gap-3 mb-3">
            <button
              type="button"
              onClick={() => setLocOpen(true)}
              className="flex items-center gap-2.5 min-w-0 text-left group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#d4af63] text-[#10261d] font-black text-base flex items-center justify-center shrink-0 shadow-md ring-1 ring-[#f2d99b]/50">
                45
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-sm font-black tracking-tight text-[#f7eed9]">
                  Mins
                </div>
                <div className="flex items-center gap-1 text-xs text-[#faf7f2]/85 max-w-[200px] sm:max-w-xs">
                  <span className="font-bold text-[#d4af63] shrink-0">Current:</span>
                  <span className="truncate">{locationText}</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#d4af63] group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>
            </button>

            <Link
              href={isAuthenticated ? '/account' : '/login'}
              aria-label={isAuthenticated ? 'My Profile' : 'Login or Signup'}
              className="w-10 h-10 rounded-full bg-[#faf7f2]/10 border border-[#d4af63]/35 flex items-center justify-center hover:bg-[#faf7f2]/20 transition-colors shrink-0 relative"
            >
              <User className="w-5 h-5 text-[#f7eed9] stroke-[1.8]" />
              {isAuthenticated && user && (
                <span className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#0c3b29]" />
              )}
            </Link>
          </div>

          {/* Row 2: Search input + Champagne Gold TRY & BUY / Instant Refund pill */}
          <div className="flex items-center gap-2.5 mb-3.5">
            <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full h-11 rounded-2xl bg-[#faf7f2] pl-4 pr-11 text-sm text-[#14110f] placeholder:text-[#6b655c] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#d4af63]/60"
              />
              <button
                type="submit"
                aria-label="Search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6b655c] hover:text-[#0c3b29]"
              >
                <Search className="w-5 h-5" />
              </button>
            </form>

            <Link href={ctaHref} className="shrink-0">
              <div className="h-11 px-3.5 rounded-2xl bg-gradient-to-br from-[#e2c27a] to-[#c49b49] hover:from-[#ebd090] hover:to-[#d1a954] text-[#11241c] font-black text-[10px] leading-[1.12] uppercase tracking-wider flex items-center justify-center text-center shadow-md cursor-pointer transition-all max-w-[96px]">
                {ctaLabel}
              </div>
            </Link>
          </div>

          {/* Row 3: Circular category tabs with flush background active pill */}
          {tabs.length > 0 && (
            <div className="flex items-end gap-2 sm:gap-4 overflow-x-auto no-scrollbar pt-1 -mx-4 px-4 sm:mx-0 sm:px-0">
              {tabs.map((tab) => {
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => onSelectTab?.(tab.key)}
                    className={`flex flex-col items-center shrink-0 w-[68px] sm:w-[76px] pt-1.5 pb-2 transition-all rounded-t-[28px] ${
                      isActive
                        ? 'bg-background text-foreground shadow-[0_-4px_14px_rgba(0,0,0,0.18)]'
                        : 'text-[#faf7f2]/80 hover:text-[#f7eed9]'
                    }`}
                  >
                    <div
                      className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden border-2 mb-1 bg-[#faf7f2] flex items-center justify-center ${
                        isActive ? 'border-[#d4af63] shadow-md' : 'border-[#faf7f2]/35'
                      }`}
                    >
                      {tab.imageUrl ? (
                        <img
                          src={tab.imageUrl}
                          alt={tab.label}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xs font-black text-[#10261d] uppercase">
                          {tab.label.slice(0, 2)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] sm:text-[11px] leading-tight text-center truncate w-full px-1 ${
                        isActive ? 'font-extrabold' : 'font-semibold'
                      }`}
                    >
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Location / Pincode Selector Modal */}
      <Dialog open={locOpen} onOpenChange={setLocOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-border bg-card">
            <DialogTitle className="flex items-center gap-2 text-lg">
              <MapPin className="w-5 h-5 text-primary" />
              Choose your delivery location
            </DialogTitle>
            <p className="text-sm text-muted-foreground mt-1">
              45-Min Express Delivery &amp; Try &amp; Buy available in serviceable areas
            </p>
          </DialogHeader>

          <div className="px-6 py-4 space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="Enter 6-digit pincode"
                value={manualPin}
                maxLength={6}
                inputMode="numeric"
                onChange={(e) => setManualPin(e.target.value.replace(/\D/g, ''))}
                className="flex-1 font-mono tracking-widest"
              />
              <Button
                size="sm"
                disabled={manualPin.length !== 6}
                onClick={() => {
                  setPincode(manualPin);
                  setManualPin('');
                  setLocOpen(false);
                }}
              >
                Apply
              </Button>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search area or city..."
                value={locSearch}
                onChange={(e) => setLocSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="max-h-60 overflow-y-auto space-y-1">
              {loadingPincodes ? (
                <div className="py-8 flex justify-center">
                  <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              ) : filteredPincodes.length === 0 ? (
                <p className="text-center py-6 text-sm text-muted-foreground">
                  No matching serviceable areas found.
                </p>
              ) : (
                filteredPincodes.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPincode(p.pincode);
                      setLocOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left hover:bg-muted ${
                      selectedPincode === p.pincode
                        ? 'bg-primary/10 border border-primary/30'
                        : ''
                    }`}
                  >
                    <MapPin className="w-4 h-4 text-primary shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-mono font-bold text-sm">{p.pincode}</div>
                      <div className="text-xs text-muted-foreground truncate">
                        {p.area}, {p.city}, {p.state}
                      </div>
                    </div>
                    {selectedPincode === p.pincode && (
                      <Check className="w-4 h-4 text-primary shrink-0" />
                    )}
                  </button>
                ))
              )}
            </div>

            {selectedPincode && (
              <button
                type="button"
                onClick={() => {
                  setPincode(null);
                  setLocOpen(false);
                }}
                className="w-full flex items-center justify-center gap-2 py-2 text-sm text-destructive hover:opacity-80"
              >
                <X className="w-4 h-4" /> Clear location filter
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
