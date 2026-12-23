// Channels and their messages, as this user sees them. Signals stay private; pages read and change them here.
//
// The API has no push in production, so an open channel polls `?after=<last id>` every few seconds while the app is
// in front. A full page means more are waiting: the next poll goes at once.
import { computed, effect, lifecycle, signal, untracked } from "nsh";
import { ApiError, type Channel, type Message, PAGE } from "./api";
import { authed, onSignOut } from "./session";
import { dayKey } from "./time";

export const POLL_MS = 3_000;
/** How many messages a channel opens with, and how many more each scroll back loads. */
const HISTORY = 50;

/** A message on its way: shown at once, replaced by the server's copy once it is saved. */
export interface Pending {
  key: string;
  text: string;
  failed: boolean;
}

interface Thread {
  messages: Message[];
  loaded: boolean;
  /** Every older message is loaded. */
  complete: boolean;
  loadingOlder: boolean;
  error: string | null;
  pending: Pending[];
}

const EMPTY: Thread = { messages: [], loaded: false, complete: false, loadingOlder: false, error: null, pending: [] };

const channels = signal<Channel[] | null>(null);
const channelsError = signal<string | null>(null);
const refreshing = signal(false);
const threads = signal<Record<number, Thread>>({});

onSignOut(() => {
  channels.set(null);
  channelsError.set(null);
  threads.set({});
});

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Something went wrong. Try again.";

/** Every channel, in the server's order; null until the first load (tracked where it is read). */
export const allChannels = () => channels();
export const channelsProblem = () => channelsError();
export const channelsRefreshing = () => refreshing();
export const channelById = (id: number) => channels()?.find((channel) => channel.id === id);

export async function loadChannels() {
  refreshing.set(true);
  try {
    channels.set(await authed<Channel[]>("/channels"));
    channelsError.set(null);
  } catch (error) {
    channelsError.set(messageOf(error));
  } finally {
    refreshing.set(false);
  }
}

function putChannel(next: Channel) {
  channels.update((all) => (all ?? [next]).map((channel) => (channel.id === next.id ? next : channel)));
}

/** Joins a channel; rejects with what to tell the user. Joining twice is fine. */
export async function joinChannel(id: number) {
  putChannel(await authed<Channel>(`/channels/${id}/join`, { method: "POST" }));
}

/** The messages of a channel, oldest first (tracked where it is read). */
export const threadOf = (id: number): Thread => threads()[id] ?? EMPTY;

function changeThread(id: number, change: (now: Thread) => Partial<Thread>) {
  threads.update((all) => {
    const now = all[id] ?? EMPTY;
    return { ...all, [id]: { ...now, ...change(now) } };
  });
}

/** `existing` and `incoming` together, oldest first, each message once. */
export function mergeMessages(existing: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return existing;
  const byId = new Map(existing.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** Lost membership (removed elsewhere, or the list was stale): show the channel's join screen again. */
function forbidden(id: number, error: unknown) {
  if (error instanceof ApiError && error.status === 403) {
    const channel = untracked(() => channelById(id));
    if (channel) putChannel({ ...channel, isMember: false });
    return true;
  }
  return false;
}

/** One poll; whether more are waiting. */
async function poll(id: number, signal: AbortSignal): Promise<boolean> {
  const now = untracked(() => threadOf(id));
  const last = now.messages.at(-1)?.id;
  const query = now.loaded ? `after=${last ?? 0}&limit=${PAGE}` : `limit=${HISTORY}`;
  const incoming = await authed<Message[]>(`/channels/${id}/messages?${query}`, { signal });
  changeThread(id, (thread) => ({
    messages: mergeMessages(thread.messages, incoming),
    loaded: true,
    complete: thread.loaded ? thread.complete : incoming.length < HISTORY,
    error: null,
  }));
  return now.loaded && incoming.length === PAGE;
}

/**
 * Keeps a channel's messages up to date while the calling component is mounted, the user is a member and the app
 * is in front. Call it from a component.
 */
export function followChannel(id: number) {
  const member = computed(() => channelById(id)?.isMember === true);
  effect(() => {
    if (!member() || lifecycle() !== "active") return;
    const controller = new AbortController();
    let timer: number | undefined;
    const tick = async () => {
      let next = POLL_MS;
      try {
        if (await poll(id, controller.signal)) next = 0;
      } catch (error) {
        if (controller.signal.aborted || forbidden(id, error)) return;
        changeThread(id, () => ({ error: messageOf(error) }));
      }
      if (!controller.signal.aborted) timer = setTimeout(tick, next);
    };
    void tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
}

/** Loads the messages before the oldest one shown. */
export async function loadOlder(id: number) {
  const now = untracked(() => threadOf(id));
  const first = now.messages[0]?.id;
  if (!now.loaded || now.complete || now.loadingOlder || first === undefined) return;
  changeThread(id, () => ({ loadingOlder: true }));
  try {
    const older = await authed<Message[]>(`/channels/${id}/messages?beforeId=${first}&limit=${HISTORY}`);
    changeThread(id, (thread) => ({
      messages: mergeMessages(thread.messages, older),
      complete: older.length < HISTORY,
      loadingOlder: false,
    }));
  } catch (error) {
    changeThread(id, () => ({ loadingOlder: false, error: messageOf(error) }));
  }
}

async function deliver(id: number, key: string, text: string) {
  try {
    const saved = await authed<Message>(`/channels/${id}/messages`, { method: "POST", body: { text } });
    changeThread(id, (thread) => ({
      messages: mergeMessages(thread.messages, [saved]),
      pending: thread.pending.filter((pending) => pending.key !== key),
    }));
  } catch (error) {
    forbidden(id, error);
    changeThread(id, (thread) => ({
      pending: thread.pending.map((pending) => (pending.key === key ? { ...pending, failed: true } : pending)),
      error: messageOf(error),
    }));
  }
}

/** The longest message the API takes. */
export const MAX_LENGTH = 2000;

/** Sends a message; it shows at once and says so if it could not be sent. */
export function send(id: number, text: string) {
  const clean = text.trim();
  if (!clean) return;
  const key = crypto.randomUUID();
  changeThread(id, (thread) => ({ pending: [...thread.pending, { key, text: clean, failed: false }] }));
  void deliver(id, key, clean);
}

export function retry(id: number, key: string) {
  const pending = untracked(() => threadOf(id)).pending.find((item) => item.key === key);
  if (!pending) return;
  changeThread(id, (thread) => ({
    pending: thread.pending.map((item) => (item.key === key ? { ...item, failed: false } : item)),
    error: null,
  }));
  void deliver(id, key, pending.text);
}

export function discard(id: number, key: string) {
  changeThread(id, (thread) => ({ pending: thread.pending.filter((item) => item.key !== key) }));
}

/** A row of a channel's conversation. */
export type Row =
  | { kind: "day"; key: string; iso: string }
  | { kind: "message"; key: string; message: Message; mine: boolean; first: boolean }
  | { kind: "pending"; key: string; pending: Pending };

/** Messages by one person within this long of each other share a name. */
const GROUP_MS = 5 * 60_000;

/** The conversation as rows: a divider where the day changes, the author's name where a run of theirs starts. */
export function rowsOf(messages: Message[], pending: Pending[], me: number | null): Row[] {
  const rows: Row[] = [];
  let previous: Message | undefined;
  for (const message of messages) {
    const day = dayKey(message.createdAt);
    const newDay = !previous || dayKey(previous.createdAt) !== day;
    if (newDay) rows.push({ kind: "day", key: `day-${day}`, iso: message.createdAt });
    const first =
      newDay ||
      previous!.userId !== message.userId ||
      Date.parse(message.createdAt) - Date.parse(previous!.createdAt) > GROUP_MS;
    rows.push({ kind: "message", key: `m-${message.id}`, message, mine: message.userId === me, first });
    previous = message;
  }
  for (const item of pending) rows.push({ kind: "pending", key: `p-${item.key}`, pending: item });
  return rows;
}
