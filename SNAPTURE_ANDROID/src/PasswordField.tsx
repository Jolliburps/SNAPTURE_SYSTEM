import React, { useState, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';

type KeyboardProps = Pick<TextInputProps,'returnKeyType'|'submitBehavior'|'onSubmitEditing'|'onFocus'|'onBlur'>;

export default function PasswordField({label,value,onChangeText,placeholder,style,newPassword=false,editable=true,inputRef,keyboardProps}:{label:string;value:string;onChangeText:(value:string)=>void;placeholder:string;style?:StyleProp<ViewStyle>;newPassword?:boolean;editable?:boolean;inputRef?:Ref<React.ComponentRef<typeof TextInput>>;keyboardProps?:KeyboardProps}) {
  const [visible,setVisible]=useState(false);
  return <View style={[style,s.field]}>
    <TextInput ref={inputRef} {...keyboardProps} accessibilityLabel={label} value={value} onChangeText={onChangeText} editable={editable} placeholder={placeholder} placeholderTextColor="#63756a" secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} autoComplete={newPassword?'new-password':'current-password'} textContentType={newPassword?'newPassword':'password'} style={s.input}/>
    <Pressable accessibilityRole="button" accessibilityLabel={`${visible?'Hide':'Show'} ${label.toLowerCase()}`} accessibilityState={{checked:visible}} onPress={()=>setVisible(previous=>!previous)} style={s.toggle}>
      {visible?<EyeOff size={22} color="#176b45"/>:<Eye size={22} color="#176b45"/>}
    </Pressable>
  </View>;
}
const s=StyleSheet.create({field:{flexDirection:'row',alignItems:'center'},input:{flex:1,minWidth:0,minHeight:48,color:'#24352c',paddingVertical:10,paddingLeft:0,paddingRight:8,fontSize:14},toggle:{minWidth:44,minHeight:48,alignItems:'center',justifyContent:'center'}});
