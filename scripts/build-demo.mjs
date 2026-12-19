/**
 * Generate the Pages preview with the shipped renderer. Run after npm run build.
 * No example service is started and no endpoints are contacted.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { generateApiDocs } from '../dist/index.js'
import { libraryRoutes } from '../example/library-routes.mjs'

const docs = await generateApiDocs(libraryRoutes, {
  title: 'Library API',
  description: 'Read-only preview of the Library API. To try local requests, run node example/try-it.mjs after building the repository.',
  baseUrl: 'https://library.example',
  formats: { html: true },
  htmlTryIt: false,
})
if (!docs.html || docs.warnings.length) throw new Error('Invalid preview: ' + docs.warnings.join('; '))

if (/\bfetch\s*\(|id="request"/.test(docs.html)) throw new Error('The public demo must be read-only.')

const output = new URL('../website/example.html', import.meta.url)
if (process.argv.includes('--check')) {
  if (await readFile(output, 'utf8') !== docs.html) {
    throw new Error('Outdated preview. Run npm run build && node scripts/build-demo.mjs.')
  }
} else {
  await writeFile(output, docs.html)
}
