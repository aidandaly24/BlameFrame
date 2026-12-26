// The CI driver plays the role of an agent. It inspects accessibility snapshots
// and uses the actual Playwright CLI. Only the recording is passed to make.
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { chromium } from 'playwright'

export async function recordCheckout(path) {
  const html = await readFile(new URL('./index.html', import.meta.url))
  const cwd = await mkdtemp(join(tmpdir(), 'checkout-'))
  const session = '-s=bag' + process.pid
  const server = createServer((req, res) => {
    res.writeHead(200, {'content-type':'text/html; charset=utf-8'})
    res.end(html)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const cli = async (...args) => {
    const { stdout } = await promisify(execFile)(process.execPath,
      [resolve('rebreak/cli.mjs'), 'record', resolve(path), '--', session, ...args], {
        cwd, timeout: 30000,
        env: { ...process.env, PLAYWRIGHT_MCP_EXECUTABLE_PATH: chromium.executablePath(), PWTEST_CLI_GLOBAL_CONFIG: cwd },
      })
    return stdout
  }
  async function interact(label, value) {
    const snapshot = await cli('snapshot')
    const line = snapshot.split('\n').find(row => row.includes((value ? 'textbox' : 'button') + ' "' + label + '"'))
    const ref = line?.match(/\[ref=(e\d+)\]/)?.[1]
    if (!ref) throw Error('Missing control ' + label + ' in ' + snapshot.slice(-1200))
    await (value ? cli('fill', ref, value) : cli('click', ref))
  }
  try {
    await cli('open', 'http://127.0.0.1:' + server.address().port + '/', '--browser=chromium')
    await interact('Shipping')
    await interact('Done')
    await interact('Gift note')
    await interact('Gift message', 'For Sam')
    await interact('Done')
    await interact('Remove')
    await interact('Undo')
    await interact('Returns')
    await interact('Done')
    console.log('Recorded live Playwright CLI session at ' + path)
  } finally {
    try { await cli('close') } finally {
      server.close()
      await rm(cwd, { recursive: true, force: true })
    }
  }
}
