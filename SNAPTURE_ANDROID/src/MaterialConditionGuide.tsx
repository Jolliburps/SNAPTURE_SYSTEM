import React from 'react';
import {Image,StyleSheet,Text,View} from 'react-native';
import type {MaterialGuide} from './api';
import SwipeCards from './SwipeCards';

const WASTE_EXAMPLE_PHOTOS: Record<string, readonly number[]> = {
  pete_bottles: [
    require('./assets/material-examples/waste/pete_bottles-1.jpg'),
    require('./assets/material-examples/waste/pete_bottles-2.jpg'),
    require('./assets/material-examples/waste/pete_bottles-3.jpg'),
  ],
  hdpe_containers: [
    require('./assets/material-examples/waste/hdpe_containers-1.jpg'),
    require('./assets/material-examples/waste/hdpe_containers-2.jpg'),
    require('./assets/material-examples/waste/hdpe_containers-3.jpg'),
  ],
  cardboard: [
    require('./assets/material-examples/waste/cardboard-1.jpg'),
    require('./assets/material-examples/waste/cardboard-2.jpg'),
    require('./assets/material-examples/waste/cardboard-3.jpg'),
  ],
  paper: [
    require('./assets/material-examples/waste/paper-1.jpg'),
    require('./assets/material-examples/waste/paper-2.jpg'),
    require('./assets/material-examples/waste/paper-3.jpg'),
  ],
  fabric_scraps: [
    require('./assets/material-examples/waste/fabric_scraps-1.jpg'),
    require('./assets/material-examples/waste/fabric_scraps-2.jpg'),
    require('./assets/material-examples/waste/fabric_scraps-3.jpg'),
  ],
  coconut_shells: [
    require('./assets/material-examples/waste/coconut_shells-1.jpg'),
    require('./assets/material-examples/waste/coconut_shells-2.jpg'),
    require('./assets/material-examples/waste/coconut_shells-3.jpg'),
  ],
  dry_untreated_wood_scraps: [
    require('./assets/material-examples/waste/dry_untreated_wood_scraps-1.jpg'),
    require('./assets/material-examples/waste/dry_untreated_wood_scraps-2.jpg'),
    require('./assets/material-examples/waste/dry_untreated_wood_scraps-3.jpg'),
  ],
};

export const MATERIAL_EXAMPLE_PHOTOS:Record<string,number>={
  pete_bottles:WASTE_EXAMPLE_PHOTOS.pete_bottles[0],
  hdpe_containers:WASTE_EXAMPLE_PHOTOS.hdpe_containers[1],
  cardboard:WASTE_EXAMPLE_PHOTOS.cardboard[0],
  paper:WASTE_EXAMPLE_PHOTOS.paper[1],
  fabric_scraps:WASTE_EXAMPLE_PHOTOS.fabric_scraps[2],
  coconut_shells:WASTE_EXAMPLE_PHOTOS.coconut_shells[0],
  dry_untreated_wood_scraps:WASTE_EXAMPLE_PHOTOS.dry_untreated_wood_scraps[0],
};
const GUIDES:Record<string,{checks:string;prepare:string;limit:string}>={
  pete_bottles:{checks:'Look for #1. Check what the bottle held and look for cracks or dents.',prepare:'Clean and dry bottles that held food or drinks.',limit:'Set aside bottles with chemical or unknown contents. Scan damaged bottles to check for a suitable project.'},
  hdpe_containers:{checks:'Look for #2. Check what the container held and look for cracks or residue.',prepare:'Confirm what it held before cleaning. Leave unknown contents in the container.',limit:'Keep detergent, chemical and unknown-content containers out of home projects.'},
  cardboard:{checks:'Check for wetness, mold, dirt and weak spots.',prepare:'Keep it dry and check whether the project accepts tape or coatings.',limit:'Set aside moldy or contaminated cardboard. Recheck wet pieces and measure torn ones before reuse.'},
  paper:{checks:'Check for wetness, dirt, coatings and usable size.',prepare:'Keep clean paper dry. Check whether the project accepts coatings or attachments.',limit:'Set aside moldy or contaminated paper. Recheck wet or uncertain paper before reuse.'},
  fabric_scraps:{checks:'Check for dirt, dampness and pins. Measure the usable piece.',prepare:'If it’s safe to wash, follow the care label and dry it fully.',limit:'Set aside fabric with mold or chemical contamination.'},
  coconut_shells:{checks:'Look for flesh, moisture, dirt, cracks and sharp edges.',prepare:'Remove flesh, clean the shell and let it dry.',limit:'Use cracked shells only for projects that accept them. Follow the project’s sharp-edge instructions.'},
  dry_untreated_wood_scraps:{checks:'Confirm the wood is untreated. Check for paint, dampness, mold and nails.',prepare:'Follow the project’s instructions before cutting or sanding.',limit:'Set aside painted, treated, moldy or unknown wood, and pieces with hardware.'},
};

export default function MaterialConditionGuide({guide}:{guide:MaterialGuide}){
  const content=GUIDES[guide.label];
  if(!content)return null;
  const photos=WASTE_EXAMPLE_PHOTOS[guide.label];
  const cards=guide.examples.slice(0,photos.length).map((example,index)=>({
    key:example,
    render:(nearby:boolean)=><>
      <View style={s.photoFrame}>
        {nearby?<Image source={photos[index]} resizeMode="contain" resizeMethod="resize"
          accessibilityLabel={example} style={s.photo}/>:null}
      </View>
      <Text style={s.caption}>{example}</Text>
    </>,
  }));
  return <>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.heading}>Common examples</Text>
      {cards.length>1?<Text style={s.body}>Swipe to see the other examples.</Text>:null}
      {cards.length?<SwipeCards name="waste example" cards={cards} cardStyle={s.exampleCard}/>:null}
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.heading}>Before upcycling</Text>
      <Text style={s.body}><Text style={s.label}>Check </Text>{content.checks}</Text>
      <Text style={s.body}><Text style={s.label}>Prepare </Text>{content.prepare}</Text>
      <Text style={s.body}><Text style={s.label}>Watch for </Text>{content.limit}</Text>
    </View>
  </>;
}
const s=StyleSheet.create({
  card:{padding:18,borderRadius:18,borderWidth:1,borderColor:'#dce9df',backgroundColor:'#fff',marginBottom:16},
  heading:{fontSize:18,lineHeight:25,fontWeight:'700',color:'#143f30',marginBottom:12},
  label:{fontWeight:'700',color:'#143f30'},
  body:{fontSize:14,lineHeight:22,color:'#35483e',marginBottom:8},
  exampleCard:{padding:0},
  photoFrame:{width:'100%',aspectRatio:1,maxHeight:270,backgroundColor:'#edf4ee',borderTopLeftRadius:22,borderTopRightRadius:22,overflow:'hidden'},
  photo:{width:'100%',height:'100%'},
  caption:{fontSize:15,lineHeight:21,fontWeight:'700',color:'#143f30',paddingHorizontal:14,paddingVertical:10},
});
