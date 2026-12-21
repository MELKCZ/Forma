import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Paths } from 'expo-file-system';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { foodPhoto } from '@forma/domain/barcode';
import type { FoodCategory } from '@forma/domain/recipes';
import { useApp } from './AppContext';
import { isCloudMediaUri } from './cloud';

function isLocalAppPhoto(uri?: string): boolean {
  if (!uri || !uri.startsWith('file://') || uri.includes('..')) return false;
  const root = Paths.document.uri.endsWith('/') ? Paths.document.uri : `${Paths.document.uri}/`;
  return uri.startsWith(root);
}

export function inferFoodCategory(name: string): FoodCategory {
  const n = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/(losos|salmon|ryba|fish|tunik|tuna|sardink|makrel|tresk|pstruh)/.test(n)) return 'fish';
  if (/(kure|chicken|kruti|turkey|kachn|duck|drubez)/.test(n)) return 'poultry';
  if (/(vejc|egg|omlet|omelet|volsk|michan)/.test(n)) return 'eggs';
  if (/(hovez|beef|steak|veprov|pork|jatra|liver|mlet|maso|rost|svick|kotlet)/.test(n)) return 'beef';
  if (/(mlek|milk|tvaroh|jogurt|yogurt|syr|cheese|kefir|smetan|cream|maslo|butter|skyr|cottage)/.test(n)) return 'dairy';
  if (/(banan|jablk|apple|pomeranc|orange|boruvk|berr|jahod|hrusk|ovoce|fruit|med|honey|ananas|mango)/.test(n)) return 'fruit';
  return 'mixed';
}

const CAT_PALETTE: Record<FoodCategory, { bg: string; fg: string; accent: string }> = {
  beef: { bg: '#2A1818', fg: '#F07167', accent: '#FFB4A2' },
  poultry: { bg: '#292014', fg: '#F4A261', accent: '#FFD6A5' },
  fish: { bg: '#11222B', fg: '#4CC9F0', accent: '#A8E6FF' },
  eggs: { bg: '#2B2412', fg: '#FFD166', accent: '#FFF3C4' },
  dairy: { bg: '#16212C', fg: '#DCE8F5', accent: '#7BCBFF' },
  fruit: { bg: '#18261B', fg: '#80ED99', accent: '#FFD166' },
  mixed: { bg: '#1C2228', fg: '#A8BACB', accent: '#B6F361' },
};

export function FoodIllustration({
  category,
  size = 64,
}: {
  category: FoodCategory;
  size?: number;
}): React.ReactElement {
  const { theme } = useApp();
  const pal = CAT_PALETTE[category] ?? CAT_PALETTE.mixed;
  const bg = theme.isDark ? pal.bg : theme.surface;

  return (
    <View style={[styles.frame, { width: size, height: size, borderRadius: Math.round(size * 0.24), backgroundColor: bg }]}>
      <Svg width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} viewBox="0 0 64 64" fill="none">
        {category === 'beef' && (
          <>
            <Path
              d="M12 36c-2-11 7-20 20-20 12 0 22 7 21 18-1 10-10 15-22 15-11 0-17-4-19-13z"
              fill={pal.fg}
              fillOpacity={0.28}
              stroke={pal.fg}
              strokeWidth={3}
            />
            <Path
              d="M20 34c2-6 8-9 15-8 5 .6 9 4 8 9-1 4-6 6-12 6-6 0-12-2-11-7z"
              fill={pal.accent}
              fillOpacity={0.35}
              stroke={pal.accent}
              strokeWidth={2}
            />
            <Circle cx={28} cy={33} r={4} fill={pal.bg} stroke={pal.accent} strokeWidth={2} />
          </>
        )}
        {category === 'poultry' && (
          <>
            <Path
              d="M20 18c9-8 23-6 27 4 4 9-1 20-12 22l-9 2-7 8a4 4 0 01-6-5l7-7 2-8c-6-4-7-11-2-16z"
              fill={pal.fg}
              fillOpacity={0.28}
              stroke={pal.fg}
              strokeWidth={3}
              strokeLinejoin="round"
            />
            <Circle cx={34} cy={26} r={5} fill={pal.accent} fillOpacity={0.5} />
          </>
        )}
        {category === 'fish' && (
          <>
            <Path
              d="M10 32c7-12 23-14 34-4l10-8v24l-10-8c-11 10-27 8-34-4z"
              fill={pal.fg}
              fillOpacity={0.26}
              stroke={pal.fg}
              strokeWidth={3}
              strokeLinejoin="round"
            />
            <Path d="M22 25c2 4 2 10 0 14M29 22c3 6 3 14 0 20" stroke={pal.accent} strokeWidth={2} strokeLinecap="round" />
            <Circle cx={17} cy={30} r={2} fill={pal.accent} />
          </>
        )}
        {category === 'eggs' && (
          <>
            <Path
              d="M12 34c-1-10 8-19 20-18 11 1 21 8 20 19-1 10-10 15-21 14-10-1-18-5-19-15z"
              fill={pal.accent}
              fillOpacity={0.85}
              stroke={theme.isDark ? '#FFFFFF' : theme.border}
              strokeWidth={2}
            />
            <Circle cx={31} cy={33} r={10} fill={pal.fg} />
            <Circle cx={28} cy={30} r={3} fill="#FFFFFF" fillOpacity={0.55} />
          </>
        )}
        {category === 'dairy' && (
          <>
            <Rect x={19} y={14} width={26} height={38} rx={6} fill={pal.fg} fillOpacity={0.22} stroke={pal.fg} strokeWidth={3} />
            <Path d="M23 14v-4h18v4M19 30h26" stroke={pal.accent} strokeWidth={2.6} strokeLinecap="round" />
            <Path d="M26 39c3-3 9-3 12 0" stroke={pal.accent} strokeWidth={2.4} strokeLinecap="round" />
          </>
        )}
        {category === 'fruit' && (
          <>
            <Path
              d="M32 20c8-6 18 0 18 12 0 12-8 20-18 20S14 44 14 32c0-12 10-18 18-12z"
              fill={pal.fg}
              fillOpacity={0.26}
              stroke={pal.fg}
              strokeWidth={3}
            />
            <Path d="M32 20c0-6 2-9 6-11" stroke={pal.accent} strokeWidth={3} strokeLinecap="round" />
            <Ellipse cx={39} cy={14} rx={5} ry={3} fill={pal.fg} fillOpacity={0.6} />
          </>
        )}
        {category === 'mixed' && (
          <>
            <Path d="M12 32h40c0 12-9 20-20 20s-20-8-20-20z" fill={pal.fg} fillOpacity={0.24} stroke={pal.fg} strokeWidth={3} />
            <Path d="M20 24c4-6 10-6 12-2 4-5 10-4 12 2" stroke={pal.accent} strokeWidth={3} strokeLinecap="round" />
          </>
        )}
      </Svg>
    </View>
  );
}

export function FoodThumb({
  image,
  category,
  size = 52,
}: {
  image?: string;
  category: FoodCategory;
  size?: number;
}): React.ReactElement {
  const verified = (typeof image === 'string' && isCloudMediaUri(image)) || isLocalAppPhoto(image) ? image : foodPhoto(image);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [verified]);

  const radius = Math.round(size * 0.24);
  const isMealPhoto = Boolean(
    verified?.includes('/media/meals/') || isCloudMediaUri(verified) || isLocalAppPhoto(verified),
  );
  return (
    <View style={[styles.frame, { width: size, height: size, borderRadius: radius }]}>
      <FoodIllustration category={category} size={size} />
      {verified && !failed && (
        <Image
          source={{ uri: verified, cache: 'force-cache' }}
          resizeMode={isMealPhoto ? 'cover' : 'contain'}
          fadeDuration={150}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: size,
            height: size,
            borderRadius: radius,
            opacity: loaded ? 1 : 0,
            backgroundColor: isMealPhoto ? 'transparent' : '#FFFFFF',
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
