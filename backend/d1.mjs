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
  function validate(sql,params){
    if(typeof sql!=='string'||!Array.isArray(params)||params.length>100)throw new TypeError('Invalid query');
    // The REST schema specifies string parameters. Encode each typed value as JSON,
    // decode inside SQLite, preserving numbers/null/booleans and keeping values bound.
    if(!params.length)return {sql,params:[]};
    let quote=null,comment=null,count=0,converted='';
    for(let i=0;i<sql.length;i++){
      const c=sql[i],next=sql[i+1];
      if(comment){converted+=c;if(comment==='line'&&c==='\n')comment=null;else if(comment==='block'&&c==='*'&&next==='/'){converted+=next;i++;comment=null;}continue;}
      if(quote){
        converted+=c;
        if(c===quote){if(next===quote&&quote!==']'){converted+=next;i++;}else quote=null;}
        continue;
      }
      if(c==="'"||c==='"'||c==='`'||c==='['){quote=c==='['?']':c;converted+=c;continue;}
      if(c==='-'&&next==='-'){comment='line';converted+=c+next;i++;continue;}
      if(c==='/'&&next==='*'){comment='block';converted+=c+next;i++;continue;}
      if(c==='?'){
        if(/[0-9]/.test(next??''))throw new TypeError('Numbered parameters are unsupported');
        converted+="json_extract(?,'$')";count++;
      }else converted+=c;
    }
    if(count!==params.length)throw new TypeError('Invalid parameter count');
    const encoded=params.map(x=>{
      if(x!==null&&typeof x!=='string'&&typeof x!=='boolean'&&(typeof x!=='number'||!Number.isFinite(x)))throw new TypeError('Invalid parameter');
      return JSON.stringify(x);
    });
    return {sql:converted,params:encoded};
  }
  async function query(sql,params=[]){return request(validate(sql,params));}
  async function batch(statements){if(!Array.isArray(statements)||!statements.length)throw new TypeError('Invalid batch');return request({batch:statements.map(s=>validate(s.sql,s.params||[]))});}
  return Object.freeze({query,batch});
}
// Internal use only: callers must supply fixed SQL and bound values.
// Do not expose a generic SQL endpoint. Authorization and atomic bookings are separate layers.
