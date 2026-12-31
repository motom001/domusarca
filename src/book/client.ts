/** Talks to `/api/v1`, the same API that scripts use. */
import type { Rule } from "../../shared/rules.ts";
import type { Book, Category, Group, MoneyAccount, Plan, Role } from "../../shared/model.ts";

export interface BookDetail {
  readonly book: Book;
  readonly today: string;
  readonly accounts: readonly MoneyAccount[];
  readonly groups: readonly Group[];
  readonly categories: readonly Category[];
  readonly plans: readonly Plan[];
  readonly rules: readonly Rule[];
  readonly members: readonly {
    readonly id: string;
    readonly person_id: string;
    readonly name: string;
    readonly role: Role;
  }[];
}

/** What the server refused, in the words of the API. */
export class ApiError extends Error {
  readonly code: string;
  readonly field: string | undefined;
  constructor(code: string, field?: string) {
    super(code);
    this.code = code;
    this.field = field;
  }
}

export interface Done {
  readonly id: string;
  readonly what: string;
}

export async function ask<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ data: T; done: Done | null }> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError("other");
  }
  if (!response.ok) {
    const { error, field } = (data ?? {}) as { error?: string; field?: string };
    throw new ApiError(error ?? "other", field);
  }
  const id = response.headers.get("x-change-id");
  return {
    data: data as T,
    done: id ? { id, what: response.headers.get("x-change-what") ?? "" } : null,
  };
}
