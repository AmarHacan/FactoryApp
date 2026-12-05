import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import type { ProcessId } from '@/src/features/access/catalog';
import { appTheme } from '@/src/theme/app-theme';

/**
 * The process pictures (BRD-001, FR-BRD-010): 24 × 24 line drawings from User Flow Design/brand/process/*.svg, the one
 * home for them in the app. Drawn with the given colour (the theme's on-tonal colour by default) so a theme change
 * recolours them.
 */
type Shape =
  | { path: string; width?: number; dash?: string }
  | { circle: [cx: number, cy: number, r: number] }
  | { ellipse: [cx: number, cy: number, rx: number, ry: number] };

/** The six route processes that have a picture (setup areas such as Molds have none). */
export type PictureProcess = Extract<ProcessId, 'receiving' | 'big_slitting' | 'washing' | 'cold_rolling' | 'small_slitting' | 'pipe_making'>;

const PICTURES: Record<PictureProcess, readonly Shape[]> = {
  // Coil on a truck.
  receiving: [
    { path: 'M2 16V9h11v7' }, { path: 'M13 11h4.5l3.5 3.5V16h-8' }, { path: 'M2 16h19' },
    { circle: [6, 18, 1.7] }, { circle: [17, 18, 1.7] }, { circle: [7.5, 9, 3.6] }, { circle: [7.5, 9, 1.1] },
  ],
  // Coil unrolled and cut into wide strips.
  big_slitting: [
    { circle: [6, 12, 4] }, { circle: [6, 12, 1.2] }, { path: 'M6 8h15v8H6' }, { path: 'M11 10.7h10M11 13.3h10', dash: '1.6 1.6' },
  ],
  // Coil in the acid tank.
  washing: [
    { path: 'M3 8v9.5A2.5 2.5 0 0 0 5.5 20h13a2.5 2.5 0 0 0 2.5-2.5V8' }, { path: 'M3 11.5c1.5-1 3 1 4.5 0s3 1 4.5 0 3 1 4.5 0 3 1 4.5 0' },
    { circle: [12, 15.5, 2.6] }, { circle: [12, 15.5, 0.8] }, { circle: [8, 4.5, 0.9] }, { circle: [12, 3.5, 0.9] }, { circle: [16, 4.5, 0.9] },
  ],
  // Sheet between two rollers.
  cold_rolling: [
    { circle: [12, 6, 3.6] }, { circle: [12, 18, 3.6] }, { path: 'M2 10.6h7M2 13.4h7' }, { path: 'M15 11.2h7M15 12.8h7' },
  ],
  // Coil cut into many narrow strips.
  small_slitting: [
    { circle: [5, 12, 3.5] }, { circle: [5, 12, 1] }, { path: 'M5 8.5h16M5 15.5h16' },
    { path: 'M10 9.9h11M10 11.3h11M10 12.7h11M10 14.1h11', width: 1 },
  ],
  // Hollow pipe.
  pipe_making: [{ ellipse: [17, 12, 3, 5] }, { ellipse: [17, 12, 1.3, 2.6] }, { path: 'M17 7H6a3 5 0 0 0 0 10h11' }],
};

export function ProcessPicture({ process, size = 30, color = appTheme.colors.onSecondaryContainer }: {
  process: PictureProcess;
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round"
      strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {PICTURES[process].map((shape, index) => {
        if ('circle' in shape) {
          const [cx, cy, r] = shape.circle;
          return <Circle key={index} cx={cx} cy={cy} r={r} />;
        }
        if ('ellipse' in shape) {
          const [cx, cy, rx, ry] = shape.ellipse;
          return <Ellipse key={index} cx={cx} cy={cy} rx={rx} ry={ry} />;
        }
        return <Path key={index} d={shape.path} strokeWidth={shape.width} strokeDasharray={shape.dash} />;
      })}
    </Svg>
  );
}
