import { createSchemaRegistry, liftLocalRefs } from '../schema-refs'
import type { Schema } from '../types'

describe('liftLocalRefs', () => {
  it('rewrites a local pointer and registers the target once per shape', () => {
    const registry = createSchemaRegistry()
    const schema: Schema = {
      type: 'object',
      properties: {
        root: { type: 'object', properties: { name: { type: 'string' } } },
        first: { $ref: '#/properties/root' },
        second: { $ref: '#/properties/root' },
      },
    }

    const lifted = liftLocalRefs(schema, registry) as any

    expect(lifted.properties.first.$ref).toBe('#/components/schemas/Root')
    expect(lifted.properties.second.$ref).toBe('#/components/schemas/Root')
    expect([...registry.keys()]).toEqual(['Root'])
    // The input is never mutated.
    expect((schema.properties as any).first.$ref).toBe('#/properties/root')
  })

  it('gives distinct components to distinct targets that share a last token', () => {
    const registry = createSchemaRegistry()
    const schema: Schema = {
      x: { root: { type: 'string' } },
      y: { root: { type: 'integer' } },
      a: { $ref: '#/x/root' },
      b: { $ref: '#/y/root' },
    }

    const lifted = liftLocalRefs(schema, registry) as any

    expect(lifted.a.$ref).not.toBe(lifted.b.$ref)
    expect([...registry.keys()].sort()).toEqual(['Root', 'Root-2'])
  })

  it('leaves an unresolvable pointer untouched and reports it', () => {
    const registry = createSchemaRegistry()
    const warnings: string[] = []
    const lifted = liftLocalRefs({ $ref: '#/missing/value' } as Schema, registry, warnings)

    expect(lifted.$ref).toBe('#/missing/value')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Could not resolve schema $ref')
  })

  it('rejects a pointer that traverses a primitive', () => {
    const registry = createSchemaRegistry()
    const warnings: string[] = []
    const lifted = liftLocalRefs(
      { a: { type: 'string' }, b: { $ref: '#/a/type/deeper' } } as Schema,
      registry,
      warnings,
    ) as any

    expect(lifted.b.$ref).toBe('#/a/type/deeper')
    expect(warnings[0]).toContain('#/a/type/deeper')
  })

  it('leaves document-absolute component refs alone', () => {
    const registry = createSchemaRegistry()
    const lifted = liftLocalRefs({ $ref: '#/components/schemas/User' } as Schema, registry)

    expect(lifted.$ref).toBe('#/components/schemas/User')
    expect(registry.size).toBe(0)
  })

  it('handles the empty local pointer (#/) by registering the root', () => {
    const registry = createSchemaRegistry()
    const lifted = liftLocalRefs({ type: 'object', $ref: '#/' } as Schema, registry) as any

    expect(lifted.$ref).toBe('#/components/schemas/Schema')
    expect(registry.has('Schema')).toBe(true)
  })

  it('returns the original schema when it cannot be JSON-cloned', () => {
    const registry = createSchemaRegistry()
    const schema = { type: 'object', big: BigInt(1) } as unknown as Schema

    expect(liftLocalRefs(schema, registry)).toBe(schema)
    expect(registry.size).toBe(0)
  })

  it('strips the JSON Schema dialect marker', () => {
    const registry = createSchemaRegistry()
    const lifted = liftLocalRefs(
      { type: 'string', $schema: 'http://json-schema.org/draft-07/schema#' } as Schema,
      registry,
    )

    expect(lifted.$schema).toBeUndefined()
  })
})
