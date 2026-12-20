import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'utensils'
  | 'dumbbell'
  | 'trendUp'
  | 'ruler'
  | 'settings'
  | 'archive'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'chevronUp'
  | 'close'
  | 'plus'
  | 'check'
  | 'scan'
  | 'search'
  | 'externalLink'
  | 'flame'
  | 'protein'
  | 'carbs'
  | 'fat'
  | 'calcium'
  | 'sun'
  | 'mineral'
  | 'zinc'
  | 'magnesium'
  | 'iron'
  | 'phosphorus'
  | 'salt'
  | 'fiber'
  | 'sugar'
  | 'coin'
  | 'timer'
  | 'star'
  | 'cart'
  | 'box'
  | 'heart'
  | 'comment'
  | 'share'
  | 'bookmark'
  | 'users'
  | 'user'
  | 'alert'
  | 'palette'
  | 'globe'
  | 'eye'
  | 'sliders'
  | 'flashlight'
  | 'camera'
  | 'calendar'
  | 'undo'
  | 'sparkles'
  | 'scale'
  | 'moon'
  | 'map'
  | 'book'
  | 'trash'
  | 'trophy'
  | 'crown'
  | 'shield'
  | 'zap'
  | 'tag'
  | 'userPlus'
  | 'lock'
  | 'refresh'
  | 'award'
  | 'mail'
  | 'logOut'
  | 'link'
  | 'watch'
  | 'battery'
  | 'activity'
  | 'footprints'
  | 'bed'
  | 'image'
  | 'edit'
  | 'grid'
  | 'bell';

export type AppIconProps = {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  filled?: boolean;
};

export function AppIcon({
  name,
  size = 20,
  color = '#F4F7FA',
  strokeWidth = 2,
  filled = false,
}: AppIconProps): React.ReactElement {
  const fill = filled ? color : 'none';
  const strokeProps = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (name) {
    case 'home':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-7H9v7H4a1 1 0 01-1-1v-9.5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'utensils':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M5 3v6a3 3 0 006 0V3M8 3v18M19 3c-2.5 2.5-3 6-3 10h3V3zm0 10v8" {...strokeProps} />
        </Svg>
      );
    case 'dumbbell':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M2 10v4M5 6.5v11M8 8v8M8 12h8M16 8v8M19 6.5v11M22 10v4" {...strokeProps} />
        </Svg>
      );
    case 'trendUp':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 17l6-6 4 4 8-9M15 6h6v6" {...strokeProps} />
        </Svg>
      );
    case 'ruler':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 20V4M7 9l5-5 5 5M4 20h16" {...strokeProps} />
        </Svg>
      );
    case 'settings':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={3.2} {...strokeProps} />
          <Path
            d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"
            {...strokeProps}
          />
        </Svg>
      );
    case 'archive':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 5h18v4H3zM5 9v10a1 1 0 001 1h12a1 1 0 001-1V9M10 13h4" {...strokeProps} />
        </Svg>
      );
    case 'chevronLeft':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M15 6l-6 6 6 6" {...strokeProps} />
        </Svg>
      );
    case 'chevronRight':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M9 6l6 6-6 6" {...strokeProps} />
        </Svg>
      );
    case 'chevronDown':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M6 9l6 6 6-6" {...strokeProps} />
        </Svg>
      );
    case 'chevronUp':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M6 15l6-6 6 6" {...strokeProps} />
        </Svg>
      );
    case 'close':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M18 6L6 18M6 6l12 12" {...strokeProps} />
        </Svg>
      );
    case 'plus':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 5v14M5 12h14" {...strokeProps} />
        </Svg>
      );
    case 'check':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M5 12.5l4.5 4.5L19 7.5" {...strokeProps} />
        </Svg>
      );
    case 'scan':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 8V5a2 2 0 012-2h3M16 3h3a2 2 0 012 2v3M21 16v3a2 2 0 01-2 2h-3M8 21H5a2 2 0 01-2-2v-3M7 8v8M10 8v8M14 8v8M17 8v8" {...strokeProps} />
        </Svg>
      );
    case 'search':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={11} cy={11} r={7} {...strokeProps} />
          <Path d="M16.5 16.5L21 21" {...strokeProps} />
        </Svg>
      );
    case 'externalLink':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M14 4h6v6M10 14L20 4M20 14v4a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h4" {...strokeProps} />
        </Svg>
      );
    case 'flame':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2.5c2.8 3.6 6 6.4 6 11a6 6 0 11-12 0c0-2.5 1.1-4.5 2.6-6.2.1 1.8 1.1 3 2.1 3.4-.3-2.9.5-5.6 1.3-8.2z"
            fill={fill}
            {...strokeProps}
          />
        </Svg>
      );
    case 'protein':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 3l7.5 4.3v9.4L12 21l-7.5-4.3V7.3L12 3z"
            fill={fill}
            {...strokeProps}
          />
          <Circle cx={12} cy={12} r={2.3} stroke={color} strokeWidth={strokeWidth * 0.85} fill="none" />
        </Svg>
      );
    case 'carbs':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 21V5M12 8c-2.5-1-4-3-4-5 2.5.3 4 1.8 4 5zm0 0c2.5-1 4-3 4-5-2.5.3-4 1.8-4 5zM12 13c-3-1-4.5-3-4.5-5 2.8.3 4.5 1.8 4.5 5zm0 0c3-1 4.5-3 4.5-5-2.8.3-4.5 1.8-4.5 5z" {...strokeProps} />
        </Svg>
      );
    case 'fat':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 3.2c-3.2 4.3-6.5 7.9-6.5 11.4a6.5 6.5 0 1013 0c0-3.5-3.3-7.1-6.5-11.4z"
            fill={fill}
            {...strokeProps}
          />
        </Svg>
      );
    case 'calcium':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2.8l6.8 6.8a6 6 0 010 8.5l-.7.7a6 6 0 01-8.5 0L2.8 12l2.4-2.4 4 4a2.5 2.5 0 003.5-3.5l-4-4L12 2.8z"
            fill={fill}
            {...strokeProps}
          />
        </Svg>
      );
    case 'sun':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={4} fill={fill} {...strokeProps} />
          <Path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" {...strokeProps} />
        </Svg>
      );
    case 'mineral':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M6 4h12l4 6-10 11L2 10l4-6zM2 10h20M12 21L8.5 10 12 4l3.5 6L12 21z" {...strokeProps} />
        </Svg>
      );
    case 'zinc':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3l7 3v5.5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5V6l7-3z" fill={fill} {...strokeProps} />
          <Path d="M9.2 11.8l2 2 3.8-4" {...strokeProps} />
        </Svg>
      );
    case 'magnesium':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M13.5 2.5L5.5 13h6l-1 8.5 8-10.5h-6l1-8.5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'iron':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3.2C8.8 7.5 6 10.8 6 14.3a6 6 0 1012 0c0-3.5-2.8-6.8-6-11.1z" fill={fill} {...strokeProps} />
          <Circle cx={12} cy={14.5} r={2.2} stroke={color} strokeWidth={strokeWidth * 0.9} fill="none" />
        </Svg>
      );
    case 'phosphorus':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={2} fill={color} />
          <Path d="M4.5 12c0-2.8 3.4-5 7.5-5s7.5 2.2 7.5 5-3.4 5-7.5 5-7.5-2.2-7.5-5z" {...strokeProps} />
          <Path d="M7.5 5.2c2.3-1.4 6 .7 8.3 4.8s2.4 8.4.1 9.8-6-.7-8.3-4.8-2.4-8.4-.1-9.8z" {...strokeProps} />
        </Svg>
      );
    case 'salt':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M7 10h10l1 9a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 016 19l1-9zM8.5 10V7.5a3.5 3.5 0 017 0V10" {...strokeProps} />
          <Circle cx={10} cy={14.5} r={0.9} fill={color} />
          <Circle cx={14} cy={14.5} r={0.9} fill={color} />
          <Circle cx={12} cy={17.2} r={0.9} fill={color} />
        </Svg>
      );
    case 'fiber':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M19 4C11 4 5 9 5 17v3h3c8 0 11-6 11-16zM5 19l9-9" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'sugar':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3l7 4v10l-7 4-7-4V7l7-4zM12 12l7-5M12 12L5 7M12 12v9" {...strokeProps} />
        </Svg>
      );
    case 'coin':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={8.5} fill={fill} {...strokeProps} />
          <Path d="M12 7.5v9M9.5 10.2c0-1.1 1.1-2 2.5-2s2.5.7 2.5 1.8c0 2.2-5 1.3-5 3.6 0 1.2 1.1 2.1 2.5 2.1s2.5-.9 2.5-2" {...strokeProps} />
        </Svg>
      );
    case 'timer':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={13} r={7.5} {...strokeProps} />
          <Path d="M9 2.5h6M12 2.5v3M12 9.5V13l2.5 2" {...strokeProps} />
        </Svg>
      );
    case 'star':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3z"
            fill={fill}
            {...strokeProps}
          />
        </Svg>
      );
    case 'cart':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 4h2l2.3 10.2a1 1 0 001 .8h9.8a1 1 0 001-.8L21 7H7.2" {...strokeProps} />
          <Circle cx={9.5} cy={19} r={1.4} fill={color} />
          <Circle cx={17.5} cy={19} r={1.4} fill={color} />
        </Svg>
      );
    case 'box':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8" {...strokeProps} />
        </Svg>
      );
    case 'heart':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 20.5s-7.2-4.6-9.2-8.7C1 8.4 3 4.8 6.5 4.8c2.1 0 3.8 1.1 5.5 3 1.7-1.9 3.4-3 5.5-3 3.5 0 5.5 3.6 3.7 7-2 4.1-9.2 8.7-9.2 8.7z"
            fill={fill}
            {...strokeProps}
          />
        </Svg>
      );
    case 'comment':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M4 5h16a1 1 0 011 1v9a1 1 0 01-1 1H9l-5 4v-4H4a1 1 0 01-1-1V6a1 1 0 011-1z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'share':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3v12M7.5 7.5L12 3l4.5 4.5M5 14v5a2 2 0 002 2h10a2 2 0 002-2v-5" {...strokeProps} />
        </Svg>
      );
    case 'bookmark':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M6.5 3.5h11a1.5 1.5 0 011.5 1.5v15.5l-7-4.3-7 4.3V5a1.5 1.5 0 011.5-1.5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'users':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={9} cy={8} r={3.5} {...strokeProps} />
          <Path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" {...strokeProps} />
          <Path d="M16 5.5a3 3 0 010 5.8M18.5 14.5c1.8.6 3 2.2 3 5.5" {...strokeProps} />
        </Svg>
      );
    case 'alert':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3.5l9.2 16a1 1 0 01-.87 1.5H3.67a1 1 0 01-.87-1.5l9.2-16zM12 9.5v4.5M12 17h.01" {...strokeProps} />
        </Svg>
      );
    case 'palette':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3a9 9 0 100 18h1.5a2 2 0 001.4-3.4l-.4-.4a1.5 1.5 0 011-2.6H18a3 3 0 003-3c0-4.8-4-8.6-9-8.6z" {...strokeProps} />
          <Circle cx={7.8} cy={11} r={1} fill={color} />
          <Circle cx={10.5} cy={7.5} r={1} fill={color} />
          <Circle cx={15} cy={8} r={1} fill={color} />
        </Svg>
      );
    case 'globe':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={8.5} {...strokeProps} />
          <Path d="M3.8 12h16.4M12 3.5c2.4 2.5 3.6 5.3 3.6 8.5s-1.2 6-3.6 8.5c-2.4-2.5-3.6-5.3-3.6-8.5s1.2-6 3.6-8.5z" {...strokeProps} />
        </Svg>
      );
    case 'eye':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...strokeProps} />
          <Circle cx={12} cy={12} r={2.8} {...strokeProps} />
        </Svg>
      );
    case 'sliders':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0" {...strokeProps} />
          <Circle cx={16} cy={7} r={2} {...strokeProps} />
          <Circle cx={10} cy={12} r={2} {...strokeProps} />
          <Circle cx={18} cy={17} r={2} {...strokeProps} />
        </Svg>
      );
    case 'flashlight':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M7 3h10v3l-2.5 4V21h-5V10L7 6V3zM9.5 13h5" {...strokeProps} />
        </Svg>
      );
    case 'camera':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M4 7h3l2-2.5h6L17 7h3a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2z" {...strokeProps} />
          <Circle cx={12} cy={13} r={3.5} {...strokeProps} />
        </Svg>
      );
    case 'calendar':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={3} y={5} width={18} height={16} rx={2.5} {...strokeProps} />
          <Path d="M8 3v4M16 3v4M3 10h18" {...strokeProps} />
        </Svg>
      );
    case 'user':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={8} r={4} fill={fill} {...strokeProps} />
          <Path d="M4.5 20.5c0-3.8 3.4-6.5 7.5-6.5s7.5 2.7 7.5 6.5" {...strokeProps} />
        </Svg>
      );
    case 'undo':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11" {...strokeProps} />
        </Svg>
      );
    case 'sparkles':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" fill={fill} {...strokeProps} />
          <Path d="M19 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" stroke={color} strokeWidth={strokeWidth * 0.8} strokeLinejoin="round" />
        </Svg>
      );
    case 'scale':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={3} y={4} width={18} height={16} rx={3} {...strokeProps} />
          <Path d="M7.5 9.5a4.5 4.5 0 019 0M12 10l2-2.2" {...strokeProps} />
        </Svg>
      );
    case 'moon':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'map':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5V6.5zM9 4v13.5M15 6.5V20" {...strokeProps} />
        </Svg>
      );
    case 'book':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M4 5.5A2.5 2.5 0 016.5 3H20v17H6.5A2.5 2.5 0 004 22V5.5zM4 19.5A2.5 2.5 0 016.5 17H20" {...strokeProps} />
        </Svg>
      );
    case 'trash':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 6h18M8 6V4a1.5 1.5 0 011.5-1.5h5A1.5 1.5 0 0116 4v2M6 6l1 14a2 2 0 002 2h6a2 2 0 002-2l1-14M10 11v6M14 11v6" {...strokeProps} />
        </Svg>
      );
    case 'trophy':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M7 4h10v5a5 5 0 01-10 0V4zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3M12 14v4M8 21h8M9.5 18h5v3h-5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'crown':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 18l1.8-10 4.7 4 2.5-6 2.5 6 4.7-4L21 18H3zM4 21h16" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'shield':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M12 2.5l8 3.5v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6l8-3.5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'zap':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'tag':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V4h9l8.6 8.6a1.1 1.1 0 010 .8z" fill={fill} {...strokeProps} />
          <Circle cx={8} cy={9} r={1.4} fill={color} />
        </Svg>
      );
    case 'userPlus':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={9.5} cy={8} r={3.5} {...strokeProps} />
          <Path d="M3 20c0-3.3 2.9-5.5 6.5-5.5S16 16.7 16 20M19 8v6M16 11h6" {...strokeProps} />
        </Svg>
      );
    case 'lock':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={5} y={11} width={14} height={9.5} rx={2.5} fill={fill} {...strokeProps} />
          <Path d="M8 11V8a4 4 0 018 0v3" {...strokeProps} />
        </Svg>
      );
    case 'refresh':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M20 7v5h-5M4 17v-5h5" {...strokeProps} />
          <Path d="M6.2 9A7 7 0 0118.4 7.5L20 12M4 12l1.6 4.5A7 7 0 0017.8 15" {...strokeProps} />
        </Svg>
      );
    case 'award':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={9.5} r={5.5} fill={fill} {...strokeProps} />
          <Path d="M8.5 14.5L7 21.5l5-2.5 5 2.5-1.5-7" {...strokeProps} />
        </Svg>
      );
    case 'mail':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={3} y={5} width={18} height={14} rx={2.5} {...strokeProps} />
          <Path d="M4 7l8 6 8-6" {...strokeProps} />
        </Svg>
      );
    case 'logOut':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M10 4H5a2 2 0 00-2 2v12a2 2 0 002 2h5M16 16l4-4-4-4M20 12H9" {...strokeProps} />
        </Svg>
      );
    case 'link':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" {...strokeProps} />
          <Path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" {...strokeProps} />
        </Svg>
      );
    case 'watch':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={6.5} y={6} width={11} height={12} rx={3} fill={fill} {...strokeProps} />
          <Path d="M9 6V3.5A1.5 1.5 0 0110.5 2h3A1.5 1.5 0 0115 3.5V6M9 18v2.5A1.5 1.5 0 0010.5 22h3a1.5 1.5 0 001.5-1.5V18" {...strokeProps} />
          <Path d="M12 9.5V12l1.8 1.2" {...strokeProps} />
        </Svg>
      );
    case 'battery':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={2.5} y={7} width={16.5} height={10} rx={2.2} {...strokeProps} />
          <Path d="M21 10.5v3" {...strokeProps} />
          <Rect x={5.5} y={9.8} width={8.5} height={4.4} rx={1} fill={color} />
        </Svg>
      );
    case 'activity':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 12h4l2.6-7 4.8 14 2.6-7H21" {...strokeProps} />
        </Svg>
      );
    case 'footprints':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M7.5 4c1.6 0 2.7 1.8 2.7 4.2 0 1.8-.9 3.3-2.2 3.6-1.4.3-2.6-.7-2.6-2.5C5.4 6.5 6.1 4 7.5 4zM7 14.2c1.2-.2 2.4.6 2.6 1.8.2 1.2-.6 2.3-1.8 2.5-1.2.2-2.2-.7-2.4-1.8-.2-1.2.4-2.3 1.6-2.5z" fill={fill} {...strokeProps} />
          <Path d="M16.5 6.5c1.6 0 2.7 1.8 2.7 4.2 0 1.8-.9 3.3-2.2 3.6-1.4.3-2.6-.7-2.6-2.5 0-2.8.7-5.3 2.1-5.3zM16 16.7c1.2-.2 2.4.6 2.6 1.8.2 1.2-.6 2.3-1.8 2.5-1.2.2-2.2-.7-2.4-1.8-.2-1.2.4-2.3 1.6-2.5z" fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'bed':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 00-3-3h-7v5" {...strokeProps} />
          <Circle cx={7.2} cy={10.5} r={1.8} fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'image':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={3} y={4} width={18} height={16} rx={3} {...strokeProps} />
          <Circle cx={9} cy={9.5} r={1.8} fill={color} />
          <Path d="M3.5 17l5.2-5 4 4 3-3 4.8 4.2" {...strokeProps} />
        </Svg>
      );
    case 'edit':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M4 20h4l10.5-10.5a2.1 2.1 0 00-3-3L5 17v3z" {...strokeProps} />
          <Path d="M13.5 6.5l4 4" {...strokeProps} />
        </Svg>
      );
    case 'grid':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect x={3.5} y={3.5} width={7} height={7} rx={1.8} fill={fill} {...strokeProps} />
          <Rect x={13.5} y={3.5} width={7} height={7} rx={1.8} fill={fill} {...strokeProps} />
          <Rect x={3.5} y={13.5} width={7} height={7} rx={1.8} fill={fill} {...strokeProps} />
          <Rect x={13.5} y={13.5} width={7} height={7} rx={1.8} fill={fill} {...strokeProps} />
        </Svg>
      );
    case 'bell':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path d="M18 8.5A6 6 0 006 8.5c0 6.5-2.8 8-2.8 8h17.6S18 15 18 8.5z" fill={fill} {...strokeProps} />
          <Path d="M13.8 20a2 2 0 01-3.6 0" {...strokeProps} />
        </Svg>
      );
  }
}
