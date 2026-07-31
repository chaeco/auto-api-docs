/**
 * Schema resolution: detect zod schemas by duck-typing and convert them to
 * JSON Schema without ever depending on zod or zod-to-json-schema at runtime.
 */
import type { Schema, ZodSchemaLike } from './types.js';
/**
 * Duck-typed zod detection. Requires all of `_def`, `safeParse`, and `parse`
 * to be present, which plain JSON Schema objects and param maps never satisfy.
 * Covers z.object, primitives, arrays, enums, and effects (`.refine()`/`.transform()`).
 */
export declare function isZodSchema(value: unknown): value is ZodSchemaLike;
/**
 * Resolve a schema value to a plain JSON Schema.
 *
 * - Plain JSON Schema → returned as-is.
 * - zod schema → converted via `options.zodToJsonSchema` if provided, otherwise a
 *   dynamic `import('zod-to-json-schema')` resolved from the consumer's node_modules
 *   (so the user's own zod instance is used). Throws a descriptive error if the
 *   converter is neither injected nor installed.
 */
export declare function resolveSchema(value: Schema | ZodSchemaLike | undefined, options: {
    zodToJsonSchema?: (schema: unknown) => Record<string, unknown>;
}, label: string): Promise<Schema | undefined>;
//# sourceMappingURL=resolve-schema.d.ts.map