import typescript from '@rollup/plugin-typescript'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import dts from 'rollup-plugin-dts'

// Runtime deps resolved from the consumer's node_modules; Node built-ins stay external.
const external = ['yaml', 'zod-to-json-schema', 'fs', 'path', /^node:/]

const config = [
  // ESM bundle — single file
  {
    input: 'src/index.ts',
    output: {
      file: 'dist/index.js',
      format: 'es',
      sourcemap: true,
    },
    plugins: [
      nodeResolve({ extensions: ['.ts', '.js'] }),
      commonjs(),
      // tsconfig disables sourcemaps (tests don't need them); the published
      // bundle does, so enable it here instead of shipping an empty map.
      typescript({ tsconfig: './tsconfig.json', sourceMap: true }),
    ],
    external,
  },
  // Type declarations — single bundled .d.ts
  {
    input: 'src/index.ts',
    output: { file: 'dist/index.d.ts', format: 'es' },
    plugins: [dts({ tsconfig: './tsconfig.build.json', respectExternal: true })],
    external,
  },
]

export default config
