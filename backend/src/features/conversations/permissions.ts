export type ConvType = 'direct' | 'group' | 'broadcast';
export type MemberRole = 'owner' | 'member';
export type GlobalRole = 'user' | 'admin';

export interface Actor {
  /** The actor's role within the conversation, or null if not a member. */
  memberRole: MemberRole | null;
  /** The actor's global platform role. */
  globalRole: GlobalRole;
}

const isMember = (a: Actor) => a.memberRole !== null;
const isOwnerOrAdmin = (a: Actor) => a.memberRole === 'owner' || a.globalRole === 'admin';

/** Who may post a message. Broadcast is read-only for everyone except admins. */
export function canPost(type: ConvType, a: Actor): boolean {
  if (!isMember(a)) return false;
  if (type === 'broadcast') return a.globalRole === 'admin';
  return true;
}

/** Add/remove members, rename, delete — owner of the conversation or a global admin. */
export function canManage(a: Actor): boolean {
  return isMember(a) && isOwnerOrAdmin(a);
}

/** Only admins may create broadcast conversations. */
export function canCreateBroadcast(a: Actor): boolean {
  return a.globalRole === 'admin';
}

/**
 * Reacting is ACKNOWLEDGMENT, not authorship — allowed for any member, including in
 * read-only broadcasts. It creates no message, no seq, no unread, and never notifies.
 * The unused `_type` is deliberate: it records that broadcast was considered and allowed,
 * and makes tightening this a one-line change with a matrix test row already in place.
 */
export function canReact(_type: ConvType, a: Actor): boolean {
  return isMember(a);
}

/**
 * Removing a member: owner/admin may remove anyone; any member may remove themselves (leave).
 */
export function canRemoveMember(a: Actor, targetIsSelf: boolean): boolean {
  if (!isMember(a)) return false;
  if (targetIsSelf) return true;
  return isOwnerOrAdmin(a);
}
