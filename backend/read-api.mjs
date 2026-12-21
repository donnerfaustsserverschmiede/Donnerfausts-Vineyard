import {assertReadTable} from './access.mjs';
export function createReadApi(db,auth){
 return async function read({token,table,limit=100,offset=0}){
  const actor=await auth.actor(token);
  if(!actor||actor.must_change_password)throw new Error('Anmeldung erforderlich.');
  assertReadTable(actor,table);
  if(!Number.isSafeInteger(limit)||limit<1||limit>200||!Number.isSafeInteger(offset)||offset<0)throw new Error('Ungültige Seitengröße.');
  // Table identifiers are restricted by the explicit access policy.
  const result=await db.query('SELECT * FROM '+table+' LIMIT ? OFFSET ?',[limit,offset]);
  return result[0]?.results||[];
 };
}
