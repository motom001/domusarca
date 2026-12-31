/** The description of the API (OpenAPI 3.1), made from the same list of routes that answers it. */
import { APP } from "../../shared/app.ts";
import type { Route } from "./api.ts";
import { schemaOf } from "./fields.ts";

export function describeApi(routes: readonly Route[], version: string) {
  return (origin: string) => {
    const paths: Record<string, Record<string, unknown>> = {};
    for (const r of routes) {
      const path = r.path.replace(/:(\w+)/gu, "{$1}");
      const names = [...r.path.matchAll(/:(\w+)/gu)].map((m) => m[1] as string);
      const schema = r.body ? { ...schemaOf(r.body), ...(r.some ? { required: [] } : {}) } : null;
      (paths[path] ??= {})[r.method.toLowerCase()] = {
        summary: r.about,
        operationId: `${r.method.toLowerCase()}${path.replace(/[^a-z]+(\w)/giu, (_, c: string) => c.toUpperCase()).replace(/\W/gu, "")}`,
        parameters: [
          ...names.map((name) => ({
            name,
            in: "path",
            required: true,
            schema: { type: "string" },
          })),
          ...Object.entries(r.query ?? {}).map(([name, description]) => ({
            name,
            in: "query",
            description,
            schema: { type: "string" },
          })),
        ],
        ...(schema
          ? { requestBody: { required: true, content: { "application/json": { schema } } } }
          : {}),
        responses: {
          [r.method === "DELETE" ? "204" : r.method === "POST" && !r.reads ? "201" : "200"]: {
            description: "Done",
          },
          "401": { description: "No or an unknown API key" },
          ...(r.method === "GET" ? {} : { "403": { description: "This key or role only reads" } }),
          ...(names.length ? { "404": { description: "Not there, or not yours" } } : {}),
          ...(schema
            ? { "422": { description: "`error` says what is wrong, `field` where" } }
            : {}),
        },
      };
    }
    return {
      openapi: "3.1.0",
      info: {
        title: `${APP.name} API`,
        version,
        description:
          "Amounts are whole cents, less than zero is money going out. Days are 2027-01-31, months 2027-01. " +
          "Make an API key under My account, Interfaces, and send it as `Authorization: Bearer …`.",
      },
      servers: [{ url: `${origin}/api/v1` }],
      security: [{ key: [] }],
      components: { securitySchemes: { key: { type: "http", scheme: "bearer" } } },
      paths,
    };
  };
}
