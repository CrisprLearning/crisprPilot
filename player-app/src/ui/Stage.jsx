import React, { createContext, useContext, useMemo } from 'react';
import { useViewport } from '../hooks/useViewport.js';
import { QUERY } from '../config.js';
import { readPref, writePref } from '../lib/storage.js';

// The stage is the drawing surface every screen and slide lives in.
//
// A portrait screen is usually a landscape TV mounted on its side while the
// browser still reports a landscape viewport. In that case the stage is given
// portrait dimensions and rotated 90° so it fills the panel. Layout decisions
// are made from the stage ("is-portrait" class), never from media queries.
// vmin is the same before and after the rotation, so all sizes use vmin.

if (QUERY.rotate === '90' || QUERY.rotate === '270') writePref('rotate', QUERY.rotate);

const StageContext = createContext({ portrait: false, width: 1920, height: 1080, timeZone: undefined, screen: null });
export const useStage = () => useContext(StageContext);

export default function Stage({ screen, children }) {
  const viewport = useViewport();
  const wantsPortrait = screen?.orientation === 'portrait';
  const rotated = wantsPortrait && viewport.width > viewport.height;
  const width = rotated ? viewport.height : viewport.width;
  const height = rotated ? viewport.width : viewport.height;
  const portrait = height > width;
  const degrees = rotated ? (readPref('rotate') === '270' ? 270 : 90) : 0;

  const value = useMemo(
    () => ({ portrait, width, height, timeZone: screen?.timezone || undefined, screen: screen || null }),
    [portrait, width, height, screen],
  );

  return (
    <StageContext.Provider value={value}>
      <div
        className={`stage ${portrait ? 'is-portrait' : 'is-landscape'}`}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          transform: `translate(-50%, -50%) rotate(${degrees}deg)`,
        }}
      >
        {children}
      </div>
    </StageContext.Provider>
  );
}
