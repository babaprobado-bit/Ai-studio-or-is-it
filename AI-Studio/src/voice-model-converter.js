import { gzipSync, unzipSync } from 'fflate';
function textAt(target,offset,length,value){
 const bytes=new TextEncoder().encode(String(value));target.set(bytes.subarray(0,length),offset);
}
function octalAt(target,offset,length,value){
 textAt(target,offset,length,Math.max(0,Number(value)||0).toString(8).padStart(length-1,'0')+'\0');
}
function headerFor(name,size){
 const header=new Uint8Array(512);let file=name,prefix='';
 if(new TextEncoder().encode(file).length>100){
  const slash=file.lastIndexOf('/');
  if(slash<1||slash>155||new TextEncoder().encode(file.slice(slash+1)).length>100)throw new Error('Desteklenmeyen model dosya yolu: '+file);
  prefix=file.slice(0,slash);file=file.slice(slash+1);
 }
 textAt(header,0,100,file);octalAt(header,100,8,0o644);octalAt(header,108,8,0);octalAt(header,116,8,0);
 octalAt(header,124,12,size);octalAt(header,136,12,0);header.fill(32,148,156);header[156]=48;
 textAt(header,257,6,'ustar\0');textAt(header,263,2,'00');textAt(header,265,32,'AI Studio');textAt(header,297,32,'AI Studio');textAt(header,345,155,prefix);
 let sum=0;for(const byte of header)sum+=byte;textAt(header,148,8,sum.toString(8).padStart(6,'0')+'\0 ');
 return header;
}
function join(parts){
 const result=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;
 for(const part of parts){result.set(part,offset);offset+=part.length;}return result;
}
function convert(buffer){
 const entries=unzipSync(new Uint8Array(buffer)),names=Object.keys(entries);
 const marker=names.find(name=>/(^|\/)am\/final\.mdl$/.test(name));
 if(!marker)throw new Error('ZIP içinde Vosk am/final.mdl modeli bulunamadı.');
 const root=marker.slice(0,-'/am/final.mdl'.length),prefix=root?root+'/':'';
 const parts=[];let count=0;
 for(const name of names){
  if(prefix&&!name.startsWith(prefix))continue;
  const relative=prefix?name.slice(prefix.length):name;
  if(!relative||relative.endsWith('/'))continue;
  const bytes=entries[name];if(!(bytes instanceof Uint8Array)||!bytes.length)continue;
  parts.push(headerFor('model/'+relative,bytes.length),bytes);
  const padding=(512-(bytes.length%512))%512;if(padding)parts.push(new Uint8Array(padding));
  count++;
 }
 if(count<5)throw new Error('Vosk ZIP arşivinde yeterli model dosyası bulunamadı.');
 parts.push(new Uint8Array(1024));return gzipSync(join(parts),{level:6});
}
self.onmessage=({data})=>{
 if(data?.type!=='convert'||!(data.buffer instanceof ArrayBuffer))return;
 try{const result=convert(data.buffer);self.postMessage({type:'complete',buffer:result.buffer},[result.buffer]);}
 catch(error){self.postMessage({type:'error',message:String(error?.message||error)});}
};
