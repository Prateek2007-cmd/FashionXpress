import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';

const API = import.meta.env.VITE_API_URL ?? '';

export interface ServiceablePincode {
  id: number;
  pincode: string;
  area: string;
  city: string;
  state: string;
  isActive: boolean;
}

export type LocationStatus = 'idle' | 'detecting' | 'detected' | 'denied' | 'unserviceable' | 'manual';

interface PincodeContextValue {
  selectedPincode: string | null;
  selectedPincodeInfo: ServiceablePincode | null;
  availablePincodes: ServiceablePincode[];
  loadingPincodes: boolean;
  locationStatus: LocationStatus;
  detectedArea: string | null;
  detectLocation: () => void;
  setPincode: (pincode: string | null) => void;
  clearPincode: () => void;
}

// Known service-area centres (Adilabad) for nearest-area matching.
// Add lat/lng here when a new city/pincode goes live.
const PINCODE_COORDS: Record<string, { lat: number; lng: number }> = {
  '504001': { lat: 19.6769, lng: 78.5320 }, // Adilabad Main / Bhuktapur
  '504002': { lat: 19.6860, lng: 78.5450 }, // Bhavani Nagar / Collectorate side
  '504003': { lat: 19.6650, lng: 78.5200 }, // Adilabad
};
const MAX_SERVICE_KM = 25;

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371, dLat = (bLat - aLat) * Math.PI / 180, dLng = (bLng - aLng) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const PincodeContext = createContext<PincodeContextValue | null>(null);

const STORAGE_KEY = 'tfx_selected_pincode';
const AUTO_KEY = 'tfx_location_auto_tried';
const COORDS_KEY = 'tfx_detected_coords';

export function PincodeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [availablePincodes, setAvailablePincodes] = useState<ServiceablePincode[]>([]);
  const [loadingPincodes, setLoadingPincodes] = useState(true);
  const [selectedPincode, setSelectedPincode] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_KEY) ?? null;
  });
  const [locationStatus, setLocationStatus] = useState<LocationStatus>(() =>
    localStorage.getItem(STORAGE_KEY) ? 'manual' : 'idle');
  const [detectedArea, setDetectedArea] = useState<string | null>(null);

  // Fetch all active pincodes on mount
  useEffect(() => {
    fetch(`${API}/api/pincodes`)
      .then((r) => r.json())
      .then((data: ServiceablePincode[]) => {
        setAvailablePincodes(Array.isArray(data) ? data : []);
        setLoadingPincodes(false);
      })
      .catch(() => setLoadingPincodes(false));
  }, []);

  // Sync with user profile pincode when logged in
  useEffect(() => {
    if (user && (user as any).pincode) {
      const userPincode = (user as any).pincode as string;
      setSelectedPincode(userPincode);
      localStorage.setItem(STORAGE_KEY, userPincode);
    }
  }, [user]);

  const detectLocation = useCallback(() => {
    if (!('geolocation' in navigator)) { setLocationStatus('denied'); return; }
    setLocationStatus('detecting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        localStorage.setItem(COORDS_KEY, JSON.stringify({ lat, lng }));
        localStorage.setItem(AUTO_KEY, '1');
        // Nearest known serviceable area
        let best: { pincode: string; km: number } | null = null;
        for (const [pin, c] of Object.entries(PINCODE_COORDS)) {
          const km = distanceKm(lat, lng, c.lat, c.lng);
          if (!best || km < best.km) best = { pincode: pin, km };
        }
        if (best && best.km <= MAX_SERVICE_KM) {
          setSelectedPincode(best.pincode);
          localStorage.setItem(STORAGE_KEY, best.pincode);
          const info = availablePincodes.find((p) => p.pincode === best!.pincode);
          setDetectedArea(info ? `${info.area}, ${info.city}` : best.pincode);
          setLocationStatus('detected');
          const token = localStorage.getItem('token');
          if (token) fetch(`${API}/api/auth/profile`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ pincode: best.pincode }) }).catch(() => {});
        } else {
          setLocationStatus('unserviceable');
        }
      },
      () => { localStorage.setItem(AUTO_KEY, '1'); setLocationStatus('denied'); },
      { timeout: 10000, maximumAge: 600000 },
    );
  }, [availablePincodes]);

  // Auto-detect once on first visit (no saved location, never tried).
  // Returning customers keep their saved area — no prompt every time.
  useEffect(() => {
    if (loadingPincodes) return;
    if (localStorage.getItem(STORAGE_KEY)) return;
    if (localStorage.getItem(AUTO_KEY)) return;
    detectLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingPincodes]);

  const setPincode = useCallback((pincode: string | null) => {
    if (pincode) setLocationStatus('manual');
    setSelectedPincode(pincode);
    if (pincode) {
      localStorage.setItem(STORAGE_KEY, pincode);
      // If logged in, save to profile
      const token = localStorage.getItem('token');
      if (token) {
        fetch(`${API}/api/auth/profile`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ pincode }),
        }).catch(() => {});
      }
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const clearPincode = useCallback(() => setPincode(null), [setPincode]);

  const selectedPincodeInfo = availablePincodes.find((p) => p.pincode === selectedPincode) ?? null;

  return (
    <PincodeContext.Provider value={{
      selectedPincode,
      selectedPincodeInfo,
      availablePincodes,
      loadingPincodes,
      locationStatus,
      detectedArea,
      detectLocation,
      setPincode,
      clearPincode,
    }}>
      {children}
    </PincodeContext.Provider>
  );
}

export function usePincode() {
  const ctx = useContext(PincodeContext);
  if (!ctx) throw new Error('usePincode must be used inside PincodeProvider');
  return ctx;
}
