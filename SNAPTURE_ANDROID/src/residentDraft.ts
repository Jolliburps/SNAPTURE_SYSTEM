import AsyncStorage from '@react-native-async-storage/async-storage';
import {createContext,useContext,useEffect,useRef,useState,type SetStateAction} from 'react';

export const ResidentDraftAccount=createContext<number | undefined>(undefined);
const writes=new Map<string,Promise<void>>();

function enqueue(key:string, action:()=>Promise<void>){
  const next=(writes.get(key) ?? Promise.resolve()).then(action).catch(()=>undefined);
  writes.set(key,next);
  void next.then(()=>{if(writes.get(key)===next)writes.delete(key);});
}

export function useResidentDraft<T>(name:string | undefined, initial:T){
  const account=useContext(ResidentDraftAccount);
  const key=account!==undefined && name ? `snapture:resident-draft:v1:${account}:${name}` : null;
  const scope=key ?? name ?? null;
  const initialValue=useRef(initial);
  const [state,setState]=useState<{key:string|null;value:T;ready:boolean}>(()=>({key:scope,value:initial,ready:!key}));
  const latest=useRef(state);
  const value=state.key===scope ? state.value : initialValue.current;
  const ready=!key || (state.key===scope && state.ready);
  function update(next:T){
    const entry={key:scope,value:next,ready:true};
    latest.current=entry;
    setState(entry);
  }
  useEffect(()=>{
    if(!key)return;
    let active=true;
    const before=latest.current;
    void (async()=>{
      let value=initialValue.current;
      try {
        await writes.get(key);
        const stored=await AsyncStorage.getItem(key);
        if(stored)value=JSON.parse(stored) as T;
      } catch { /* Working state remains available when storage fails. */ }
      if(active && latest.current===before)update(value);
    })();
    return ()=>{active=false;};
    // Restore only when the account or draft identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key]);
  function setDraft(action:SetStateAction<T>){
    const current=latest.current.key===scope ? latest.current.value : initialValue.current;
    const next=typeof action==='function' ? (action as (previous:T)=>T)(current) : action;
    update(next);
    if(key){
      const encoded=JSON.stringify(next);
      enqueue(key,()=>AsyncStorage.setItem(key,encoded));
    }
  }
  function clear(){
    update(initialValue.current);
    if(key)enqueue(key,()=>AsyncStorage.removeItem(key));
  }
  return {value,setDraft,clear,ready};
}
