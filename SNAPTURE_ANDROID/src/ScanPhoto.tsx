import React,{useEffect,useState} from 'react';
import {Image,type ImageProps} from 'react-native';
import {API_BASE_URL,getStoredToken,imageUrl} from './api';

export default function ScanPhoto({path,...props}:Omit<ImageProps,'source'> & {path:string}){
  const uri=imageUrl(path);
  const backendOrigin=API_BASE_URL?.replace(/\/api$/,'');
  const isPrivate=!!backendOrigin && uri.startsWith(`${backendOrigin}/`) &&
    /^\/(?:protected-)?media\/(scenes|predictions)\//.test(uri.slice(backendOrigin.length));
  const [token,setToken]=useState<string|null>(null);
  useEffect(()=>{
    if(!isPrivate)return;
    let active=true;
    getStoredToken().then(value=>{if(active)setToken(value);}).catch(()=>undefined);
    return ()=>{active=false;};
  },[isPrivate]);
  const source=isPrivate?(token?{uri,headers:{Authorization:`Bearer ${token}`}}:undefined):{uri};
  return <Image {...props} source={source}/>;
}
