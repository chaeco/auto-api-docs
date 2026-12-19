/** Run from the repository root after building the package. */
import { marker, startFixture } from './fixture.mjs'

const fixture = await startFixture()
console.log('Open ' + fixture.baseUrl + '/ (interactive) or /reference (read only).')
console.log('Synthetic bearer value: ' + marker + '. Stop with Ctrl+C to discard the book.')
process.once('SIGINT', fixture.close)
process.once('SIGTERM', fixture.close)
