import { z } from 'zod';

const email = z.string().trim().toLowerCase().email().max(255);
const password = z.string().min(8, 'Password must be at least 8 characters').max(72);

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email,
  password,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(72),
});

export const inviteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email,
});

export const redeemSchema = z.object({
  token: z.string().min(1),
  password,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type InviteInput = z.infer<typeof inviteSchema>;
export type RedeemInput = z.infer<typeof redeemSchema>;
