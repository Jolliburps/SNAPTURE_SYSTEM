import React,{useState} from 'react';
import {Pressable,View} from 'react-native';
import Question from 'lucide-react-native/icons/circle-question-mark';
import Text from './PublicText';
import {u} from './UpcyclingUI';

const terms:Record<string,{term:string;description:string}>={
  pete_bottles:{term:'PET or PETE',description:'Plastic marked #1. Look for the recycling number on the bottom of a water or soda bottle.'},
  hdpe_containers:{term:'HDPE',description:'Plastic marked #2. Look for the recycling number on the bottom of a thick plastic jug or bottle.'},
};

export default function MaterialHelp({material}:{material:string}){
  const [open,setOpen]=useState(false);
  const info=terms[material];
  if(!info)return null;
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={`What does ${info.term} mean?`}
      accessibilityState={{expanded:open}} onPress={()=>setOpen(value=>!value)} style={[u.headerControl,u.row]}>
      <Question size={19} color="#176b45"/><Text style={u.headerText}>About this plastic</Text>
    </Pressable>
    {open?<Text style={u.body}>{info.term}. {info.description}</Text>:null}
  </View>;
}
