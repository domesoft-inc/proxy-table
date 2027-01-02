// Flat pictures of the Bookie Zone, drawn here so that nothing is fetched: the shark goblin who runs
// it, and the knight who will have none of it. Every id starts with bzk-, as ids are the page's.

/** The bookie, from the chest up. */
export const BOOKIE = `<svg viewBox="0 0 240 200" aria-hidden="true">
<defs>
<linearGradient id="bzk-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc46a"/><stop offset="1" stop-color="#3f7c4a"/></linearGradient>
<linearGradient id="bzk-suit" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b2f9a"/><stop offset="1" stop-color="#26124a"/></linearGradient>
<linearGradient id="bzk-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset="1" stop-color="#d48f1b"/></linearGradient>
</defs>
<path d="M28 200c4-44 40-58 92-58s88 14 92 58z" fill="url(#bzk-suit)"/>
<path d="M92 146l28 54 28-54-28 12z" fill="#f4ecd8"/><path d="M114 158h12l7 42h-26z" fill="#c9283e"/>
<path d="M66 156l26 44M174 156l-26 44" stroke="#8a5fd0" stroke-width="3"/>
<path d="M120 4c20 12 30 30 32 50H92c2-22 12-40 28-50z" fill="#37704a"/><path d="M118 14c-10 12-16 24-18 40" stroke="#5f9f5f" stroke-width="3" fill="none"/>
<path d="M62 78C40 62 18 58 4 62c10 24 30 42 58 42zM178 78c22-16 44-20 58-16-10 24-30 42-58 42z" fill="url(#bzk-skin)"/>
<path d="M56 82C42 74 28 70 18 70c8 12 22 22 38 26zM184 82c14-8 28-12 38-12-8 12-22 22-38 26z" fill="#c9788a" opacity=".6"/>
<circle cx="18" cy="84" r="6" fill="none" stroke="url(#bzk-gold)" stroke-width="3"/>
<path d="M58 84c0-30 26-44 62-44s62 14 62 44c0 42-26 74-62 74S58 126 58 84z" fill="url(#bzk-skin)"/>
<path d="M50 62c20-16 44-22 70-22s50 6 70 22l-8 14c-40-12-84-12-124 0z" fill="#1fa67a"/><path d="M50 62c40-14 100-14 140 0l-8 14c-40-12-84-12-124 0z" fill="#57e0ac" opacity=".55"/>
<path d="M72 88l34 12c-4 8-12 12-20 10-8-3-13-11-14-22zM168 88l-34 12c4 8 12 12 20 10 8-3 13-11 14-22z" fill="#ffe56b"/>
<circle cx="90" cy="100" r="4.5" fill="#170a10"/><circle cx="150" cy="100" r="4.5" fill="#170a10"/>
<path d="M68 84l40 14M172 84l-40 14" stroke="#234c2f" stroke-width="6" stroke-linecap="round"/>
<path d="M112 110q8 6 16 0" stroke="#234c2f" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M72 118c30 12 66 12 96 0-4 24-24 34-48 34s-44-10-48-34z" fill="#3a0d18"/>
<path d="M74 119l7 13 7-9 8 15 8-12 8 14 8-13 8 13 8-14 8 12 8-15 7 9 7-13c-30 11-62 11-92 0z" fill="#fff8e6"/>
<path d="M90 145l8-10 8 13 8-12 6 13 6-13 8 12 8-13 8 10c-16 9-44 9-60 0z" fill="#fff8e6"/>
<path d="M132 125l8 12 7-15z" fill="url(#bzk-gold)"/>
<path d="M166 134l42 10-3 11-42-9z" fill="#8a5a30"/><path d="M200 142l8 2-3 11-8-2z" fill="#ff8a2b"/>
<path class="bz-smoke" d="M210 138c10-14-8-20 2-34s-6-20 2-32" stroke="#d8d2ee" stroke-width="4" fill="none" stroke-linecap="round" opacity=".5"/>
</svg>`;

/** The knight of the skip: black steel, horned helm, and a greatsword driven point down. */
export const KNIGHT = `<svg viewBox="0 0 700 700" aria-hidden="true">
<defs>
<linearGradient id="bzk-l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b9c8e4"/><stop offset=".35" stop-color="#56658a"/><stop offset="1" stop-color="#151b2c"/></linearGradient>
<linearGradient id="bzk-r" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ea2c9"/><stop offset=".3" stop-color="#36425f"/><stop offset="1" stop-color="#0b0f1b"/></linearGradient>
<linearGradient id="bzk-blade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5f76a4"/><stop offset=".49" stop-color="#fff"/><stop offset=".51" stop-color="#9fb8e6"/><stop offset="1" stop-color="#43577f"/></linearGradient>
<linearGradient id="bzk-cape" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a5142b"/><stop offset=".6" stop-color="#5c0716"/><stop offset="1" stop-color="#22030a"/></linearGradient>
<linearGradient id="bzk-trim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a0"/><stop offset="1" stop-color="#a8660c"/></linearGradient>
<linearGradient id="bzk-horn" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3a3140"/><stop offset=".6" stop-color="#b9a98c"/><stop offset="1" stop-color="#fff3d6"/></linearGradient>
<radialGradient id="bzk-aura"><stop offset="0" stop-color="#58b8ff" stop-opacity=".55"/><stop offset="1" stop-color="#58b8ff" stop-opacity="0"/></radialGradient>
</defs>
<circle cx="350" cy="250" r="330" fill="url(#bzk-aura)"/>
<g class="bz-k-cape">
<path d="M236 218C150 250 96 350 74 470L16 690l64-26 30 30 52-34 44 36 56-34 50 30h76l50-30 56 34 44-36 52 34 30-30 64 26-58-220c-22-120-76-220-162-252z" fill="url(#bzk-cape)"/>
<path d="M210 262C150 380 128 520 110 690M262 300c-36 130-50 260-56 392M490 262c60 118 82 258 100 428M438 300c36 130 50 260 56 392" stroke="#16020699" stroke-width="12" fill="none"/>
</g>
<path d="M276 430l-50 120-14 150h108l30-176 30 176h108l-14-150-50-120z" fill="url(#bzk-r)"/>
<path d="M276 430l-50 120-14 150h54l34-250z" fill="url(#bzk-l)"/>
<path d="M214 566l52-34 46 34-46 40zM486 566l-52-34-46 34 46 40z" fill="url(#bzk-l)" stroke="url(#bzk-trim)" stroke-width="4"/>
<path d="M236 222l114-28 114 28 22 92-40 128-96 46-96-46-40-128z" fill="url(#bzk-r)"/>
<path d="M350 194l-114 28-22 92 40 128 96 46z" fill="url(#bzk-l)"/>
<path d="M232 300l118 42 118-42M242 352l108 40 108-40M256 402l94 36 94-36" stroke="#070a13" stroke-width="6" fill="none" opacity=".75"/>
<path d="M260 440h180l22 40-52 14-20 74-40 40-40-40-20-74-52-14z" fill="#1a2135" stroke="url(#bzk-trim)" stroke-width="6" stroke-linejoin="round"/>
<path d="M350 452l20 24-20 30-20-30z" fill="#58c8ff"/>
<g id="bzk-arm">
<path d="M150 300l-20 86 22 62 128 2 12-46-78-22 20-82z" fill="url(#bzk-l)"/>
<path d="M130 386l-34 18 56 44z" fill="url(#bzk-trim)"/>
<path d="M250 214c-62-34-128-18-164 46l-26-58 6 92-30-24 34 66c62 26 124 16 176-28z" fill="url(#bzk-l)"/>
<path d="M78 286c56 20 104 10 158-30M80 318c56 14 104 4 152-32" stroke="url(#bzk-trim)" stroke-width="6" fill="none"/>
<path d="M118 240l-34-76 70 52zM176 214l-10-76 52 66z" fill="url(#bzk-horn)"/>
</g>
<use href="#bzk-arm" transform="matrix(-1 0 0 1 700 0)"/>
<path d="M262 92C214 92 176 62 168 2c-32 62-6 134 76 150zM438 92c48 0 86-30 94-90 32 62 6 134-76 150z" fill="url(#bzk-horn)"/>
<path d="M194 62l-16 20M210 80l-22 22M232 92l-20 30M506 62l16 20M490 80l22 22M468 92l20 30" stroke="#2c2430" stroke-width="5" opacity=".7"/>
<path d="M350 34l-74 34-26 78 18 70 40 46 42 20 42-20 40-46 18-70-26-78z" fill="url(#bzk-r)"/>
<path d="M350 34l-74 34-26 78 18 70 40 46 42 20z" fill="url(#bzk-l)"/>
<path d="M350 14l16 30-6 92h-20l-6-92z" fill="url(#bzk-trim)"/>
<path d="M254 130l96 30 96-30-10 44-62 22-24-10-24 10-62-22z" fill="#03050b"/>
<path class="bz-k-eyes" d="M276 150l54 18-10 12-40-14zM424 150l-54 18 10 12 40-14z" fill="#8cecff"/>
<path d="M350 186v92" stroke="url(#bzk-trim)" stroke-width="6"/>
<path d="M330 202l-34-10M330 218l-30-6M330 234l-22-2M370 202l34-10M370 218l30-6M370 234l22-2" stroke="#03050b" stroke-width="6" stroke-linecap="round"/>
<g class="bz-k-sword">
<path d="M322 424h56v210l-28 62-28-62z" fill="url(#bzk-blade)"/><path d="M350 430v216" stroke="#4d6aa0" stroke-width="5"/>
<path d="M338 470l12-10 12 10-12 14zM338 512l12-10 12 10-12 14zM338 554l12-10 12 10-12 14z" fill="#58c8ff"/>
<path d="M350 392l34 10 92-22-20 34 12 22-88-8-30 12-30-12-88 8 12-22-20-34 92 22z" fill="url(#bzk-trim)" stroke="#5e3503" stroke-width="3"/>
<path d="M336 300h28v100h-28z" fill="#3b1210"/><path d="M336 314l28 10M336 332l28 10M336 350l28 10M336 368l28 10" stroke="#c07a3a" stroke-width="4"/>
<path d="M350 250l24 24-10 28h-28l-10-28z" fill="url(#bzk-trim)"/><circle cx="350" cy="278" r="9" fill="#e0203d"/>
</g>
<path d="M270 372l34-46 62-6 8 26-10 30-52 34-34-8zM430 410l-34-8-60-22-4-28 42-8 50 18z" fill="url(#bzk-l)" stroke="#080b14" stroke-width="3"/>
<path d="M312 334l54 4M312 352l56 2M340 360l56 16M340 376l50 16" stroke="#080b14" stroke-width="4"/>
</svg>`;

export function drawing(markup: string, className: string): HTMLElement {
  const box = document.createElement('div');
  box.className = className;
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = markup;
  return box;
}
