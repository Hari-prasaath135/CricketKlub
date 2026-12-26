import { useEffect, useState } from 'react';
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
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setFieldErrors({});
    setFormError(null);
  }, [initialMode]);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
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
        setMode('login');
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
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-lg font-extrabold tracking-tight text-emerald-400">
              Crcibuzz
            </span>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
              Demo
            </span>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
          >
            Back to live match
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 sm:p-8 shadow-2xl">
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'signup'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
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
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              Sign In
            </button>
          </div>

          <div className="mt-6">
            <h1 className="text-xl font-bold text-white">
              {mode === 'signup' ? 'Create a Fan Account' : 'Sign In to Crcibuzz'}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              {mode === 'signup'
                ? 'Register for free quizzes, fan chat, and Ask the Match. Admin accounts are seeded confidentially and do not use signup.'
                : 'Existing fans and authorized admins sign in with email and password.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-slate-300"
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
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  placeholder="Your fan name"
                />
                {fieldErrors.name && (
                  <p className="mt-1 text-xs text-rose-400">{fieldErrors.name}</p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-300"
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
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                placeholder="you@example.com"
              />
              {fieldErrors.email && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-slate-300"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-[11px] text-slate-400 hover:text-slate-200"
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
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter password'}
              />
              {mode === 'signup' && !fieldErrors.password && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Minimum 8 characters. Sent securely and stored as a bcrypt hash.
                </p>
              )}
              {fieldErrors.password && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.password}</p>
              )}
            </div>

            {formSuccess && (
              <p
                role="status"
                className="rounded-lg border border-emerald-500/30 bg-emerald-950/60 px-3 py-2 text-xs text-emerald-300"
              >
                {formSuccess}
              </p>
            )}

            {formError && (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-950/60 px-3 py-2 text-xs text-rose-300"
              >
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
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

          <div className="mt-6 border-t border-slate-800 pt-4 text-center text-xs text-slate-400">
            {mode === 'signup' ? (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-emerald-400 hover:underline"
              >
                Already registered? Sign in
              </button>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="text-emerald-400 hover:underline"
              >
                New fan? Create an account
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
