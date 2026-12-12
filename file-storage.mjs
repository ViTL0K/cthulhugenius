// The existing D1 chunk store is shared by room attachments and independent worlds.
export function fileChunks(db,path,bytes,requireWorldFile=false){
 const statements=[];
 for(let offset=0;offset<bytes.byteLength;offset+=262144)statements.push(requireWorldFile?db.prepare('INSERT INTO migration_file_chunks(path,part,bytes) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM world_files WHERE path=?)').bind(path,offset/262144,bytes.slice(offset,offset+262144),path):db.prepare('INSERT INTO migration_file_chunks(path,part,bytes) VALUES(?,?,?)').bind(path,offset/262144,bytes.slice(offset,offset+262144)));
 return statements;
}
export async function readChunkedFile(db,path,type){
 const {results}=await db.prepare('SELECT bytes FROM migration_file_chunks WHERE path=? ORDER BY part').bind(path).all();
 const parts=results.map(row=>new Uint8Array(row.bytes)),bytes=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));
 let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
 return new Response(bytes,{headers:{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
