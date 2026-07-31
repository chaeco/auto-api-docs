/**
 * Markdown documentation generator.
 * Markdown 文档生成器。
 */

import type { ApiDoc, ApiOperation, ApiParam } from './types.js'
import { groupOperations } from './group-routes.js'

function schemaText(schema: Record<string, unknown>): string {
  try {
    return JSON.stringify(schema)
  } catch {
    return String(schema)
  }
}

function paramTable(parameters: ApiParam[]): string {
  if (parameters.length === 0) return ''
  const rows = parameters
    .map(
      p =>
        `| ${p.name} | ${p.in} | ${p.required ? 'Yes' : 'No'} | ${p.description ?? ''} | \`${schemaText(p.schema)}\` |`,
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
  return `${description}\n**Request body**${required} (\`${mediaType}\`):\n\n\`\`\`json\n${body}\n\`\`\`\n`
}

function responsesTable(op: ApiOperation): string {
  const rows = op.responses
    .map(r => {
      const content = r.content
      const mediaType = content ? Object.keys(content)[0] : undefined
      const schema = mediaType ? content![mediaType].schema : undefined
      const schemaCell = schema ? `\`${schemaText(schema)}\`` : ''
      return `| ${r.status} | ${r.description} | ${schemaCell} |`
    })
    .join('\n')
  return `\n| Status | Description | Schema |\n| --- | --- | --- |\n${rows}\n`
}

function methodHeading(op: ApiOperation): string {
  const deprecated = op.deprecated ? ' ~~(deprecated)~~' : ''
  const auth = op.requiresAuth ? ' 🔒' : ''
  return `#### \`${op.method} ${op.path}\`${deprecated}${auth}\n`
}

function renderOperation(op: ApiOperation): string {
  const parts: string[] = [methodHeading(op)]

  if (op.summary !== `${op.method} ${op.path}`) parts.push(`> ${op.summary}\n`)
  if (op.description) parts.push(`${op.description}\n`)

  const params = paramTable(op.parameters)
  if (params) parts.push(`**Parameters:**${params}\n`)

  const body = requestBodyBlock(op)
  if (body) parts.push(body)

  parts.push(`**Responses:**${responsesTable(op)}\n`)
  return parts.join('\n')
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** Generate the Markdown document for the given ApiDoc. */
export function generateMarkdown(
  apiDoc: ApiDoc,
  groupBy: 'tag' | 'path',
): string {
  const groups = groupOperations(apiDoc.operations, groupBy)
  const lines: string[] = []

  lines.push(`# ${apiDoc.info.title}`)
  lines.push('')
  if (apiDoc.info.description) {
    lines.push(apiDoc.info.description)
    lines.push('')
  }
  lines.push(`*Total ${apiDoc.stats.total} · Public ${apiDoc.stats.public} · Protected ${apiDoc.stats.protected}*`)
  lines.push('')
  lines.push(`Base URL: \`${apiDoc.baseUrl}\``)
  lines.push('')

  // Table of contents
  lines.push('## Contents')
  lines.push('')
  for (const group of groups) {
    lines.push(`- [${group.name}](#${slugify(group.name)})`)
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
