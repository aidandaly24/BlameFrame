// Deliberately tiny, disposable checkout. All state belongs to the page.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
const html = readFileSync(new URL('./index.html',import.meta.url))
createServer((req,res)=>{
  if(req.url!=='/') return res.writeHead(404).end()
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
  res.end(html)
}).listen(Number(process.env.PORT||4173),'127.0.0.1')
