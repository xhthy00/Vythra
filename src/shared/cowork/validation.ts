import { z } from 'zod'
const sessionId = z.uuid()
const turnId = z.uuid()
export const schema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('send'),
    skillId: z.string().min(1).max(160).optional(),
    providerId: z.uuid().optional(),
    agentId: z.union([z.literal('default'), z.uuid()]).optional(),
    sessionId,
    write: z.boolean().optional(),
    submissionId: z.uuid().optional(),
    workspace: z.string().max(1024),
    prompt: z.string().trim().min(1).max(12000),
  }),
  z.strictObject({
    type: z.literal('organize'),
    sessionId,
    action: z.enum(['pin', 'unpin', 'trash', 'restore', 'export']),
  }),
  z.strictObject({ type: z.literal('rename'), sessionId, title: z.string().trim().min(1).max(120) }),
  z.strictObject({ type: z.literal('stop'), sessionId, turnId }),
  z.strictObject({ type: z.literal('reveal'), sessionId, turnId, stepId: z.uuid() }),
  z.strictObject({
    type: z.literal('decide'),
    sessionId,
    turnId,
    decisionId: z.uuid().optional(),
    allow: z.boolean(),
  }),
])
