// Server-only transport. Never expose this module or its environment to clients.
export function createD1({accountId=process.env.CLOUDFLARE_ACCOUNT_ID,databaseId=process.env.CLOUDFLARE_DATABASE_ID,token=process.env.CLOUDFLARE_API_TOKEN,fetchImpl=globalThis.fetch}={}) {
  if (!/^[a-f0-9]{32}$/i.test(accountId || '') || !/^[a-f0-9-]{36}$/i.test(databaseId || '') || !token) throw new Error('D1 configuration missing or invalid');
  const url = 'https://api.cloudflare.com/client/v4/accounts/'+accountId+'/d1/database/'+databaseId+'/query';
  async function request(payload) {
    const response = await fetchImpl(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error('D1 request failed: HTTP '+response.status);
    const body=await response.json();
    if (!body.success || !Array.isArray(body.result) || body.result.some(r=>!r.success)) throw new Error('D1 query failed');
    return body.result;
  }
  function validate(sql,params){if(typeof sql!=='string'||!Array.isArray(params))throw new TypeError('Invalid query');return {sql,params:params.map(x=>x===null?null:typeof x==='boolean'?Number(x):x)};}
  async function query(sql,params=[]){return request(validate(sql,params));}
  async function batch(statements){if(!Array.isArray(statements)||!statements.length)throw new TypeError('Invalid batch');return request({batch:statements.map(s=>validate(s.sql,s.params||[]))});}
  return Object.freeze({query,batch});
}
// Internal use only: callers must supply fixed SQL and bound values.
// Do not expose a generic SQL endpoint. Authorization and atomic bookings are separate layers.
