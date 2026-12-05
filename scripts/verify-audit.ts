import { Database } from 'bun:sqlite'
import { sha256 } from '../server/store'
const db=new Database(process.env.DATABASE_PATH||'data/ajuri.sqlite',{readonly:true})
const events=db.query('SELECT * FROM events ORDER BY sequence').all() as {sequence:number;kind:string;payload:string;record_hash:string;previous_hash:string;event_hash:string}[]
let previous='0'.repeat(64)
for(const [sequence,e] of events.entries()) {
  if(e.sequence!==sequence||e.previous_hash!==previous||sha256(e.payload)!==e.record_hash||sha256(JSON.stringify(['ajuri:audit:v1','aurora-biblioteca',sequence,e.kind,e.record_hash]))!==e.event_hash)throw new Error(`Integridade inválida no evento ${sequence}`)
  if(JSON.parse(e.payload).previousHash!==previous)throw new Error(`Ligação inválida no payload ${sequence}`)
  previous=e.event_hash
}
console.log(`${events.length} eventos verificados; cadeia de hashes íntegra.`);db.close()
