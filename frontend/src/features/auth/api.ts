import { api } from '../../lib/api-client.js';
import { authStore } from './auth-store.js';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
}
interface AuthResponse {
  user: PublicUser;
  accessToken: string;
}

export async function register(input: { name: string; email: string; password: string }) {
  const res = await api<AuthResponse>('/auth/register', { method: 'POST', body: input, retryOn401: false });
  authStore.set(res.accessToken);
  return res.user;
}

export async function login(input: { email: string; password: string }) {
  const res = await api<AuthResponse>('/auth/login', { method: 'POST', body: input, retryOn401: false });
  authStore.set(res.accessToken);
  return res.user;
}

export async function logout() {
  await api<void>('/auth/logout', { method: 'POST', retryOn401: false });
  authStore.set(null);
}

export function me() {
  return api<{ user: PublicUser }>('/auth/me').then((r) => r.user);
}
