'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, ArrowLeft, Loader2, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/use-auth';

export default function LoginForm({ denied }: { denied: boolean }) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notice = denied ? 'This account does not have workspace access.' : null;
  const submitInFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [slowSignIn, setSlowSignIn] = useState(false);

  useEffect(() => {
    if (!submitting) return;
    const timer = window.setTimeout(() => setSlowSignIn(true), 2_000);
    return () => {
      window.clearTimeout(timer);
      setSlowSignIn(false);
    };
  }, [submitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setError(null);
    setSubmitting(true);

    try {
      const user = await signIn(email, password);
      setRedirecting(true);
      window.location.replace(user.role === 'admin' ? '/admin' : '/student/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
      submitInFlight.current = false;
      setSubmitting(false);
      setRedirecting(false);
    }
  };

  return (
    <div className="container-page relative isolate flex min-h-[calc(100vh-10rem)] items-center justify-center py-16">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Link
            href="/"
            prefetch={false}
            className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-surface/50 px-4 py-2 text-sm text-muted-foreground transition-all hover:border-brand/30 hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to home
          </Link>
        </div>

        <div className="card-sheen rounded-3xl border border-border bg-surface p-5 shadow-card sm:p-8">
          <div className="mb-8 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand ring-1 ring-brand/20">
              <LogIn className="h-5 w-5" strokeWidth={1.7} />
            </span>
            <div>
              <h1 className="editorial-title text-foreground">Sign in</h1>
              <p className="text-sm text-muted-foreground">
                Welcome back to your practice space.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="email" className="field-label">
                Email
              </label>
              <input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                disabled={submitting}
                required
                className="field h-12"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="field-label"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  disabled={submitting}
                  required
                  className="field h-12 pl-4 pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={submitting}
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.5} />
                  )}
                </button>
              </div>
            </div>

            {notice && (
              <p
                role="status"
                className="rounded-2xl border border-brand/30 bg-brand/10 px-4 py-3 text-sm text-brand animate-fade-in"
              >
                {notice}
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive animate-fade-in"
              >
                {error}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full gap-2"
              disabled={submitting || !email || !password}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
              {redirecting ? 'Opening workspace…' : submitting ? 'Signing in…' : 'Sign in'}
            </Button>

            {submitting && slowSignIn && !redirecting && (
              <p role="status" className="text-center text-xs text-muted-foreground animate-fade-in">
                Verifying your account and registered device — almost there…
              </p>
            )}
          </form>

          <p className="mt-5 text-center text-sm text-muted-foreground">
            Accounts are created by an administrator. Ask your admin if you
            need access.
          </p>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Just want to try typing?{' '}
          <Link
            href="/"
            prefetch={false}
            className="font-medium text-brand transition-colors hover:text-brand/80"
          >
            Start practising without signing in
          </Link>
        </p>
      </div>
    </div>
  );
}
