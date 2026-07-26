import { api } from '../../lib/api-client.js';

export interface FoundUser {
  id: string;
  name: string;
  email: string;
}

export function searchUsers(q: string): Promise<FoundUser[]> {
  if (!q.trim()) return Promise.resolve([]);
  return api<{ users: FoundUser[] }>(`/users?q=${encodeURIComponent(q)}&limit=10`).then((r) => r.users);
}
