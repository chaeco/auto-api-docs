/**
 * Markdown documentation generator.
 * Markdown 文档生成器。
 */

import type { ApiDoc, ApiOperation, ApiParam } from './types'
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

function requestBodyBlock(op: ApiOperation): string {
  if (!op.requestBody) return ''
  const mediaType = Object.keys(op.requestBody.content)[0] ?? 'application/json'
  const schema = op.requestBody.content[mediaType]?.schema
  const body = schema ? JSON.stringify(schema, null, 2) : '{}'
  const description = op.requestBody.description ? `\n*${op.requestBody.description}*\n` : ''
  const required = op.requestBody.required ? '' : ' *(optional)*'
  return `${description}\n**Request body**${required} (\`${code(mediaType)}\`):\n\n\`\`\`json\n${body}\n\`\`\`\n`
}

function responsesTable(op: ApiOperation): string {
  const rows = op.responses
    .map(r => {
      const content = r.content
      const mediaType = content ? Object.keys(content)[0] : undefined
      const schema = mediaType ? content![mediaType].schema : undefined
      const schemaCell = schema ? `\`${cell(schemaText(schema))}\`` : ''
      return `| ${cell(r.status)} | ${cell(r.description)} | ${schemaCell} |`
    })
    .join('\n')
  return `\n| Status | Description | Schema |\n| --- | --- | --- |\n${rows}\n`
}

function renderOperation(op: ApiOperation): string {
  const parts: string[] = []
  const deprecated = op.deprecated ? ' ~~(deprecated)~~' : ''
  const auth = op.requiresAuth ? ' 🔒' : ''
  parts.push(`#### \`${code(op.method)} ${code(op.path)}\`${deprecated}${auth}\n`)

  if (op.summary !== `${op.method} ${op.path}`) parts.push(`> ${op.summary}\n`)
  if (op.description) parts.push(`${op.description}\n`)

  const params = paramTable(op.parameters)
  if (params) parts.push(`**Parameters:**${params}\n`)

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

  return lines.join('\n')
}
