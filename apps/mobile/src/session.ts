// Who is signed in, and to which server. Kept in Storage so the app opens signed in.
//
// The API's JWT is stateless: signing out forgets the token here, and a 401 from any request means it expired.
import { signal, Storage, untracked } from "nsh";
import { type AuthSession, login, normalizeServer, register, request, type User } from "./api";

/**
 * The API on the computer running the simulator or emulator (`pnpm dev:api` listens on 4444). The iOS simulator shares
 * the Mac's loopback; an Android emulator reaches it after `adb reverse tcp:4444 tcp:4444`. Loopback is also the one
 * plain-HTTP address the development host allows.
 */
export const DEFAULT_SERVER = "http://127.0.0.1:4444";

const SERVER = "server";
const SESSION = "session";

async function readSession(): Promise<AuthSession | null> {
  const text = await Storage.getItem(SESSION);
  if (!text) return null;
  try {
    const value = JSON.parse(text) as AuthSession;
    return value.token && value.user ? value : null;
  } catch {
    return null;
  }
}

const server = signal((await Storage.getItem(SERVER)) ?? DEFAULT_SERVER);
const session = signal<AuthSession | null>(await readSession());
const notice = signal<string | null>(null);
const signOutListeners = new Set<() => void>();

export const currentServer = () => server();
export const currentUser = (): User | null => session()?.user ?? null;
/** Why the user was signed out, for the sign-in screen; null after a sign-in. */
export const signOutNotice = () => notice();

/** Runs `listener` after every sign-out, so state that belongs to the user can go. */
export function onSignOut(listener: () => void) {
  signOutListeners.add(listener);
}

async function begin(address: string, start: (server: string) => Promise<AuthSession>) {
  const next = normalizeServer(address);
  if (!next) throw new Error("Enter a server address, like https://huddle.example.com.");
  const signed = await start(next);
  server.set(next);
  session.set(signed);
  notice.set(null);
  await Storage.setItem(SERVER, next);
  await Storage.setItem(SESSION, JSON.stringify(signed));
}

export const signIn = (address: string, email: string, password: string) =>
  begin(address, (to) => login(to, email.trim().toLowerCase(), password));

export const createAccount = (address: string, name: string, email: string, password: string) =>
  begin(address, (to) => register(to, name.trim(), email.trim().toLowerCase(), password));

export function signOut(reason: string | null = null) {
  if (!untracked(session)) return;
  session.set(null);
  notice.set(reason);
  void Storage.removeItem(SESSION);
  for (const listener of signOutListeners) listener();
}

/** A request as the signed-in user. A 401 signs out: the token expired or the server's secret changed. */
export async function authed<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const token = untracked(session)?.token;
  if (!token) throw new Error("Not signed in.");
  try {
    return await request<T>(untracked(server), path, { ...options, token });
  } catch (error) {
    // Only the session this request was made with: a sign-in since then stays.
    if ((error as { status?: number }).status === 401 && untracked(session)?.token === token) {
      signOut("Your session ended. Sign in again.");
    }
    throw error;
  }
}

/** Brings the user's name and email up to date; offline, the saved ones stay. */
export async function refreshUser() {
  try {
    const user = await authed<User>("/auth/me");
    const now = untracked(session);
    if (!now) return;
    session.set({ ...now, user });
    await Storage.setItem(SESSION, JSON.stringify({ ...now, user }));
  } catch {
    // authed signed out on a 401; anything else waits for the next launch.
  }
}
