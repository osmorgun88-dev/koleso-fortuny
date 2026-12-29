set -eu
cd koleso-fortuny-site
for f in server.js public/*.js; do node --check "$f"; done
export DATA_DIR=$(mktemp -d)
export PORT=35179 ADMIN_PASSWORD="$(openssl rand -hex 24)"
node server.js &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 1
curl -fsS http://127.0.0.1:35179/admin | grep -q 'Участники'
test "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:35179/api/admin/data)" = 401
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
const url='http://127.0.0.1:35179/api/'
const headers={'Content-Type':'application/json'}
async function send(path,method='GET',body){
 const res=await fetch(url+path,{method,headers,body:JSON.stringify(body)})
 assert.equal(res.status,200)
 if(res.headers.has('set-cookie'))headers.cookie=res.headers.get('set-cookie').split(';')[0]
 return res.json()
}
await send('admin/login','POST',{password:process.env.ADMIN_PASSWORD})
const rows=Array.from({length:500},(_,i)=>({name:'Тест '+i,enabled:true}))
const {rev}=await send('admin/list','PUT',{rows,rev:0})
assert.deepEqual((await send('admin/data')).rows,rows)
const {winner}=await send('spin','POST',{rev})
assert.equal(winner.name,rows[winner.num-1].name)
delete headers.cookie
assert.ok(!JSON.stringify(await send('config')).includes('Тест '))
JS
