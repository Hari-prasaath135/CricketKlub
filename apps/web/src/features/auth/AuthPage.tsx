import { useState } from 'react';
import {
  LoginRequestSchema,
  SignupRequestSchema,
  type AuthResponse,
} from '@crcibuzz/contracts';
import { httpClient } from '../../shared/httpClient';

export type AuthMode = 'login' | 'signup';

interface AuthPageProps {
  initialMode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onBack: () => void;
  onSuccess: (auth: AuthResponse) => void;
}

export function AuthPage({
  initialMode,
  onModeChange,
  onBack,
  onSuccess,
}: AuthPageProps) {
  const mode = initialMode;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function switchMode(nextMode: AuthMode) {
    setFieldErrors({});
    setFormError(null);
    setFormSuccess(null);
    onModeChange(nextMode);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setFormSuccess(null);

    if (mode === 'signup') {
      const parsed = SignupRequestSchema.safeParse({ name, email, password });
      if (!parsed.success) {
        const flat = parsed.error.flatten().fieldErrors;
        setFieldErrors({
          name: flat.name?.[0] ?? '',
          email: flat.email?.[0] ?? '',
          password: flat.password?.[0] ?? '',
        });
        return;
      }

      setLoading(true);
      try {
        await httpClient.signup(
          parsed.data.email,
          parsed.data.password,
          parsed.data.name,
        );
        setPassword('');
        onModeChange('login');
        setFormSuccess('Account created successfully. Please sign in.');
      } catch (err) {
        setFormError((err as Error).message);
      } finally {
        setLoading(false);
      }
      return;
    }

    const parsed = LoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flat.email?.[0] ?? '',
        password: flat.password?.[0] ?? '',
      });
      return;
    }

    setLoading(true);
    try {
      const auth = await httpClient.login(parsed.data.email, parsed.data.password);
      onSuccess(auth);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-soft bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-lg font-extrabold tracking-tight text-primary">
              Crcibuzz
            </span>
            <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
              Live Cricket
            </span>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-soft bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-subtle"
          >
            Back to matches
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-soft bg-surface p-6 shadow-sm sm:p-8">
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 rounded-xl border border-soft bg-subtle p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'signup'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'login'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Sign In
            </button>
          </div>

          <div className="mt-6">
            <h1 className="text-xl font-bold text-ink">
              {mode === 'signup' ? 'Create a Fan Account' : 'Welcome Back'}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
              {mode === 'signup'
                ? 'Join free over polls, fan chat, and match insights. Admin access is provisioned separately.'
                : 'Sign in with your email and password to join polls, chat, and match insights.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  Display Name
                </label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.name)}
                  className="mt-1 w-full rounded-lg border border-soft bg-subtle px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:bg-surface focus:outline-none"
                  placeholder="Your fan name"
                />
                {fieldErrors.name && (
                  <p className="mt-1 text-xs text-danger">{fieldErrors.name}</p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-ink-secondary"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                className="mt-1 w-full rounded-lg border border-soft bg-subtle px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:bg-surface focus:outline-none"
                placeholder="you@example.com"
              />
              {fieldErrors.email && (
                <p className="mt-1 text-xs text-danger">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-[11px] text-ink-muted hover:text-ink"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                className="mt-1 w-full rounded-lg border border-soft bg-subtle px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:bg-surface focus:outline-none"
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter password'}
              />
              {mode === 'signup' && !fieldErrors.password && (
                <p className="mt-1 text-[11px] text-ink-muted">
                  Minimum 8 characters. Protected with bcrypt hashing.
                </p>
              )}
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-danger">{fieldErrors.password}</p>
              )}
            </div>

            {formSuccess && (
              <p
                role="status"
                className="rounded-lg border border-primary/25 bg-primary-soft px-3 py-2 text-xs font-medium text-primary"
              >
                {formSuccess}
              </p>
            )}

            {formError && (
              <p
                role="alert"
                className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
              >
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-primary py-2.5 text-sm font-semibold text-white transition hover:bg-primary-hover disabled:opacity-50"
            >
              {loading
                ? mode === 'signup'
                  ? 'Creating account...'
                  : 'Signing in...'
                : mode === 'signup'
                  ? 'Create Fan Account'
                  : 'Sign In'}
            </button>
          </form>

          <div className="mt-6 border-t border-soft pt-4 text-center text-xs text-ink-secondary">
            {mode === 'signup' ? (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-medium text-primary hover:underline"
              >
                Already registered? Sign in
              </button>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="font-medium text-primary hover:underline"
              >
                New here? Create a fan account
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
