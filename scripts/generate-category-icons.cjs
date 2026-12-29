const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');
const zlib = require('zlib');

const root = path.resolve(__dirname, '..');
const mpRequire = createRequire(path.join(root, 'miniprogram/package.json'));
const { PNG } = mpRequire('pngjs');
const Jimp = mpRequire('jimp');
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const svgDir = path.join(root, 'shared/category-icons');
const outputs = [
  path.join(root, 'client/public/category-icons'),
  path.join(root, 'miniprogram/src/static/category-icons')
];

const wrap = (bg, art) => `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect x="4" y="4" width="88" height="88" rx="22" fill="${bg}"/>${art}</svg>`;

const ICONS = {
  cigarettes: wrap('#FBF1DE', `
    <rect x="32" y="14" width="8" height="19" rx="3" fill="#FFFDF8" stroke="#E4C9A0" stroke-width="1.5"/>
    <rect x="43" y="12" width="8" height="21" rx="3" fill="#FFFDF8" stroke="#E4C9A0" stroke-width="1.5"/>
    <rect x="54" y="14" width="8" height="19" rx="3" fill="#FFFDF8" stroke="#E4C9A0" stroke-width="1.5"/>
    <rect x="32" y="14" width="8" height="7" rx="3" fill="#E7A33B"/>
    <rect x="43" y="12" width="8" height="7" rx="3" fill="#E7A33B"/>
    <rect x="54" y="14" width="8" height="7" rx="3" fill="#E7A33B"/>
    <rect x="26" y="27" width="44" height="15" rx="6" fill="#F1C77A"/>
    <rect x="26" y="31" width="44" height="44" rx="8" fill="#FFFDF8" stroke="#E4C9A0" stroke-width="2"/>
    <rect x="26" y="46" width="44" height="10" fill="#D9634D"/>
    <circle cx="48" cy="61" r="5" fill="#F1C77A"/>
    <path d="M37 67h22" stroke="#E4C9A0" stroke-width="2.5" stroke-linecap="round"/>
  `),
  wine: wrap('#F9E7EB', `
    <ellipse cx="48" cy="78" rx="17" ry="3.5" fill="#E8BEC7" opacity=".55"/>
    <rect x="42" y="12" width="12" height="17" rx="3" fill="#6F2D3D"/>
    <rect x="40" y="9" width="16" height="6" rx="2" fill="#D7A24B"/>
    <path d="M42 27h12l6 10v33a8 8 0 0 1-8 8H44a8 8 0 0 1-8-8V37l6-10z" fill="#934356"/>
    <path d="M40 41h16" stroke="#7D3245" stroke-width="2"/>
    <rect x="37" y="45" width="22" height="22" rx="4" fill="#FFF4E0"/>
    <circle cx="48" cy="56" r="5" fill="#B65168"/>
    <path d="M42 35v11" stroke="#B86678" stroke-width="2.5" stroke-linecap="round" opacity=".75"/>
  `),
  toiletries: wrap('#E7F0FA', `
    <rect x="35" y="36" width="30" height="40" rx="10" fill="#6EA5DC"/>
    <rect x="43" y="26" width="12" height="12" rx="3" fill="#4F81B6"/>
    <rect x="40" y="19" width="15" height="8" rx="3" fill="#4F81B6"/>
    <path d="M54 21h10a4 4 0 0 1 4 4v3" fill="none" stroke="#4F81B6" stroke-width="5" stroke-linecap="round"/>
    <path d="M68 31c0 3-2 5-2 7a2 2 0 0 0 4 0c0-2-2-4-2-7z" fill="#9CD3F5"/>
    <rect x="40" y="48" width="20" height="16" rx="4" fill="#F7FBFF"/>
    <circle cx="46" cy="55" r="2.2" fill="#7FB3E2"/>
    <circle cx="52" cy="58" r="1.6" fill="#7FB3E2"/>
    <path d="M40 42v5" stroke="#A9CDEE" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
  `),
  drinks: wrap('#E1F4F0', `
    <path d="M31 30h34l-4 42a6 6 0 0 1-6 5H41a6 6 0 0 1-6-5l-4-42z" fill="#54C2B5"/>
    <rect x="27" y="24" width="42" height="9" rx="4.5" fill="#EAF9F6" stroke="#9EDFD7" stroke-width="1.5"/>
    <path d="M55 13l7 13" stroke="#F08E6E" stroke-width="5" stroke-linecap="round"/>
    <path d="M34 48h28" stroke="#EAF9F6" stroke-width="6" opacity=".85"/>
    <circle cx="44" cy="62" r="3" fill="#C9F2EC"/>
    <circle cx="54" cy="58" r="2" fill="#C9F2EC"/>
    <circle cx="50" cy="68" r="2" fill="#C9F2EC"/>
  `),
  snacks: wrap('#FBECDD', `
    <circle cx="47" cy="51" r="25" fill="#DDA45A"/>
    <path d="M65 30a25 25 0 0 0-15-6" stroke="#F1C98A" stroke-width="4" stroke-linecap="round" opacity=".75"/>
    <circle cx="38" cy="42" r="4" fill="#7B4A2B"/>
    <circle cx="55" cy="39" r="3.5" fill="#7B4A2B"/>
    <circle cx="47" cy="56" r="4" fill="#7B4A2B"/>
    <circle cx="60" cy="58" r="3.5" fill="#7B4A2B"/>
    <circle cx="34" cy="59" r="3" fill="#7B4A2B"/>
    <circle cx="51" cy="69" r="3" fill="#7B4A2B"/>
  `),
  other: wrap('#E9EFF2', `
    <rect x="23" y="23" width="22" height="22" rx="6" fill="#5B8FD0"/>
    <rect x="51" y="23" width="22" height="22" rx="6" fill="#85B2E4"/>
    <rect x="23" y="51" width="22" height="22" rx="6" fill="#4A79B8"/>
    <rect x="51" y="51" width="22" height="22" rx="6" fill="#A8C8ED"/>
  `),
  cookingOil: wrap('#FBF1DE', `
    <rect x="38" y="12" width="20" height="9" rx="3" fill="#C98A2E"/>
    <rect x="41" y="20" width="14" height="12" rx="3" fill="#E5AB3F"/>
    <path d="M32 35c0-3 2-5 5-5h22c3 0 5 2 5 5v31a10 10 0 0 1-10 10H42a10 10 0 0 1-10-10V35z" fill="#F0C354"/>
    <path d="M64 40h7a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6h-7" fill="none" stroke="#D59B31" stroke-width="5" stroke-linecap="round"/>
    <rect x="38" y="45" width="24" height="19" rx="5" fill="#FFF6DE"/>
    <path d="M50 49c-3 4-5 6-5 9a5 5 0 0 0 10 0c0-3-2-5-5-9z" fill="#E8A92F"/>
  `),
  fruit: wrap('#FBE9EA', `
    <path d="M48 31c-7-6-19-4-23 7-5 13 3 31 15 36 3 1 6-1 8-3 2 2 5 4 8 3 12-5 20-23 15-36-4-11-16-13-23-7z" fill="#E15D58"/>
    <path d="M48 31c-2-6-7-10-13-11" stroke="#6D4A2E" stroke-width="4" stroke-linecap="round" fill="none"/>
    <path d="M48 29c5-8 14-9 18-6-2 7-9 12-18 10z" fill="#70B56B"/>
    <path d="M35 40c-3 4-4 9-3 14" stroke="#F3928D" stroke-width="4" stroke-linecap="round" opacity=".8"/>
  `),
  dairy: wrap('#E8F1FA', `
    <path d="M31 37l17-15 17 15v36a4 4 0 0 1-4 4H35a4 4 0 0 1-4-4V37z" fill="#FFFDF8" stroke="#D7E7F4" stroke-width="2"/>
    <path d="M31 37l17-15 17 15" fill="#DDEBF8"/>
    <rect x="60" y="37" width="5" height="40" fill="#D3E5F5"/>
    <path d="M31 37h34" stroke="#B9D4EC" stroke-width="2"/>
    <rect x="35" y="51" width="26" height="14" rx="3" fill="#6DA6DE"/>
    <path d="M48 54c-2 3-4 5-4 7a4 4 0 0 0 8 0c0-2-2-4-4-7z" fill="#FFFDF8"/>
  `),
  instantFood: wrap('#FBECE5', `
    <path d="M24 45h48l-5 25a8 8 0 0 1-8 6H37a8 8 0 0 1-8-6l-5-25z" fill="#E26952"/>
    <rect x="21" y="39" width="54" height="9" rx="4.5" fill="#F7E8CC"/>
    <path d="M31 31c4-4 8-4 12 0s8 4 12 0 8-4 12 0" fill="none" stroke="#E9B657" stroke-width="4" stroke-linecap="round"/>
    <path d="M36 22c0-4 4-6 4-9M48 21c0-4 4-6 4-9M60 22c0-4 4-6 4-9" stroke="#C9D8DD" stroke-width="3" stroke-linecap="round" opacity=".9"/>
    <path d="M35 56h26" stroke="#F8C9A0" stroke-width="4" stroke-linecap="round"/>
  `),
  iceCream: wrap('#FBEAF0', `
    <path d="M34 49h28L50 82a2 2 0 0 1-4 0L34 49z" fill="#D7A05B"/>
    <path d="M39 55l12 10M44 66l8-7M54 55l-8 14" stroke="#B87E3F" stroke-width="2" stroke-linecap="round" opacity=".7"/>
    <circle cx="48" cy="38" r="17" fill="#F3A6BE"/>
    <circle cx="36" cy="43" r="11" fill="#F8C3D4"/>
    <circle cx="60" cy="43" r="11" fill="#EF93B0"/>
    <circle cx="48" cy="26" r="5" fill="#D9505D"/>
    <path d="M40 33c2-3 5-4 8-4" stroke="#FAD4E0" stroke-width="3" stroke-linecap="round" opacity=".9"/>
  `),
  beer: wrap('#FBF0D9', `
    <rect x="29" y="28" width="34" height="44" rx="7" fill="#F0BC4E"/>
    <path d="M63 39h5a8 8 0 0 1 8 8v8a8 8 0 0 1-8 8h-5" fill="none" stroke="#D99A2E" stroke-width="6" stroke-linecap="round"/>
    <circle cx="37" cy="25" r="7" fill="#FFF9EC"/>
    <circle cx="49" cy="22" r="8" fill="#FFF9EC"/>
    <circle cx="59" cy="27" r="6" fill="#FFF9EC"/>
    <path d="M38 44v16M46 42v20M54 44v16" stroke="#E3A435" stroke-width="3" stroke-linecap="round" opacity=".8"/>
  `),
  liquor: wrap('#E9F1FA', `
    <rect x="42" y="14" width="12" height="15" rx="3" fill="#F4F8FB" stroke="#D2DDE8" stroke-width="1.5"/>
    <rect x="40" y="9" width="16" height="7" rx="2.5" fill="#4E7FB7"/>
    <path d="M42 27h12c0 7 11 10 11 23v18a8 8 0 0 1-8 8H39a8 8 0 0 1-8-8V50c0-13 11-16 11-23z" fill="#F8FBFD" stroke="#D2DDE8" stroke-width="2"/>
    <rect x="37" y="45" width="22" height="21" rx="4" fill="#5B8FD0"/>
    <path d="M42 52h12M42 58h8" stroke="#EAF3FB" stroke-width="2.5" stroke-linecap="round"/>
  `),
  redWine: wrap('#F9E7EB', `
    <path d="M28 21h40c0 17-7 28-17 31v18" fill="#F8E8EC" stroke="#C65B71" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M32 34h32c-2 11-8 18-16 20-8-2-14-9-16-20z" fill="#B84A62"/>
    <path d="M48 70v5" stroke="#C65B71" stroke-width="3" stroke-linecap="round"/>
    <path d="M34 76h28" stroke="#C65B71" stroke-width="4" stroke-linecap="round"/>
    <path d="M35 27c1 2 3 4 5 5" stroke="#E9B9C4" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
  `),
  water: wrap('#E3F3FA', `
    <rect x="41" y="13" width="14" height="8" rx="3" fill="#4C92CC"/>
    <rect x="42" y="20" width="12" height="9" rx="3" fill="#C5E8F8"/>
    <path d="M38 31c0-2 2-4 4-4h12c2 0 4 2 4 4v36a9 9 0 0 1-9 9h-2a9 9 0 0 1-9-9V31z" fill="#BDE7F8" stroke="#8DCCE9" stroke-width="2"/>
    <rect x="36" y="44" width="24" height="18" rx="4" fill="#F9FDFF"/>
    <path d="M39 55c4-4 8 2 12-1s6 1 7 0" fill="none" stroke="#4E9ED6" stroke-width="3" stroke-linecap="round"/>
    <path d="M42 34v5" stroke="#E8F8FE" stroke-width="3" stroke-linecap="round" opacity=".9"/>
  `),
  soda: wrap('#FBE9E9', `
    <rect x="33" y="20" width="30" height="55" rx="9" fill="#E35B5B"/>
    <ellipse cx="48" cy="22" rx="15" ry="5" fill="#EEF2F5"/>
    <ellipse cx="48" cy="22" rx="8" ry="2.5" fill="#C9D2D9"/>
    <path d="M33 48c8-6 16 5 30-2v10c-14 7-22-4-30 2z" fill="#FFF7F2"/>
    <circle cx="42" cy="61" r="2.5" fill="#F6B2B2"/>
    <circle cx="53" cy="56" r="2" fill="#F6B2B2"/>
    <circle cx="48" cy="67" r="2" fill="#F6B2B2"/>
    <path d="M39 31v10" stroke="#F08B8B" stroke-width="3" stroke-linecap="round" opacity=".8"/>
  `),
  coffee: wrap('#F8EEE2', `
    <path d="M27 38h36v20a12 12 0 0 1-12 12H39a12 12 0 0 1-12-12V38z" fill="#FFFDF8" stroke="#D5B18C" stroke-width="2.5"/>
    <ellipse cx="45" cy="39" rx="18" ry="5" fill="#9A5E3A"/>
    <path d="M63 43h4a8 8 0 0 1 8 8 8 8 0 0 1-8 8h-5" fill="none" stroke="#D5B18C" stroke-width="4.5" stroke-linecap="round"/>
    <ellipse cx="45" cy="75" rx="25" ry="5" fill="#E2D4C5"/>
    <path d="M39 27c-3-4 3-6 0-10M49 27c-3-4 3-6 0-10" fill="none" stroke="#CDB9A6" stroke-width="3" stroke-linecap="round"/>
  `),
  tea: wrap('#E8F4E6', `
    <path d="M26 37h38v18a12 12 0 0 1-12 12H38a12 12 0 0 1-12-12V37z" fill="#F4FBF2" stroke="#9BC59A" stroke-width="2.5"/>
    <ellipse cx="45" cy="38" rx="19" ry="5.5" fill="#7FBE7D"/>
    <path d="M64 43h4a8 8 0 0 1 8 8 8 8 0 0 1-8 8h-5" fill="none" stroke="#9BC59A" stroke-width="4.5" stroke-linecap="round"/>
    <ellipse cx="45" cy="74" rx="24" ry="5" fill="#D9E9D8"/>
    <path d="M41 25c8-7 14-4 15 2-7 2-12 1-15-2z" fill="#5FA667"/>
    <path d="M41 25c-2-5-6-8-11-8 0 6 4 10 11 8z" fill="#79B97B"/>
    <path d="M41 25c-1-5 0-10 3-14" fill="none" stroke="#5D8F5F" stroke-width="2.5" stroke-linecap="round"/>
  `),
  bakery: wrap('#FBF0DD', `
    <path d="M22 58c0-14 11-25 26-25s26 11 26 25c0 10-8 16-18 16H40c-10 0-18-6-18-16z" fill="#E4AE65"/>
    <path d="M31 52c5-10 12-15 20-15" fill="none" stroke="#F2CC91" stroke-width="4" stroke-linecap="round" opacity=".9"/>
    <path d="M35 50l8-6M45 47l8-6M55 49l6-4" stroke="#C68A43" stroke-width="3" stroke-linecap="round"/>
    <path d="M25 63c8 4 38 4 46 0" fill="none" stroke="#C68A43" stroke-width="2.5" stroke-linecap="round" opacity=".5"/>
  `),
  candy: wrap('#FBE9F0', `
    <path d="M31 48l-13-9v18l13-9z" fill="#F08CA6"/>
    <path d="M65 48l13-9v18l-13-9z" fill="#F08CA6"/>
    <path d="M23 39l8 9-8 9M73 39l-8 9 8 9" fill="none" stroke="#D86B88" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="48" cy="48" r="15" fill="#F4A4BA"/>
    <path d="M38 48c4-8 12-10 20-8-2 8-10 12-20 8z" fill="#FAD1DD" opacity=".9"/>
  `),
  frozen: wrap('#E6F3FA', `
    <rect x="28" y="22" width="40" height="54" rx="9" fill="#D7ECF8" stroke="#A6D1E8" stroke-width="2"/>
    <path d="M28 31h40" stroke="#8FC2DF" stroke-width="3"/>
    <path d="M48 38v28M36 46l24 14M60 46L36 60" stroke="#4E9DD3" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="48" cy="52" r="4" fill="#F8FDFF"/>
    <path d="M48 40v4M48 66v4M38 44l3 2M58 62l3 2M58 44l-3 2M38 62l3-2" stroke="#4E9DD3" stroke-width="2.5" stroke-linecap="round"/>
  `),
  condiment: wrap('#F8ECE4', `
    <rect x="41" y="12" width="14" height="8" rx="3" fill="#D55243"/>
    <rect x="43" y="20" width="10" height="12" rx="3" fill="#70412C"/>
    <path d="M36 35c0-2 2-4 4-4h16c2 0 4 2 4 4v32a9 9 0 0 1-9 9H45a9 9 0 0 1-9-9V35z" fill="#754531"/>
    <rect x="38" y="45" width="20" height="19" rx="4" fill="#FFF2DC"/>
    <path d="M48 49c-2 3-4 5-4 7a4 4 0 0 0 8 0c0-2-2-4-4-7z" fill="#D55243"/>
    <path d="M42 34v6" stroke="#9C6A52" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
  `),
  rice: wrap('#FBF3E2', `
    <path d="M28 27l8-8h24l8 8v40a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8V27z" fill="#FFF2D8" stroke="#E6D2AC" stroke-width="2"/>
    <path d="M28 27h40" stroke="#D9BD8D" stroke-width="3"/>
    <path d="M36 30l12-9 12 9" fill="none" stroke="#D9BD8D" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="36" y="46" width="24" height="17" rx="4" fill="#76B37A"/>
    <path d="M42 56c2-4 10-4 12 0" fill="none" stroke="#F7FBF2" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="44" cy="36" r="2" fill="#D9BD8D"/>
    <circle cx="50" cy="34" r="2" fill="#D9BD8D"/>
    <circle cx="54" cy="37" r="2" fill="#D9BD8D"/>
  `),
  eggs: wrap('#FBF3E3', `
    <ellipse cx="41" cy="49" rx="17" ry="22" fill="#F5D9AD" stroke="#D9B37D" stroke-width="2"/>
    <ellipse cx="58" cy="43" rx="14" ry="18" fill="#FFF0D6" stroke="#E0C398" stroke-width="2"/>
    <ellipse cx="57" cy="51" rx="19" ry="15" fill="#FFFDF8" stroke="#E3D5BE" stroke-width="2"/>
    <circle cx="57" cy="51" r="8" fill="#F0B43C"/>
    <path d="M35 39c1-5 4-8 7-10" stroke="#FFF4E2" stroke-width="3" stroke-linecap="round" opacity=".9"/>
  `),
  vegetables: wrap('#E9F4E5', `
    <rect x="43" y="48" width="10" height="27" rx="4" fill="#9CC77B"/>
    <circle cx="36" cy="37" r="12" fill="#6DAF68"/>
    <circle cx="48" cy="29" r="14" fill="#7CBC72"/>
    <circle cx="60" cy="37" r="12" fill="#64A761"/>
    <circle cx="40" cy="45" r="11" fill="#74B36D"/>
    <circle cx="56" cy="45" r="11" fill="#6DAC66"/>
    <circle cx="41" cy="30" r="4" fill="#A4D494" opacity=".8"/>
    <circle cx="53" cy="25" r="4" fill="#A4D494" opacity=".8"/>
  `),
  meat: wrap('#F9E9E6', `
    <path d="M25 38c5-11 17-16 28-14 15 3 21 14 19 26-2 13-14 21-27 21-12 0-23-8-24-19-1-5 0-10 4-14z" fill="#D86A63"/>
    <path d="M30 39c6-9 16-12 25-11 10 2 16 10 15 18-1 9-9 15-18 16-9 1-17-5-19-12-1-4 0-8 2-11z" fill="#E58B81" opacity=".8"/>
    <path d="M36 36c7-3 14-2 19 2M42 47c5-3 11-2 15 1M35 54c3 3 7 4 11 4" fill="none" stroke="#F9D5C9" stroke-width="3" stroke-linecap="round"/>
    <path d="M58 26c5 2 8 6 9 11" fill="none" stroke="#F4C3B8" stroke-width="3" stroke-linecap="round" opacity=".8"/>
  `),
  seafood: wrap('#E4F3FA', `
    <path d="M25 48c8-11 20-16 32-12 7 2 12 7 15 12-3 5-8 10-15 12-12 4-24-1-32-12z" fill="#63B4D8"/>
    <path d="M27 48l-11-10v20l11-10z" fill="#4D9EC4"/>
    <circle cx="61" cy="44" r="3" fill="#214B62"/>
    <path d="M49 38c1 6 1 13 0 20M39 40c2 4 2 12 0 16" fill="none" stroke="#9ED9EF" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
    <path d="M44 64c2 4 5 6 8 7" fill="none" stroke="#4D9EC4" stroke-width="3" stroke-linecap="round"/>
    <circle cx="68" cy="62" r="3" fill="#A6DBEF"/>
    <circle cx="76" cy="52" r="2" fill="#A6DBEF"/>
  `),
  stationery: wrap('#FBF1DD', `
    <path d="M31 65L59 27l10 8-28 38-13 4 3-12z" fill="#F0BF4E"/>
    <path d="M59 27l5-7a5 5 0 0 1 7-1l4 3a5 5 0 0 1 1 7l-7 8-10-10z" fill="#EF8C99"/>
    <path d="M31 65l7 6-12 5 5-11z" fill="#E6C6A0"/>
    <path d="M28 69l5 4" stroke="#8E6A4E" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M38 60l10 8M44 52l10 8" stroke="#D39B2F" stroke-width="2" stroke-linecap="round" opacity=".7"/>
    <path d="M23 74h50" stroke="#D3BE9E" stroke-width="3" stroke-linecap="round" opacity=".7"/>
  `),
  household: wrap('#E7F4EC', `
    <rect x="35" y="37" width="28" height="37" rx="9" fill="#83C2A0"/>
    <rect x="43" y="26" width="12" height="12" rx="3" fill="#5A9A78"/>
    <rect x="40" y="19" width="15" height="8" rx="3" fill="#5A9A78"/>
    <path d="M54 21h10a4 4 0 0 1 4 4v3" fill="none" stroke="#5A9A78" stroke-width="5" stroke-linecap="round"/>
    <rect x="40" y="48" width="18" height="15" rx="4" fill="#F5FBF7"/>
    <path d="M49 52c-2 3-4 5-4 7a4 4 0 0 0 8 0c0-2-2-4-4-7z" fill="#6CB08C"/>
    <path d="M25 39l2-4M20 49h5M72 45l4-2M70 63l4 2" stroke="#B7DCC6" stroke-width="3" stroke-linecap="round"/>
  `),
  pet: wrap('#F8EFE3', `
    <ellipse cx="48" cy="58" rx="17" ry="13" fill="#B9875C"/>
    <circle cx="28" cy="45" r="7" fill="#C99B70"/>
    <circle cx="41" cy="32" r="8" fill="#C99B70"/>
    <circle cx="57" cy="32" r="8" fill="#C99B70"/>
    <circle cx="69" cy="45" r="7" fill="#C99B70"/>
    <path d="M38 58c3-4 7-4 10 0 3-4 7-4 10 0" fill="none" stroke="#F5E5D3" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="48" cy="66" rx="8" ry="4" fill="#D7B08B" opacity=".7"/>
  `)
};

fs.mkdirSync(svgDir, { recursive: true });
for (const dir of outputs) fs.mkdirSync(dir, { recursive: true });

const keys = Object.keys(ICONS);
const LABELS = {
  cigarettes: '香烟盒', wine: '酒瓶', toiletries: '洗手液', drinks: '饮料杯', snacks: '曲奇饼干', other: '四宫格',
  cookingOil: '食用油', fruit: '苹果', dairy: '牛奶盒', instantFood: '方便面', iceCream: '冰淇淋', beer: '啤酒杯',
  liquor: '白酒瓶', redWine: '红酒杯', water: '矿泉水', soda: '汽水罐', coffee: '咖啡杯', tea: '茶杯',
  bakery: '面包', candy: '糖果', frozen: '速冻食品', condiment: '调味瓶', rice: '米面', eggs: '鸡蛋',
  vegetables: '蔬菜', meat: '肉类', seafood: '水产', stationery: '文具', household: '家居清洁', pet: '宠物用品'
};
for (const key of keys) {
  fs.writeFileSync(path.join(svgDir, `${key}.svg`), ICONS[key]);
}

// ===== 将高清 PNG 缩放至 96x96 并编码为带透明通道的 PNG-8 调色板格式 =====
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}
function rgbaKey(r, g, b, a) { return (a << 24 | r << 16 | g << 8 | b) >>> 0; }
function colorDist(a, b) {
  const aa = a.a / 255, ba = b.a / 255;
  const dr = a.r * aa - b.r * ba, dg = a.g * aa - b.g * ba, db = a.b * aa - b.b * ba, da = a.a - b.a;
  return dr * dr + dg * dg + db * db + da * da * 1.5;
}
async function toPalettePng(rawPngPath, size = 96) {
  const raw = PNG.sync.read(fs.readFileSync(rawPngPath));
  const image = await Jimp.read(PNG.sync.write(raw));
  image.resize(size, size, Jimp.RESIZE_BICUBIC);
  const rgba = image.bitmap.data;
  const palette = [{ r: 0, g: 0, b: 0, a: 0 }];
  const counts = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const a0 = rgba[i + 3];
    if (a0 < 12) continue;
    const a = a0 > 242 ? 255 : Math.round(a0 / 8) * 8;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const key = rgbaKey(r, g, b, a);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const sortedKeys = [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 255).map(([key]) => key);
  for (const key of sortedKeys) {
    palette.push({ r: (key >>> 16) & 255, g: (key >>> 8) & 255, b: key & 255, a: key >>> 24 });
  }
  const keyToIndex = new Map(sortedKeys.map((key, index) => [key, index + 1]));
  const exact = counts.size <= 255;
  const indices = new Uint8Array(size * size);
  for (let p = 0, i = 0; i < rgba.length; i += 4, p++) {
    const a0 = rgba[i + 3];
    if (a0 < 12) { indices[p] = 0; continue; }
    const a = a0 > 242 ? 255 : Math.round(a0 / 8) * 8;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const found = keyToIndex.get(rgbaKey(r, g, b, a));
    if (found !== undefined) { indices[p] = found; continue; }
    const target = { r, g, b, a };
    let best = 1, bestDist = Infinity;
    for (let k = 1; k < palette.length; k++) {
      const d = colorDist(target, palette[k]);
      if (d < bestDist) { bestDist = d; best = k; }
    }
    indices[p] = best;
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // color type: indexed palette
  const plte = Buffer.alloc(palette.length * 3);
  const trns = Buffer.alloc(palette.length);
  palette.forEach((c, index) => {
    plte[index * 3] = c.r; plte[index * 3 + 1] = c.g; plte[index * 3 + 2] = c.b;
    trns[index] = c.a;
  });
  const rawScan = Buffer.alloc((size + 1) * size);
  for (let y = 0; y < size; y++) {
    rawScan[y * (size + 1)] = 0; // filter: none
    Buffer.from(indices.buffer, y * size, size).copy(rawScan, y * (size + 1) + 1);
  }
  const compressed = zlib.deflateSync(rawScan, { level: 9 });
  const chunks = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', plte)
  ];
  if (palette.some((c) => c.a < 255)) chunks.push(pngChunk('tRNS', trns));
  chunks.push(pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0)));
  return { buffer: Buffer.concat(chunks), paletteSize: palette.length, exact };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'category-icons-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'category-icons-chrome-'));
  try {
    let totalBytes = 0;
    let maxBytes = 0;
    for (const key of keys) {
      const scaled = ICONS[key].replace('width="96" height="96"', 'width="384" height="384"');
      const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent;width:384px;height:384px;overflow:hidden}svg{display:block}</style></head><body>${scaled}</body></html>`;
      const htmlPath = path.join(tmp, `${key}.html`);
      fs.writeFileSync(htmlPath, html);
      const png = path.join(tmp, `${key}.png`);
      execFileSync(chrome, [
        '--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`,
        '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=384,384',
        '--default-background-color=00000000', `--screenshot=${png}`, `file://${htmlPath}`
      ], { stdio: ['ignore', 'pipe', 'ignore'] });
      execFileSync('sips', ['-z', '192', '192', png], { stdio: ['ignore', 'pipe', 'ignore'] });
      const { buffer } = await toPalettePng(png, 96);
      totalBytes += buffer.length;
      maxBytes = Math.max(maxBytes, buffer.length);
      for (const dir of outputs) fs.writeFileSync(path.join(dir, `${key}.png`), buffer);
    }
    console.log(`palette PNGs written: total ${(totalBytes / 1024).toFixed(1)} KB, max ${(maxBytes / 1024).toFixed(2)} KB`);

    const sheet = `<!doctype html><html><head><meta charset="utf-8"><style>
      body{margin:0;padding:24px;background:#f3f7f5;font-family:"PingFang SC",sans-serif;width:1120px}
      .grid{display:grid;grid-template-columns:repeat(6,1fr);gap:18px}
      .cell{background:#fffdf8;border:1px solid #dce5e2;border-radius:16px;padding:14px 10px;text-align:center}
      img{width:72px;height:72px;display:block;margin:0 auto 6px}
      b{display:block;font-size:13px;color:#142334}
      span{display:block;margin-top:3px;font-size:10px;color:#6a7e8a}
    </style></head><body><div class="grid">${keys.map((key) => `<div class="cell"><img src="file://${path.join(outputs[1], `${key}.png`)}"><b>${LABELS[key] || key}</b><span>${key}</span></div>`).join('')}</div></body></html>`;
    const sheetPath = path.join(tmp, 'sheet.html');
    fs.writeFileSync(sheetPath, sheet);
    execFileSync(chrome, [
      '--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`,
      '--hide-scrollbars', '--force-device-scale-factor=2', '--window-size=1168,860',
      `--screenshot=${path.join(tmp, 'sheet.png')}`, `file://${sheetPath}`
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    fs.copyFileSync(path.join(tmp, 'sheet.png'), path.join(root, 'miniprogram/docs/category-icons-sheet.png'));
    console.log(`generated ${keys.length} category icons`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
