import fs from 'node:fs'
import path from 'node:path'

const frontendDir = path.resolve(import.meta.dirname, '..')
const repoRoot = path.resolve(frontendDir, '..')
const sourceRoot = path.join(frontendDir, 'node_modules', 'solid-js', 'skills')
const targetRoot = path.join(repoRoot, '.agents', 'skills')

if (!fs.existsSync(sourceRoot)) {
  process.exit(0)
}

fs.mkdirSync(targetRoot, { recursive: true })

for (const entry of fs.readdirSync(sourceRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) {
    continue
  }

  const sourcePath = path.join(sourceRoot, entry.name)
  if (!fs.existsSync(path.join(sourcePath, 'SKILL.md'))) {
    continue
  }

  const targetPath = path.join(targetRoot, entry.name)
  fs.rmSync(targetPath, { recursive: true, force: true })
  fs.cpSync(sourcePath, targetPath, { recursive: true, dereference: true })
}
