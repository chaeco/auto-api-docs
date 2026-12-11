/**
 * Internal dynamic loader for `zod-to-json-schema`.
 *
 * Kept in its own module so tests can mock the dynamic import deterministically,
 * and so bundler-constrained consumers can substitute their own loader via
 * `options.zodToJsonSchema` without this module ever being evaluated.
 */

import type { Schema, ZodSchemaLike } from './types'

/**
 * Dynamically import `zod-to-json-schema` from the consumer's node_modules
 * and convert a zod schema to a JSON Schema. Never imports zod itself.
 */
export async function loadZodToJsonSchema(value: ZodSchemaLike): Promise<Schema> {
  const mod: Record<string, unknown> = await import('zod-to-json-schema')
  // Named export in ESM, but CJS interop can expose the callable as `default`.
  const convert = typeof mod.zodToJsonSchema === 'function' ? mod.zodToJsonSchema : mod.default
  if (typeof convert !== 'function') {
    throw new Error('zod-to-json-schema did not expose a zodToJsonSchema() function')
  }
  return (convert as (schema: ZodSchemaLike) => Schema)(value)
}
