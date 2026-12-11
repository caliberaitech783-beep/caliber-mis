// The version of the code whose output is kept (review of Stage 2, 4 Dec 2026).
//
// The pieces in mis_report_kept are finished tables (OT colours, register lines, the Manpower views) built by the rule
// code of their day, and they outlive a release: before Stage 2 every release emptied memory, so new rules always took
// effect at once. Each kept piece's key in the database therefore holds this version, a hash of the files the build runs
// (followed through their relative imports) and of the files that read its inputs. A release that changes any of them
// builds its pieces again; one that changes none of them finds the pieces the last release built.
//
// follow: entry files whose relative imports are followed. plain: files hashed alone (their imports are not followed).
// A file that cannot be read gives this process a version of its own, so nothing another process kept is ever used.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

// The four relative forms: an import or export with "from", a bare import, and import() of a path that starts with ./ or ../
const RELATIVE=/(?:import|export)\s[^'"`;]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g;
const UNREAD='unread-'+process.pid+'-'+Date.now().toString(36);
const toPath=entry=>entry instanceof URL||String(entry).startsWith('file:')?fileURLToPath(entry):path.resolve(String(entry));

export function codeVersion({follow=[],plain=[],root=process.cwd()}={}){
 const texts=new Map();
 const read=file=>{const text=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');texts.set(file,text);return text;};
 const walk=file=>{
  if(texts.has(file))return;
  const text=read(file);
  for(const match of text.matchAll(RELATIVE)){
   const target=path.resolve(path.dirname(file),match[1]||match[2]||match[3]);
   // A path that is not there is not code that runs (an import named in a comment): it is left out, not a failure.
   if(fs.existsSync(target))walk(target);
  }
 };
 try{
  for(const entry of follow)walk(toPath(entry));
  for(const entry of plain){const file=toPath(entry);if(!texts.has(file))read(file);}
 }catch{return {version:UNREAD,files:[]};}
 const base=toPath(root);
 const files=[...texts].map(([file,text])=>[path.relative(base,file).split(path.sep).join('/'),text]).sort(([a],[b])=>a<b?-1:a>b?1:0);
 const hash=createHash('sha256');
 for(const [file,text] of files)hash.update(file+'\u0000'+text+'\u0000');
 return {version:hash.digest('hex').slice(0,16),files:files.map(([file])=>file)};
}
