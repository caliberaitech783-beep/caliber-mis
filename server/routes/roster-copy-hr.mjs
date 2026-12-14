// The records of Final Attendance Roster, Salary Processing and Other Income & Deductions, handed to HR Pulse so that it
// keeps its own copy in its database (owner, 12 Dec 2026: these three in HR's database). Read only: nothing is changed
// here, and these tables stay the real ones until the switch.
//
//   GET /api/integrations/hr/record-copy      X-HR-Pulse-Key (HR_SYNC_KEY here, MIS_SYNC_KEY there)
//
// One line of JSON per message: {table,columns}, then {row} for each record of it, and last {done,tables}. All tables
// are read in one read-only transaction, so they agree with each other. A record travels as PostgreSQL's own text of it,
// so no number or time is rewritten on the way. The records hold salaries and bank details: they are never logged.
import {createHash} from 'node:crypto';
import {keyMatches} from './salary-hold-hr.mjs';

export const RECORD_COPY_PATH='/api/integrations/hr/record-copy';
export const RECORD_TABLES=[
  // Final Attendance Roster
  'mis_final_roster_months','mis_roster_punch_sanctions','mis_roster_day_corrections','mis_roster_staff_ot',
  'mis_roster_ot_edits','mis_final_roster_unlock_otps','mis_public_holidays','mis_ph_master_requests',
  // Salary Processing
  'mis_salary_master','mis_salary_master_log','mis_salary_designation_rules','mis_salary_rule_log','mis_salary_runs',
  'mis_salary_reruns','mis_salary_arrears','mis_salary_trail','mis_salary_holds','mis_salary_otps','mis_salary_finance',
  'mis_salary_bank_files','mis_salary_payments','mis_salary_notices','mis_salary_hr_loan_sync',
  // Other Income & Deductions
  'mis_salary_adjustments'
];

// The order-free total of a set of records: the same records give the same total however they are read back.
export const addToSum=(sum,text)=>(sum+BigInt('0x'+createHash('sha256').update(text).digest('hex')))%(1n<<256n);

export function registerRosterCopyHr(app,{pool,key=()=>process.env.HR_SYNC_KEY,tables=RECORD_TABLES,batch=200}){
  let busy=false;
  app.get(RECORD_COPY_PATH,async(req,res)=>{
    req.audit=false;
    res.set('Cache-Control','private, no-store');
    if(!keyMatches(req.get('x-hr-pulse-key'),key()))return res.status(401).json({error:'HR Pulse key required.'});
    if(busy)return res.status(429).json({error:'A copy is already being sent.'});
    busy=true;
    let client,gone=false;
    res.on('close',()=>{gone=true;});
    // Waits until the messages have left this server before reading more. The write's own callback is used: on a reused
    // connection Node can leave write() refused with no 'drain' event ever following (seen in testing, Node 24).
    const send=async(...messages)=>{
      if(gone)throw new Error('The connection to HR Pulse closed.');
      await new Promise(resolve=>{
        const done=()=>{res.off('close',done);resolve();};
        res.on('close',done);
        res.write(messages.map(message=>JSON.stringify(message)+'\n').join(''),done);
      });
    };
    try{
      client=await pool.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      // The same clock on both sides, and no record silently hidden.
      await client.query("SET LOCAL TimeZone='UTC'");
      await client.query('SET LOCAL row_security=off');
      res.type('application/x-ndjson');
      const sent={};
      for(const table of tables){
        const {rows:columns}=await client.query(`SELECT a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type FROM pg_attribute a
          WHERE a.attrelid=to_regclass($1) AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`,[table]);
        if(!columns.length)continue; // not made yet on this server
        await send({table,columns:columns.map(column=>[column.name,column.type])});
        let count=0,sum=0n;
        await client.query(`DECLARE record_copy NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS row FROM ${table} t`);
        for(;;){
          const {rows}=await client.query(`FETCH ${Number(batch)} FROM record_copy`);
          if(!rows.length)break;
          for(const {row} of rows){count++;sum=addToSum(sum,row);}
          await send(...rows.map(({row})=>({row})));
        }
        await client.query('CLOSE record_copy');
        sent[table]={rows:count,sum:sum.toString(16)};
      }
      await send({done:true,tables:sent});
      await client.query('COMMIT');
      res.end();
    }catch(error){
      console.error('Record copy to HR Pulse failed:',error instanceof Error?error.message:error);
      await client?.query('ROLLBACK').catch(()=>{});
      // A half-sent copy is cut off, never ended normally: HR Pulse keeps nothing without the last line.
      if(res.headersSent)res.destroy();else res.status(503).json({error:'The records could not be read.'});
    }finally{client?.release();busy=false;}
  });
}
