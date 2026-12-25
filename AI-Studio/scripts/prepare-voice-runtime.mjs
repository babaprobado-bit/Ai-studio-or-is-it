import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchWithRetry } from './voice-runtime-fetch.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const pub=path.join(root,'public');
const vosk=path.join(pub,'vendor','vosk-browser');
const tts=path.join(pub,'voice','tts');
const ort=path.join(tts,'ort');
const commit='cf3cdfaaa54a9e8ec541081bb5c2e97c3d563db4';
const base='https://raw.githubusercontent.com/erkinemreta1/zerre-tts/'+commit;
async function fetchText(url){
 const response=await fetchWithRetry(url,{maxAttempts:5,baseDelayMs:500,maxDelayMs:5000});
 return response.text();
}
await mkdir(vosk,{recursive:true});
await mkdir(ort,{recursive:true});
await rm(path.join(pub,'voice','models'),{recursive:true,force:true});
await rm(path.join(tts,'model.onnx'),{force:true});
await cp(path.join(root,'node_modules','vosk-browser','dist','vosk.js'),path.join(vosk,'vosk.js'));
await cp(path.join(root,'node_modules','onnxruntime-web','dist'),ort,{recursive:true,force:true});
for(const name of ['worker.js','phonemize-tr.js','model.json','lexicon-tr.json']){
 await writeFile(path.join(tts,name),await fetchText(base+'/web/public/'+name),'utf8');
}
await writeFile(path.join(tts,'LICENSE'),await fetchText(base+'/LICENSE'),'utf8');
await writeFile(path.join(tts,'NOTICE'),await fetchText(base+'/NOTICE'),'utf8');
let worker=await readFile(path.join(tts,'worker.js'),'utf8');
const mirrors=`const CDNS = [
  "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/",
  "https://unpkg.com/onnxruntime-web@1.20.1/dist/",
];`;
if(!worker.includes(mirrors))throw new Error('Pinned Zerre worker CDN block changed.');
worker=worker.replace(mirrors,'const CDNS = ["./ort/"];');
if(!worker.includes('const VERSION = "8";'))throw new Error('Pinned Zerre cache version changed.');
worker=worker.replace('const VERSION = "8";','const VERSION = "9";\\nconst MODEL_SOURCE_URL = "https://huggingface.co/erkint/zerre-tts/resolve/8931db3/onnx/model-int8.onnx";');
if(!worker.includes('download("model.onnx", "Model yükleniyor")'))throw new Error('Pinned Zerre model download call changed.');
worker=worker.replace('download("model.onnx", "Model yükleniyor")','download(MODEL_SOURCE_URL, "Türkçe ses modeli indiriliyor")');
const oldBranch=`    } else if (data.type === "speak") {
      await speak(data);
    }`;
const newBranch=`    } else if (data.type === "speak") {
      await speak(data);
    } else if (data.type === "remove-model") {
      await caches.delete("zerre-tts-" + VERSION);
      session = null;
      postMessage({ type: "removed" });
    }`;
if(!worker.includes(oldBranch))throw new Error('Pinned Zerre message handler changed.');
worker=worker.replace(oldBranch,newBranch);
await writeFile(path.join(tts,'worker.js'),worker,'utf8');
await writeFile(path.join(vosk,'LICENSE.txt'),await fetchText('https://www.apache.org/licenses/LICENSE-2.0.txt'),'utf8');
await writeFile(path.join(vosk,'NOTICE'),await fetchText('https://raw.githubusercontent.com/ccoreilly/vosk-browser/4b8eb257503108d96819854d3984372903c2259e/NOTICE'),'utf8');
for(const file of [
 path.join(vosk,'vosk.js'),path.join(ort,'ort.wasm.min.js'),
 path.join(tts,'worker.js'),path.join(tts,'phonemize-tr.js'),
 path.join(tts,'model.json'),path.join(tts,'lexicon-tr.json')
]){
 const bytes=await readFile(file);if(!bytes.length)throw new Error('Empty voice runtime asset: '+file);
}
for(const file of [path.join(pub,'voice','models','vosk-model-small-tr-0.3.tar.gz'),path.join(tts,'model.onnx')]){
 try{await readFile(file);throw new Error('Speech model weights must not be bundled: '+file);}
 catch(error){if(error.code!=='ENOENT')throw error;}
}
process.stdout.write('Speech runtime ready. ASR and TTS model weights are downloaded only by the in-app controls.\\n');
