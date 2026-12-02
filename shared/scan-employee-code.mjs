export function normalizeScannedEmployeeCode(value){
 const source=String(value||'').trim().toUpperCase();
 const prefix=source.match(/^(CMPL|CMLL)/i)?.[1]||'';
 const body=prefix?source.slice(prefix.length).replace(/^[\s:._\/-]+/,''):source;
 const digits=body.replace(/[\/\\|]/g,'1').replace(/\D/g,'');
 if(prefix)return digits?prefix+digits:'';
 if(/^[\d\s:._\/\\|-]+$/.test(source))return digits;
 return source.replace(/[^A-Z0-9]/g,'');
}
