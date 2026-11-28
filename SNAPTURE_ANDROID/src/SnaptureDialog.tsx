import React,{createContext,useCallback,useContext,useRef,useState} from 'react';
import {AccessibilityInfo,Alert,Keyboard,Modal,Pressable,ScrollView,StyleSheet,Text,View,type AlertButton} from 'react-native';
import {useReducedMotion} from './motion';

type Prompt = {title:string; message?:string; buttons:AlertButton[]};
export type ShowDialog = (title:string,message?:string,buttons?:AlertButton[])=>void;

const fallback:ShowDialog=(...args)=>Alert.alert(...args);
const DialogContext=createContext<ShowDialog>(fallback);

export const useSnaptureDialog=()=>useContext(DialogContext);

export function SnaptureDialogProvider({children}:{children:React.ReactNode}){
  const reduced=useReducedMotion();
  const queue=useRef<Prompt[]>([]);
  const [prompt,setPrompt]=useState<Prompt|null>(null);
  const show=useCallback<ShowDialog>((title,message,buttons)=>{
    Keyboard.dismiss();
    const next={title,message,buttons:buttons?.length?buttons:[{text:'OK'}]};
    queue.current.push(next);
    if(queue.current.length===1)setPrompt(next);
  },[]);
  const close=(current:Prompt,button?:AlertButton)=>{
    if(queue.current[0]!==current)return;
    queue.current.shift();
    setPrompt(queue.current[0] || null);
    button?.onPress?.();
  };

  return <DialogContext.Provider value={show}>
    {children}
    {prompt?<Modal visible transparent statusBarTranslucent animationType={reduced?'none':'fade'}
      onShow={()=>AccessibilityInfo.announceForAccessibility([prompt.title,prompt.message].filter(Boolean).join('. '))}
      onRequestClose={()=>close(prompt,prompt.buttons.find(button=>button.style==='cancel'))}>
      <View style={s.overlay}>
        <View style={s.dialog} accessibilityViewIsModal>
          <ScrollView style={s.scroll} contentContainerStyle={s.content} bounces={false}>
            <Text accessibilityRole="header" style={s.title}>{prompt.title}</Text>
            {prompt.message?<Text style={s.message}>{prompt.message}</Text>:null}
            <View style={s.actions}>
              {prompt.buttons.map((button,index)=>{
                const cancel=button.style==='cancel';
                const danger=button.style==='destructive';
                return <Pressable key={index} accessibilityRole="button" accessibilityLabel={button.text}
                  onPress={()=>close(prompt,button)}
                  style={({pressed})=>[s.button,prompt.buttons.length===1 && s.single,cancel?s.cancel:danger?s.danger:s.primary,pressed && s.pressed]}>
                  <Text style={[s.buttonText,cancel && s.cancelText]}>{button.text}</Text>
                </Pressable>;
              })}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>:null}
  </DialogContext.Provider>;
}

const s=StyleSheet.create({
  overlay:{flex:1,justifyContent:'center',alignItems:'center',padding:24,backgroundColor:'#09191299'},
  dialog:{width:'100%',maxWidth:360,maxHeight:'85%',borderRadius:22,backgroundColor:'#fff',elevation:8,overflow:'hidden'},
  scroll:{flexGrow:0,flexShrink:1},
  content:{padding:22},
  title:{color:'#143f30',fontSize:22,lineHeight:29,fontWeight:'800'},
  message:{color:'#35483e',fontSize:15,lineHeight:22,marginTop:8},
  actions:{flexDirection:'row',alignItems:'stretch',flexWrap:'wrap',gap:8,marginTop:20},
  button:{flexGrow:1,minHeight:48,minWidth:96,paddingHorizontal:12,paddingVertical:9,borderRadius:12,justifyContent:'center',alignItems:'center'},
  single:{flexBasis:'100%'},
  cancel:{backgroundColor:'#edf3e9'},
  primary:{backgroundColor:'#176b45'},
  danger:{backgroundColor:'#a5302d'},
  pressed:{opacity:.78},
  buttonText:{color:'#fff',fontSize:14,lineHeight:20,fontWeight:'800',textAlign:'center'},
  cancelText:{color:'#176b45'},
});
