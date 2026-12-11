// Reads the server's source for its audit lines: every place that hands the Audit Trail a set of details.
// For each one: the file, the line, the module (the screen's name on the Audit Trail) and the names of the details.
// test/audit-details.test.mjs holds every name it finds against the keep-list and the never-list of shared/audit-details.mjs.
import {readFileSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';

// Not audit lines of a screen: the writer's own rules.
const SKIPPED=new Set(['server/rules/audit-trail.mjs','shared/audit-details.mjs']);

// A route file whose audit helper is handed over by server.mjs (the helper there names the module).
// The file calls it as helper(req,{action,reference,details}).
export const WIRED_HELPERS=Object.freeze([
 {file:'server/routes/category-transfer.mjs',helper:'audit',module:'Machine Roster',register:'registerCategoryTransfer'},
 {file:'server/routes/equipment-master-otp.mjs',helper:'audit',module:'Equipment master',register:'registerEquipmentMasterOtp'},
 {file:'shared/equipment-aliases.mjs',helper:'audit',module:'Equipment master',register:'registerEquipmentAliases'},
 {file:'server/routes/equipment-create-express.mjs',helper:'auditEvent',module:'Equipment master',register:'registerEquipmentCreateExpress'},
 {file:'server/routes/vehicle-transfer-express.mjs',helper:'auditEvent',module:'Vehicle transfers',register:'registerVehicleTransferExpress'},
 {file:'server/routes/release-otp.mjs',helper:'audit',module:'Production release',register:'registerReleaseOtp'},
 {file:'server/routes/release-report.mjs',helper:'audit',module:'Production release',register:'registerReleaseReport'},
]);

// A module written as a name in the source instead of as words.
export const MODULE_NAMES=Object.freeze({SHEET_CHANGE_SOURCE:'Site Sheet vs Trip Card'});

export function sourceFiles(root){
 const files=[];
 const walk=dir=>{for(const name of readdirSync(dir).sort()){const full=path.join(dir,name);if(statSync(full).isDirectory())walk(full);else if(name.endsWith('.mjs'))files.push(full);}};
 walk(path.join(root,'server'));walk(path.join(root,'shared'));files.push(path.join(root,'server.mjs'));
 return files.map(full=>({full,file:path.relative(root,full).split(path.sep).join('/')})).filter(({file})=>!SKIPPED.has(file));
}

const OPEN={'{':'}','(':')','[':']'};
const BACKSLASH=String.fromCharCode(92);
// Where a "/" starts a regular expression and not a division: after one of these, or at the start.
const BEFORE_REGEX=new Set(['(',',','=',':','[','!','&','|','?','{','}',';','+','-','*','%','<','>','~','^']);

// Walks text from `from`, calling visit(index, char, depth) for code characters only: strings, template text,
// comments and regular expressions are passed over. Returns where it stopped.
function walkCode(text,from,visit){
 let depth=0,last='';
 for(let i=from;i<text.length;i++){
  const c=text[i],next=text[i+1];
  if(c==='/'&&next==='/'){const end=text.indexOf('\n',i);i=end<0?text.length:end;continue;}
  if(c==='/'&&next==='*'){const end=text.indexOf('*/',i+2);i=end<0?text.length:end+1;continue;}
  if(c==="'"||c==='"'){for(i++;i<text.length&&text[i]!==c;i++)if(text[i]===BACKSLASH)i++;last=c;continue;}
  if(c==='`'){i=templateEnd(text,i);last=c;continue;}
  if(c==='/'&&(last===''||BEFORE_REGEX.has(last))){
   let inClass=false;
   for(i++;i<text.length;i++){const r=text[i];if(r===BACKSLASH){i++;continue;}if(r==='[')inClass=true;else if(r===']')inClass=false;else if(r==='/'&&!inClass)break;else if(r==='\n')break;}
   last='/';continue;
  }
  if(OPEN[c])depth++;
  const stop=visit(i,c,depth);
  if(c==='}'||c===')'||c===']')depth--;
  if(stop)return i;
  if(!/\s/.test(c))last=c;
 }
 return text.length;
}
// The index of the backtick that closes the template literal opened at `start`.
function templateEnd(text,start){
 for(let i=start+1;i<text.length;i++){
  const c=text[i];
  if(c===BACKSLASH){i++;continue;}
  if(c==='`')return i;
  if(c==='$'&&text[i+1]==='{'){i=matchClose(text,i+1);}
 }
 return text.length;
}
// The index of the bracket that closes the one at `open`.
export function matchClose(text,open){
 return walkCode(text,open,(index,char,depth)=>depth===1&&index!==open&&char===OPEN[text[open]]);
}
// `text` with its comments taken out; strings, template text and regular expressions are copied as they are.
// A comment written beside a detail ("// only how many is kept") must not hide the detail's name.
export function withoutComments(text){
 let out='',last='';
 for(let i=0;i<text.length;i++){
  const c=text[i],next=text[i+1];
  if(c==='/'&&next==='/'){const end=text.indexOf('\n',i);i=(end<0?text.length:end)-1;continue;}
  if(c==='/'&&next==='*'){const end=text.indexOf('*/',i+2);i=end<0?text.length:end+1;out+=' ';continue;}
  if(c==="'"||c==='"'){let j=i+1;for(;j<text.length&&text[j]!==c;j++)if(text[j]===BACKSLASH)j++;out+=text.slice(i,j+1);i=j;last=c;continue;}
  if(c==='`'){const j=templateEnd(text,i);out+=text.slice(i,j+1);i=j;last=c;continue;}
  if(c==='/'&&(last===''||BEFORE_REGEX.has(last))){
   let j=i+1,inClass=false;
   for(;j<text.length;j++){const r=text[j];if(r===BACKSLASH){j++;continue;}if(r==='[')inClass=true;else if(r===']')inClass=false;else if(r==='/'&&!inClass)break;else if(r==='\n')break;}
   out+=text.slice(i,j+1);i=j;last='/';continue;
  }
  out+=c;
  if(!/\s/.test(c))last=c;
 }
 return out;
}
// The parts of `inner` between its top-level commas, without their comments.
export function splitTop(inner){
 const parts=[];let start=0;
 walkCode(inner,0,(index,char,depth)=>{
  // depth counts an opening bracket before the visit, so a comma outside every bracket is at depth 0.
  if(char===','&&depth===0){parts.push(inner.slice(start,index));start=index+1;}
  return false;
 });
 parts.push(inner.slice(start));
 return parts.map(part=>withoutComments(part).trim()).filter(Boolean);
}
// The properties of an object written in the source: [{key, value, spread, shorthand}].
export function objectProps(objectText){
 const inner=objectText.trim().replace(/^\{/,'').replace(/\}$/,'');
 return splitTop(inner).map(part=>{
  if(part.startsWith('...'))return {key:'',value:part.slice(3).trim(),spread:true};
  let colon=-1;
  walkCode(part,0,(index,char,depth)=>{if(char===':'&&depth===0){colon=index;return true;}return false;});
  if(colon<0)return {key:part.replace(/=.*$/s,'').trim(),value:part,shorthand:true};
  return {key:part.slice(0,colon).trim().replace(/^['"`]|['"`]$/g,''),value:part.slice(colon+1).trim()};
 });
}
const lineOf=(text,index)=>text.slice(0,index).split('\n').length;
// The audit line set last before `line` in the same file.
const nearestBefore=(lines,line)=>lines.filter(entry=>entry.line<=line).sort((a,b)=>b.line-a.line)[0]||null;
const wordsOf=value=>{const match=/^(['"`])([^'"`$]*)\1$/.exec(String(value||'').trim());return match?match[2]:null;};
// What an audit line hands over as details: the names of an object written out, or "whole" for a value passed on.
function detailNames(value){
 const text=String(value||'').trim();
 if(!text.startsWith('{'))return {keys:[],whole:text};
 const props=objectProps(text.slice(0,matchClose(text,0)+1));
 return {keys:props.filter(prop=>!prop.spread).map(prop=>prop.key),whole:props.filter(prop=>prop.spread&&!/^req\.audit\.details$/.test(prop.value)).map(prop=>'...'+prop.value).join(' ')||null};
}
function moduleOf(value){
 const words=wordsOf(value);
 if(words!==null)return words;
 const name=String(value||'').trim();
 return MODULE_NAMES[name]||('?'+name);
}

// Every audit line of one file that carries details.
export function auditLinesOf(file,text){
 const lines=[],helpers=new Map();   // helper name -> {module, at: index of "details" among the arguments after req, object: boolean}
 const wired=WIRED_HELPERS.filter(entry=>entry.file===file);
 for(const entry of wired)helpers.set(entry.helper,{module:entry.module,object:true});
 const inHelper=[];                  // spans of helper definitions: a call inside one hands its own details on
 // 1. req.audit={...}: an audit line set directly, or the body of a helper.
 const direct=/\breq\.audit\s*=\s*(?:req\.audit\s*\?\s*)?\{/g;let match;
 const objects=[];
 while((match=direct.exec(text))){
  const open=match.index+match[0].length-1,close=matchClose(text,open);
  objects.push({index:match.index,open,close});
  // req.audit=req.audit?{...}:{...}: the second object is an audit line too.
  const other=/^\s*:\s*\{/.exec(text.slice(close+1));
  if(other&&/\?\s*\{$/.test(match[0])){const second=close+other[0].length;objects.push({index:second,open:second,close:matchClose(text,second)});}
 }
 for(const {index,open,close} of objects){
  match={index};
  const props=objectProps(text.slice(open,close+1));
  const details=props.find(prop=>prop.key==='details');
  // {...req.audit,details:{...}} adds to the line set just before it: its module is that line's.
  const carried=props.some(prop=>prop.spread&&prop.value==='req.audit')?nearestBefore(lines,lineOf(text,index)):null;
  const module=props.find(prop=>prop.key==='module')||(carried?{value:JSON.stringify(carried.module)}:undefined);
  if(!details)continue;
  if(details.shorthand){
   // const audit=(req,action,reference,details)=>{req.audit={...,details};}  or  audit:(req,{action,reference,details})=>{...}
   const head=/(?:(?:const|let)\s+(\w+)\s*=|(\w+)\s*:)\s*\(\s*req\s*,([^)]*)\)\s*=>\s*\{?\s*$/.exec(text.slice(Math.max(0,match.index-240),match.index));
   if(!head)throw new Error(`${file}:${lineOf(text,match.index)}: an audit helper that could not be read`);
   const name=head[1]||head[2],params=head[3];
   if(file!=='server.mjs'||head[1]){
    const object=params.trim().startsWith('{');
    if(!wired.length||!head[2])helpers.set(name,{module:moduleOf(module?.value),object,at:object?0:splitTop(params).findIndex(param=>/^details\b/.test(param))});
   }
   inHelper.push([match.index-240,close]);
   continue;
  }
  const names=detailNames(details.value);
  lines.push({file,line:lineOf(text,match.index),module:moduleOf(module?.value),action:wordsOf(props.find(prop=>prop.key==='action')?.value)||'',...names});
 }
 // 2. A helper that hands its details to another helper: const approval=(req,action,done,details)=>{audit(req,action,{...},details);...}
 const passing=/(?:const|let)\s+(\w+)\s*=\s*\(\s*req\s*,([^)]*\bdetails\b[^)]*)\)\s*=>\s*\{\s*(\w+)\(req,/g;
 while((match=passing.exec(text))){
  const target=helpers.get(match[3]);
  if(!target)continue;
  helpers.set(match[1],{...target,at:splitTop(match[2]).findIndex(param=>/^details\b/.test(param))});
  inHelper.push([match.index,matchClose(text,text.lastIndexOf('{',match.index+match[0].length-1))]);
 }
 // 3. req.audit.details={...}: details filled in after the line was set; the module is the line's before it.
 const later=/\breq\.audit\.details\s*=\s*\{/g;
 while((match=later.exec(text))){
  const open=match.index+match[0].length-1,names=detailNames(text.slice(open,matchClose(text,open)+1));
  const before=nearestBefore(lines,lineOf(text,match.index));
  lines.push({file,line:lineOf(text,match.index),module:before?.module||'?',action:before?.action||'',...names});
 }
 // 4. The calls of each helper.
 for(const [name,helper] of helpers){
  const call=new RegExp('(^|[^.\\w])'+name+'\\(\\s*req\\s*,','g');
  while((match=call.exec(text))){
   const open=match.index+match[0].indexOf('(');
   if(inHelper.some(([from,to])=>open>=from&&open<=to))continue;
   const close=matchClose(text,open),args=splitTop(text.slice(open+1,close)).slice(1);
   let value;
   if(helper.object){
    if(!args[0]?.startsWith('{'))throw new Error(`${file}:${lineOf(text,open)}: the audit helper is not called with an object`);
    const props=objectProps(args[0]);
    const details=props.find(prop=>prop.key==='details');
    if(!details)continue;
    value=details.shorthand?'details':details.value;
    lines.push({file,line:lineOf(text,open),module:helper.module,action:wordsOf(props.find(prop=>prop.key==='action')?.value)||'',...detailNames(value)});
    continue;
   }
   value=args[helper.at];
   if(value===undefined)continue;
   lines.push({file,line:lineOf(text,open),module:helper.module,action:wordsOf(args[0])||'',...detailNames(value)});
  }
 }
 return lines.sort((a,b)=>a.line-b.line);
}

export function auditLines(root){
 return sourceFiles(root).flatMap(({full,file})=>{
  const text=readFileSync(full,'utf8');
  // "audit" as the start of a word: a file may name its helper auditEvent and never write the word alone.
  return /\bdetails\b/.test(text)&&/\baudit/i.test(text)?auditLinesOf(file,text):[];
 });
}
