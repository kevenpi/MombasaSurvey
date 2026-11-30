import { useState } from 'react';

/** Tries the official PNG first; falls back to the bundled SVG placeholder until it is dropped into public/assets/. */
export default function Logo({ name, alt, className }) {
  const [src, setSrc] = useState(`/assets/${name}.png`);
  return <img src={src} alt={alt} className={className} onError={() => { if (src.endsWith('.png')) setSrc(`/assets/${name}.svg`); }} />;
}
