import { StyleSheet, View } from 'react-native';
import { Check, Code2, FileText } from 'lucide-react-native';
import { useThemeColors } from '../../constants/theme';

export function RevisionProgressHeader({ step }: { step: 1 | 2 | 3 | 4 }) {
  const { C } = useThemeColors();
  return (
    <View style={s.row}>
      {[FileText, Check, Code2, Check].map((Icon, i) => (
        <View
          key={i}
          style={[
            s.dot,
            { backgroundColor: C.track },
            i + 1 <= step && { backgroundColor: C.primary },
          ]}
        >
          <Icon size={15} color={i + 1 <= step ? '#fff' : C.muted} />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
