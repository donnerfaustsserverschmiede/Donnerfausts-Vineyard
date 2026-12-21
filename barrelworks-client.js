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
   return {data:result.data,count:result.count??null,error:null};
  }catch{return {data:null,error:{message:'Verbindung zum Barrelworks-Server fehlgeschlagen.'}};}
 }
 const rpc=(name,params={})=>request('rpc',{name,params},!['vineyard_order_products','vineyard_create_order_v2','vineyard_public_order','vineyard_public_invoice','vineyard_check_employee_password'].includes(name));
 class Query{
  constructor(table){this.params={table,select:'*',filters:[],order:[],limit:500};this.action='read';this.payload=null;}
  select(select='*',options={}){this.params.select=select;this.params.count=options.count==='exact';this.params.head=!!options.head;return this;}
  filter(column,op,value){this.params.filters.push({column,op,value});return this;}
  eq(c,v){return this.filter(c,'eq',v);}
  neq(c,v){return this.filter(c,'neq',v);}
  gt(c,v){return this.filter(c,'gt',v);}
  in(c,v){return this.filter(c,'in',v);}
  like(c,v){return this.filter(c,'like',v);}
  order(column,{ascending=true}={}){this.params.order.push({column,ascending});return this;}
  limit(n){this.params.limit=n;return this;}
  single(){this.params.single='one';return this;}
  maybeSingle(){this.params.single='maybe';return this;}
  insert(p){this.action='create';this.payload=p;return this;}
  update(p){this.action='update';this.payload=p;return this;}
  delete(){this.action='delete';return this;}
  then(resolve,reject){return this.execute().then(resolve,reject);}
  async execute(){
   const p=this.params;
   if(this.action==='read'){
    const first=await request('read',p);
    if(first.error||p.single||p.head||p.limit!==500||!Array.isArray(first.data))return first;
    // Page through larger lists without an unbounded server response.
    const all=[...first.data];
    for(let offset=500;all.length===offset&&offset<5000;offset+=500){
     const next=await request('read',{...p,offset});if(next.error)return next;
     all.push(...next.data);if(next.data.length<500)break;
    }
    return {...first,data:all};
   }
   const key=p.filters.find(f=>f.column==='id'&&f.op==='eq')?.value;
   if(this.action!=='create'&&!key)return {data:null,error:{message:'Datensatz-ID erforderlich.'}};
   const value=this.payload??{};
   if(p.table==='vineyard_inventory'){
    if(this.action==='delete')return rpc('vineyard_delete_inventory',{p_inventory_id:key});
    if(this.action==='update'&&!Object.hasOwn(value,'item_name'))return rpc('barrelworks_inventory_meta',{id:key,item:value});
    return rpc('barrelworks_save_inventory',{id:key??null,item:value});
   }
   if(p.table==='vineyard_customers')return rpc('barrelworks_manage_customer',{id:key??null,action:this.action==='update'&&Object.hasOwn(value,'active')?'toggle':this.action,customer:value});
   if(p.table==='vineyard_cashbook')return rpc('barrelworks_manage_cash',{id:key??null,action:this.action,booking:value});
   return {data:null,error:{message:'Nicht unterstützte Schreiboperation.'}};
  }
 }
 window.barrelworksClient=Object.freeze({rpc,read:params=>request('read',params),from:table=>new Query(table)});
})();
