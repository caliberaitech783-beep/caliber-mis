import React,{useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUp,ArrowDown,Search,X} from 'lucide-react';
import {reportPortalTarget} from './report-portal-target.mjs';
import {matchesSmartSearch} from '../shared/smart-search.mjs';
import {filterValueSelected,toggleFilterValue} from './multi-value-filter.mjs';

// The same menu for the hand-drawn tables. Its source values come from sortRows,
// before filtering, so another selection and All values remain available.
export default function HeadingFilterMenu({anchor,label,values=[],value='',onChange,onSort,onClose}){
 const [search,setSearch]=useState(''),[position,setPosition]=useState({top:0,left:0});
 useEffect(()=>{
  const place=()=>{
   const rect=anchor.current?.getBoundingClientRect();if(!rect)return;
   const viewport=window.visualViewport,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,width=viewport?.width||window.innerWidth,height=viewport?.height||window.innerHeight;
   const menuHeight=Math.min(420,height-24),below=rect.bottom+5;
   setPosition({left:Math.max(left+12,Math.min(rect.left,left+width-252)),top:below+menuHeight>top+height-12?Math.max(top+12,rect.top-menuHeight-5):below});
  };
  const outside=event=>{if(!anchor.current?.contains(event.target)&&!event.target.closest?.('.heading-filter-menu'))onClose();};
  const escape=event=>{if(event.key==='Escape'){onClose();anchor.current?.focus();}};
  place();document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
  window.visualViewport?.addEventListener('resize',place);window.visualViewport?.addEventListener('scroll',place);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);window.visualViewport?.removeEventListener('resize',place);window.visualViewport?.removeEventListener('scroll',place);};
 },[anchor,onClose]);
 const visible=values.filter(item=>matchesSmartSearch(search,item||'(Blank)'));
 return createPortal(<div className="column-filter-popover column-filter-popover-portal heading-filter-menu" style={position} role="dialog" aria-label={`${label} filter`} onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
  <div className="column-filter-popover-head"><strong>{label}</strong><button type="button" className="column-filter-close" onClick={onClose} aria-label={`Close ${label} filter`}><X/></button></div>
  <div className="column-filter-sort" aria-label={`Sort ${label}`}><button type="button" title="Sort ascending" onClick={()=>onSort('asc')}><ArrowUp/></button><button type="button" title="Sort descending" onClick={()=>onSort('desc')}><ArrowDown/></button><button type="button" title="Clear this filter" onClick={()=>onChange('')}><X/></button></div>
  <label className="column-filter-search"><Search aria-hidden="true"/><input data-smart-search autoFocus aria-label={`Search ${label} values`} placeholder="Filter..." value={search} onChange={e=>setSearch(e.target.value)}/></label>
  <button type="button" className={`column-filter-all ${!value?'selected':''}`} onClick={()=>onChange('')}>All values</button>
  <div className="column-filter-values">{visible.length?visible.map(item=><button key={item||'__blank__'} type="button" className={filterValueSelected(value,item||'__empty_table_filter_value__')?'selected':''} aria-pressed={filterValueSelected(value,item||'__empty_table_filter_value__')} onClick={()=>onChange(toggleFilterValue(value,item||'__empty_table_filter_value__'))}>{item||'(Blank)'}</button>):<span className="column-filter-empty">No matching values</span>}</div>
 </div>,reportPortalTarget());
}
