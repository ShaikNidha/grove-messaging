/** Which conversation the user is currently viewing (so incoming messages there don't inflate unread). */
let activeId: string | null = null;

export const activeConversation = {
  get: () => activeId,
  set: (id: string | null) => {
    activeId = id;
  },
};
