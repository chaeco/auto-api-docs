/**
 * Internal dynamic loader for `zod-to-json-schema`.
 *
 * Kept in its own module so tests can mock the dynamic import deterministically,
 * and so bundler-constrained consumers can substitute their own loader via
 * `options.zodToJsonSchema` without this module ever being evaluated.
 */

import type { Schema, ZodSchemaLike } from './types.js'

/**
 * Dynamically import `zod-to-json-schema` from the consumer's node_modules
 * and convert a zod schema to a JSON Schema. Never imports zod itself.
 */
export async function loadZodToJsonSchema(value: ZodSchemaLike): Promise<Schema> {
  const mod = await import('zod-to-json-schema')
  const convert = (mod.zodToJsonSchema ?? mod.default) as (schema: ZodSchemaLike) => Schema
  return convert(value)
}
