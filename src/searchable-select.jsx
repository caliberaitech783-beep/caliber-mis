import React,{useEffect,useId,useMemo,useRef,useState} from 'react';
import {ChevronDown,Search} from 'lucide-react';
import './searchable-select.css';
import {matchesSmartSearch} from '../shared/smart-search.mjs';
import {exactTypedOption} from '../shared/typed-option-selection.mjs';

const normalize=(value)=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const normalizedOption=(option)=>typeof option==='string'
  ? {value:option,label:option,description:'',keywords:''}
  : {value:String(option?.value??''),label:String(option?.label??option?.value??''),displayLabel:option?.displayLabel,description:String(option?.description??''),keywords:String(option?.keywords??''),disabled:Boolean(option?.disabled)};

export default function SearchableSelect({
  label,
  ariaLabel,
  ariaInvalid,
  name,
  options=[],
  searchValue=true,
  value,
  defaultValue='',
  onChange,
  required=false,
  disabled=false,
  loading=false,
  placeholder='Search and select',
  hint='',
  emptyText='No matching records found.',
  className='',
  style,
  inputProps={},
  showOverflowValue=false,
}){
  const id=useId();
  const input=useRef(null);
  const list=useRef(null);
  const controlled=value!==undefined;
  const [internalValue,setInternalValue]=useState(String(defaultValue??''));
  const [query,setQuery]=useState(null);
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(-1);
  const [valueOverflows,setValueOverflows]=useState(false);
  const allOptions=useMemo(()=>options.map(normalizedOption),[options]);
  const selectedValue=controlled?String(value??''):internalValue;
  const selected=allOptions.find((option)=>option.value===selectedValue);
  const selectedText=selected?.displayLabel||selected?.label||'';
  const matching=useMemo(()=>{
    const needle=normalize(query??'');
    return needle?allOptions.filter((option)=>matchesSmartSearch(needle,option.label,searchValue?option.value:null,option.description,option.keywords)):allOptions;
  },[allOptions,query,searchValue]);
  const visibleOptions=matching.slice(0,100);
  const expanded=open&&!disabled;
  const activeOption=expanded?visibleOptions[active]:null;

  useEffect(()=>{input.current?.setCustomValidity(required&&(!selected||!selectedValue)?'Select a value from the matching list.':'')},[required,selected,selectedValue]);
  useEffect(()=>{list.current?.querySelector('[data-active="true"]')?.scrollIntoView({block:'nearest'})},[active]);
  useEffect(()=>{
    if(!showOverflowValue||!input.current)return;
    const element=input.current,canvas=document.createElement('canvas'),context=canvas.getContext('2d');
    const measure=()=>{const style=getComputedStyle(element);context.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;setValueOverflows(context.measureText(selectedText).width>element.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-4);};
    measure();const observer=new ResizeObserver(measure);observer.observe(element);
    return()=>observer.disconnect();
  },[showOverflowValue,selectedText]);

  const commit=(next,option=null)=>{
    if(!controlled)setInternalValue(next);
    onChange?.(next,option);
  };
  const choose=(option)=>{
    if(!option||option.disabled)return;
    commit(option.value,option);
    // Restore keyboard focus before closing: focus can open the menu again.
    input.current?.focus();
    setQuery(null);setActive(-1);setOpen(false);
  };
  const keyDown=(event)=>{
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();setOpen(true);
      setActive((current)=>!visibleOptions.length?-1:event.key==='ArrowDown'?Math.min(current+1,visibleOptions.length-1):current<0?visibleOptions.length-1:Math.max(current-1,0));
    }else if(event.key==='Enter'&&expanded){
      const option=activeOption||exactTypedOption(query,visibleOptions)||(visibleOptions.length===1?visibleOptions[0]:null);
      if(option){event.preventDefault();if(event.currentTarget)event.currentTarget.dataset.enterCommitted='true';choose(option)}
    }else if(event.key==='Escape'&&expanded){
      event.preventDefault();event.stopPropagation();setOpen(false);setActive(-1);
    }
  };

  return <div className={`searchable-select ${className}`.trim()} style={style} onBlur={(event)=>{
    if(!event.currentTarget.contains(event.relatedTarget)){setOpen(false);setActive(-1);setQuery(null)}
  }}>
    {label&&<label htmlFor={inputProps.id||id}>{label}{required?' *':''}</label>}
    <div className="searchable-select-control" onClick={event=>{
      if(disabled||event.target===input.current)return;
      input.current?.focus();
      setOpen(true);
    }}>
      <Search aria-hidden="true" />
      <input {...inputProps} id={inputProps.id||id} ref={input} role="combobox" type="search" aria-label={ariaLabel||label} aria-invalid={ariaInvalid} required={required} autoComplete="off" data-smart-search
        aria-autocomplete="list" aria-expanded={expanded} aria-controls={`${id}-list`}
        aria-activedescendant={activeOption?`${id}-option-${active}`:undefined}
        title={inputProps.title||(selectedValue&&selectedText)||undefined}
        aria-describedby={[hint?`${id}-hint`:'',showOverflowValue&&valueOverflows&&selectedValue?`${id}-value`:''].filter(Boolean).join(' ')||undefined} aria-busy={loading} disabled={disabled}
        value={query??selectedText} placeholder={loading?'Loading…':placeholder}
        onFocus={(event)=>{setOpen(true);if(selected)event.currentTarget.select()}} onClick={()=>setOpen(true)} onKeyDown={keyDown}
        onChange={(event)=>{setQuery(event.target.value);setActive(-1);setOpen(true);if(selectedValue)commit('')}} />
      <ChevronDown aria-hidden="true" />
    </div>
    {name&&<input type="hidden" form={inputProps.form} name={name} value={selectedValue} disabled={disabled} />}
    {hint&&<small id={`${id}-hint`} className="searchable-select-hint">{hint}</small>}
    {showOverflowValue&&valueOverflows&&selectedValue&&selectedText&&<small id={`${id}-value`} className="searchable-select-full-value">{selectedText}</small>}
    {expanded&&<div className="searchable-select-menu">
      <div className="searchable-select-count" role="status">{matching.length} {matching.length===1?'match':'matches'}{matching.length>visibleOptions.length?` · showing first ${visibleOptions.length}`:''}</div>
      <ul id={`${id}-list`} ref={list} role="listbox" aria-label={label?`Matching ${label}`:'Matching choices'}>
        {visibleOptions.map((option,index)=><li id={`${id}-option-${index}`} key={`${option.value}:${index}`} role="option" tabIndex={-1}
          aria-selected={option.value===selectedValue} aria-disabled={option.disabled} data-active={index===active}
          onPointerDown={(event)=>{if(event.pointerType==='mouse')event.preventDefault()}} onClick={(event)=>{event.preventDefault();event.stopPropagation();choose(option)}}>
          <strong>{option.label}</strong>{option.description&&<small>{option.description}</small>}
        </li>)}
      </ul>
      {!visibleOptions.length&&<p className="searchable-select-empty">{emptyText}</p>}
    </div>}
  </div>;
}

