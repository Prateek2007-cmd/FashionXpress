import React, { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  AlertCircle, Eye, EyeOff, ArrowLeft, Loader2, MessageCircle,
  Briefcase, RefreshCw, KeyRound, X, Mail, PhoneCall
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { getApiBaseUrl } from '@/lib/api-config';
import { SlikkTopBar } from '@/components/SlikkTopBar';

const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'Please enter your email address or mobile number')
    .refine(
      (v) => {
        const value = v.trim();
        return value.includes('@')
          ? /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)
          : value.replace(/\D/g, '').length >= 10;
      },
      'Enter a valid email address or 10-digit mobile number',
    ),
  password: z.string().min(1, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

function getNextRedirect(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) return next;
  } catch {
    /* ignore */
  }
  return null;
}

export function LoginPage() {
  const [, setLocation] = useLocation();
  const { login } = useAuth();
  const apiBase = getApiBaseUrl();

  // Customer = OTP (Email/WhatsApp) or Password; Staff = Password + OTP
  const [customerMode, setCustomerMode] = useState<'otp' | 'password'>('otp');
  const [otpChannel, setOtpChannel] = useState<'email' | 'whatsapp'>('email');
  const [otpEmail, setOtpEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [accountType, setAccountType] = useState<'customer' | 'staff'>('customer');
  const [staffMode, setStaffMode] = useState<'password' | 'otp'>('password');

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Slikk Login/Signup card states
  const [otpPhone, setOtpPhone] = useState('');
  const [otpName, setOtpName] = useState('');
  const [showReferral, setShowReferral] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [otpCode, setOtpCode] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpInfoMsg, setOtpInfoMsg] = useState<string | null>(null);

  // Forgot Password modal (customers and staff, server-verified WhatsApp OTP)
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [resetStep, setResetStep] = useState<1 | 2 | 3>(1);
  const [forgotInput, setForgotInput] = useState('');
  const [resetOtpInput, setResetOtpInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetDevOtp, setResetDevOtp] = useState<string | null>(null);

  const { register, handleSubmit, getValues, formState: { errors } } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });
  // Keep react-hook-form's onChange wired up (a bare onChange prop after the
  // spread would replace it and the typed credentials would never register).
  const emailField = register('email');
  const passwordField = register('password');

  const redirectAfterLogin = (role: string) => {
    const next = getNextRedirect();
    if (role === 'admin') setLocation(next?.startsWith('/admin') ? next : '/admin');
    else if (role === 'executive') setLocation(next?.startsWith('/executive') ? next : '/executive');
    else if (role === 'merchant') setLocation(next?.startsWith('/merchant') ? next : '/merchant');
    else setLocation(next || '/');
  };

  const onPasswordSubmit = async (data: LoginFormValues) => {
    setErrorMsg(null);
    setIsLoggingIn(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: data.email.trim(), password: data.password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Incorrect email/mobile or password.');
        return;
      }
      login(json.token, json.user);
      redirectAfterLogin(json.user.role);
    } catch {
      setErrorMsg('Could not connect to server. Please try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };


  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(otpEmail.trim());

  const handleSendEmailOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const email = otpEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    setErrorMsg(null);
    setOtpInfoMsg(null);
    setDevOtpHint(null);
    setOtpSending(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/email-otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, purpose: 'login' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not send OTP. Please try again.');
      setOtpEmail(email);
      setOtpStep('verify');
      setOtpInfoMsg(json.message || `OTP sent to ${email}`);
      if (json.devOtp) setDevOtpHint(json.devOtp);
    } catch (err: any) {
      setErrorMsg(
        err?.message === 'Failed to fetch'
          ? 'Could not connect to the server to send the email OTP. Check your internet and try again.'
          : err.message || 'Failed to send OTP. Please try again.',
      );
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length < 4) {
      setErrorMsg('Please enter the 6-digit OTP sent to your email.');
      return;
    }
    setErrorMsg(null);
    setIsLoggingIn(true);
    let guestCart: any[] = [];
    try {
      guestCart = JSON.parse(localStorage.getItem('guest_cart') || '[]');
    } catch {
      guestCart = [];
    }
    try {
      const res = await fetch(`${apiBase}/api/auth/email-otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: otpEmail.trim().toLowerCase(),
          otp: cleanOtp,
          name: otpName.trim() || undefined,
          guestCart,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Invalid OTP.');
      if (guestCart.length > 0) { // customer merged by server; staff discards guest cart
        localStorage.removeItem('guest_cart');
        window.dispatchEvent(new Event('tfx-cart-updated'));
      }
      login(json.token, json.user);
      redirectAfterLogin(json.user.role);
    } catch (err: any) {
      setErrorMsg(err.message || 'OTP verification failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSendWhatsAppOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const digits = otpPhone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }

    setErrorMsg(null);
    setOtpInfoMsg(null);
    setDevOtpHint(null);
    setOtpSending(true);

    try {
      const res = await fetch(`${apiBase}/api/auth/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: digits, purpose: 'login' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not send OTP. Please try again.');
      setOtpPhone(digits);
      setOtpStep('verify');
      setOtpInfoMsg(json.message || `OTP sent on WhatsApp to +91 ${digits}`);
      if (json.devOtp) setDevOtpHint(json.devOtp);
    } catch (err: any) {
      setErrorMsg(
        err?.message === 'Failed to fetch'
          ? 'Could not connect to the server to send the WhatsApp OTP. Check your internet and try again.'
          : err.message || 'Failed to send OTP. Please try again.',
      );
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyWhatsAppOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length < 4) {
      setErrorMsg('Please enter the 6-digit OTP sent to your WhatsApp.');
      return;
    }

    setErrorMsg(null);
    setIsLoggingIn(true);

    let guestCart: any[] = [];
    try {
      guestCart = JSON.parse(localStorage.getItem('guest_cart') || '[]');
    } catch {
      guestCart = [];
    }

    try {
      const res = await fetch(`${apiBase}/api/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: otpPhone.replace(/\D/g, '').slice(-10),
          otp: cleanOtp,
          name: otpName.trim() || undefined,
          guestCart,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Invalid OTP.');
      if (guestCart.length > 0) { // customer merged by server; staff discards guest cart
        localStorage.removeItem('guest_cart');
        window.dispatchEvent(new Event('tfx-cart-updated'));
      }
      login(json.token, json.user);
      redirectAfterLogin(json.user.role);
    } catch (err: any) {
      setErrorMsg(err.message || 'OTP verification failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleStep1SendResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = forgotInput.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setResetError('Enter your registered 10-digit WhatsApp mobile number.');
      return;
    }
    setResetError(null);
    setResetDevOtp(null);
    setResetLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: digits, purpose: 'reset_password' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to send reset OTP.');
      setForgotInput(digits);
      if (json.devOtp) setResetDevOtp(json.devOtp);
      setResetStep(2);
    } catch (err: any) {
      setResetError(err.message || 'Could not send OTP.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleStep3ResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      setResetError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetError(null);
    setResetLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrPhone: forgotInput,
          otp: resetOtpInput.replace(/\D/g, ''),
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update password.');
      login(data.token, data.user);
      setShowForgotModal(false);
      redirectAfterLogin(data.user.role);
    } catch (err: any) {
      setResetError(err.message || 'Password reset failed.');
    } finally {
      setResetLoading(false);
    }
  };

  const showOtpForm =
    (accountType === 'customer' && customerMode === 'otp') ||
    (accountType === 'staff' && staffMode === 'otp');
  const phoneValid = /^[6-9]\d{9}$/.test(otpPhone.replace(/\D/g, ''));

  return (
    <div className="min-h-screen flex flex-col bg-[#081711]">
      {/* Emerald & Gold TFX header strip */}
      <div className="md:hidden">
        <SlikkTopBar variant="emerald" ctaLabel="TRY & BUY" ctaHref="/home-visit-cart" />
      </div>

      {/* Main velvet emerald-obsidian canvas with luxury ivory card */}
      <div
        className="flex-1 flex flex-col items-center justify-center px-4 py-10 relative overflow-hidden"
        style={{
          backgroundColor: '#091b14',
          backgroundImage:
            'radial-gradient(circle at 50% 42%, rgba(212,175,99,0.14) 0%, rgba(9,27,20,0.96) 66%), repeating-linear-gradient(135deg, rgba(212,175,99,0.05) 0 1px, transparent 1px 30px)',
        }}
      >
        {/* Subtle Champagne Gold crest ring */}
        <div className="w-[540px] h-[540px] rounded-full border border-[#d4af63]/18 absolute pointer-events-none" />

        <div className="relative z-10 w-full max-w-md bg-[#faf7f2] text-[#141d19] border border-[#d4af63]/45 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img src="/logo.webp" alt="TFX" className="w-8 h-8 rounded-lg object-contain border border-[#d4af63]/40" />
              <h1 className="text-xl sm:text-2xl font-serif font-extrabold tracking-tight text-[#0d3b29]">
                {accountType === 'customer' ? 'Login or Signup' : 'Employee Sign In'}
              </h1>
            </div>
            {accountType === 'staff' && (
              <button
                type="button"
                onClick={() => {
                  setAccountType('customer');
                  setCustomerMode('otp');
                  setErrorMsg(null);
                  setOtpStep('phone');
                }}
                className="text-xs font-bold text-[#0f5132] hover:underline"
              >
                Customer?
              </button>
            )}
          </div>

          {/* Customer method switcher: OTP or Password, inside the card */}
          {accountType === 'customer' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 rounded-xl" role="tablist" aria-label="Login method">
              <button
                type="button"
                role="tab"
                aria-selected={customerMode === 'otp'}
                onClick={() => { setCustomerMode('otp'); setErrorMsg(null); setOtpStep('phone'); }}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  customerMode === 'otp'
                    ? 'bg-[#0d3b29] text-[#f7eed9]'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" /> OTP Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={customerMode === 'password'}
                onClick={() => { setCustomerMode('password'); setErrorMsg(null); }}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  customerMode === 'password'
                    ? 'bg-neutral-950 text-white'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" /> Password Login
              </button>
            </div>
          )}

          {/* Staff method switcher */}
          {accountType === 'staff' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 rounded-xl">
              <button
                type="button"
                onClick={() => { setStaffMode('password'); setErrorMsg(null); }}
                className={`py-2 rounded-lg text-xs font-bold transition-all ${
                  staffMode === 'password'
                    ? 'bg-neutral-950 text-white'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                Password
              </button>
              <button
                type="button"
                onClick={() => { setStaffMode('otp'); setErrorMsg(null); setOtpStep('phone'); }}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  staffMode === 'otp'
                    ? 'bg-emerald-600 text-white'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp OTP
              </button>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {showOtpForm ? (
            otpStep === 'phone' ? (
              <form onSubmit={otpChannel === 'email' ? handleSendEmailOtp : handleSendWhatsAppOtp} className="space-y-4">
                {/* OTP channel: Email first, WhatsApp later */}
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => { setOtpChannel('email'); setErrorMsg(null); }}
                    className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      otpChannel === 'email' ? 'bg-[#0d3b29] text-[#f7eed9]' : 'text-neutral-600 hover:text-neutral-950'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" /> Email OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => { setOtpChannel('whatsapp'); setErrorMsg(null); }}
                    className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      otpChannel === 'whatsapp' ? 'bg-emerald-600 text-white' : 'text-neutral-600 hover:text-neutral-950'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp OTP
                  </button>
                </div>

                {otpChannel === 'email' ? (
                  <>
                    <div className="flex items-center rounded-xl border border-neutral-300 overflow-hidden focus-within:border-neutral-950 focus-within:ring-1 focus-within:ring-neutral-950 bg-white">
                      <div className="flex items-center px-3 py-3 border-r border-neutral-200 bg-neutral-50 shrink-0">
                        <Mail className="w-4 h-4 text-neutral-700" />
                      </div>
                      <input
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        placeholder="Enter your email address"
                        value={otpEmail}
                        onBlur={() => setEmailTouched(true)}
                        onChange={(e) => {
                          setEmailTouched(true);
                          setOtpEmail(e.target.value);
                          setErrorMsg(null);
                        }}
                        className="flex-1 h-12 px-3.5 text-sm font-medium text-neutral-950 placeholder:text-neutral-400 focus:outline-none bg-transparent"
                      />
                    </div>
                    {emailTouched && otpEmail.length > 0 && !emailValid && (
                      <p role="alert" className="text-xs text-red-600">
                        Enter a valid email address to receive the OTP.
                      </p>
                    )}
                    {emailTouched && otpEmail.length === 0 && (
                      <p role="alert" className="text-xs text-red-600">
                        Please enter your email address to receive the OTP.
                      </p>
                    )}
                  </>
                ) : (
                  <>
                {/* Flag + +91 + 10-digit input matching screenshot 3 */}
                <div className="flex items-center rounded-xl border border-neutral-300 overflow-hidden focus-within:border-neutral-950 focus-within:ring-1 focus-within:ring-neutral-950 bg-white">
                  <div className="flex items-center gap-1.5 px-3 py-3 border-r border-neutral-200 bg-neutral-50 shrink-0">
                    <span className="text-base leading-none" role="img" aria-label="India flag">🇮🇳</span>
                    <span className="text-sm font-bold text-neutral-900">+91</span>
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Enter your 10 digit mobile number"
                    value={otpPhone}
                    onBlur={() => setPhoneTouched(true)}
                    onChange={(e) => {
                      setPhoneTouched(true);
                      setOtpPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                      setErrorMsg(null);
                    }}
                    className="flex-1 h-12 px-3.5 text-sm font-medium text-neutral-950 placeholder:text-neutral-400 focus:outline-none bg-transparent"
                  />
                </div>

                {phoneTouched && otpPhone.length > 0 && !phoneValid && (
                  <p role="alert" className="text-xs text-red-600">
                    Enter a valid 10-digit WhatsApp mobile number starting with 6, 7, 8 or 9.
                  </p>
                )}
                {phoneTouched && otpPhone.length === 0 && (
                  <p role="alert" className="text-xs text-red-600">
                    Please enter your 10-digit WhatsApp mobile number to receive the OTP.
                  </p>
                )}

                  </>
                )}

                {/* Collapsible referral code */}
                {accountType === 'customer' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowReferral((v) => !v)}
                      className="text-xs font-bold text-[#9a7223] hover:underline"
                    >
                      Have a referral code?
                    </button>
                    {showReferral && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="Referral code (optional)"
                          value={referralCode}
                          onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                          className="h-10 px-3 rounded-lg border border-[#d4af63]/50 bg-white text-xs font-mono text-[#141d19] focus:outline-none focus:border-[#0d3b29]"
                        />
                        <input
                          type="text"
                          placeholder="Your name (optional)"
                          value={otpName}
                          onChange={(e) => setOtpName(e.target.value)}
                          className="h-10 px-3 rounded-lg border border-[#d4af63]/50 bg-white text-xs text-[#141d19] focus:outline-none focus:border-[#0d3b29]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Two side-by-side TFX signature buttons */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={!(otpChannel === 'email' ? emailValid : phoneValid) || otpSending}
                    className={`h-11 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-1.5 ${
                      (otpChannel === 'email' ? emailValid : phoneValid)
                        ? 'bg-[#0d3b29] text-[#f7eed9] hover:bg-[#114e36] shadow-md'
                        : 'bg-[#e6dfd3] text-[#7e786c] cursor-not-allowed'
                    }`}
                  >
                    {otpSending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send OTP'}
                  </button>

                  <button
                    type="submit"
                    disabled={!(otpChannel === 'email' ? emailValid : phoneValid) || otpSending}
                    className={`h-11 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-1.5 ${
                      (otpChannel === 'email' ? emailValid : phoneValid)
                        ? 'bg-gradient-to-r from-[#e2c27a] to-[#c49b49] text-[#11241c] hover:from-[#ebd090] hover:to-[#d1a954] shadow-md'
                        : 'bg-[#e6dfd3] text-[#7e786c] cursor-not-allowed'
                    }`}
                  >
                    {otpSending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        {otpChannel === 'email' ? <>Login Via Email <Mail className="w-4 h-4" /></> : <>Login Via WhatsApp <MessageCircle className="w-4 h-4" /></>}
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[11px] text-center text-neutral-500 leading-relaxed pt-1">
                  By signing in, I agree to{' '}
                  <Link href="/terms" className="underline text-neutral-800 font-medium">
                    Terms &amp; conditions
                  </Link>{' '}
                  &amp;{' '}
                  <Link href="/privacy" className="underline text-neutral-800 font-medium">
                    privacy policy
                  </Link>
                </p>

                {accountType === 'customer' && (
                  <p className="text-[11px] text-center text-neutral-500 pt-2 border-t border-neutral-100">
                    {otpChannel === 'email' ? 'OTP is delivered securely via email.' : 'OTP is delivered securely via WhatsApp.'} Prepaid payments only (No COD).
                  </p>
                )}
              </form>
            ) : (
              <form onSubmit={otpChannel === 'email' ? handleVerifyEmailOtp : handleVerifyWhatsAppOtp} className="space-y-4">
                <button
                  type="button"
                  onClick={() => { setOtpStep('phone'); setOtpCode(''); setDevOtpHint(null); setErrorMsg(null); }}
                  className="flex items-center gap-1.5 text-xs text-neutral-600 hover:text-neutral-950 font-medium"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Change {otpChannel === 'email' ? otpEmail : `+91 ${otpPhone}`}
                </button>

                {otpInfoMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
                    <MessageCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{otpInfoMsg}</span>
                  </div>
                )}

                {devOtpHint && (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <span>
                      Dev OTP: <strong className="font-mono tracking-widest">{devOtpHint}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtpCode(devOtpHint)}
                      className="font-bold underline uppercase text-[11px]"
                    >
                      Fill
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit OTP"
                  value={otpCode}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setErrorMsg(null);
                  }}
                  className="w-full h-14 rounded-xl border border-neutral-300 text-center text-2xl font-mono font-bold tracking-[0.45em] text-neutral-950 focus:outline-none focus:border-neutral-950"
                />

                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full h-12 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Verify & Continue'}
                </button>

                <button
                  type="button"
                  onClick={() => (otpChannel === 'email' ? handleSendEmailOtp() : handleSendWhatsAppOtp())}
                  disabled={otpSending}
                  className="w-full flex items-center justify-center gap-1.5 text-xs text-neutral-600 hover:text-neutral-950 py-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${otpSending ? 'animate-spin' : ''}`} />
                  Resend OTP {otpChannel === 'email' ? 'on email' : 'on WhatsApp'}
                </button>
              </form>
            )
          ) : (
            /* Password Login (customer or staff): email or mobile + password */
            <form onSubmit={handleSubmit(onPasswordSubmit)} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-bold text-neutral-700 uppercase tracking-wider">
                  Email or Mobile Number
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Enter email or 10-digit mobile"
                  {...emailField}
                  className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm text-neutral-950 focus:outline-none focus:border-neutral-950"
                  onChange={(e) => { emailField.onChange(e); setErrorMsg(null); }}
                />
                {errors.email && <p className="text-xs text-red-600">{errors.email.message}</p>}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-neutral-700 uppercase tracking-wider">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotModal(true);
                      setResetStep(1);
                      const idDigits = (getValues('email') || '').replace(/\D/g, '').slice(-10);
                      setForgotInput(/^[6-9]\d{9}$/.test(idDigits) ? idDigits : '');
                      setResetOtpInput('');
                      setNewPassword('');
                      setConfirmPassword('');
                      setResetError(null);
                      setResetDevOtp(null);
                    }}
                    className="text-xs text-[#e05d26] font-bold hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    {...passwordField}
                    className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-neutral-300 text-sm text-neutral-950 focus:outline-none focus:border-neutral-950"
                    onChange={(e) => { passwordField.onChange(e); setErrorMsg(null); }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && <p className="text-xs text-red-600">{errors.password.message}</p>}
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full h-11 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sign In'}
              </button>
            </form>
          )}
        </div>

        {/* Clean Employee toggle underneath the white card */}
        {accountType === 'customer' && (
          <button
            type="button"
            onClick={() => {
              setAccountType('staff');
              setStaffMode('password');
              setErrorMsg(null);
            }}
            className="relative z-10 mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white/85 transition-colors"
          >
            <Briefcase className="w-3.5 h-3.5" />
            Employee / Staff Login
          </button>
        )}
      </div>

      {/* Forgot Password Modal (customers and staff, server-verified WhatsApp OTP) */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-3xl p-6 max-w-md w-full shadow-2xl relative space-y-4">
            <button
              onClick={() => setShowForgotModal(false)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground p-2"
            >
              <X className="w-5 h-5" />
            </button>

            {resetError && (
              <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-400">
                {resetError}
              </div>
            )}

            {resetStep === 1 && (
              <form onSubmit={handleStep1SendResetOtp} className="space-y-4">
                <div className="flex items-center gap-2 text-primary">
                  <KeyRound className="w-5 h-5" />
                  <h3 className="text-lg font-serif font-bold text-foreground">Reset Password</h3>
                </div>
                <p className="text-xs text-muted-foreground">
                  Enter your registered 10-digit WhatsApp number to receive a reset OTP.
                </p>
                <Input
                  type="tel"
                  maxLength={10}
                  required
                  placeholder="10-digit mobile number"
                  value={forgotInput}
                  onChange={(e) => setForgotInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="h-11 rounded-xl"
                />
                <Button type="submit" disabled={resetLoading} className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white">
                  {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send WhatsApp OTP'}
                </Button>
                <div className="flex items-center justify-center gap-4 text-xs text-primary pt-2 border-t border-border">
                  <a href="mailto:concierge@fashionxpress.in" className="flex items-center gap-1"><Mail className="w-3.5 h-3.5" /> Concierge</a>
                  <a href="tel:6304847223" className="flex items-center gap-1"><PhoneCall className="w-3.5 h-3.5" /> 6304847223</a>
                </div>
              </form>
            )}

            {resetStep === 2 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (resetOtpInput.length < 4) { setResetError('Enter the 6-digit OTP'); return; }
                  setResetError(null);
                  setResetStep(3);
                }}
                className="space-y-4"
              >
                <h3 className="text-lg font-serif font-bold text-foreground">Enter WhatsApp OTP</h3>
                {resetDevOtp && (
                  <div className="flex items-center justify-between p-2.5 rounded-lg bg-primary/10 text-xs">
                    <span>Dev OTP: <strong className="font-mono">{resetDevOtp}</strong></span>
                    <button type="button" onClick={() => setResetOtpInput(resetDevOtp)} className="text-primary font-bold underline">Fill</button>
                  </div>
                )}
                <Input
                  type="text"
                  maxLength={6}
                  placeholder="••••••"
                  value={resetOtpInput}
                  onChange={(e) => setResetOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="h-12 text-center font-mono text-xl tracking-[0.4em]"
                />
                <Button type="submit" className="w-full h-11 rounded-xl">Continue</Button>
              </form>
            )}

            {resetStep === 3 && (
              <form onSubmit={handleStep3ResetPassword} className="space-y-4">
                <h3 className="text-lg font-serif font-bold text-foreground">Set New Password</h3>
                <Input
                  type="password"
                  required
                  placeholder="New password (min 6 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-11 rounded-xl"
                />
                <Input
                  type="password"
                  required
                  placeholder="Confirm password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-11 rounded-xl"
                />
                <Button type="submit" disabled={resetLoading} className="w-full h-11 rounded-xl">
                  {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Update Password & Sign In'}
                </Button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
