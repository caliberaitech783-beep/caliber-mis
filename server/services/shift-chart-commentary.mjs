// Shift Chart (All Machines): the AI commentary of one shift (owner, 9 Dec 2026; rules and his words:
// shared/shift-chart-report.mjs). One Messages API call: the figures of the shift in, a JSON commentary out.
// Claude is given no tool and changes nothing. The same Anthropic key as Ask Claude (server/services/site-sheet-ask.mjs).
import {COMMENTARY_MODEL,COMMENTARY_SCHEMA,commentaryInstructions,readCommentary} from '../../shared/shift-chart-report.mjs';

const fail=(status,message)=>Object.assign(new Error(message),{status});
export const COMMENTARY_NOT_SET='AI commentary is not switched on for this server: the setting ANTHROPIC_API_KEY is not set. The chart and the ranking below are complete without it.';

// client: the official Anthropic SDK client (messages.create). Without one, write() refuses with 503.
export function createShiftCommentator({client=null,model=COMMENTARY_MODEL}={}){
 return {
  configured:Boolean(client),model,
  async write({digest}){
   if(!client)throw fail(503,COMMENTARY_NOT_SET);
   let response;
   try{
    response=await client.messages.create({
     model,max_tokens:8000,
     // Thinking is always on with this model; low effort keeps the wait short for one small table.
     output_config:{effort:'low',format:{type:'json_schema',schema:COMMENTARY_SCHEMA}},
     system:commentaryInstructions(),
     messages:[{role:'user',content:[{type:'text',text:digest},{type:'text',text:'Write the commentary of this shift.'}]}],
    });
   }catch(error){
    const status=Number(error?.status)||0;
    console.error('Shift chart commentary failed:',status||'',error?.message);
    if(status===429||status===529)throw fail(503,'Claude is busy right now. Press Write again in a minute.');
    if(status===401||status===403)throw fail(503,'AI commentary could not sign in: the key set on this server (ANTHROPIC_API_KEY) is not accepted.');
    if(status===413||(status===400&&/too long|too large/i.test(String(error?.message))))throw fail(400,'This shift has too many machines to send in one commentary.');
    throw fail(502,'Claude could not be reached. Press Write again in a minute.');
   }
   return readCommentary(response);
  },
 };
}

export async function shiftCommentatorFromEnvironment(env=process.env){
 const apiKey=String(env.ANTHROPIC_API_KEY||'').trim(),model=String(env.SHIFT_CHART_COMMENTARY_MODEL||env.SITE_SHEET_ASK_MODEL||'').trim()||COMMENTARY_MODEL;
 if(!apiKey)return createShiftCommentator({client:null,model});
 const {default:Anthropic}=await import('@anthropic-ai/sdk');
 return createShiftCommentator({client:new Anthropic({apiKey,maxRetries:1,timeout:120_000}),model});
}
