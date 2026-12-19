// Node 24. Bind loopback only. Terminate TLS and rate-limit at the deployment ingress.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DataSemanticHost, readConfig, SemanticError } from '../src/main/libs/dsh/dataSemantic.ts'

async function authorize(policyFile, digest) {
  const policy = JSON.parse(await readFile(policyFile, 'utf8'))
  const matches = policy.grants.filter(row => row.sha256 === digest)
  const row = matches[0]
  if (matches.length !== 1 || !row.user || !row.policy || !(Date.parse(row.expires) > Date.now())) return null
  return row
}

export function createGateway(policyFile) {
  const sessions = new Map()
  const inflight = new Set()
  const server = createServer({ requestTimeout: 15000 }, async (req, res) => {
    const send = (status, value = { ok: false }) => {
      if (!res.destroyed) res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))
    }
    const match = /^\/api\/v1\/(discover|resolve|query)$/.exec(req.url)
    const listing = req.method === 'GET' && req.url === '/api/v1/datasets'
    if (!listing && (req.method !== 'POST' || !match)) return send(404)
    const token = /^Bearer ([!-~]{32,512})$/.exec(req.headers.authorization ?? '')?.[1]
    if (!token) return send(401)
    const digest = createHash('sha256').update(token).digest('hex')
    let key
    const abort = new AbortController()
    res.on('close', () => abort.abort())
    try {
      const grant = await authorize(policyFile, digest)
      if (!grant) return send(403)
      if (listing) {
        const config = await readConfig(resolve(dirname(policyFile), grant.file))
        if (config.gateway || config.token === token || config.policy !== grant.policy) return send(403)
        const { bundle_id, manifest_hash, model, policy, scope } = config
        return send(200, { datasets: [{ bundle_id, manifest_hash, model, policy, scope }] })
      }
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 16384) return send(413)
      }
      const body = JSON.parse(raw)
      if (!/^[0-9a-f-]{36}$/.test(body.session)) return send(400)
      const file = resolve(dirname(policyFile), grant.file)
      const config = await readConfig(file)
      if (config.gateway || config.token === token || config.policy !== grant.policy || body.policy !== grant.policy) return send(403)
      if (config.bundle_id !== body.bundle_id || config.manifest_hash !== body.manifest_hash || config.model !== body.model) return send(409)
      const fingerprint = createHash('sha256').update(JSON.stringify([grant, config])).digest('hex')
      const id = fingerprint + ':' + body.session
      if (inflight.has(id) || inflight.size >= 32) return send(429)
      key = id
      inflight.add(id)
      for (const [k, state] of sessions) {
        if (state.until < Date.now() && !inflight.has(k)) {
          state.host.revoke()
          sessions.delete(k)
        }
      }
      if (sessions.size >= 512 && !sessions.has(id)) return send(503)
      const host = sessions.get(id)?.host ?? new DataSemanticHost()
      sessions.set(id, { host, until: Date.now() + 900000 })
      const ticket = await host.bind(id, file)
      const result = await host.dispatch({ sessionId: id, grant: ticket, tool: 'semantic_' + match[1], args: body.args }, abort.signal)
      if (JSON.stringify(await authorize(policyFile, digest)) !== JSON.stringify(grant)) return send(403)
      send(200, { ok: true, bundle_id: config.bundle_id, manifest_hash: config.manifest_hash, result })
    } catch (e) {
      send(e instanceof SemanticError ? e.status : e instanceof SyntaxError ? 400 : 503)
    } finally {
      if (key) inflight.delete(key)
    }
  })
  server.on('close', () => {
    for (const { host } of sessions.values()) host.revoke()
    sessions.clear()
  })
  return server
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!process.argv[2]) throw new Error('Usage: node server.mjs grants.json [port]')
  createGateway(resolve(process.argv[2])).listen(Number(process.argv[3] || 8091), '127.0.0.1')
}
