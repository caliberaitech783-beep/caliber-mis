// Ready report pieces (owner, 3 Dec 2026: "fetch the data every day at 4 a.m. ... so it will not take much of the time
// to open", in every MIS report with the 10-day rule).
//
// A piece is one mine-day of one report family, built ahead and kept packed (gzip JSON, server/rules/packed-json.mjs),
// with the fingerprint of the cards it was built from. An open reads the pieces of its dates and uses each one only
// while its fingerprint still matches the cards; a mine-day whose cards changed after 4 a.m. is built again at the open
// ("Show at once"). Pieces hold card fields, so the table carries the same site rule as mis_log_books
// (server/services/row-security.mjs). They are kept 45 days.
//
// family: which report reads it ('logbooks' = the log book rows Trip Timing & Gap and Loading (Chart) read).
// scope:  '*' for a piece every login may read (cut down by site afterwards); a login-scoped piece names its scope.
// site:   the site as written on the cards.
// REPORT_PREBUILD=0 turns off the 4 a.m. build and the use of stored pieces: everything is read live as before.
import {packJsonAsync,unpackJson} from '../rules/packed-json.mjs';

export const REPORT_PIECES_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_report_pieces(
 family TEXT NOT NULL,scope TEXT NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,fingerprint TEXT NOT NULL,
 piece BYTEA NOT NULL,rows INTEGER NOT NULL,bytes INTEGER NOT NULL,build_ms INTEGER NOT NULL,
 built_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(family,scope,site,book_date));`;

export const reportPrebuildEnabled=(env=process.env)=>env.REPORT_PREBUILD!=='0';
export const pieceKey=(site,date)=>site+'|'+date;

export async function readPieces(client,{family,scope='*',from,to}){
 const {rows}=await client.query(`SELECT site,book_date::text AS date,fingerprint,piece FROM mis_report_pieces
  WHERE family=$1 AND scope=$2 AND book_date BETWEEN $3 AND $4`,[family,scope,from,to]);
 return new Map(rows.map(r=>[pieceKey(r.site,r.date),{fingerprint:r.fingerprint,piece:Buffer.from(r.piece)}]));
}

// The fingerprint of each stored piece of the dates, without the piece itself: the 4 a.m. run (report-prebuild.mjs)
// compares these with the cards to find what is missing or changed, without reading 45 days of packed pieces.
export async function readPieceFingerprints(client,{family,scope='*',from,to}){
 const {rows}=await client.query(`SELECT site,book_date::text AS date,fingerprint FROM mis_report_pieces
  WHERE family=$1 AND scope=$2 AND book_date BETWEEN $3 AND $4`,[family,scope,from,to]);
 return new Map(rows.map(r=>[pieceKey(r.site,r.date),r.fingerprint]));
}

// The stored pieces of the given mine-days (keys from pieceKey), still packed, as the database keeps them: the Trip Timing
// step thread unpacks them itself (3 Dec 2026), so the server's main thread neither unpacks nor parses them.
export async function readPieceBuffers(client,{family,scope='*',keys}){
 if(!keys.length)return new Map();
 const {rows}=await client.query(`SELECT site,book_date::text AS date,fingerprint,piece FROM mis_report_pieces
  WHERE family=$1 AND scope=$2 AND site||'|'||book_date::text=ANY($3::text[])`,[family,scope,keys]);
 return new Map(rows.map(r=>[pieceKey(r.site,r.date),{fingerprint:r.fingerprint,piece:r.piece}]));
}

// Each item gives its value, or `text`: the value already as JSON (the rows' text as the database wrote it).
export async function writePieces(client,family,list){
 let written=0,bytes=0;
 for(const {scope='*',site,date,fingerprint,value,text,rows=0,buildMs=0} of list){
  const piece=await packJsonAsync(text??JSON.stringify(value));
  await client.query(`INSERT INTO mis_report_pieces(family,scope,site,book_date,fingerprint,piece,rows,bytes,build_ms,built_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
   ON CONFLICT(family,scope,site,book_date) DO UPDATE SET fingerprint=EXCLUDED.fingerprint,piece=EXCLUDED.piece,
    rows=EXCLUDED.rows,bytes=EXCLUDED.bytes,build_ms=EXCLUDED.build_ms,built_at=NOW()`,
   [family,scope,site,date,fingerprint,piece,rows,piece.length,Math.round(buildMs)]);
  written+=1;bytes+=piece.length;
 }
 return {written,bytes};
}

export const unpackPiece=buffer=>JSON.parse(unpackJson(buffer));

export async function purgePieces(client,{family,before}){
 const result=await client.query('DELETE FROM mis_report_pieces WHERE family=$1 AND book_date<$2',[family,before]);
 return result.rowCount??result.affectedRows??0;
}
