import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'

type Profile = { instructions: string; memory: string; projects: Record<string, string> }
function projectKey(path: string) {
  if (!path) return ''
  try {
    return createHash('sha256').update(realpathSync.native(path)).digest('hex')
  } catch {
    return ''
  }
}
export class Profiles {
  constructor(private data: string) {}
  home(agent: string) {
    return join(this.data, 'workspaces', agent)
  }
  private load(agent: string): Profile {
    const file = join(this.home(agent), 'profile.json')
    return existsSync(file)
      ? JSON.parse(readFileSync(file, 'utf8'))
      : { instructions: '', memory: '', projects: {} }
  }
  read(agent: string, workspace: string) {
    const p = this.load(agent)
    return {
      instructions: p.instructions,
      memory: p.memory,
      project: p.projects[projectKey(workspace)] ?? '',
    }
  }
  save(
    agent: string,
    workspace: string,
    data: { instructions: string; memory: string; project: string },
  ) {
    const key = projectKey(workspace)
    if (!key && data.project) throw Error('请先选择可用的项目目录')
    const { projects } = this.load(agent)
    if (key) {
      if (data.project) projects[key] = data.project
      else delete projects[key]
    }
    const home = this.home(agent)
    mkdirSync(home, { recursive: true })
    const temp = join(home, randomUUID() + '.tmp')
    writeFileSync(
      temp,
      JSON.stringify({ instructions: data.instructions, memory: data.memory, projects }),
      { flag: 'wx', mode: 0o600 },
    )
    renameSync(temp, join(home, 'profile.json'))
  }
}
