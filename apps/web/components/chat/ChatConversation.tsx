'use client';

import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, LogOut, Pencil, UserPlus, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useBootstrap } from '@/lib/bootstrap-context';
import {
  useChatContext,
  type ChatConversation as ChatConversationType,
  type ChatMessage,
} from '@/lib/chat-context';
import { apiFetch } from '@/lib/api';
import { formatOpsDay } from '@/lib/ops';
import { getChatSocket } from '@/lib/chat-socket';
import { ChatMessageBubble, type ChatMessageView } from './ChatMessageBubble';
import { ChatAvatar, ChatGroupAvatar } from './ChatAvatar';
import { ChatUserPicker } from './ChatUserPicker';
import {
  conversationTitle,
  isGroup,
  otherMembers,
  presenceLabel,
  typingSummary,
} from '@/lib/chat-display';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';

type MessageErrorPayload = {
  conversationId?: string;
  error?: string;
};

function createOptimisticId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `optimistic-${crypto.randomUUID()}`;
  }
  return `optimistic-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function findOptimisticMessageIndex(
  messages: ChatMessageView[],
  conversationId: string,
  senderUserId: string | undefined,
  content?: string,
  deliveryStates: Array<NonNullable<ChatMessageView['deliveryState']>> = ['pending', 'failed'],
) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const isOptimistic = message.deliveryState
      ? deliveryStates.includes(message.deliveryState)
      : false;
    const sameConversation = message.conversationId === conversationId;
    const sameSender = !senderUserId || message.senderUserId === senderUserId;
    const sameContent = !content || message.content.trim() === content.trim();

    if (isOptimistic && sameConversation && sameSender && sameContent) {
      return index;
    }
  }

  return -1;
}

function reconcileIncomingMessage(messages: ChatMessageView[], incoming: ChatMessage) {
  if (messages.some((message) => message.id === incoming.id)) {
    return messages;
  }

  const optimisticIndex = findOptimisticMessageIndex(
    messages,
    incoming.conversationId,
    incoming.senderUserId,
    incoming.content,
  );

  if (optimisticIndex === -1) {
    return [incoming, ...messages];
  }

  return messages.map((message, index) => (index === optimisticIndex ? incoming : message));
}

/** "Today", "Yesterday" or the date, in clinic time, between one day's messages and the next. */
function ChatDayLabel({ value }: { value: string }) {
  const day = formatOpsDay(value);
  // Read once per mount, as RelativeTime does, so a re-render never changes the label.
  const [now] = useState(Date.now);
  const label =
    day === formatOpsDay(new Date(now).toISOString())
      ? 'Today'
      : day === formatOpsDay(new Date(now - 86_400_000).toISOString())
        ? 'Yesterday'
        : day;
  return (
    <p className="my-2 self-center rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
      {label}
    </p>
  );
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {/* Pulse, not bounce. Bounce easing reads as dated, and it is a translate, which means three
          dots were moving inside a message list someone is reading. Opacity says the same thing. */}
      <span className="h-1 w-1 animate-pulse rounded-full bg-muted-foreground [animation-delay:-0.2s]" />
      <span className="h-1 w-1 animate-pulse rounded-full bg-muted-foreground [animation-delay:-0.1s]" />
      <span className="h-1 w-1 animate-pulse rounded-full bg-muted-foreground" />
    </span>
  );
}

/** The browser's own signal: it changes at once, while the socket takes ~20 s to notice. */
function subscribeOnline(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export function ChatConversation({
  conversation: opened,
  onBack,
}: {
  conversation: ChatConversationType;
  onBack: () => void;
}) {
  const getToken = useAuth();
  const bootstrapCtx = useBootstrap();
  const bootstrap = bootstrapCtx?.bootstrap;
  const activeClinicId = bootstrapCtx?.activeClinicId;
  const currentUserId = bootstrap?.userId;
  const chat = useChatContext();
  // The live copy: a rename or a new member arrives through the context, not through the prop.
  const conversation = chat?.conversations.find((conv) => conv.id === opened.id) ?? opened;
  const [panel, setPanel] = useState<'none' | 'members' | 'add'>('none');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const typingSentRef = useRef(false);

  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const group = isGroup(conversation);
  const others = otherMembers(conversation, currentUserId);
  const otherParticipant = group ? undefined : others[0];
  const displayName = conversationTitle(conversation, currentUserId);
  const onlineIds = chat?.onlineUserIds ?? new Set<string>();
  const onlineCount = others.filter((p) => onlineIds.has(p.userId)).length;

  // Fetch message history
  const fetchMessages = useCallback(
    async (cursorId?: string | null) => {
      if (!activeClinicId || !getToken) return;
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: '50' });
        if (cursorId) params.set('cursor', cursorId);
        const res = await apiFetch(
          `/clinics/${activeClinicId}/chat/conversations/${conversation.id}/messages?${params}`,
          { getToken },
        );
        if (res.ok) {
          const data = await res.json();
          if (cursorId) {
            setMessages((prev) => [...prev, ...data.items]);
          } else {
            setMessages(data.items);
          }
          setHasMore(!!data.nextCursor);
          setCursor(data.nextCursor);
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    },
    [activeClinicId, getToken, conversation.id],
  );

  // Initial load and join conversation room
  useEffect(() => {
    void fetchMessages();
    chat?.joinConversation(conversation.id);
    chat?.markRead(conversation.id);
    // Tells the unread count this conversation is on screen, so new messages arrive read.
    chat?.setActiveConversationId(conversation.id);

    return () => {
      chat?.setActiveConversationId(null);
      chat?.closeConversation(conversation.id);
    };
  }, [conversation.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Listen for real-time messages via socket event
  useEffect(() => {
    const socket = getChatSocket();
    if (!socket) return;

    const handler = (message: ChatMessage) => {
      if (message.conversationId === conversation.id) {
        setMessages((prev) => {
          return reconcileIncomingMessage(prev, message);
        });
        chat?.markRead(conversation.id);
      }
    };

    const errorHandler = (payload?: MessageErrorPayload) => {
      if (payload?.conversationId && payload.conversationId !== conversation.id) return;

      setMessages((prev) => {
        const failedIndex = findOptimisticMessageIndex(
          prev,
          conversation.id,
          currentUserId,
          undefined,
          ['pending'],
        );
        if (failedIndex === -1) return prev;

        return prev.map((message, index) =>
          index === failedIndex
            ? { ...message, deliveryState: 'failed' as const, status: 'failed' }
            : message,
        );
      });
    };

    socket.on('message:new', handler);
    socket.on('message:error', errorHandler);
    return () => {
      socket.off('message:new', handler);
      socket.off('message:error', errorHandler);
    };
  }, [conversation.id, chat, currentUserId]);

  // Follow the conversation only when the reader is already at the newest message or just sent
  // one; otherwise count what arrived and offer a jump, so reading history is never interrupted.
  // Loading older messages changes the length too, but never the newest message, so it stays put.
  const threadRef = useRef<HTMLDivElement>(null);
  const atNewest = useRef(true);
  const newestId = useRef<string | null>(null);
  const [unseen, setUnseen] = useState(0);
  const jumpToNewest = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
    setUnseen(0);
  }, []);
  useEffect(() => {
    const newest = messages[0];
    if (!newest || newest.id === newestId.current) return;
    const first = newestId.current === null;
    newestId.current = newest.id;
    if (first || atNewest.current || newest.senderUserId === currentUserId) jumpToNewest(!first);
    else setUnseen((count) => count + 1);
  }, [messages, currentUserId, jumpToNewest]);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const disconnected = !online || chat?.isConnected === false;
  const onThreadScroll = useCallback(() => {
    const thread = threadRef.current;
    if (!thread) return;
    // The column is reversed: the newest message sits at scrollTop 0 and history is negative.
    atNewest.current = Math.abs(thread.scrollTop) < 48;
    if (atNewest.current) setUnseen(0);
  }, []);

  const queueMessage = useCallback(
    (content: string) => {
      if (!chat || !currentUserId) return false;

      const optimisticId = createOptimisticId();
      const optimisticMessage: ChatMessageView = {
        id: optimisticId,
        optimisticId,
        conversationId: conversation.id,
        senderUserId: currentUserId,
        clinicId: activeClinicId ?? conversation.clinicId,
        content,
        encrypted: false,
        status: 'sending',
        createdAt: new Date().toISOString(),
        sender: {
          id: currentUserId,
          displayName: bootstrap?.displayName ?? 'You',
          firstName: null,
          lastName: null,
        },
        deliveryState: 'pending',
      };

      setMessages((prev) => [optimisticMessage, ...prev]);

      const queued = chat.sendMessage(conversation.id, content);
      if (!queued) {
        setMessages((prev) =>
          prev.map((message) =>
            message.optimisticId === optimisticId
              ? { ...message, deliveryState: 'failed' as const, status: 'failed' }
              : message,
          ),
        );
      }

      return true;
    },
    [
      activeClinicId,
      bootstrap?.displayName,
      chat,
      conversation.clinicId,
      conversation.id,
      currentUserId,
    ],
  );

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed) return;

    if (queueMessage(trimmed)) {
      setInput('');
      typingSentRef.current = false;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      chat?.sendTypingStop(conversation.id);
    }
  }, [input, queueMessage, chat, conversation.id]);

  const handleRetry = useCallback(
    (message: ChatMessageView) => {
      const trimmed = message.content.trim();
      if (!trimmed || !queueMessage(trimmed)) return;

      setMessages((prev) =>
        prev.filter((item) => item.optimisticId !== message.optimisticId && item.id !== message.id),
      );
    },
    [queueMessage],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  // Grow with the text up to max-h-32, then scroll; shrink back after sending.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [input]);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      setInput(e.target.value);
      if (!chat) return;

      // One start per burst of typing, not one per keystroke.
      if (!typingSentRef.current) {
        chat.sendTypingStart(conversation.id);
        typingSentRef.current = true;
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        chat.sendTypingStop(conversation.id);
        typingSentRef.current = false;
      }, 2000);
    },
    [chat, conversation.id],
  );

  const typingList = chat?.typingUsers[conversation.id] ?? [];
  const typing = typingSummary(typingList.map((t) => t.displayName.split(' ')[0]));

  const runPanelAction = async (action: () => Promise<void>) => {
    setPanelError(null);
    try {
      await action();
    } catch (caught) {
      setPanelError(caught instanceof Error ? caught.message : 'That did not work. Try again.');
    }
  };

  if (panel === 'add') {
    return (
      <ChatUserPicker
        mode="add"
        title={`Add to ${displayName}`}
        excludeUserIds={[...others.map((p) => p.userId), ...(currentUserId ? [currentUserId] : [])]}
        onSubmit={async (userIds) => {
          await chat?.addParticipants(conversation.id, userIds);
          setPanel('members');
        }}
        onBack={() => setPanel('members')}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex items-center gap-2.5 border-b px-3 py-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="-ml-1.5 shrink-0 rounded-full"
          aria-label="Back to conversations"
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        {group ? (
          <ChatGroupAvatar onlineCount={onlineCount} size="sm" />
        ) : (
          <ChatAvatar
            name={displayName}
            online={otherParticipant ? onlineIds.has(otherParticipant.userId) : false}
            size="sm"
          />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{displayName}</h3>
          <p
            className="truncate text-[11px] text-muted-foreground"
            data-testid="chat-header-status"
          >
            {group
              ? `${others.length + 1} members${onlineCount ? ` · ${onlineCount} online` : ''}`
              : otherParticipant
                ? presenceLabel(
                    onlineIds.has(otherParticipant.userId),
                    chat?.lastSeen[otherParticipant.userId],
                  )
                : ''}
          </p>
        </div>
        {group ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setPanel(panel === 'members' ? 'none' : 'members')}
            className="shrink-0 rounded-full"
            aria-label="Members"
            aria-expanded={panel === 'members'}
          >
            <Users aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {group && panel === 'members' ? (
        <div
          className="max-h-[45%] space-y-2 overflow-y-auto border-b bg-muted/30 px-3 py-2"
          data-testid="chat-members"
        >
          {renaming !== null ? (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void runPanelAction(async () => {
                  await chat?.renameConversation(conversation.id, renaming.trim() || null);
                  setRenaming(null);
                });
              }}
            >
              <input
                aria-label="Group name"
                value={renaming}
                maxLength={200}
                onChange={(event) => setRenaming(event.target.value)}
                className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
              <button
                type="submit"
                className="rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground"
              >
                Save
              </button>
            </form>
          ) : null}
          <ul className="space-y-1.5">
            {conversation.participants
              .filter((p) => p.isActive !== false)
              .map((p) => {
                const isMe = p.userId === currentUserId;
                const online = onlineIds.has(p.userId);
                return (
                  <li key={p.userId} className="flex items-center gap-2 text-sm">
                    <ChatAvatar
                      name={p.user.displayName}
                      online={isMe ? undefined : online}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {p.user.displayName}
                      {isMe ? ' (you)' : ''}
                    </span>
                    {!isMe ? (
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {presenceLabel(online, chat?.lastSeen[p.userId])}
                      </span>
                    ) : null}
                  </li>
                );
              })}
          </ul>
          {panelError ? (
            <p role="alert" className="text-xs text-destructive">
              {panelError}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={() => setPanel('add')}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> Add people
            </button>
            <button
              onClick={() => setRenaming(conversation.title ?? '')}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Rename
            </button>
            <button
              onClick={() =>
                void runPanelAction(async () => {
                  const leave = await confirmAction({
                    title: `Leave ${displayName}?`,
                    description:
                      'You stop receiving its messages. Any member can add you back, and your history comes with you.',
                    confirmLabel: 'Leave conversation',
                  });
                  if (!leave) return;
                  await chat?.leaveConversation(conversation.id);
                  onBack();
                })
              }
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Leave group
            </button>
          </div>
        </div>
      ) : null}

      {/* Messages */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={threadRef}
          onScroll={onThreadScroll}
          data-chat-thread
          className="flex flex-1 flex-col-reverse overflow-y-auto px-3 py-2"
        >
          <div ref={messagesEndRef} />
          {/* Newest first in the DOM (the column is reversed), so a day's label follows its oldest message. */}
          {messages.length === 0 && !loading && !hasMore ? (
            <p className="m-auto max-w-[16rem] text-center text-sm text-muted-foreground">
              No messages yet. Write the first one below.
            </p>
          ) : null}
          {messages.map((msg, index) => {
            const older = messages[index + 1];
            const newer = messages[index - 1];
            const firstOfDay =
              !older || formatOpsDay(older.createdAt) !== formatOpsDay(msg.createdAt);
            // A run: same sender, same day, each message within five minutes of the last.
            const sameRun = (a?: ChatMessageView, b?: ChatMessageView) =>
              !!a &&
              !!b &&
              a.senderUserId === b.senderUserId &&
              formatOpsDay(a.createdAt) === formatOpsDay(b.createdAt) &&
              Math.abs(new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) <
                5 * 60_000;
            return (
              <Fragment key={msg.id}>
                <ChatMessageBubble
                  message={msg}
                  isMine={msg.senderUserId === currentUserId}
                  onRetry={handleRetry}
                  showSender={group && !sameRun(older, msg)}
                  showTime={!sameRun(msg, newer)}
                  startsRun={!sameRun(older, msg)}
                  waiting={disconnected}
                />
                {firstOfDay ? <ChatDayLabel value={msg.createdAt} /> : null}
              </Fragment>
            );
          })}
          {hasMore && (
            <button
              onClick={() => fetchMessages(cursor)}
              disabled={loading}
              className="cursor-pointer self-center py-2 text-xs text-muted-foreground hover:underline"
            >
              Load older messages
              <span aria-live="polite" className="sr-only">
                {loading ? 'Loading older messages' : ''}
              </span>
            </button>
          )}
        </div>
        {unseen > 0 ? (
          <button
            type="button"
            onClick={() => jumpToNewest()}
            data-testid="chat-jump-newest"
            className="absolute bottom-3 left-1/2 inline-flex min-h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-primary shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowDown aria-hidden="true" className="size-3.5" />
            {unseen === 1 ? '1 new message' : `${unseen} new messages`}
          </button>
        ) : null}
      </div>

      {disconnected ? (
        <p
          className="border-t border-warning/40 bg-warning-surface px-3 py-1.5 text-xs text-warning-ink"
          data-testid="chat-offline-note"
        >
          Not connected. Messages you write wait here and send when the connection returns.
        </p>
      ) : null}

      {/* Typing indicator */}
      {typingList.length > 0 && (
        <div
          className="flex items-center gap-1.5 px-3 pb-1 text-[11px] text-muted-foreground"
          aria-live="polite"
        >
          <span className="truncate" data-testid="chat-typing">
            {typing}
          </span>
          <TypingDots />
        </div>
      )}

      {/* Input: one pill, the send button inside it, centred on the last line. */}
      <div className="border-t px-3 py-2.5">
        <div className="flex items-end gap-1.5 rounded-[1.375rem] border border-input bg-card py-1 pl-4 pr-1 transition-[border-color,box-shadow] duration-fast focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30">
          <textarea
            ref={inputRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="Write a message…"
            aria-label="Message"
            rows={1}
            className="max-h-32 min-h-[var(--button-height)] flex-1 resize-none self-center bg-transparent py-2 text-base leading-6 outline-none placeholder:text-muted-foreground [@media(pointer:fine)]:py-1 [@media(pointer:fine)]:text-sm"
          />
          <Button
            type="button"
            size="icon"
            onClick={handleSend}
            disabled={!input.trim()}
            className="shrink-0 rounded-full"
            aria-label="Send message"
          >
            <ArrowUp aria-hidden="true" strokeWidth={2.5} />
          </Button>
        </div>
      </div>
    </div>
  );
}
