import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {SHIFT_REPORT_TITLE,shiftReportDate} from '../../shared/shift-report-summary.mjs';

// The Shift wise report summary as one picture (owner, 27 Dec 2026: "redesigned with bold colors", "a remark of what
// has increased in red or decreased in green in the remark column"). Telegram text holds neither a table nor a colour,
// so the message is this picture with a short caption, as the batch completion report is (batch-report-card.mjs).
const asset=path=>fileURLToPath(new URL('../../'+path,import.meta.url));
let fontsReady=false;
const fonts=()=>{if(fontsReady)return;fontsReady=true;
 try{GlobalFonts.registerFromPath(asset('public/scan-pdf-fonts/LiberationSans-Bold.ttf'),'CardBold');
  GlobalFonts.registerFromPath(asset('public/scan-pdf-fonts/LiberationSans-Regular.ttf'),'Card');}catch{/* default font */}};
let logo=null;
const pulseLogo=()=>logo||=loadImage(asset('public/pulse-ii-icon-512.png')).catch(()=>null);

const W=1080,PAD=56,HEAD=330,BAND=92,ROW=84,SUB=64;
const C={head1:'#3C3489',head2:'#a32d7a',head3:'#ee5253',badge:'#FAC775',badgeText:'#412402',text:'#1f1d2b',muted:'#6b6880',line:'#e6e3f0',zebra:'#f7f6fb',
 bad:'#C62828',badBg:'#FCEBEB',good:'#2E7D32',goodBg:'#EAF3DE',page:'#ffffff'};
const BOLD='CardBold, sans-serif',REG='Card, sans-serif';
const fit=(ctx,text,max,start,min,font)=>{let size=start;for(;size>min;size-=2){ctx.font=`${size}px ${font}`;if(ctx.measureText(text).width<=max)break;}ctx.font=`${size}px ${font}`;return size;};
const clip=(ctx,text,max)=>{let t=String(text);if(ctx.measureText(t).width<=max)return t;while(t.length>1&&ctx.measureText(t+'…').width>max)t=t.slice(0,-1);return t+'…';};

// summary: buildShiftSummary's answer.
export async function shiftReportCard(summary){
 fonts();
 const lines=summary.lines||[],FOOT=110;
 const H=HEAD+BAND+30+ROW+lines.reduce((sum,l)=>sum+(l.sub?SUB:ROW),0)+FOOT;
 const canvas=createCanvas(W,H),ctx=canvas.getContext('2d');
 ctx.fillStyle=C.page;ctx.fillRect(0,0,W,H);
 const gradient=ctx.createLinearGradient(0,0,W,0);gradient.addColorStop(0,C.head1);gradient.addColorStop(0.6,C.head2);gradient.addColorStop(1,C.head3);
 ctx.fillStyle=gradient;ctx.fillRect(0,0,W,HEAD);
 ctx.textBaseline='middle';
 const image=await pulseLogo();
 if(image){ctx.save();ctx.beginPath();ctx.roundRect(PAD,40,72,72,16);ctx.clip();ctx.drawImage(image,PAD,40,72,72);ctx.restore();}
 ctx.fillStyle='#f3e9fb';ctx.font=`28px ${BOLD}`;ctx.fillText('CALIBER PULSE-II · '+SHIFT_REPORT_TITLE+(summary.sample?' · SAMPLE':''),PAD+(image?92:0),76);
 const site=String(summary.site||'Site not set').toUpperCase();
 ctx.fillStyle='#ffffff';fit(ctx,site,W-2*PAD,78,40,BOLD);ctx.fillText(site,PAD,176);
 const badge=shiftReportDate(summary.date)+' · '+String(summary.shiftLabel||'').toUpperCase()+(summary.relocked?' · RE-LOCKED':'');
 ctx.font=`30px ${BOLD}`;const bw=ctx.measureText(badge).width+48;
 ctx.fillStyle=C.badge;ctx.beginPath();ctx.roundRect(PAD,236,bw,56,28);ctx.fill();
 ctx.fillStyle=C.badgeText;ctx.fillText(badge,PAD+24,265);
 const locked='Locked '+String(summary.lockedAt||'')+(summary.lockedBy?' · by '+summary.lockedBy:'');
 ctx.fillStyle='#ffffff';fit(ctx,locked,W-2*PAD-bw-24,28,18,REG);ctx.fillText(locked,PAD+bw+24,265);
 // Late or on time, in a band of its own colour.
 let y=HEAD;
 const late=summary.lock?.late,known=summary.lock?.hours!==null&&summary.lock?.hours!==undefined;
 ctx.fillStyle=!known?C.zebra:late?C.badBg:C.goodBg;ctx.fillRect(0,y,W,BAND);
 ctx.fillStyle=!known?C.muted:late?C.bad:C.good;fit(ctx,summary.lock?.text||'',W-2*PAD,36,22,BOLD);ctx.fillText(summary.lock?.text||'',PAD,y+BAND/2);
 y+=BAND+30;
 // The table: item, this shift, the previous day's same shift, remark.
 const X={label:PAD+16,now:560,before:700,remark:790},RW=W-PAD-X.remark;
 ctx.fillStyle=C.head1;ctx.fillRect(PAD,y,W-2*PAD,ROW);
 ctx.fillStyle='#ffffff';ctx.font=`24px ${BOLD}`;ctx.fillText('ITEM',X.label,y+ROW/2);
 ctx.textAlign='center';ctx.fillText('THIS',X.now,y+ROW/2-14);ctx.fillText('SHIFT',X.now,y+ROW/2+14);
 ctx.fillText('PREVIOUS',X.before,y+ROW/2-14);ctx.fillText('DAY',X.before,y+ROW/2+14);
 ctx.textAlign='left';ctx.fillText('REMARK',X.remark+16,y+ROW/2);
 y+=ROW;
 lines.forEach((line,index)=>{
  const h=line.sub?SUB:ROW,tone=line.remark?.tone;
  if(index%2)ctx.fillStyle=C.zebra,ctx.fillRect(PAD,y,W-2*PAD,h);
  ctx.fillStyle=C.line;ctx.fillRect(PAD,y+h-1,W-2*PAD,1);
  ctx.textAlign='left';ctx.fillStyle=line.sub?C.muted:C.text;fit(ctx,line.label,X.now-78-X.label-(line.sub?30:0),line.sub?28:34,22,REG);ctx.fillText(line.label,X.label+(line.sub?30:0),y+h/2);
  ctx.textAlign='center';ctx.fillStyle=line.sub?C.muted:C.text;ctx.font=`${line.sub?28:36}px ${BOLD}`;ctx.fillText(clip(ctx,line.now,150),X.now,y+h/2);
  ctx.font=`${line.sub?28:34}px ${REG}`;ctx.fillText(clip(ctx,line.before,130),X.before,y+h/2);
  ctx.textAlign='left';
  if(tone==='bad'||tone==='good'){ctx.fillStyle=tone==='bad'?C.bad:C.good;ctx.fillRect(X.remark,y,RW,h-1);ctx.fillStyle='#ffffff';}
  else ctx.fillStyle=C.muted;
  const remark=line.remark?.text||'';fit(ctx,remark,RW-24,26,16,BOLD);ctx.fillText(remark,X.remark+12,y+h/2);
  y+=h;
 });
 ctx.fillStyle=C.muted;ctx.font=`24px ${REG}`;
 ctx.fillText(clip(ctx,summary.previousLabel?'Compared with '+summary.previousLabel+'.':'No locked batch of the previous day\'s same shift to compare with.',W-2*PAD),PAD,y+36);
 ctx.fillText('Red = worse than the previous day, green = better. Names are in the PDF.',PAD,y+72);
 return canvas.encode('png');
}
