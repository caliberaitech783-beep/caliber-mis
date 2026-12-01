// Owner's brief "MIS - five errors and prevention rules" (1 Dec 2026), error 2, and his ruling the same day: a saved
// card written on two (or more) sheets shows every original page, page 1 first, then page 2, whichever was saved
// first. Every screen that opens a saved card's original scan loads it through here.
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

export const revokeSourceScanPages=pages=>{for(const page of pages||[])if(page?.url)URL.revokeObjectURL(page.url);};

// [{page,pages,label,sheetNo,blob,url}] in page order. A server without the page list (during a release) gives
// the single original scan, as before.
export async function loadSourceScanPages({kind,id,token,signal,fetcher=fetch}){
 const headers={Authorization:'Bearer '+token},base=`/api/log-books/${kind}/${id}`;
 let list=null;
 try{const response=await fetcher(base+'/source-pages',{signal,headers});if(response.ok)list=(await response.json())?.pages;}catch(error){if(signal?.aborted)throw error;}
 if(!Array.isArray(list)||!list.length)list=[{page:1,pages:1,label:'Original scan'}];
 const pages=[];
 try{
  for(const row of list){
   const response=await fetcher(base+'/source-image'+(list.length>1?'?page='+row.page:''),{signal,headers});
   if(!response.ok){
    if(!pages.length&&row===list[0]&&list.length===1)throw Error('The original scan is unavailable.');
    pages.push({...row,url:'',error:row.label+' could not be opened.'});continue;
   }
   const blob=await response.blob();
   pages.push({...row,blob,url:URL.createObjectURL(blob)});
  }
 }catch(error){revokeSourceScanPages(pages);throw error;}
 if(!pages.some(page=>page.url)){revokeSourceScanPages(pages);throw Error('The original scan is unavailable.');}
 return pages;
}

// Opens the pages in a new tab: one page as the picture itself, several one below the other, page 1 on top.
export function openSourceScanPages(pages,title='Original scan',opener=window){
 const shown=(pages||[]).filter(page=>page.url);
 if(shown.length===1)return opener.open(shown[0].url,'_blank','noopener');
 const html='<!doctype html><html><head><meta charset="utf-8"><title>'+escapeHtml(title)+'</title></head><body>'
  +shown.map(page=>'<h2>'+escapeHtml(page.label)+'</h2><img src="'+escapeHtml(page.url)+'" alt="'+escapeHtml(title+' · '+page.label)+'" style="max-width:100%">').join('')+'</body></html>';
 return opener.open(URL.createObjectURL(new Blob([html],{type:'text/html'})),'_blank','noopener');
}

// File names for downloading every page: "CARD-page-1.jpg", "CARD-page-2.jpg"; one page keeps the card's name.
export const sourceScanFileNames=(pages,baseName,extensionFor=()=>'')=>(pages||[]).filter(page=>page.blob).map((page,index,list)=>({page,name:baseName+(list.length>1?'-page-'+page.page:'')+extensionFor(page.blob.type)}));
