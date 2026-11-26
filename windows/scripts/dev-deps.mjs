// Roda antes de `npm run dev`. Alguns npm (11+, ou com ignore-scripts) não rodam os scripts de
// instalação das dependências; sem eles faltam o binário do Electron e a permissão de execução
// do spawn-helper do node-pty (macOS/Linux), e os painéis não abrem.
import { chmodSync, existsSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', 'node_modules')

const electron = join(root, 'electron')
if (existsSync(electron) && !existsSync(join(electron, 'path.txt'))) {
  console.log('dev-deps: baixando o binário do Electron…')
  execFileSync(process.execPath, [join(electron, 'install.js')], { stdio: 'inherit' })
}

if (process.platform !== 'win32') {
  const prebuilds = join(root, 'node-pty', 'prebuilds')
  const dirs = existsSync(prebuilds) ? readdirSync(prebuilds).map((d) => join(prebuilds, d)) : []
  for (const dir of [join(root, 'node-pty', 'build', 'Release'), ...dirs]) {
    const helper = join(dir, 'spawn-helper')
    if (existsSync(helper) && (statSync(helper).mode & 0o111) === 0) {
      chmodSync(helper, 0o755)
      console.log(`dev-deps: spawn-helper executável em ${dir}`)
    }
  }
}
