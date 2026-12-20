import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useApp } from './AppContext';

function ThemeBackdropInner(): React.ReactElement {
  const { theme } = useApp();
  const [c1, c2, c3] = theme.blobColors;

  if (theme.pattern === 'glass') {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.bg }]} pointerEvents="none">
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id="lg1" cx="16%" cy="13%" rx="62%" ry="36%">
              <Stop offset="0%" stopColor={c1} stopOpacity="0.88" />
              <Stop offset="55%" stopColor={c1} stopOpacity="0.34" />
              <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="lg2" cx="88%" cy="34%" rx="60%" ry="34%">
              <Stop offset="0%" stopColor={c2} stopOpacity="0.80" />
              <Stop offset="55%" stopColor={c2} stopOpacity="0.30" />
              <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="lg3" cx="24%" cy="78%" rx="68%" ry="38%">
              <Stop offset="0%" stopColor={c3} stopOpacity="0.78" />
              <Stop offset="55%" stopColor={c3} stopOpacity="0.28" />
              <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="lg4" cx="82%" cy="90%" rx="56%" ry="32%">
              <Stop offset="0%" stopColor={c1} stopOpacity="0.72" />
              <Stop offset="55%" stopColor={c2} stopOpacity="0.28" />
              <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="lgDock" cx="50%" cy="96%" rx="70%" ry="18%">
              <Stop offset="0%" stopColor={theme.accent} stopOpacity="0.36" />
              <Stop offset="55%" stopColor={c2} stopOpacity="0.18" />
              <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="lgOrb" cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.36" />
              <Stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.10" />
              <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="lgAccentOrb" cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0%" stopColor={theme.accent} stopOpacity="0.32" />
              <Stop offset="100%" stopColor={theme.accent} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Ellipse cx="16%" cy="13%" rx="64%" ry="36%" fill="url(#lg1)" />
          <Ellipse cx="88%" cy="34%" rx="60%" ry="35%" fill="url(#lg2)" />
          <Ellipse cx="24%" cy="78%" rx="68%" ry="38%" fill="url(#lg3)" />
          <Ellipse cx="82%" cy="90%" rx="56%" ry="32%" fill="url(#lg4)" />
          <Ellipse cx="50%" cy="96%" rx="70%" ry="18%" fill="url(#lgDock)" />
          <Circle cx="76%" cy="17%" r="108" fill="url(#lgOrb)" />
          <Circle cx="18%" cy="54%" r="86" fill="url(#lgOrb)" />
          <Circle cx="68%" cy="66%" r="120" fill="url(#lgAccentOrb)" />
          <Path
            d="M-40 215 C 110 140, 260 295, 470 190"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1.5"
            fill="none"
          />
          <Path
            d="M-40 495 C 135 420, 290 590, 470 480"
            stroke="rgba(255,255,255,0.11)"
            strokeWidth="1.3"
            fill="none"
          />
          <Path
            d="M-40 725 C 120 660, 265 785, 470 700"
            stroke="rgba(255,255,255,0.09)"
            strokeWidth="1.2"
            fill="none"
          />
        </Svg>
      </View>
    );
  }

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.bg }]} pointerEvents="none">
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="ambTop" cx="80%" cy="8%" rx="66%" ry="32%">
            <Stop offset="0%" stopColor={c1} stopOpacity="0.30" />
            <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="ambBot" cx="14%" cy="90%" rx="58%" ry="28%">
            <Stop offset="0%" stopColor={c2} stopOpacity="0.22" />
            <Stop offset="100%" stopColor={theme.bg} stopOpacity="0" />
          </RadialGradient>

          {theme.pattern === 'dots' && (
            <Pattern id="bgPat" width="22" height="22" patternUnits="userSpaceOnUse">
              <Circle cx="11" cy="11" r="1.2" fill={theme.patternColor} />
            </Pattern>
          )}

          {theme.pattern === 'arcs' && (
            <Pattern id="bgPat" width="60" height="60" patternUnits="userSpaceOnUse">
              <Path
                d="M0 60C18 42 42 42 60 60M0 30C18 12 42 12 60 30"
                stroke={theme.patternColor}
                strokeWidth="1"
                fill="none"
              />
            </Pattern>
          )}

          {theme.pattern === 'waves' && (
            <Pattern id="bgPat" width="80" height="44" patternUnits="userSpaceOnUse">
              <Path
                d="M0 22 Q20 6 40 22 T80 22"
                stroke={theme.patternColor}
                strokeWidth="1"
                fill="none"
              />
            </Pattern>
          )}
        </Defs>

        {theme.pattern !== 'none' && <Rect x="0" y="0" width="100%" height="100%" fill="url(#bgPat)" />}
        <Ellipse cx="80%" cy="8%" rx="68%" ry="32%" fill="url(#ambTop)" />
        <Ellipse cx="14%" cy="90%" rx="60%" ry="30%" fill="url(#ambBot)" />
        <Path
          d="M-30 340 C 120 280, 260 400, 440 310"
          stroke={c3}
          strokeOpacity="0.16"
          strokeWidth="1.2"
          fill="none"
        />
      </Svg>
    </View>
  );
}

export default React.memo(ThemeBackdropInner);
