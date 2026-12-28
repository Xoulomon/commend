/** Something the server wouldn't do, in words meant for the reader. */
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const OFFLINE = "We couldn't reach Commend. Nothing changed. Check your connection and try again.";

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(path, {
      method,
      ...(body !== undefined && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError('Offline', OFFLINE);
  }
  const text = await answer.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (answer.ok) return data as T;
  const { code = 'Unknown', message = OFFLINE } = (data ?? {}) as {
    code?: string;
    message?: string;
  };
  throw new ApiError(code, message);
}
export const post = <T>(path: string, body: unknown) => call<T>('POST', path, body);
