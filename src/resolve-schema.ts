/**
 * Schema resolution: detect zod schemas by duck-typing and convert them to
 * JSON Schema without ever depending on zod or zod-to-json-schema at runtime.
 */

import type { Schema, ZodSchemaLike } from './types.js'
import { loadZodToJsonSchema } from './zod-loader.js'

/**
 * Duck-typed zod detection. Requires all of `_def`, `safeParse`, and `parse`
 * to be present, which plain JSON Schema objects and param maps never satisfy.
 * Covers z.object, primitives, arrays, enums, and effects (`.refine()`/`.transform()`).
 */
export function isZodSchema(value: unknown): value is ZodSchemaLike {
  if (value === null || typeof value !== 'object') return false
  const obj = value as Record<string, unknown>
  return (
    typeof obj._def === 'object' &&
    typeof obj.safeParse === 'function' &&
    typeof obj.parse === 'function'
  )
}

/**
 * Resolve a schema value to a plain JSON Schema.
 *
 * - Plain JSON Schema → returned as-is.
 * - zod schema → converted via `options.zodToJsonSchema` if provided, otherwise a
 *   dynamic `import('zod-to-json-schema')` resolved from the consumer's node_modules
 *   (so the user's own zod instance is used). Throws a descriptive error if the
 *   converter is neither injected nor installed.
 */
export async function resolveSchema(
  value: Schema | ZodSchemaLike | undefined,
  options: { zodToJsonSchema?: (schema: unknown) => Record<string, unknown> },
  label: string,
): Promise<Schema | undefined> {
  if (value === undefined) return undefined

  if (isZodSchema(value)) {
    if (options.zodToJsonSchema) {
      return options.zodToJsonSchema(value) as Schema
    }
    try {
      return await loadZodToJsonSchema(value)
    } catch {
      throw new Error(
        `auto-api-docs: ${label} is a zod schema, but zod-to-json-schema is not installed. ` +
          `Install it in your project (npm install zod zod-to-json-schema), or pass ` +
          `options.zodToJsonSchema to autoApiDocs() / generateApiDocs().`,
      )
    }
  }

  return value as Schema
}
