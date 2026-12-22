// Crisp inline SVG country flags (3:2 aspect ratio) for all countries in COUNTRY_CODE.
// Avoids Unicode regional-indicator flag emojis, which Windows browsers do not render as flag graphics.
import { COUNTRY_CODE } from '../world.js';

const escAttr = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function starPts(cx, cy, rOuter, rInner = rOuter * 0.382, points = 5, rotDeg = -90) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = ((rotDeg + (i * 180) / points) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const star = (cx, cy, r, fill, points = 5, rot = -90) =>
  `<polygon points="${starPts(cx, cy, r, r * 0.382, points, rot)}" fill="${fill}"/>`;

const hStripes = cols => {
  const h = 20 / cols.length;
  return cols.map((c, i) => `<rect x="0" y="${(i * h).toFixed(2)}" width="30" height="${(h + 0.15).toFixed(2)}" fill="${c}"/>`).join('');
};

const vStripes = cols => {
  const w = 30 / cols.length;
  return cols.map((c, i) => `<rect x="${(i * w).toFixed(2)}" y="0" width="${(w + 0.15).toFixed(2)}" height="20" fill="${c}"/>`).join('');
};

function unionJack(w = 30, h = 20) {
  const sx = w / 30, sy = h / 20;
  const g = `<rect width="30" height="20" fill="#012169"/>
    <path d="M0,0 L30,20 M30,0 L0,20" stroke="#fff" stroke-width="4.2"/>
    <path d="M0,0 L15,10" stroke="#C8102E" stroke-width="1.6" transform="translate(0,0.8)"/>
    <path d="M30,20 L15,10" stroke="#C8102E" stroke-width="1.6" transform="translate(0,-0.8)"/>
    <path d="M30,0 L15,10" stroke="#C8102E" stroke-width="1.6" transform="translate(-0.8,0)"/>
    <path d="M0,20 L15,10" stroke="#C8102E" stroke-width="1.6" transform="translate(0.8,0)"/>
    <rect x="12" y="0" width="6" height="20" fill="#fff"/>
    <rect x="0" y="7" width="30" height="6" fill="#fff"/>
    <rect x="13.2" y="0" width="3.6" height="20" fill="#C8102E"/>
    <rect x="0" y="8.2" width="30" height="3.6" fill="#C8102E"/>`;
  return w === 30 && h === 20 ? g : `<g transform="scale(${sx.toFixed(4)},${sy.toFixed(4)})">${g}</g>`;
}

// Each value is raw SVG inner markup in viewBox="0 0 30 20".
const FLAG_SVG = {
  // South Korea
  KR: `<rect width="30" height="20" fill="#fff"/>
    <g transform="translate(15,10) rotate(-34)">
      <path d="M-4.6,0 A4.6,4.6 0 0,1 4.6,0 A2.3,2.3 0 0,1 0,0 A2.3,2.3 0 0,0 -4.6,0 Z" fill="#CD2E3A"/>
      <path d="M4.6,0 A4.6,4.6 0 0,1 -4.6,0 A2.3,2.3 0 0,1 0,0 A2.3,2.3 0 0,0 4.6,0 Z" fill="#0047A0"/>
    </g>
    <g stroke="#111" stroke-width="1.05" stroke-linecap="butt">
      <g transform="translate(6.6,4.8) rotate(-56)"><line x1="-2.6" y1="-1.5" x2="2.6" y2="-1.5"/><line x1="-2.6" y1="0" x2="2.6" y2="0"/><line x1="-2.6" y1="1.5" x2="2.6" y2="1.5"/></g>
      <g transform="translate(23.4,15.2) rotate(-56)"><line x1="-2.6" y1="-1.5" x2="-0.4" y2="-1.5"/><line x1="0.4" y1="-1.5" x2="2.6" y2="-1.5"/><line x1="-2.6" y1="0" x2="-0.4" y2="0"/><line x1="0.4" y1="0" x2="2.6" y2="0"/><line x1="-2.6" y1="1.5" x2="-0.4" y2="1.5"/><line x1="0.4" y1="1.5" x2="2.6" y2="1.5"/></g>
      <g transform="translate(23.4,4.8) rotate(56)"><line x1="-2.6" y1="-1.5" x2="-0.4" y2="-1.5"/><line x1="0.4" y1="-1.5" x2="2.6" y2="-1.5"/><line x1="-2.6" y1="0" x2="2.6" y2="0"/><line x1="-2.6" y1="1.5" x2="-0.4" y2="1.5"/><line x1="0.4" y1="1.5" x2="2.6" y2="1.5"/></g>
      <g transform="translate(6.6,15.2) rotate(56)"><line x1="-2.6" y1="-1.5" x2="2.6" y2="-1.5"/><line x1="-2.6" y1="0" x2="-0.4" y2="0"/><line x1="0.4" y1="0" x2="2.6" y2="0"/><line x1="-2.6" y1="1.5" x2="2.6" y2="1.5"/></g>
    </g>`,

  // China
  CN: `<rect width="30" height="20" fill="#DE2910"/>
    ${star(5.4, 5.5, 2.7, '#FFDE00')}
    ${star(10.2, 2.5, 0.9, '#FFDE00', 5, -65)}
    ${star(12.0, 4.7, 0.9, '#FFDE00', 5, -45)}
    ${star(12.0, 7.5, 0.9, '#FFDE00', 5, -90)}
    ${star(10.2, 9.7, 0.9, '#FFDE00', 5, -65)}`,

  // Vietnam
  VN: `<rect width="30" height="20" fill="#DA251D"/>${star(15, 10.3, 5.4, '#FFFF00')}`,

  // United States
  US: `${Array.from({ length: 13 }, (_, i) => `<rect x="0" y="${((i * 20) / 13).toFixed(2)}" width="30" height="${(20 / 13 + 0.12).toFixed(2)}" fill="${i % 2 === 0 ? '#B22234' : '#fff'}"/>`).join('')}
    <rect width="13.2" height="10.8" fill="#3C3B6E"/>
    ${[1.7, 4.1, 6.5, 8.9, 11.3].map(x => [1.8, 4.2, 6.6, 9.0].map(y => `<circle cx="${x}" cy="${y}" r="0.55" fill="#fff"/>`).join('')).join('')}
    ${[2.9, 5.3, 7.7, 10.1].map(x => [3.0, 5.4, 7.8].map(y => `<circle cx="${x}" cy="${y}" r="0.55" fill="#fff"/>`).join('')).join('')}`,

  // Taiwan
  TW: `<rect width="30" height="20" fill="#FE0000"/>
    <rect width="15" height="10" fill="#000095"/>
    <polygon points="${starPts(7.5, 5, 3.6, 1.9, 12, -90)}" fill="#fff"/>
    <circle cx="7.5" cy="5" r="2.1" fill="#000095"/>
    <circle cx="7.5" cy="5" r="1.7" fill="#fff"/>`,

  // Canada
  CA: `<rect width="30" height="20" fill="#fff"/>
    <rect width="7.5" height="20" fill="#D80621"/>
    <rect x="22.5" width="7.5" height="20" fill="#D80621"/>
    <path d="M15,3.2 L16.2,6.4 L17.8,5.7 L17.1,8.8 L19.8,7.4 L19.2,9.0 L21.2,9.8 L18.5,11.8 L19.0,13.0 L15.6,12.5 L15.6,16.6 L14.4,16.6 L14.4,12.5 L11.0,13.0 L11.5,11.8 L8.8,9.8 L10.8,9.0 L10.2,7.4 L12.9,8.8 L12.2,5.7 L13.8,6.4 Z" fill="#D80621"/>`,

  // Hong Kong
  HK: `<rect width="30" height="20" fill="#DE2910"/>
    <g transform="translate(15,10)" fill="#fff">
      ${[0, 72, 144, 216, 288].map(a => `<path d="M0,0 C-1.8,-2.2 -1.2,-5.6 1.1,-6.0 C2.4,-4.4 2.0,-1.5 0,0 Z" transform="rotate(${a})"/>`).join('')}
      <circle r="0.9" fill="#DE2910"/>
    </g>`,

  // France
  FR: vStripes(['#002395', '#fff', '#ED2939']),

  // Turkey
  TR: `<rect width="30" height="20" fill="#E30A17"/>
    <circle cx="11.8" cy="10" r="4.8" fill="#fff"/>
    <circle cx="13.2" cy="10" r="3.85" fill="#E30A17"/>
    ${star(17.9, 10, 2.2, '#fff', 5, -18)}`,

  // Germany
  DE: hStripes(['#111', '#DD0000', '#FFCE00']),

  // Spain
  ES: `<rect width="30" height="20" fill="#F1BF00"/>
    <rect width="30" height="5" fill="#AA151B"/>
    <rect y="15" width="30" height="5" fill="#AA151B"/>
    <g transform="translate(9.6,10)">
      <rect x="-2.1" y="-2.4" width="4.2" height="4.8" rx="1.2" fill="#AA151B" stroke="#C89B00" stroke-width="0.6"/>
      <rect x="-1.6" y="-1.9" width="1.6" height="1.9" fill="#F1BF00"/>
      <rect x="0" y="0" width="1.6" height="1.9" fill="#F1BF00"/>
      <circle cx="0" cy="0" r="0.8" fill="#0039F0"/>
      <rect x="-1.8" y="-3.5" width="3.6" height="1.1" rx="0.4" fill="#C89B00"/>
    </g>`,

  // Poland
  PL: hStripes(['#fff', '#DC143C']),

  // Sweden
  SE: `<rect width="30" height="20" fill="#006AA7"/>
    <rect x="8.8" width="3.8" height="20" fill="#FECC00"/>
    <rect y="8.1" width="30" height="3.8" fill="#FECC00"/>`,

  // Czech Republic
  CZ: `${hStripes(['#fff', '#D7141A'])}<polygon points="0,0 14.5,10 0,20" fill="#11457E"/>`,

  // Denmark
  DK: `<rect width="30" height="20" fill="#C8102E"/>
    <rect x="8.8" width="3.2" height="20" fill="#fff"/>
    <rect y="8.4" width="30" height="3.2" fill="#fff"/>`,

  // Australia
  AU: `<rect width="30" height="20" fill="#012169"/>
    ${unionJack(15, 10)}
    ${star(7.5, 14.8, 2.3, '#fff', 7)}
    ${star(22.5, 16.0, 1.3, '#fff', 7)}
    ${star(22.5, 4.0, 1.3, '#fff', 7)}
    ${star(19.0, 9.2, 1.3, '#fff', 7)}
    ${star(26.2, 7.6, 1.3, '#fff', 7)}
    ${star(24.2, 11.4, 0.8, '#fff', 5)}`,

  // Japan
  JP: `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="5.6" fill="#BC002D"/>`,

  // Greece
  GR: `${Array.from({ length: 9 }, (_, i) => `<rect x="0" y="${((i * 20) / 9).toFixed(2)}" width="30" height="${(20 / 9 + 0.12).toFixed(2)}" fill="${i % 2 === 0 ? '#0D5EAF' : '#fff'}"/>`).join('')}
    <rect width="11.2" height="11.2" fill="#0D5EAF"/>
    <rect x="4.5" width="2.2" height="11.2" fill="#fff"/>
    <rect y="4.5" width="11.2" height="2.2" fill="#fff"/>`,

  // Ukraine
  UA: hStripes(['#0057B7', '#FFD700']),

  // Lithuania
  LT: hStripes(['#FDB913', '#006A44', '#C1272D']),

  // Croatia
  HR: `${hStripes(['#FF0000', '#fff', '#171796'])}
    <g transform="translate(15,10.3)">
      <path d="M-2.7,-3.2 L2.7,-3.2 L2.7,1.2 C2.7,2.8 0,3.8 0,3.8 C0,3.8 -2.7,2.8 -2.7,1.2 Z" fill="#fff" stroke="#171796" stroke-width="0.45"/>
      <rect x="-2.4" y="-3.0" width="1.6" height="1.6" fill="#FF0000"/>
      <rect x="0.8" y="-3.0" width="1.6" height="1.6" fill="#FF0000"/>
      <rect x="-0.8" y="-1.4" width="1.6" height="1.6" fill="#FF0000"/>
      <rect x="-2.4" y="0.2" width="1.6" height="1.6" fill="#FF0000"/>
      <rect x="0.8" y="0.2" width="1.6" height="1.6" fill="#FF0000"/>
      <rect x="-0.8" y="1.8" width="1.6" height="1.4" fill="#FF0000"/>
      <path d="M-2.7,-3.2 L-1.8,-4.5 L0,-4.7 L1.8,-4.5 L2.7,-3.2 Z" fill="#0093DD"/>
    </g>`,

  // Argentina
  AR: `${hStripes(['#74ACDF', '#fff', '#74ACDF'])}
    <polygon points="${starPts(15, 10, 2.7, 1.5, 12)}" fill="#F6B40E"/>
    <circle cx="15" cy="10" r="1.4" fill="#F6B40E" stroke="#85340A" stroke-width="0.3"/>`,

  // Italy
  IT: vStripes(['#009246', '#fff', '#CE2B37']),

  // Egypt
  EG: `${hStripes(['#CE1126', '#fff', '#111'])}
    <path d="M15,7.3 L16.2,8.4 L17.3,8.1 L16.9,11.6 L15.6,12.5 L15,11.9 L14.4,12.5 L13.1,11.6 L12.7,8.1 L13.8,8.4 Z" fill="#C09300"/>`,

  // Serbia
  RS: `${hStripes(['#C6363C', '#0C4076', '#fff'])}
    <g transform="translate(10.2,10.2)">
      <path d="M-2.4,-2.6 L2.4,-2.6 L2.4,1.0 C2.4,2.6 0,3.5 0,3.5 C0,3.5 -2.4,2.6 -2.4,1.0 Z" fill="#C6363C" stroke="#EDB92E" stroke-width="0.45"/>
      <path d="M-1.5,-1.5 L1.5,1.5 M1.5,-1.5 L-1.5,1.5" stroke="#fff" stroke-width="1.1"/>
      <rect x="-1.8" y="-4.1" width="3.6" height="1.4" rx="0.5" fill="#EDB92E"/>
    </g>`,

  // Portugal
  PT: `<rect width="12" height="20" fill="#006600"/>
    <rect x="12" width="18" height="20" fill="#FF0000"/>
    <circle cx="12" cy="10" r="3.8" fill="none" stroke="#FFCC00" stroke-width="1.1"/>
    <path d="M10.1,7.8 L13.9,7.8 L13.9,10.7 C13.9,12.1 12,12.8 12,12.8 C12,12.8 10.1,12.1 10.1,10.7 Z" fill="#FF0000" stroke="#FFCC00" stroke-width="0.45"/>
    <rect x="10.9" y="8.7" width="2.2" height="2.6" rx="0.5" fill="#fff"/>
    <circle cx="12" cy="10" r="0.6" fill="#003399"/>`,

  // Bulgaria
  BG: hStripes(['#fff', '#00966E', '#D62612']),

  // Israel
  IL: `<rect width="30" height="20" fill="#fff"/>
    <rect y="2.2" width="30" height="2.5" fill="#0038B8"/>
    <rect y="15.3" width="30" height="2.5" fill="#0038B8"/>
    <polygon points="15,6.4 18.1,11.8 11.9,11.8" fill="none" stroke="#0038B8" stroke-width="0.85"/>
    <polygon points="15,13.6 18.1,8.2 11.9,8.2" fill="none" stroke="#0038B8" stroke-width="0.85"/>`,

  // Slovenia
  SI: `${hStripes(['#fff', '#005DA4', '#ED1C24'])}
    <g transform="translate(8,6.6)">
      <path d="M-2.2,-2.4 L2.2,-2.4 L2.2,0.7 C2.2,2.1 0,2.9 0,2.9 C0,2.9 -2.2,2.1 -2.2,0.7 Z" fill="#005DA4" stroke="#ED1C24" stroke-width="0.45"/>
      <path d="M-1.7,1.1 L-0.9,-0.2 L0,-1.0 L0.9,-0.2 L1.7,1.1 Z" fill="#fff"/>
      <circle cx="0" cy="-1.6" r="0.35" fill="#FFDD00"/>
    </g>`,

  // Lebanon
  LB: `<rect width="30" height="20" fill="#fff"/>
    <rect width="30" height="5" fill="#EE161F"/>
    <rect y="15" width="30" height="5" fill="#EE161F"/>
    <path d="M15,5.7 L17.1,8.3 L16.2,8.3 L18.1,10.5 L16.9,10.5 L18.6,12.8 L15.7,12.8 L15.7,14.2 L14.3,14.2 L14.3,12.8 L11.4,12.8 L13.1,10.5 L11.9,10.5 L13.8,8.3 L12.9,8.3 Z" fill="#00A651"/>`,

  // Syria (current green-white-black tricolor with 3 red stars)
  SY: `${hStripes(['#007A3D', '#fff', '#111'])}
    ${star(9.5, 10.1, 1.8, '#CE1126')}
    ${star(15.0, 10.1, 1.8, '#CE1126')}
    ${star(20.5, 10.1, 1.8, '#CE1126')}`,

  // Netherlands
  NL: hStripes(['#AE1C28', '#fff', '#21468B']),

  // Algeria
  DZ: `${vStripes(['#006233', '#fff'])}
    <path d="M18.77,7.03 A4.8,4.8 0 1,0 18.77,12.97 A3.8,3.8 0 1,1 18.77,7.03 Z" fill="#D21034"/>
    ${star(17.9, 10, 1.9, '#D21034', 5, -18)}`,

  // North Macedonia
  MK: `<rect width="30" height="20" fill="#D20000"/>
    <g fill="#FFE600">
      <polygon points="0,0 4.5,0 15,10"/>
      <polygon points="30,0 25.5,0 15,10"/>
      <polygon points="0,20 4.5,20 15,10"/>
      <polygon points="30,20 25.5,20 15,10"/>
      <polygon points="13.2,0 16.8,0 15,10"/>
      <polygon points="13.2,20 16.8,20 15,10"/>
      <polygon points="0,8.2 0,11.8 15,10"/>
      <polygon points="30,8.2 30,11.8 15,10"/>
    </g>
    <circle cx="15" cy="10" r="3.6" fill="#D20000"/>
    <circle cx="15" cy="10" r="2.8" fill="#FFE600"/>`,

  // Austria
  AT: hStripes(['#ED2939', '#fff', '#ED2939']),

  // India
  IN: `${hStripes(['#FF9933', '#fff', '#138808'])}
    <circle cx="15" cy="10" r="2.4" fill="none" stroke="#000080" stroke-width="0.6"/>
    <circle cx="15" cy="10" r="0.55" fill="#000080"/>
    ${[0, 30, 60, 90, 120, 150].map(a => `<line x1="15" y1="7.7" x2="15" y2="12.3" stroke="#000080" stroke-width="0.3" transform="rotate(${a},15,10)"/>`).join('')}`,

  // Latvia
  LV: `<rect width="30" height="20" fill="#9E3039"/><rect y="8" width="30" height="4" fill="#fff"/>`,

  // Montenegro
  ME: `<rect width="30" height="20" fill="#D4AF37"/>
    <rect x="1.2" y="1.2" width="27.6" height="17.6" fill="#C40308"/>
    <g transform="translate(15,10.2)">
      <path d="M-4.6,-1.6 L-1.8,-3.5 L0,-2.0 L1.8,-3.5 L4.6,-1.6 L3.6,2.8 L0,4.2 L-3.6,2.8 Z" fill="#D4AF37"/>
      <rect x="-1.5" y="-1.1" width="3.0" height="3.2" rx="0.7" fill="#0047AB"/>
      <rect x="-1.5" y="1.1" width="3.0" height="1.0" fill="#1E8C45"/>
      <circle cx="0" cy="-3.8" r="0.8" fill="#D4AF37"/>
    </g>`,

  // Mongolia
  MN: `${vStripes(['#DA2032', '#0066B3', '#DA2032'])}
    <g fill="#FFD900" transform="translate(5,10)">
      <circle cy="-4.6" r="1.1"/>
      <rect x="-2.4" y="-2.6" width="1.0" height="6.8"/>
      <rect x="1.4" y="-2.6" width="1.0" height="6.8"/>
      <circle cy="0.7" r="1.25"/>
      <polygon points="-1.1,-2.6 1.1,-2.6 0,-1.2"/>
      <polygon points="-1.1,2.6 1.1,2.6 0,4.0"/>
    </g>`,

  // Cambodia
  KH: `<rect width="30" height="20" fill="#032EA1"/>
    <rect y="5" width="30" height="10" fill="#E00025"/>
    <path d="M9.4,13.5 L9.4,11.7 L10.6,11.7 L10.6,10.2 L11.5,10.2 L11.8,8.4 L12.5,10.2 L13.8,10.2 L14.4,7.6 L15,6.5 L15.6,7.6 L16.2,10.2 L17.5,10.2 L18.2,8.4 L18.5,10.2 L19.4,10.2 L19.4,11.7 L20.6,11.7 L20.6,13.5 Z" fill="#fff"/>`,

  // Morocco
  MA: `<rect width="30" height="20" fill="#C1272D"/>
    <polygon points="15,5.2 17.8,14.0 10.4,8.6 19.6,8.6 12.2,14.0" fill="none" stroke="#006233" stroke-width="1.25" stroke-linejoin="miter"/>`,

  // Mauritius
  MU: hStripes(['#EA2839', '#1A206D', '#FFD500', '#00A551']),

  // Thailand
  TH: `<rect width="30" height="20" fill="#A51931"/>
    <rect y="3.3" width="30" height="13.4" fill="#fff"/>
    <rect y="6.6" width="30" height="6.8" fill="#2D2A4A"/>`,

  // Brazil
  BR: `<rect width="30" height="20" fill="#009C3B"/>
    <polygon points="15,2.2 27.2,10 15,17.8 2.8,10" fill="#FFDF00"/>
    <circle cx="15" cy="10" r="4.5" fill="#002776"/>
    <path d="M10.7,9.2 Q15,7.8 19.3,10.8" fill="none" stroke="#fff" stroke-width="1.15"/>`,

  // Mexico
  MX: `${vStripes(['#006847', '#fff', '#CE1126'])}
    <circle cx="15" cy="10" r="2.2" fill="#8B5A2B"/>
    <path d="M13.2,11.6 Q15,13.0 16.8,11.6" fill="none" stroke="#006847" stroke-width="0.9"/>`,

  // United Kingdom
  GB: unionJack(30, 20),

  // Belgium
  BE: vStripes(['#111', '#FDDA24', '#EF3340']),

  // Norway
  NO: `<rect width="30" height="20" fill="#BA0C2F"/>
    <rect x="8.2" width="4.6" height="20" fill="#fff"/>
    <rect y="7.7" width="30" height="4.6" fill="#fff"/>
    <rect x="9.3" width="2.4" height="20" fill="#00205B"/>
    <rect y="8.8" width="30" height="2.4" fill="#00205B"/>`,

  // Philippines
  PH: `${hStripes(['#0038A8', '#CE1126'])}
    <polygon points="0,0 13.5,10 0,20" fill="#fff"/>
    <polygon points="${starPts(4.6, 10, 2.5, 1.3, 8)}" fill="#FCD116"/>
    <circle cx="4.6" cy="10" r="1.4" fill="#FCD116"/>
    ${star(2.0, 3.2, 0.9, '#FCD116')}
    ${star(2.0, 16.8, 0.9, '#FCD116')}
    ${star(10.6, 10, 0.9, '#FCD116')}`,

  // Malaysia
  MY: `${Array.from({ length: 14 }, (_, i) => `<rect x="0" y="${((i * 20) / 14).toFixed(2)}" width="30" height="${(20 / 14 + 0.12).toFixed(2)}" fill="${i % 2 === 0 ? '#CC0001' : '#fff'}"/>`).join('')}
    <rect width="15" height="11.4" fill="#010066"/>
    <circle cx="6.2" cy="5.7" r="3.3" fill="#FFCC00"/>
    <circle cx="7.4" cy="5.7" r="2.7" fill="#010066"/>
    <polygon points="${starPts(10.5, 5.7, 2.3, 1.0, 12)}" fill="#FFCC00"/>`,

  // Singapore
  SG: `${hStripes(['#EF3340', '#fff'])}
    <circle cx="6.0" cy="5.0" r="3.1" fill="#fff"/>
    <circle cx="7.2" cy="5.0" r="2.6" fill="#EF3340"/>
    ${star(9.2, 3.3, 0.75, '#fff')}
    ${star(11.0, 4.5, 0.75, '#fff')}
    ${star(10.3, 6.5, 0.75, '#fff')}
    ${star(8.1, 6.5, 0.75, '#fff')}
    ${star(7.4, 4.5, 0.75, '#fff')}`,

  // Russia
  RU: hStripes(['#fff', '#0039A6', '#D52B1E']),

  // Finland
  FI: `<rect width="30" height="20" fill="#fff"/>
    <rect x="8.5" width="4.2" height="20" fill="#003580"/>
    <rect y="7.9" width="30" height="4.2" fill="#003580"/>`,

  // Estonia
  EE: hStripes(['#0072CE', '#111', '#fff']),

  // Romania
  RO: vStripes(['#002B7F', '#FCD116', '#CE1126']),

  // Indonesia
  ID: hStripes(['#CE1126', '#fff']),

  // Peru
  PE: vStripes(['#D91023', '#fff', '#D91023']),

  // Chile
  CL: `<rect width="30" height="20" fill="#fff"/>
    <rect y="10" width="30" height="10" fill="#D52B1E"/>
    <rect width="10" height="10" fill="#0039A6"/>
    ${star(5, 5, 2.8, '#fff')}`,
};

export const FLAG_CODES = Object.keys(FLAG_SVG);

/**
 * Render an inline 3:2 SVG nationality flag that works consistently across Windows, macOS, and Linux.
 * @param {string} nationality - Country name (e.g. 'South Korea') or 2-letter ISO code (e.g. 'KR').
 * @param {number} [width=18] - Rendered pixel width (height is computed as 2/3 of width).
 */
export function flagIcon(nationality, width = 18) {
  const cc = COUNTRY_CODE[nationality] ?? (FLAG_SVG[nationality] ? nationality : null);
  const h = Math.round((width * 2) / 3);
  const label = nationality || cc || 'Unknown';
  const body = (cc && FLAG_SVG[cc]) || `<rect width="30" height="20" fill="#2b3344"/><text x="15" y="13.5" text-anchor="middle" font-size="9" font-weight="700" font-family="sans-serif" fill="#cbd5e1">${escAttr(cc || '?')}</text>`;
  return `<svg class="flag-ico" width="${width}" height="${h}" viewBox="0 0 30 20" role="img" aria-label="${escAttr(label)}"><title>${escAttr(label)}</title>${body}</svg>`;
}
