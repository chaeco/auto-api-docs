import { jest } from '@jest/globals'
import { z } from 'zod'
import type { Schema } from '../types.js'

// ESM requires the mock to be registered before the module under test is loaded,
// so resolve-schema must be imported dynamically inside each test.
jest.unstable_mockModule('../zod-loader.js', () => ({
  loadZodToJsonSchema: jest.fn(),
}))

describe('isZodSchema', () => {
  it('detects z.object', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema(z.object({ name: z.string() }))).toBe(true)
  })

  it('detects primitives', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema(z.string())).toBe(true)
    expect(isZodSchema(z.number())).toBe(true)
  })

  it('detects arrays and enums', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema(z.array(z.string()))).toBe(true)
    expect(isZodSchema(z.enum(['a', 'b']))).toBe(true)
  })

  it('detects effects (refine/transform)', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema(z.string().refine(() => true))).toBe(true)
    expect(isZodSchema(z.string().transform(v => v.length))).toBe(true)
  })

  it('returns false for plain JSON Schema objects', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema({ type: 'object', properties: {} })).toBe(false)
  })

  it('returns false for param maps and arrays', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema({ userId: { type: 'integer' } })).toBe(false)
    expect(isZodSchema([1, 2, 3])).toBe(false)
  })

  it('returns false for null and primitives', async () => {
    const { isZodSchema } = await import('../resolve-schema.js')
    expect(isZodSchema(null)).toBe(false)
    expect(isZodSchema('string')).toBe(false)
    expect(isZodSchema(42)).toBe(false)
  })
})

describe('resolveSchema', () => {
  it('passes plain JSON Schema through unchanged', async () => {
    const { resolveSchema } = await import('../resolve-schema.js')
    const schema: Schema = { type: 'object', properties: { a: { type: 'string' } } }
    const result = await resolveSchema(schema, {}, 'test')
    expect(result).toBe(schema)
  })

  it('returns undefined for undefined input', async () => {
    const { resolveSchema } = await import('../resolve-schema.js')
    const result = await resolveSchema(undefined, {}, 'test')
    expect(result).toBeUndefined()
  })

  it('converts a zod object to a JSON Schema via the loader', async () => {
    const { resolveSchema } = await import('../resolve-schema.js')
    const { loadZodToJsonSchema } = await import('../zod-loader.js')
    jest.mocked(loadZodToJsonSchema).mockImplementation(async () => ({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    }))

    const result = await resolveSchema(z.object({ name: z.string() }), {}, 'test')
    expect(result).toMatchObject({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    })
    expect(loadZodToJsonSchema).toHaveBeenCalledTimes(1)
  })

  it('uses the injected zodToJsonSchema converter', async () => {
    const { resolveSchema } = await import('../resolve-schema.js')
    const injected = jest.fn(() => ({ type: 'object' }))
    const result = await resolveSchema(z.object({}), { zodToJsonSchema: injected }, 'test')
    expect(injected).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ type: 'object' })
  })

  it('throws a descriptive error when the loader fails', async () => {
    const { resolveSchema } = await import('../resolve-schema.js')
    const { loadZodToJsonSchema } = await import('../zod-loader.js')
    jest.mocked(loadZodToJsonSchema).mockRejectedValue(new Error('Cannot find package'))

    const schema = z.object({ a: z.string() })
    await expect(resolveSchema(schema, {}, 'POST /api/x requestBody')).rejects.toThrow(
      'auto-api-docs: POST /api/x requestBody is a zod schema, but zod-to-json-schema is not installed',
    )
  })
})
