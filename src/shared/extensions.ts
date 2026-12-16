import { z } from 'zod'
const name = z.string().trim().min(1).max(48)
const text = z.string().max(4000)
const id = z.uuid()
const identity = {
  name,
  providerId: z.union([id, z.literal('')]).optional(),
  avatar: z.enum(['助手', '研发', '写作', '分析', '设计']).optional(),
}
const action = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('list') }),
  z.strictObject({ type: z.literal('create'), ...identity }),
  z.strictObject({ type: z.literal('remove') }),
  z.strictObject({
    type: z.literal('profile'),
    ...identity,
    instructions: text,
    memory: text,
    project: text,
  }),
  z.strictObject({ type: z.literal('import') }),
  z.strictObject({ type: z.literal('skill'), id: z.string().max(160), enabled: z.boolean() }),
  z.strictObject({ type: z.literal('uninstall'), id: z.string().max(160) }),
  z.strictObject({
    type: z.literal('add'),
    url: z.string().trim().max(512),
    token: z
      .string()
      .trim()
      .max(4096)
      .regex(/^[!-~]*$/),
  }),
  z.strictObject({ type: z.literal('refresh'), id }),
  z.strictObject({ type: z.literal('disconnect'), id }),
  z.strictObject({
    type: z.literal('tools'),
    id,
    tools: z.array(id).min(1).max(128),
    enabled: z.boolean(),
  }),
  z.strictObject({ type: z.literal('tool'), id, tool: id, enabled: z.boolean() }),
])
export const extensionRequest = z.strictObject({
  agent: z.union([id, z.literal('default')]),
  workspace: z.string().max(1024),
  action,
})
export type ExtensionRequest = z.infer<typeof extensionRequest>
export type Agent = { id: string; name: string; providerId: string; avatar: string }
export type Tool = {
  id: string
  name: string
  description: string
  inputSchema: Record<string, unknown>
  enabled: boolean
}
export type Panel = {
  agents: Agent[]
  agent: string
  instructions: string
  memory: string
  project: string
  skills: { id: string; name: string; source: string; body: string; enabled: boolean }[]
  servers: { id: string; url: string; tools: Tool[]; error: string }[]
}
