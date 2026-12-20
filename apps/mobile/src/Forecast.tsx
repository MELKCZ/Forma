import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { ScreenProps } from '@forma/domain';
import { estimate, series } from '@forma/domain/prediction';
import { formatWeight } from '@forma/domain/preferences';
import { useApp } from './AppContext';

function Insight({
  name,
  values,
  label,
}: {
  name: string;
  values: number[];
  label: string;
}) {
  const { prefs, theme } = useApp();
  const result = estimate(values);
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderColor: theme.borderSubtle, paddingVertical: 12 }}>
      <Text style={{ color: theme.text, fontWeight: '700', fontSize: 15.5 }}>{name}</Text>
      <Text style={{ color: theme.accent, fontSize: 19, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
        {result?.next
          ? `≈ ${formatWeight(result.next, prefs.units, prefs.locale, 1)}`
          : values.length < 7
            ? `${values.length} / 7 ${label}`
            : 'Bez spolehlivého odhadu'}
      </Text>
      <Text style={{ color: theme.textMuted, fontSize: 13 }}>
        {values.length
          ? `Poslední hodnota ${formatWeight(values[values.length - 1], prefs.units, prefs.locale, 1)}. `
          : ''}
        {result?.next
          ? `Průměrná chyba v minulosti ${formatWeight(result.mae, prefs.units, prefs.locale, 1)}.`
          : result
            ? 'Trend nepřekonal poslední hodnotu.'
            : 'Doplň další srovnatelné záznamy.'}
      </Text>
    </View>
  );
}

export default function Forecast({ all, day }: ScreenProps) {
  const { theme } = useApp();
  const [adult, setAdult] = useState(false);
  const { weights, loads, lifts } = useMemo(() => series(all, day), [day, all]);

  return (
    <View
      style={{
        backgroundColor: theme.card,
        borderWidth: 1,
        borderColor: theme.border,
        padding: 16,
        gap: 10,
        borderRadius: 18,
      }}
    >
      <Text style={{ fontWeight: '800', color: theme.text, fontSize: 19 }}>Odhad vývoje</Text>
      <Text style={{ color: theme.textMuted, lineHeight: 19, fontSize: 13 }}>
        Orientační trend z posledních 7 až 12 období. Ukážeme ho jen tehdy, když při zpětném testu
        překoná prosté zopakování poslední hodnoty.
      </Text>
      <Insight name="Objem · po posledním celém týdnu" label="týdnů" values={loads} />
      {lifts.length ? (
        lifts.map((l) => (
          <Insight key={l.name} name={`${l.name} · příští e1RM`} label="tréninků" values={l.values} />
        ))
      ) : (
        <Text style={{ color: theme.textMuted }}>Síla · zatím chybí srovnatelné série.</Text>
      )}
      <Text style={{ color: theme.textMuted, fontSize: 12.5, lineHeight: 18 }}>
        e1RM je odhad maxima podle Epleyho z 2–5 opakování při RPE 9–10 nebo zaznamenaném selhání.
        Není cílovou vahou. Pro objem počítáme zátěž × opakování bez zahřívání.
      </Text>
      <Pressable onPress={() => setAdult(!adult)} style={{ paddingVertical: 10 }}>
        <Text style={{ color: theme.accent, fontWeight: '700' }}>
          {adult ? 'Skrýt trend hmotnosti' : 'Je mi 18+ · zobrazit trend hmotnosti'}
        </Text>
      </Pressable>
      {adult && <Insight name="Hmotnost · příští týdenní medián" label="týdnů" values={weights} />}
      <Text style={{ color: theme.textMuted, fontSize: 12.5, lineHeight: 18 }}>
        Týdny počítáme od pondělí. Chybějící týden přeruší řadu. Výšku sledujeme bez předpovědi
        konečného růstu.
      </Text>
    </View>
  );
}
