import type { ThemeId } from '../../core/contracts';
import type { GroundStyle } from './textures';

export interface ThemeStyle {
  night: boolean;
  sky: {
    top: number;
    horizon: number;
    bottom: number;
    /** Sun (or moon) disc colour. */
    sun: number;
    /** Angular radius of the disc (rad). */
    sunSize: number;
    /** 0..1 cloud cover. */
    clouds: number;
    cloudColor: number;
    stars: boolean;
  };
  /** Direction TOWARDS the sun / moon (normalised by the World). */
  sunDir: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogNear: number;
  fogFar: number;
  ground: GroundStyle;
  asphalt: number;
  sidewalk: number;
  sidewalkAlt: number;
  curbA: number;
  curbB: number;
  buildings: number[];
  roof: number;
  trim: number;
  windowDark: number;
  windowLit: number[];
  /** Fraction of windows lit at night. */
  litFraction: number;
  lampOn: boolean;
  lampColor: number;
  /** Distant backdrop: hills (highway) or skyline (city themes). */
  backdrop: 'hills' | 'skyline';
  backdropColor: number;
  /** How much the backdrop is blended towards the horizon colour (0..1). */
  backdropHaze: number;
}

const PASTEL = [0xf6c98a, 0xa8deb0, 0xf6aeb4, 0xaec8f2, 0xfbe38a, 0xd9bdf0, 0xf2dcc0, 0x9fd8e0, 0xffc79a];
const BRIGHT = [0xe76f51, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0x8ab17d, 0x6d597a, 0xffb4a2, 0x48cae4, 0xf6bd60, 0x84a59d];
const DARK = [0x4a5078, 0x5a5e82, 0x3e5560, 0x6c5c94, 0x4d5175, 0x5f6f8f, 0x6a5f7e];

export const THEMES: Record<ThemeId, ThemeStyle> = {
  colony: {
    night: false,
    sky: { top: 0x2f86e8, horizon: 0xc4e6ff, bottom: 0xa8c8a0, sun: 0xfff4d6, sunSize: 0.035, clouds: 0.45, cloudColor: 0xffffff, stars: false },
    sunDir: [0.55, 0.62, 0.55],
    sunColor: 0xfff0d2,
    sunIntensity: 2.7,
    hemiSky: 0xcfe8ff,
    hemiGround: 0x9c8a63,
    hemiIntensity: 1.25,
    fogNear: 90,
    fogFar: 340,
    ground: { base: 0x7fb24a, light: 0xa7cf63, dark: 0x5c8f37, dirt: 0xb59a6a },
    asphalt: 0x5a5d63,
    sidewalk: 0xc9c3b8,
    sidewalkAlt: 0xb8b1a5,
    curbA: 0xffd23f,
    curbB: 0x222222,
    buildings: PASTEL,
    roof: 0xd9d2c5,
    trim: 0xffffff,
    windowDark: 0x2f4256,
    windowLit: [0xffd27a],
    litFraction: 0,
    lampOn: false,
    lampColor: 0xdddddd,
    backdrop: 'skyline',
    backdropColor: 0xd8c9b0,
    backdropHaze: 0.62,
  },
  market: {
    night: false,
    sky: { top: 0x3f6fc4, horizon: 0xffc98f, bottom: 0xc79a6a, sun: 0xffd08a, sunSize: 0.05, clouds: 0.35, cloudColor: 0xffd2b0, stars: false },
    sunDir: [-0.66, 0.45, 0.6],
    sunColor: 0xffc283,
    sunIntensity: 3.0,
    hemiSky: 0xffe0bd,
    hemiGround: 0x9a7a58,
    hemiIntensity: 1.35,
    fogNear: 70,
    fogFar: 300,
    ground: { base: 0xb8955f, light: 0xcfae78, dark: 0x8f6f45, dirt: 0xa07c4c },
    asphalt: 0x5d5a58,
    sidewalk: 0xc58f6b,
    sidewalkAlt: 0xb37d5b,
    curbA: 0xffd23f,
    curbB: 0x222222,
    buildings: BRIGHT,
    roof: 0xc9b9a2,
    trim: 0xfff4e0,
    windowDark: 0x3b3a4a,
    windowLit: [0xffd27a],
    litFraction: 0.15,
    lampOn: false,
    lampColor: 0xe0d0b0,
    backdrop: 'skyline',
    backdropColor: 0xc98f6a,
    backdropHaze: 0.55,
  },
  highway: {
    night: false,
    sky: { top: 0x2c86e8, horizon: 0xd2ebff, bottom: 0xb9d6a0, sun: 0xffffff, sunSize: 0.03, clouds: 0.55, cloudColor: 0xffffff, stars: false },
    sunDir: [0.3, 0.88, 0.36],
    sunColor: 0xffffff,
    sunIntensity: 3.0,
    hemiSky: 0xd6ecff,
    hemiGround: 0x93a060,
    hemiIntensity: 1.2,
    fogNear: 120,
    fogFar: 430,
    ground: { base: 0x8cc152, light: 0xc9d46a, dark: 0x6a9a3a, dirt: 0xc2a46a },
    asphalt: 0x55585e,
    sidewalk: 0xb7a98f,
    sidewalkAlt: 0xa99b80,
    curbA: 0xffd23f,
    curbB: 0x222222,
    buildings: [0xfff1d6, 0xf7e1a0, 0xe9f5db, 0xffd6a5],
    roof: 0xd0c4b0,
    trim: 0xffffff,
    windowDark: 0x2f4256,
    windowLit: [0xffd27a],
    litFraction: 0,
    lampOn: false,
    lampColor: 0xdddddd,
    backdrop: 'hills',
    backdropColor: 0x5f8f4e,
    backdropHaze: 0.4,
  },
  night: {
    night: true,
    sky: { top: 0x040a24, horizon: 0x1f2f62, bottom: 0x0b1024, sun: 0xe8f0ff, sunSize: 0.045, clouds: 0.25, cloudColor: 0x3a4a7a, stars: true },
    sunDir: [-0.45, 0.6, 0.66],
    sunColor: 0xa9c2ff,
    sunIntensity: 1.6,
    hemiSky: 0x6f86d6,
    hemiGround: 0x3a3450,
    hemiIntensity: 2.1,
    fogNear: 50,
    fogFar: 270,
    ground: { base: 0x34503a, light: 0x3f6047, dark: 0x263a2b, dirt: 0x4a4038 },
    asphalt: 0x5a5e6a,
    sidewalk: 0x9a97a5,
    sidewalkAlt: 0x8a8795,
    curbA: 0xffd23f,
    curbB: 0x222222,
    buildings: DARK,
    roof: 0x3a3a48,
    trim: 0x8a8aa0,
    windowDark: 0x1b2030,
    windowLit: [0xffc85a, 0xffd98a, 0xffa94d, 0x8fd3ff, 0xffe9a8],
    litFraction: 0.55,
    lampOn: true,
    lampColor: 0xffd68a,
    backdrop: 'skyline',
    backdropColor: 0x141a36,
    backdropHaze: 0.35,
  },
};
