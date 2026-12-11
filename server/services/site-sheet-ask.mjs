// Site Sheet vs Trip Card: Ask Claude about a saved check (rules and the owner's words: shared/site-sheet-ask.mjs).
// One Messages API call per question: the digest of the check and the question in, a JSON answer out (answer, list,
// one proposed action). Claude is given no tool and changes nothing.
import {ASK_MODEL,ASK_SCHEMA,askInstructions,readAskAnswer} from '../../shared/site-sheet-ask.mjs';

const fail=(status,message)=>Object.assign(new Error(message),{status});
export const ASK_NOT_SET='Ask Claude is not switched on for this server: the setting ANTHROPIC_API_KEY is not set.';

// client: the official Anthropic SDK client (messages.create). Without one, ask() refuses with 503.
export function createSheetAsker({client=null,model=ASK_MODEL}={}){
 return {
  configured:Boolean(client),model,
  async ask({question,digest}){
   if(!client)throw fail(503,ASK_NOT_SET);
   let response;
   try{
    response=await client.messages.create({
     model,max_tokens:16000,
     // Thinking is always on with this model; low effort keeps the wait short for a question about one table.
     output_config:{effort:'low',format:{type:'json_schema',schema:ASK_SCHEMA}},
     system:askInstructions(),
     messages:[{role:'user',content:[{type:'text',text:digest},{type:'text',text:'Question: '+question}]}],
    });
   }catch(error){
    const status=Number(error?.status)||0;
    console.error('Site sheet ask failed:',status||'',error?.message);
    if(status===429||status===529)throw fail(503,'Claude is busy right now. Ask again in a minute.');
    if(status===401||status===403)throw fail(503,'Ask Claude could not sign in: the key set on this server (ANTHROPIC_API_KEY) is not accepted.');
    if(status===413||(status===400&&/too long|too large/i.test(String(error?.message))))throw fail(400,'This check is too large to send in one question.');
    throw fail(502,'Claude could not be reached. Ask again in a minute.');
   }
   return readAskAnswer(response);
  },
 };
}

export async function sheetAskerFromEnvironment(env=process.env){
 const apiKey=String(env.ANTHROPIC_API_KEY||'').trim(),model=String(env.SITE_SHEET_ASK_MODEL||'').trim()||ASK_MODEL;
 if(!apiKey)return createSheetAsker({client:null,model});
 const {default:Anthropic}=await import('@anthropic-ai/sdk');
 return createSheetAsker({client:new Anthropic({apiKey,maxRetries:1,timeout:150_000}),model});
}
