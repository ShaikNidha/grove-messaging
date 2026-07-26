import { describe, expect, it } from 'vitest';
import {
  canCreateBroadcast,
  canManage,
  canPost,
  canRemoveMember,
  type Actor,
} from '../../src/features/conversations/permissions.js';

const owner: Actor = { memberRole: 'owner', globalRole: 'user' };
const member: Actor = { memberRole: 'member', globalRole: 'user' };
const adminMember: Actor = { memberRole: 'member', globalRole: 'admin' };
const outsider: Actor = { memberRole: null, globalRole: 'user' };
const outsideAdmin: Actor = { memberRole: null, globalRole: 'admin' };

describe('canPost', () => {
  it('members can post to group; non-members cannot', () => {
    expect(canPost('group', member)).toBe(true);
    expect(canPost('group', outsider)).toBe(false);
  });
  it('broadcast is read-only for non-admin members, allowed for admins', () => {
    expect(canPost('broadcast', member)).toBe(false);
    expect(canPost('broadcast', owner)).toBe(false); // owner but not global admin
    expect(canPost('broadcast', adminMember)).toBe(true);
  });
  it('direct/group members always post', () => {
    expect(canPost('direct', member)).toBe(true);
  });
});

describe('canManage', () => {
  it('owner or global admin (who is a member) can manage; plain member cannot', () => {
    expect(canManage(owner)).toBe(true);
    expect(canManage(adminMember)).toBe(true);
    expect(canManage(member)).toBe(false);
    expect(canManage(outsider)).toBe(false);
  });
});

describe('canCreateBroadcast', () => {
  it('only global admins', () => {
    expect(canCreateBroadcast(outsideAdmin)).toBe(true);
    expect(canCreateBroadcast(member)).toBe(false);
  });
});

describe('canRemoveMember', () => {
  it('anyone can remove themselves (leave)', () => {
    expect(canRemoveMember(member, true)).toBe(true);
  });
  it('only owner/admin can remove others', () => {
    expect(canRemoveMember(owner, false)).toBe(true);
    expect(canRemoveMember(adminMember, false)).toBe(true);
    expect(canRemoveMember(member, false)).toBe(false);
  });
});
