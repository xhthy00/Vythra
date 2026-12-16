import { createServer } from 'node:http'
import { strict as assert } from 'node:assert'

export async function verifyTurn(page, cwd) {
  const key = 'local-' + crypto.randomUUID()
  const marker = 'reply-' + crypto.randomUUID()
  let turns = 0
  const server = createServer(async (req,res) => {
    if (req.headers.authorization !== 'Bearer '+key || !req.url.endsWith('/chat/completions')) {
      res.writeHead(401).end()
      return
    }
    let body = ''
    for await (const part of req) body += part
    const request = JSON.parse(body)
    const base = {id:'chat-test',model:request.model,created:Math.floor(Date.now()/1000)}
    if (!request.stream) {
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}))
      return
    }
    turns++
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for (const content of [marker.slice(0,8),marker.slice(8),'']) {
      const delta = content ? {role:'assistant',content} : {}
      const chunk = {...base,object:'chat.completion.chunk',choices:[{index:0,delta,finish_reason:content ? null : 'stop'}]}
      res.write('data: '+JSON.stringify(chunk)+'\n\n')
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try {
    await page.locator('input[value^="https://api.deepseek.com"]').fill('http://127.0.0.1:'+server.address().port+'/v1')
    await page.getByPlaceholder('输入你的 API Key').fill(key)
    const toggle = page.locator('div.w-7.h-4.rounded-full.cursor-pointer').first()
    if (!(await toggle.getAttribute('class')).includes('bg-primary')) await toggle.click()
    await page.getByText(/1\/18/).first().waitFor({timeout:60000})
    await page.getByTestId('model-setup').waitFor({state:'detached',timeout:60000})
    await page.keyboard.press('Escape')
    await page.getByPlaceholder('输入你的 API Key').waitFor({state:'hidden'})
    await page.getByText('DeepSeek V4 Flash',{exact:true}).first().waitFor({timeout:60000})
    const response = await page.evaluate(cwd=>window.electron.cowork.startSession({
      submissionId:crypto.randomUUID(),prompt:'Say hello.',title:'Local verification',modelOverride:'deepseek/deepseek-v4-flash',cwd
    }),cwd)
    assert(response.success,response.error || 'Session start failed')
    const id = response.session?.id || response.sessionId
    assert(id,'Missing session ID')
    for (let i=0;i<60;i++) {
      const data = await page.evaluate(id=>window.electron.cowork.getSession(id),id)
      if (turns && JSON.stringify(data.session?.messages).includes(marker)) {
        console.log('Local streaming completion retrieved from session',id)
        return {id,marker}
      }
      if (data.session?.status === 'error') throw Error(data.session.messages.at(-1)?.content?.slice(0,200) || 'failed turn')
      if (i%10===0) console.log('Waiting for completion',turns,data.session?.status,data.session?.messages?.at(-1)?.type)
      await page.waitForTimeout(1000)
    }
    throw Error('Streaming message missing from session')
  } finally {
    server.close()
    server.closeAllConnections()
  }
}



