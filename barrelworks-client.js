/* Same-origin D1 backend client; never connects to the legacy database. */
(function(){
 async function request(path,body,authenticated=true){
  try{
   const token=authenticated?sessionStorage.getItem('vineyard_employee_session'):'';
   const headers={'Content-Type':'application/json'};
   if(token)headers.Authorization='Bearer '+token;
   const response=await fetch('/api/'+path,{method:'POST',headers,body:JSON.stringify(body),credentials:'same-origin',cache:'no-store'});
   const result=await response.json();
   if(!response.ok||result.error)return {data:null,error:{message:result.error?.message||'Anfrage fehlgeschlagen.'}};
   return {data:result.data,error:null};
  }catch{return {data:null,error:{message:'Verbindung zum Barrelworks-Server fehlgeschlagen.'}};}
 }
 window.barrelworksClient=Object.freeze({
  rpc:(name,params={})=>request('rpc',{name,params},!['vineyard_order_products','vineyard_create_order_v2','vineyard_public_order','vineyard_public_invoice','vineyard_check_employee_password'].includes(name)),
  read:params=>request('read',params)
 });
})();
