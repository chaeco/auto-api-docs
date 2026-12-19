/**
 * Markdown documentation generator.
 * Markdown 文档生成器。
 */

import type { ApiDoc, ApiExamples, ApiOperation, ApiParam } from './types'
import { groupOperations } from './group-routes'

function schemaText(schema: Record<string, unknown>): string {
  try {
    return JSON.stringify(schema)
  } catch {
    return String(schema)
  }
}

/**
 * Make text safe inside a Markdown table cell: a literal `|` ends the cell and
 * a newline ends the row, so both must be encoded.
 */
function cell(text: string): string {
  return text.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')
}

/** Escape square brackets so a tag name cannot break a link label. */
function linkLabel(text: string): string {
  return text.replace(/([\[\]])/g, '\\$1')
}

/** Escape characters that would break a `code` span / heading. */
function code(text: string): string {
  return text.replace(/`/g, '\\`')
}

function paramTable(parameters: ApiParam[]): string {
  if (parameters.length === 0) return ''
  const rows = parameters
    .map(
      p =>
        `| ${cell(p.name)} | ${p.in} | ${p.required ? 'Yes' : 'No'} | ${cell(p.description ?? '')} | \`${cell(schemaText(p.schema))}\` |`,
    )
    .join('\n')
  return `\n| Name | In | Required | Description | Schema |\n| --- | --- | --- | --- | --- |\n${rows}\n`
}

function jsonBlock(value: unknown): string {
  return '\n\n```json\n' + JSON.stringify(value, null, 2) + '\n```\n'
}

function examples(label: string, entry: ApiExamples): string {
  if (entry.example !== undefined) return '**' + label + ' · example**' + jsonBlock(entry.example)
  return Object.entries(entry.examples ?? {}).map(([name, item]) => {
    const heading = '**' + label + ' · `' + code(name) + '`**'
    return heading + (item.summary ? ': ' + item.summary : '') +
      (item.description ? '\n\n' + item.description : '') +
      (item.value !== undefined ? jsonBlock(item.value) : '\n\nExternal example (not fetched): ' + code(item.externalValue ?? item.$ref ?? '') + '\n')
  }).join('\n')
}

function requestBodyBlock(op: ApiOperation): string {
  if (!op.requestBody) return ''
  const description = op.requestBody.description ? '\n*' + op.requestBody.description + '*\n' : ''
  const required = op.requestBody.required ? '' : ' *(optional)*'
  return description + Object.entries(op.requestBody.content).map(([type, media]) =>
    '\n**Request body**' + required + ' (`' + code(type) + '`):' + jsonBlock(media.schema) +
      examples('Request ' + code(type), media)).join('\n')
}

function responsesTable(op: ApiOperation): string {
  const outlines: string[] = []
  const rows = op.responses.map(response => {
    const cells = Object.entries(response.content ?? {}).map(([type, media]) => {
      const label = code(response.status) + ' · ' + code(type)
      const block = examples(label, media)
      if (block) outlines.push(block)
      return '`' + cell(code(type)) + '` · `' + cell(code(schemaText(media.schema))) + '`'
    })
    if (response.headers) outlines.push('**' + code(response.status) + ' headers**' + jsonBlock(response.headers))
    if (response.links) outlines.push('**' + code(response.status) + ' links**' + jsonBlock(response.links))
    return '| ' + cell(response.status) + ' | ' + cell(response.description) + ' | ' + cells.join('<br>') + ' |'
  })
  return '\n| Status | Description | Schema |\n| --- | --- | --- |\n' +
    rows.join('\n') + '\n\n' + outlines.join('\n')
}

function renderOperation(op: ApiOperation): string {
  const parts: string[] = []
  const deprecated = op.deprecated ? ' ~~(deprecated)~~' : ''
  const auth = op.requiresAuth ? ' 🔒' : ''
  parts.push(`#### \`${code(op.method)} ${code(op.path)}\`${deprecated}${auth}\n`)

  if (op.summary !== `${op.method} ${op.path}`) parts.push(`> ${op.summary}\n`)
  if (op.description) parts.push(`${op.description}\n`)

  if (op.security?.length) parts.push('**Security**' + jsonBlock(op.security))
  if (op.servers?.length) parts.push('**Operation servers**' + jsonBlock(op.servers))
  if (op.callbacks) parts.push('**Callbacks (documentation only)**' + jsonBlock(op.callbacks))

  const params = paramTable(op.parameters)
  if (params) parts.push(`**Parameters:**${params}\n`)

  for (const param of op.parameters) {
    const block = examples(code(param.name), param)
    if (block) parts.push(block)
  }
  const body = requestBodyBlock(op)
  if (body) parts.push(body)

  parts.push(`**Responses:**${responsesTable(op)}\n`)
  return parts.join('\n')
}

/**
 * GitHub-style anchor slug with Unicode support, so CJK headings get a real
 * link instead of `#`. Duplicates receive a numeric suffix, matching how
 * GitHub disambiguates repeated headings.
 */
function createSlugger(): (text: string) => string {
  const counts = new Map<string, number>()
  return (text: string) => {
    const base =
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]+/gu, '')
        .trim()
        .replace(/\s+/g, '-') || 'section'
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen}`
  }
}


/** Generate the Markdown document for the given ApiDoc. */
export function generateMarkdown(apiDoc: ApiDoc, groupBy: 'tag' | 'path'): string {
  const groups = groupOperations(apiDoc.operations, groupBy)
  const slug = createSlugger()
  // Reserve the table-of-contents heading so a tag named 'Contents' links to
  // its own heading instead of the TOC.
  slug('Contents')
  // Assign anchors from the same slugger used for the headings so the table
  // of contents always links to an existing heading.
  const anchors = new Map<string, string>()
  for (const group of groups) anchors.set(group.name, slug(group.name))

  const lines: string[] = []
  lines.push(`# ${apiDoc.info.title}`)
  lines.push('')
  if (apiDoc.info.description) {
    lines.push(apiDoc.info.description)
    lines.push('')
  }
  lines.push(`*Total ${apiDoc.stats.total} · Public ${apiDoc.stats.public} · Protected ${apiDoc.stats.protected}*`)
  lines.push('')
  lines.push(`Base URL: \`${code(apiDoc.baseUrl)}\``)
  lines.push('')

  // Table of contents
  lines.push('## Contents')
  lines.push('')
  for (const group of groups) {
    lines.push(`- [${linkLabel(group.name)}](#${anchors.get(group.name)})`)
  }
  lines.push('')

  for (const group of groups) {
    lines.push(`## ${group.name}`)
    lines.push('')
    for (const op of group.operations) {
      lines.push(renderOperation(op))
    }
  }

  if (apiDoc.servers?.length) lines.push('## Servers', jsonBlock(apiDoc.servers))
  if (apiDoc.securitySchemes) lines.push('## Security schemes', jsonBlock(apiDoc.securitySchemes))
  if (apiDoc.schemas) {
    lines.push('## Schemas', '')
    for (const [name, schema] of Object.entries(apiDoc.schemas)) lines.push('### ' + code(name), jsonBlock(schema))
  }
  if (apiDoc.webhooks) lines.push('## Webhooks (documentation only)', jsonBlock(apiDoc.webhooks))

  return lines.join('\n')
}
