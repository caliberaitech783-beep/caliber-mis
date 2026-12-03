// Built report text kept packed (29 Nov 2026).
//
// The texts the report worker builds are kept in the server's memory so a repeat open does not build them again
// (server/services/attendance-answer-cache.mjs). They are large: one date of every site for the HR feed is about 5 MB,
// one week of OT & Multiple Duties about 35 MB. Measured on live that day, thirty dates filled a store of 160 MB, and
// three OT weeks took 104 of 130 MB. JSON packs well: on live a date came to about 0.5 MB, and with made-up data of live
// size an OT week of 30.6 MB came to 1.9 MB.
// Both ways run on the report worker, never on the server's main thread: the build hands its text over packed, and the
// build that writes the answer unpacks what it is given. The main thread only holds the bytes (and copies 2 MB between
// threads, not 30). Level 1 is the fastest: 113 ms to pack that OT week and 87 ms to unpack it; a higher level saves
// little more. Text that was never packed is passed through as it is.
import {gzip,gzipSync,gunzipSync} from 'node:zlib';

export const packJson=text=>gzipSync(text,{level:1});
// The same, on Node's own work threads (3 Dec 2026): the ready log book pieces are packed while the server answers others.
export const packJsonAsync=text=>new Promise((resolve,reject)=>gzip(text,{level:1},(error,packed)=>error?reject(error):resolve(packed)));
export const unpackJson=piece=>typeof piece==='string'?piece:gunzipSync(piece).toString();
