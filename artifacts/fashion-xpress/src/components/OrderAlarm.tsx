import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Bell, BellRing, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getApiBaseUrl } from '@/lib/api-config';

type Notif = { id: number; title: string; message: string; isRead: boolean; createdAt: string };

const API = getApiBaseUrl();
const POLL_MS = 15000;

/** Short alarm beeps. AudioContext only starts after a user gesture. */
function beep(ctxRef: React.MutableRefObject<AudioContext | null>) {
  try {
    if (!ctxRef.current) ctxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();
    [0, 0.35, 0.7].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.32);
    });
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  } catch { /* sound is best-effort */ }
}

/**
 * Polling order alarm for merchant / executive portals: bell with unread
 * badge, banner + beep + browser notification on a NEW notification.
 * Old unread items on first load only show the badge (no alarm storm).
 */
export function OrderAlarm({ href }: { href: string }) {
  const { token, user } = useAuth();
  const [unread, setUnread] = useState(0);
  const [latest, setLatest] = useState<Notif | null>(null);
  const [permission, setPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const seenRef = useRef<Set<number> | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const storageKey = user ? `tfx-seen-notifs-${user.id}` : null;

  const poll = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API}/api/notifications/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const rows: Notif[] = await res.json();
      const unreadRows = rows.filter((r) => !r.isRead);
      setUnread(unreadRows.length);
      if (seenRef.current === null) {
        // First load: remember everything, alarm only for later arrivals.
        const stored = storageKey ? JSON.parse(localStorage.getItem(storageKey) || '[]') : [];
        seenRef.current = new Set<number>([...stored, ...rows.map((r) => r.id)]);
        return;
      }
      const fresh = unreadRows.filter((r) => !seenRef.current!.has(r.id));
      rows.forEach((r) => seenRef.current!.add(r.id));
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify([...seenRef.current].slice(-200)));
      if (fresh.length > 0) {
        const top = fresh[0]!;
        setLatest(top);
        beep(audioRef);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try { new Notification(top.title, { body: top.message, icon: '/logo.webp' }); } catch { /* ignore */ }
        }
      }
    } catch { /* offline: retry next poll */ }
  }, [token, storageKey]);

  useEffect(() => {
    poll();
    const t = setInterval(poll, POLL_MS);
    const onFocus = () => poll();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [poll]);

  const enableAlarm = async () => {
    beep(audioRef); // user gesture unlocks audio + confirms sound works
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      setPermission(await Notification.requestPermission());
    }
  };

  const dismiss = async () => {
    if (latest && token) {
      fetch(`${API}/api/notifications/${latest.id}/read`, {
        method: 'PATCH', headers: { Authorization: `Bearer ${token}` },
      }).then(() => poll()).catch(() => {});
    }
    setLatest(null);
  };

  return (
    <>
      <div className="flex items-center gap-2">
        {permission === 'default' && (
          <button onClick={enableAlarm} className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold">
            <BellRing className="w-4 h-4" /> Enable order alarm
          </button>
        )}
        <Link href={href} aria-label="Notifications" className="relative p-2 rounded-lg hover:bg-muted text-foreground">
          <Bell className="w-5 h-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center animate-pulse">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Link>
      </div>
      {latest && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-md bg-card border-2 border-primary rounded-2xl shadow-2xl p-4 flex gap-3 items-start animate-pulse">
          <BellRing className="w-6 h-6 text-primary shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm">{latest.title}</p>
            <p className="text-sm text-muted-foreground">{latest.message}</p>
            <Link href={href} onClick={dismiss} className="inline-block mt-2 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-semibold">
              View now
            </Link>
          </div>
          <button onClick={dismiss} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </>
  );
}
