import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { getLearningInformation, publicFileUrl, type LearningEntry } from './api';
import useContentRefresh from './useContentRefresh';
import BookOpen from 'lucide-react-native/icons/book-open';
import Droplets from 'lucide-react-native/icons/droplets';
import Leaf from 'lucide-react-native/icons/leaf';
import Recycle from 'lucide-react-native/icons/recycle';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import Trash from 'lucide-react-native/icons/trash';

type ReferenceTopic = LearningEntry & { icon: typeof BookOpen };

const localReferences: ReferenceTopic[] = [
  {
    key: 'cesd-household-hazardous', version: 1, title: 'Household hazardous waste', category: 'Hazardous waste',
    summary: 'Keep chemicals labeled and separate; never mix them or pour them down a drain.',
    instructions: [
      'Keep products in labeled containers, away from children, pets, heat, and sunlight.',
      'Do not mix, drain, or burn chemicals. Wear gloves when handling them.',
      'Ask your barangay or CESD about collection. Avoid unknown or leaking containers.',
    ],
    warnings: 'The companion flyer gives separate handling rules for health facilities. Do not handle sharps or medical waste at home.',
    source: 'Source: Bacoor City Environment Service Department (CESD), Household Hazardous Waste Collection flyer.',
    review_note: 'Household safety summary of the supplied flyer.', review_level: 'source_checked', icon: ShieldAlert,
  },
  {
    key: 'cesd-healthcare-waste', version: 1, title: 'Infectious waste at health facilities', category: 'Hazardous waste',
    summary: 'Never handle used needles or medical waste - leave it to trained handlers.',
    instructions: [
      'The detailed sorting and transport steps are for trained health-facility handlers.',
      'Put sharps in puncture-resistant boxes; keep infectious waste separate.',
      'Never handle medical sharps at home. Contact a clinic or local authority.',
    ],
    warnings: 'Never touch a used needle, vial, or unknown medical waste.',
    source: 'Source: Bacoor CESD, Hazardous Waste Collection flyer (health-facility guidance).',
    review_note: 'Scope is limited to the facilities identified in the supplied flyer.', review_level: 'source_checked', icon: ShieldAlert,
  },
  {
    key: 'cesd-compost-learning', version: 1, title: 'Make compost from kitchen scraps', category: 'Composting',
    summary: 'Layer suitable scraps; keep oils and chemicals out, and ask an adult to cut bottles.',
    instructions: [
      'Use fruit and vegetable scraps, leaves, and suitable garden trimmings.',
      'Layer moist scraps with dry leaves and soil; keep the mix slightly moist.',
      'Keep out oils and chemicals. Wear gloves, wash hands, and ask an adult to cut.',
    ],
    warnings: 'The bottle method in the flyer uses cutting tools. Do not cut a bottle without safe supervision and suitable tools.',
    source: 'Source: Bacoor CESD, Gabay sa Pagkokompos (front and back panels).',
    review_note: 'Short household summary; the diagrams contain the full illustrated method.', review_level: 'source_checked', icon: Leaf,
  },
  {
    key: 'cesd-sanitation-awareness', version: 1, title: 'Septic tank desludging', category: 'Septic tank care',
    summary: 'Use an authorized service and never open or enter a septic tank.',
    instructions: [
      'Slow drains, bad smells, backups, or soggy ground? Contact a qualified provider.',
      'The flyer suggests desludging every 3-5 years; confirm timing for your tank locally.',
      'Keep wipes, plastics, grease, and chemicals out of drains. Never enter the tank.',
    ],
    warnings: 'Never enter a septic tank or open it without professional assistance.',
    source: 'Source: Bacoor CESD, Desludging Saves Lives / sanitation awareness flyers (both panels).',
    review_note: 'The suggested interval is reproduced only as general flyer guidance; verify current timing and providers with CESD.', review_level: 'source_checked', icon: Droplets,
  },
  {
    key: 'cesd-program-background', version: 1, title: 'About Bacoor CESD', category: 'Local services',
    summary: 'CESD materials describe local environmental and sanitation work.',
    instructions: [
      'The supplied materials show waste collection, composting, clean-up, and sanitation programs.',
      'For a current schedule or service, check with CESD or your barangay before making plans.',
    ],
    warnings: 'The flyer is background information, not a current event notice or service schedule.',
    source: 'Source: Bacoor CESD, Gabay sa Pagkokompos and department information flyer.',
    review_note: 'Department background only; no current service availability is implied.', review_level: 'source_checked', icon: BookOpen,
  },
  {
    key: 'bacoor-policy-segregation', version: 1, title: 'Sort waste where it starts', category: 'Bacoor Waste Ordinances & Policies',
    summary: 'The presentation emphasizes sorting household and business waste at its source.',
    instructions: [
      'Keep recyclable, biodegradable, and other waste separated where it is produced.',
      'Use suitable covered bins and keep separated recyclables from mixed waste.',
      'Follow the collection instructions shared by your barangay or CESD.',
    ],
    warnings: 'This is a summary of a supplied presentation, not a verified statement of current rules or penalties.',
    source: 'Source: Bacoor City solid waste management presentation, created by Vincent Vanta.',
    review_note: 'Policy summary only. Confirm current requirements with Bacoor CESD.', review_level: 'source_checked', icon: Recycle,
  },
  {
    key: 'bacoor-policy-collection', version: 1, title: 'Keep collection areas clean', category: 'Bacoor Waste Ordinances & Policies',
    summary: 'The slides highlight proper bins, careful set-out, and covered waste during transport.',
    instructions: [
      'Keep waste contained and follow the local collection arrangement.',
      'Do not dump waste in streets, waterways, vacant lots, or other public places.',
      'The presentation says waste loads should be covered during transport.',
    ],
    warnings: 'Collection times and enforcement details are not confirmed by this summary.',
    source: 'Source: Bacoor City solid waste management presentation, created by Vincent Vanta.',
    review_note: 'Policy summary only. Confirm current requirements with Bacoor CESD.', review_level: 'source_checked', icon: Trash,
  },
  {
    key: 'bacoor-policy-pollution', version: 1, title: 'Prevent waste from reaching drains and waterways', category: 'Bacoor Waste Ordinances & Policies',
    summary: 'The presentation calls attention to pollution from dumping, burning, and improper liquid waste disposal.',
    instructions: [
      'Keep used cooking oil and grease out of drains; ask about approved local collection.',
      'Do not burn or dump household waste in open areas or waterways.',
      'Use qualified services for sewage and septic tank care.',
    ],
    warnings: 'Exact legal requirements, service schedules, and penalties are not established by this summary.',
    source: 'Source: Bacoor City solid waste management presentation, created by Vincent Vanta.',
    review_note: 'Policy summary only. Confirm current requirements with Bacoor CESD.', review_level: 'source_checked', icon: Droplets,
  },
];

function mergeReferences(published: LearningEntry[]): LearningEntry[] {
  const bundledKeys = new Set(localReferences.map(entry => entry.key));
  return [...localReferences, ...published.map(entry => bundledKeys.has(entry.key)
    ? { ...entry, key: `${entry.key}-published` }
    : entry)];
}

function topicIcon(entry: LearningEntry) {
  const local = localReferences.find(topic => topic.key === entry.key);
  if (local) return local.icon;
  const category = entry.category.toLowerCase();
  if (category.includes('hazard') || category.includes('safety')) return ShieldAlert;
  if (category.includes('compost')) return Leaf;
  if (category.includes('water') || category.includes('sanitation')) return Droplets;
  if (category.includes('waste') || category.includes('recovery')) return Recycle;
  return BookOpen;
}

export default function CESDLearning() {
  const [published, setPublished] = useState<LearningEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const [offlineNotice, setOfflineNotice] = useState(false);
  const { revision, refresh } = useContentRefresh();
  const entries = useMemo(() => mergeReferences(published), [published]);

  useEffect(() => {
    let active = true;
    getLearningInformation()
      .then(result => {
        if (active) {
          setPublished(result.entries);
          setOfflineNotice(false);
        }
      })
      .catch(() => {
        if (active) setOfflineNotice(true);
      });
    return () => { active = false; };
  }, [revision]);

  async function openAttachment(entry: LearningEntry) {
    const url = entry.file_url ? publicFileUrl(entry.file_url) : '';
    setAttachmentError('');
    try {
      if (!url) throw new Error('The attachment address is unavailable.');
      await Linking.openURL(url);
    } catch {
      setAttachmentError('Unable to open this attachment. Check your connection and try again.');
    }
  }

  const groups = entries.reduce<Array<{ title: string; items: LearningEntry[] }>>((result, entry) => {
    const existing = result.find(group => group.title === entry.category);
    if (existing) existing.items.push(entry);
    else result.push({ title: entry.category, items: [entry] });
    return result;
  }, []);

  return <View style={s.section}>
    <View style={s.libraryHeader}>
      <View style={s.libraryIcon}><BookOpen size={24} color="#fff" /></View>
      <Text accessibilityRole="header" style={s.title}>CESD reference library</Text>
      <Text style={s.intro}>Practical waste guides and a summary of Bacoor waste policies.</Text>
      <Pressable
        accessibilityRole="button"
        onPress={refresh}
        style={({ pressed }) => [s.refresh, pressed && s.refreshPressed]}
      >
        <Text style={s.secondaryActionLabel}>Refresh references</Text>
      </Pressable>
    </View>
    {offlineNotice ? <Text style={s.offline}>Offline copies are ready. Online references could not be refreshed.</Text> : null}
    {attachmentError ? <Text accessibilityRole="alert" style={s.error}>{attachmentError}</Text> : null}
    {groups.map(group => <View key={group.title} style={s.group}>
      <Text accessibilityRole="header" style={s.groupTitle}>{group.title}</Text>
      {group.items.map(entry => {
        const Icon = topicIcon(entry);
        const expanded = selected === entry.key;
        const detailsLabel = expanded ? 'Hide details' : 'Read details';
        return <View key={entry.key} style={[s.card, expanded && s.cardExpanded]}>
          <View style={s.cardHeader}>
            <View style={s.topicIcon}><Icon size={23} color="#176b45" /></View>
            <Text accessibilityRole="header" style={s.heading}>{entry.title}</Text>
          </View>
          <Text style={s.body}>{entry.summary}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${detailsLabel}: ${entry.title}`}
            accessibilityState={{ expanded }}
            onPress={() => setSelected(current => current === entry.key ? null : entry.key)}
            style={({ pressed }) => [
              s.detailsButton,
              expanded && s.detailsButtonExpanded,
              pressed && (expanded ? s.detailsButtonExpandedPressed : s.detailsButtonPressed),
            ]}
          >
            <Text style={[s.detailsButtonLabel, expanded && s.detailsButtonLabelExpanded]}>{detailsLabel}</Text>
          </Pressable>
          {expanded && (entry.instructions.length > 0 || entry.warnings) ? <View style={s.details}>
            {entry.instructions.length > 0 ? <View style={s.detailList}>
              {entry.instructions.slice(0, 3).map((line, index) => <View key={`${entry.key}-${index}`} style={s.bulletRow}>
                <Text style={s.bullet}>&#8226;</Text>
                <Text style={s.detail}>{line}</Text>
              </View>)}
            </View> : null}
            {entry.warnings ? <Text style={s.warning}>{entry.warnings}</Text> : null}
          </View> : null}
          <View style={s.cardFooter}>
            {expanded && entry.effective_date ? <Text style={s.source}>Published date: {entry.effective_date}</Text> : null}
            <Text selectable style={s.source}>{entry.source}</Text>
            {expanded && entry.file_url ? <Pressable accessibilityRole="link" onPress={() => openAttachment(entry)} style={s.attachmentLink}><Text style={s.secondaryActionLabel}>Open full reference</Text></Pressable> : null}
          </View>
        </View>;
      })}
    </View>)}
    <Text style={s.policyNote}>Bacoor policy cards summarize the supplied presentation for learning. They do not confirm current rules, penalties, or collection schedules.</Text>
  </View>;
}

const s = StyleSheet.create({
  section: { paddingBottom: 8 },
  libraryHeader: { backgroundColor: '#e8f5ec', borderColor: '#cfe4d5', borderWidth: 1, borderRadius: 22, padding: 18 },
  libraryIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#176b45', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { fontSize: 27, lineHeight: 33, fontWeight: '800', color: '#143f30' },
  intro: { fontSize: 15, lineHeight: 22, color: '#40594b', marginTop: 6 },
  refresh: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 9, marginTop: 14, borderRadius: 12, borderWidth: 1, borderColor: '#a9cbb7', backgroundColor: '#fff' },
  refreshPressed: { backgroundColor: '#f5f9f5' },
  secondaryActionLabel: { color: '#176b45', fontSize: 14, fontWeight: '700' },
  group: { marginTop: 24, gap: 10 },
  groupTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', color: '#143f30' },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce9df', borderRadius: 18, padding: 16 },
  cardExpanded: { borderColor: '#8ab59c' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  topicIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: '#e8f5ec', alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '800', color: '#143f30' },
  body: { fontSize: 15, lineHeight: 22, color: '#35483e', marginTop: 10 },
  detailsButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: '#176b45', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10, marginTop: 14 },
  detailsButtonPressed: { backgroundColor: '#143f30' },
  detailsButtonExpanded: { backgroundColor: '#e8f5ec' },
  detailsButtonExpandedPressed: { backgroundColor: '#d6ebdc' },
  detailsButtonLabel: { color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  detailsButtonLabelExpanded: { color: '#143f30' },
  details: { backgroundColor: '#f5f9f5', borderRadius: 12, padding: 12, marginTop: 12, gap: 10 },
  detailList: { gap: 8 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bullet: { color: '#176b45', fontSize: 16, lineHeight: 22 },
  detail: { flex: 1, color: '#35483e', fontSize: 15, lineHeight: 22 },
  cardFooter: { borderTopWidth: 1, borderTopColor: '#e5eee7', paddingTop: 10, marginTop: 12, gap: 4 },
  source: { fontSize: 12, color: '#53665c', lineHeight: 17 },
  attachmentLink: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 48 },
  warning: { color: '#754411', fontSize: 14, lineHeight: 20, backgroundColor: '#fff3df', borderRadius: 8, padding: 10 },
  offline: { fontSize: 13, lineHeight: 18, color: '#40594b', backgroundColor: '#e8f5ec', padding: 10, borderRadius: 10, marginTop: 10 },
  error: { color: '#a12020', marginTop: 10 },
  policyNote: { fontSize: 12, color: '#53665c', lineHeight: 18, marginTop: 18 },
});
