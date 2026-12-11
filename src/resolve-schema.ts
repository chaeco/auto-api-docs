/**
 * Schema resolution: detect zod schemas by duck-typing and convert them to
 * JSON Schema without ever depending on zod or zod-to-json-schema at runtime.
 */

import type { Schema, ZodSchemaLike } from './types'
import { loadZodToJsonSchema } from './zod-loader'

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
      const converted = options.zodToJsonSchema(value)
      // A converter that returns a promise/string/null would poison the whole
      // document; fail at the injection point with the offending location.
      if (converted === null || typeof converted !== 'object' || Array.isArray(converted)) {
        throw new TypeError(
          `auto-api-docs: options.zodToJsonSchema returned ${converted === null ? 'null' : typeof converted} ` +
            `for ${label}; it must return a JSON Schema object.`
        )
      }
      return converted as Schema
    }
    try {
      return await loadZodToJsonSchema(value)
    } catch (error) {
      // The converter may be missing *or* fail (e.g. a zod major mismatch);
      // surfacing the cause turns a confusing failure into a fixable one.
      const reason = error instanceof Error && error.message ? ` Reason: ${error.message}` : ''
      throw new Error(
        `auto-api-docs: ${label} is a zod schema, but zod-to-json-schema is not installed ` +
          `or could not convert it. Install it in your project (npm install zod zod-to-json-schema), ` +
          `or pass options.zodToJsonSchema to autoApiDocs() / generateApiDocs().${reason}`
      )
    }
  }

  return value as Schema
}
