import { ACCOUNTS, BASE_URL, type Role } from './config';

export interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  bytes: Buffer;
  filename: string | null;
}

let requests = 0;
function nextAddress(): string {
  requests++;
  return `10.${(requests >> 16) & 255}.${(requests >> 8) & 255}.${requests & 255}`;
}

export async function send(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const form = body instanceof FormData;
  const response = await fetch(BASE_URL + path, {
    method,
    headers: {
      'x-forwarded-for': nextAddress(),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined && !form
        ? { 'content-type': 'application/json' }
        : {}),
      ...headers,
    },
    body: form ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  const json = response.headers.get('content-type')?.includes('json');
  return {
    status: response.status,
    body: json && bytes.length ? JSON.parse(bytes.toString()) : null,
    bytes,
    filename:
      response.headers
        .get('content-disposition')
        ?.match(/filename="([^"]+)"/)?.[1] ?? null,
  };
}

/** Like `send`, for set-up steps that must succeed. */
export async function ok(
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
) {
  const reply = await send(token, method, path, body, headers);
  if (reply.status >= 300) {
    throw new Error(
      `${method} ${path} -> ${reply.status} ${JSON.stringify(reply.body)}`,
    );
  }
  return reply.body;
}

export async function login(email: string, password: string) {
  return ok(null, 'POST', '/auth/login', { email, password }) as Promise<{
    accessToken: string;
    refreshToken: string;
  }>;
}

export async function tokens(): Promise<Record<Role, string>> {
  const entries = await Promise.all(
    Object.entries(ACCOUNTS).map(async ([role, [email, password]]) => [
      role,
      (await login(email, password)).accessToken,
    ]),
  );
  return Object.fromEntries(entries);
}
