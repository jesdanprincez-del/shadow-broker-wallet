import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'send'
  | 'receive'
  | 'swap'
  | 'history'
  | 'settings'
  | 'copy'
  | 'check'
  | 'chevronDown'
  | 'chevronRight'
  | 'chevronLeft'
  | 'close'
  | 'qr'
  | 'search'
  | 'star'
  | 'eye'
  | 'eyeOff'
  | 'shield'
  | 'shieldCheck'
  | 'plus'
  | 'minus'
  | 'trash'
  | 'warning'
  | 'refresh'
  | 'scan'
  | 'lock'
  | 'fingerprint'
  | 'key'
  | 'info'
  | 'external'
  | 'globe'
  | 'palette'
  | 'wallet'
  | 'edit'
  | 'clock'
  | 'coins'
  | 'grid'
  | 'arrowUpRight'
  | 'checkCircle'
  | 'xCircle'
  | 'sun'
  | 'moon'
  | 'backspace';

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  fill?: string;
}

/**
 * Original, lightweight stroke icon set drawn with react-native-svg.
 * Keeps the APK free of icon-font dependencies and guarantees consistent styling.
 */
export function Icon({ name, size = 22, color = '#FFFFFF', strokeWidth = 1.8, fill = 'none' }: IconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {renderIcon(name, color)}
    </Svg>
  );
}

function renderIcon(name: IconName, color: string) {
  switch (name) {
    case 'send':
      return (
        <>
          <Path d="M22 2 11 13" />
          <Path d="M22 2 15 22l-4-9-9-4 20-7Z" />
        </>
      );
    case 'receive':
      return (
        <>
          <Path d="M12 3v14" />
          <Path d="m6 11 6 6 6-6" />
          <Path d="M5 21h14" />
        </>
      );
    case 'swap':
      return (
        <>
          <Path d="m7 4-4 4 4 4" />
          <Path d="M3 8h15" />
          <Path d="m17 20 4-4-4-4" />
          <Path d="M21 16H6" />
        </>
      );
    case 'history':
      return (
        <>
          <Circle cx="12" cy="12" r="9" />
          <Path d="M12 7v5l3.2 2" />
        </>
      );
    case 'settings':
      return (
        <>
          <Path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
          <Path d="M1.5 14h5M9.5 8h5M17.5 16h5" />
        </>
      );
    case 'copy':
      return (
        <>
          <Rect x="9" y="9" width="12" height="12" rx="2.5" />
          <Path d="M5 15H4.5A2.5 2.5 0 0 1 2 12.5v-8A2.5 2.5 0 0 1 4.5 2h8A2.5 2.5 0 0 1 15 4.5V5" />
        </>
      );
    case 'check':
      return <Path d="M20 6 9 17l-5-5" />;
    case 'chevronDown':
      return <Path d="m6 9 6 6 6-6" />;
    case 'chevronRight':
      return <Path d="m9 6 6 6-6 6" />;
    case 'chevronLeft':
      return <Path d="m15 6-6 6 6 6" />;
    case 'close':
      return <Path d="M18 6 6 18M6 6l12 12" />;
    case 'qr':
      return (
        <>
          <Rect x="3" y="3" width="7" height="7" rx="1.5" />
          <Rect x="14" y="3" width="7" height="7" rx="1.5" />
          <Rect x="3" y="14" width="7" height="7" rx="1.5" />
          <Path d="M14 14h3v3h-3zM20 14v.01M20 20v.01M14 20v.01M17 20v.01M20 17v.01" />
        </>
      );
    case 'search':
      return (
        <>
          <Circle cx="11" cy="11" r="7" />
          <Path d="m21 21-4.3-4.3" />
        </>
      );
    case 'star':
      return (
        <Path
          d="m12 2.5 2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95L12 2.5Z"
        />
      );
    case 'eye':
      return (
        <>
          <Path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
          <Circle cx="12" cy="12" r="3" />
        </>
      );
    case 'eyeOff':
      return (
        <>
          <Path d="M17.94 17.94A10.4 10.4 0 0 1 12 19c-6.4 0-10-7-10-7a18.6 18.6 0 0 1 4.7-5.35M9.9 4.24A9.6 9.6 0 0 1 12 4c6.4 0 10 8 10 8a18.7 18.7 0 0 1-2.16 3.19" />
          <Path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <Path d="m2 2 20 20" />
        </>
      );
    case 'shield':
      return <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />;
    case 'shieldCheck':
      return (
        <>
          <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
          <Path d="m9 12 2 2 4-4" />
        </>
      );
    case 'plus':
      return <Path d="M12 5v14M5 12h14" />;
    case 'minus':
      return <Path d="M5 12h14" />;
    case 'trash':
      return (
        <>
          <Path d="M3 6h18M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
        </>
      );
    case 'warning':
      return (
        <>
          <Path d="M10.29 3.86 2.09 18a2 2 0 0 0 1.73 3h16.36a2 2 0 0 0 1.73-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
          <Path d="M12 9v4M12 17h.01" />
        </>
      );
    case 'refresh':
      return (
        <>
          <Path d="M23 4v6h-6M1 20v-6h6" />
          <Path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </>
      );
    case 'scan':
      return (
        <>
          <Path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
          <Path d="M3 12h18" />
        </>
      );
    case 'lock':
      return (
        <>
          <Rect x="3" y="11" width="18" height="11" rx="2.5" />
          <Path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </>
      );
    case 'fingerprint':
      return (
        <>
          <Path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
          <Path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
          <Path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
          <Path d="M2 12a10 10 0 0 1 18-6" />
          <Path d="M2 16h.01" />
          <Path d="M21.8 16c.2-2 .131-5.354 0-6" />
          <Path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
          <Path d="M8.65 22c.21-.66.45-1.32.57-2" />
          <Path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
        </>
      );
    case 'key':
      return (
        <>
          <Circle cx="7.5" cy="15.5" r="5.5" />
          <Path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3" />
        </>
      );
    case 'info':
      return (
        <>
          <Circle cx="12" cy="12" r="10" />
          <Path d="M12 16v-4M12 8h.01" />
        </>
      );
    case 'external':
      return (
        <>
          <Path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <Path d="M15 3h6v6M10 14 21 3" />
        </>
      );
    case 'globe':
      return (
        <>
          <Circle cx="12" cy="12" r="10" />
          <Path d="M2 12h20" />
          <Path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
        </>
      );
    case 'palette':
      return (
        <>
          <Path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.5A4.5 4.5 0 0 0 22 11c0-5-4.5-9-10-9Z" />
          <Circle cx="7.5" cy="11" r="1" fill={color} stroke="none" />
          <Circle cx="10.5" cy="6.8" r="1" fill={color} stroke="none" />
          <Circle cx="15.5" cy="6.8" r="1" fill={color} stroke="none" />
        </>
      );
    case 'wallet':
      return (
        <>
          <Path d="M20 12V8H6a2 2 0 0 1 0-4h12v4" />
          <Path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
          <Path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
        </>
      );
    case 'edit':
      return (
        <>
          <Path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
          <Path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" />
        </>
      );
    case 'clock':
      return (
        <>
          <Circle cx="12" cy="12" r="9" />
          <Path d="M12 7v5l3 2" />
        </>
      );
    case 'coins':
      return (
        <>
          <Circle cx="8" cy="8" r="6" />
          <Path d="M18.09 10.37A6 6 0 1 1 10.34 18M7 6h1v4M16.71 13.88l.7.71-2.82 2.82" />
        </>
      );
    case 'grid':
      return (
        <>
          <Rect x="3" y="3" width="7" height="7" rx="1.5" />
          <Rect x="14" y="3" width="7" height="7" rx="1.5" />
          <Rect x="14" y="14" width="7" height="7" rx="1.5" />
          <Rect x="3" y="14" width="7" height="7" rx="1.5" />
        </>
      );
    case 'arrowUpRight':
      return <Path d="M7 17 17 7M8 7h9v9" />;
    case 'checkCircle':
      return (
        <>
          <Circle cx="12" cy="12" r="10" />
          <Path d="m8 12 3 3 5-6" />
        </>
      );
    case 'xCircle':
      return (
        <>
          <Circle cx="12" cy="12" r="10" />
          <Path d="m15 9-6 6M9 9l6 6" />
        </>
      );
    case 'sun':
      return (
        <>
          <Circle cx="12" cy="12" r="4" />
          <Path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </>
      );
    case 'moon':
      return <Path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />;
    case 'backspace':
      return (
        <>
          <Path d="M21 5H8l-6 7 6 7h13a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z" />
          <Path d="m18 9-6 6M12 9l6 6" />
        </>
      );
    default:
      return null;
  }
}
