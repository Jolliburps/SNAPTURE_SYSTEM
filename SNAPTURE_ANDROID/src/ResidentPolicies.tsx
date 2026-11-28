import React, {useState} from 'react';
import {Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';

const policies = {
  terms: {
    title: 'Terms of Use',
    sections: [
      ['Using SNAPTURE', 'Use SNAPTURE to identify materials, check sorting guidance, and explore upcycling projects. Camera results are estimates. If the material or its previous contents are uncertain, follow local collection guidance before reusing it.'],
      ['Your account', 'Use an email address you can access and keep your password private. Enter accurate information when you report a material, its condition, or known chemical contact.'],
      ['Community posts', 'Share only projects and photos you have permission to share. Keep other people’s personal details out of your photos and comments. You can remove comments you wrote or unpublish a project you shared.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      ['Account and profile', 'SNAPTURE uses your email to manage your account. Nickname and barangay are optional. You can update profile details from Profile.'],
      ['Scans and drafts', 'Photos you submit and item details are processed to assess the material and provide guidance. Saved scans appear in Scan History, where you can delete them. Draft scans, answers, and comments are stored on your device so you can resume unfinished work.'],
      ['What other residents can see', 'When you post a project to Community, other residents can see your displayed name, finished project, and the progress photos you chose to share. Comments and ratings appear with the project according to the app’s Community features.'],
      ['Optional research sharing', 'If you choose to contribute a scan for research, authorized reviewers can inspect the submitted image and item answers. You can withdraw the contribution in the item assessment.'],
    ],
  },
} as const;

export default function ResidentPolicies({registering, disabled}: {registering:boolean; disabled:boolean}) {
  const [open, setOpen] = useState<keyof typeof policies | null>(null);
  const policy = open ? policies[open] : null;
  const close = () => setOpen(null);
  return <View style={styles.footer}>
    {registering && <Text style={styles.intro}>Review these before creating an account.</Text>}
    <View style={styles.links}>
      <Pressable accessibilityRole="button" accessibilityLabel="Terms of Use" disabled={disabled} onPress={() => {Keyboard.dismiss();setOpen('terms');}} style={styles.link}>
        <Text style={styles.linkText}>Terms of Use</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Privacy Policy" disabled={disabled} onPress={() => {Keyboard.dismiss();setOpen('privacy');}} style={styles.link}>
        <Text style={styles.linkText}>Privacy Policy</Text>
      </Pressable>
    </View>
    {policy && <Modal visible animationType="none" onRequestClose={close}>
      <SafeAreaView style={styles.screen} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{policy.title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Close ${policy.title}`} onPress={close} style={styles.link}>
            <Text style={styles.linkText}>Done</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.intro}>SNAPTURE resident prototype</Text>
          {policy.sections.map(([title, body]) => <View key={title} style={styles.section}>
            <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
            <Text style={styles.body}>{body}</Text>
          </View>)}
        </ScrollView>
      </SafeAreaView>
    </Modal>}
  </View>;
}

const styles = StyleSheet.create({
  footer:{marginTop:8,borderTopWidth:1,borderTopColor:'#dce8df',paddingTop:7},
  intro:{color:'#53695e',fontSize:13,lineHeight:19,textAlign:'center'},
  links:{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',columnGap:10},
  link:{minHeight:44,paddingHorizontal:9,justifyContent:'center'},
  linkText:{color:'#176b45',fontSize:14,fontWeight:'700',textDecorationLine:'underline'},
  screen:{flex:1,backgroundColor:'#f5f9f5'},
  header:{paddingHorizontal:20,paddingVertical:8,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,borderBottomWidth:1,borderBottomColor:'#dce8df'},
  title:{flexShrink:1,color:'#143f30',fontSize:24,fontWeight:'800'},
  content:{padding:20,paddingBottom:40,gap:20},
  section:{gap:5},
  heading:{color:'#143f30',fontSize:17,lineHeight:23,fontWeight:'700'},
  body:{color:'#35483e',fontSize:15,lineHeight:23},
});
