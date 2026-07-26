import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AuthScreen } from './features/auth/AuthScreen.js';
import { logout } from './features/auth/api.js';
import { useCurrentUser } from './features/auth/hooks.js';
import { ConversationSidebar } from './features/conversations/ConversationSidebar.js';
import { FirstLight } from './features/first-light/FirstLight.js';
import { useFirstLight } from './features/first-light/useFirstLight.js';
import { MessageThread } from './features/messages/MessageThread.js';
import { QuietHoursModal } from './features/quiet-hours/QuietHoursModal.js';
import { activeConversation } from './features/realtime/active-conversation.js';
import { useRealtime } from './features/realtime/use-realtime.js';

function Shell({ user }: { user: NonNullable<ReturnType<typeof useCurrentUser>['user']> }) {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quietOpen, setQuietOpen] = useState(false);
  const firstLight = useFirstLight(user);

  useRealtime(user.id);
  useEffect(() => {
    activeConversation.set(selectedId);
  }, [selectedId]);

  return (
    <div className="h-screen flex flex-col">
      <header className="bg-gradient-to-b from-olive-600 to-olive-700 text-cream-50 px-6 h-14 flex items-center justify-between shrink-0">
        <span className="font-display text-xl">Grove</span>
        <div className="flex items-center gap-3 text-sm">
          <span>
            {user.name}
            {user.role === 'admin' && <span className="ml-2 text-cream-200">· admin</span>}
          </span>
          <button
            className="rounded-full border border-cream-50/25 px-3 py-1 hover:bg-white/10"
            onClick={firstLight.reopen}
          >
            ☀ Catch up{firstLight.unreadCount > 0 && <span className="ml-1 text-cream-200">· {firstLight.unreadCount}</span>}
          </button>
          <button
            className="rounded-full border border-cream-50/25 px-3 py-1 hover:bg-white/10"
            onClick={() => setQuietOpen(true)}
          >
            🌙 Focus
          </button>
          <button
            className="rounded-full border border-cream-50/25 px-3 py-1 hover:bg-white/10"
            onClick={async () => {
              await logout();
              setSelectedId(null);
              await qc.invalidateQueries({ queryKey: ['me'] });
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        <ConversationSidebar me={user} selectedId={selectedId} onSelect={setSelectedId} />
        {selectedId ? (
          <MessageThread conversationId={selectedId} me={user} />
        ) : (
          <div className="flex-1 grid place-items-center bg-surface">
            <div className="text-center max-w-sm px-4">
              <h1 className="font-display text-2xl mb-2">Pick a conversation</h1>
              <p className="text-text-muted">
                Choose someone on the left, or tap + to start a new direct message. Enjoy the quiet.
              </p>
            </div>
          </div>
        )}
      </div>

      {firstLight.open && <FirstLight me={user} onOpen={setSelectedId} onClose={firstLight.dismiss} />}
      {quietOpen && <QuietHoursModal onClose={() => setQuietOpen(false)} />}
    </div>
  );
}

export function App() {
  const { user, isLoading } = useCurrentUser();

  if (isLoading) {
    return (
      <div className="min-h-screen grid place-items-center text-text-muted">
        <span className="font-display text-lg">Grove…</span>
      </div>
    );
  }

  if (!user) return <AuthScreen />;

  return <Shell user={user} />;
}
