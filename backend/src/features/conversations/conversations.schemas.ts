import { z } from 'zod';

export const createDirectSchema = z.object({
  userId: z.string().uuid(),
});
export type CreateDirectInput = z.infer<typeof createDirectSchema>;

export const conversationIdParams = z.object({
  id: z.string().uuid(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  memberIds: z.array(z.string().uuid()).min(1).max(100),
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const createBroadcastSchema = z.object({
  name: z.string().trim().min(1).max(120),
  memberIds: z.array(z.string().uuid()).min(1).max(500),
});
export type CreateBroadcastInput = z.infer<typeof createBroadcastSchema>;

export const renameSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

export const addMembersSchema = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(100),
});

export const memberParams = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});
