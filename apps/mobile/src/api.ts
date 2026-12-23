// The Huddle API as apps/api/api-contract.md describes it: Bearer JWT, JSON in and out. No state and no UI.

export interface User {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  user: User;
  token: string;
}

export interface Channel {
  id: number;
  name: string;
  description: string | null;
  isMember: boolean;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: number;
  channelId: number;
  userId: number;
  text: string;
  createdAt: string;
  author: { id: number; name: string; email: string };
}

/** The most messages one request returns. */
export const PAGE = 100;

/** A request that did not succeed. `status` is 0 when the server never answered. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TIMEOUT_MS = 15_000;

/** "http://127.0.0.1:4444/" or " 127.0.0.1:4444" as "http://127.0.0.1:4444"; null when it is no address. */
export function normalizeServer(text: string): string | null {
  let clean = text.trim().replace(/\/+$/, "");
  if (!clean) return null;
  if (!/^https?:\/\//i.test(clean)) clean = `http://${clean}`;
  return /^https?:\/\/[^\s/?#]+$/i.test(clean) ? clean : null;
}

/** What the server said went wrong, in words a person can act on. */
async function failure(response: Response): Promise<ApiError> {
  let body: { message?: unknown; error?: { issues?: { message?: string }[] } } = {};
  try {
    body = await response.json();
  } catch {
    // Not JSON: a proxy's error page, say. The status below still explains it.
  }
  const issues = body.error?.issues?.map((issue) => issue.message).filter(Boolean) ?? [];
  if (response.status === 422 && issues.length) return new ApiError(issues.join(" "), 422);
  if (response.status === 429) {
    const wait = Number(response.headers.get("retry-after"));
    const when = wait > 0 ? `in ${wait} seconds` : "in a minute";
    return new ApiError(`Too many tries. Try again ${when}.`, 429);
  }
  if (typeof body.message === "string" && body.message) return new ApiError(body.message, response.status);
  return new ApiError(`The server answered ${response.status}. Try again.`, response.status);
}

export async function request<T>(
  server: string,
  path: string,
  options: { method?: "GET" | "POST"; token?: string | null; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${server}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(`Can't reach ${server}. Check the server address and your connection.`, 0);
  }
  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

export const login = (server: string, email: string, password: string) =>
  request<AuthSession>(server, "/auth/login", { method: "POST", body: { email, password } });

export const register = (server: string, name: string, email: string, password: string) =>
  request<AuthSession>(server, "/auth/register", { method: "POST", body: { name, email, password } });
