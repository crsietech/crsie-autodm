export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let activeWorkspaceId: string | null = null;

export function setActiveWorkspaceId(id: string | null) {
  activeWorkspaceId = id;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (activeWorkspaceId) {
    headers.set("x-workspace-id", activeWorkspaceId);
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  const text = await res.text();
  let json: { success?: boolean; data?: T; error?: string; details?: unknown };
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(`Unexpected server response (${res.status})`, res.status);
  }

  if (!res.ok || json.success === false) {
    throw new ApiError(
      json.error || `Request failed (${res.status})`,
      res.status,
      json.details
    );
  }

  return (json.data as T) ?? (json as unknown as T);
}
