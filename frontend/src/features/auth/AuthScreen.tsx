import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../lib/api-client.js';
import { login, register } from './api.js';

type Mode = 'login' | 'register';

export function AuthScreen() {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'register') await register({ name, email, password });
      else await login({ email, password });
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-3 mb-8 justify-center">
          <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21c0-7 3-12 9-15-1 8-4 12-9 15Z" fill="#D8AF3C" />
            <path d="M12 21C12 12 8 6 2 4c1 9 5 14 10 17Z" fill="var(--text-secondary)" opacity=".85" />
          </svg>
          <span className="font-display text-3xl">Grove</span>
        </div>

        <div className="bg-surface border border-border rounded-lg shadow-e1 p-6">
          <h1 className="font-display text-xl mb-1">
            {mode === 'login' ? 'Welcome back' : 'Create your account'}
          </h1>
          <p className="text-sm text-text-muted mb-5">
            {mode === 'login' ? 'Sign in to your calm company channel.' : 'Join your team on Grove.'}
          </p>

          <form onSubmit={submit} className="flex flex-col gap-3">
            {mode === 'register' && (
              <Field label="Name" value={name} onChange={setName} type="text" autoComplete="name" />
            )}
            <Field label="Email" value={email} onChange={setEmail} type="email" autoComplete="email" />
            <Field
              label="Password"
              value={password}
              onChange={setPassword}
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />

            {error && <p className="text-sm text-danger">{error}</p>}

            <button type="submit" className="btn-gold mt-1" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <p className="text-sm text-text-muted mt-5 text-center">
            {mode === 'login' ? "New here?" : 'Already have an account?'}{' '}
            <button
              type="button"
              className="text-text-secondary underline underline-offset-2"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
            >
              {mode === 'login' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type: string;
  autoComplete: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-text-secondary">{props.label}</span>
      <input
        className="bg-bg border border-border-strong rounded-md px-3 py-2 text-text-primary"
        type={props.type}
        value={props.value}
        autoComplete={props.autoComplete}
        onChange={(e) => props.onChange(e.target.value)}
        required
      />
    </label>
  );
}
