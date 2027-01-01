// The maps of Steamways, drawn for it: cities on a field 100 wide and 62 high, the tracks between them and
// the tickets. Cities were moved a little from their true places so that no track crosses another.

export interface Track { a: number; b: number; length: number; /** 0 to 7, or 8 for any colour. */ colour: number; kind: 'land' | 'sea' | 'tunnel'; /** The other track between the same two cities. */ twin: number | null }
export interface Ticket { a: number; b: number; points: number; long: boolean }
export interface RailMap { name: string; about: string; trains: number; cities: readonly { name: string; x: number; y: number }[]; tracks: readonly Track[]; tickets: readonly Ticket[] }

function map(name: string, about: string, trains: number, cities: string, tracks: string, short: string, long: string): RailMap {
  const out: Track[] = [];
  for (const t of tracks.split(' ')) {
    const [, a, b, length, colours, kind] = /^(\d+)-(\d+):(\d+)([a-h*]+)([~^]?)$/.exec(t)!;
    const first = out.length;
    [...colours!].forEach((c, i) => out.push({ a: Number(a), b: Number(b), length: Number(length), colour: 'abcdefgh*'.indexOf(c), kind: kind === '~' ? 'sea' : kind === '^' ? 'tunnel' : 'land', twin: colours!.length > 1 ? first + 1 - i : null }));
  }
  const tickets = (text: string, isLong: boolean): Ticket[] => text.split(' ').map((t) => {
    const [a, b, points] = t.split(/[-:]/).map(Number);
    return { a: a!, b: b!, points: points!, long: isLong };
  });
  return {
    name, about, trains, tracks: out, tickets: [...tickets(short, false), ...tickets(long, true)],
    cities: cities.split(';').map((c) => {
      const [, city, x, y] = /^(.+) ([\d.]+) ([\d.]+)$/.exec(c)!;
      return { name: city!, x: Number(x), y: Number(y) };
    }),
  };
}
export const RAIL_MAPS = {
  hoops: map('Hoops Tour', 'Every city of the league, coast to coast', 42,
    `Seattle 12.3 8.7;Portland 5.6 14;Sacramento 6.2 25.7;San Francisco 4.7 34.4;Los Angeles 16 43.9;Las Vegas 17.5 35.3;Phoenix 25.8 37.1;Salt Lake City 24.5 25.8;Boise 17.4 16.1;Billings 30.1 8.4;Denver 36.3 25.1;Albuquerque 31.7 35.6;Fargo 44 3.3;Minneapolis 43.6 12.1;Kansas City 48.1 26.4;Oklahoma City 43.8 34.3;Dallas 44.4 43.1;San Antonio 38.2 49.4;Houston 49.5 46.1;New Orleans 63.7 50;Memphis 61.5 38.2;Chicago 56.9 18.4;Milwaukee 60.4 10.3;Indianapolis 68.3 32.2;Detroit 71.1 15;Cleveland 77.7 24.7;Toronto 76.9 16;Montreal 91.5 14.4;Boston 93.7 22.8;New York 85.1 24.4;Philadelphia 81.6 29.2;Washington 77.1 33.1;Charlotte 78.3 38.9;Atlanta 69.8 39.9;Orlando 75.1 47;Miami 77.6 55.5`,
    '0-1:2** 0-8:2* 0-9:5a 1-8:3b 1-2:3da 2-3:2** 2-8:4g 2-7:5c 2-5:4b 3-4:4fd 4-5:2* 4-6:3ch 5-7:3e 5-6:2* 6-11:1a 7-11:3b 8-7:3d 8-9:4c 7-9:5g 7-10:3** 9-10:5e 9-12:4* 10-13:4h 10-14:3ca 10-11:3g 10-15:3f 11-15:3e 11-17:4d 6-17:5f 12-13:2** 12-22:5*~ 13-14:4f 13-21:4bc 22-21:2be 21-14:3dh 14-15:2gb 14-20:5* 15-16:2** 15-20:5d 16-17:2a 16-18:1de 17-18:3* 18-19:4gh 16-20:5b 20-19:3c 21-23:5ea 21-24:4fg 22-24:3*~ 23-14:6h 23-25:3b 23-20:2* 23-32:3f 20-33:2* 24-25:3h 24-26:1db 25-26:2*~ 25-30:1* 25-31:2f 26-27:4ae 26-29:3gc 27-28:2hf 27-29:3d 28-29:2** 29-30:1** 30-31:1hd 31-32:1** 23-31:2g 32-33:2** 33-19:3ae 33-34:2h 32-34:2c 34-35:2ea 19-34:3*~ 19-35:4*~',
    '13-6:8 30-22:7 26-23:5 16-5:8 31-20:4 19-15:7 33-18:7 14-11:5 17-4:8 25-21:7 24-12:8 34-10:12 22-7:11 26-11:13 21-4:12 18-7:9 35-27:10 25-16:10 15-8:9 33-17:9 9-3:10 23-13:9 20-1:17 32-12:14 24-0:17 30-6:14 19-2:17 29-5:17 28-10:15 31-8:17', '27-3:25 28-1:24 35-0:22 29-2:21 34-8:18 32-9:17'),
  europe: map('The Old Continent', 'Ferries, tunnels and very long ways round', 42,
    `Lisbon 4.1 54.8;Madrid 10.9 49.3;Barcelona 20.8 55.7;Seville 12.3 57.9;Bordeaux 19.1 40.9;Paris 31.5 32.8;Marseille 34.7 50.1;London 20.9 22.7;Edinburgh 12.7 14.3;Dublin 9.1 22.3;Amsterdam 32.8 23.8;Zurich 38 38.6;Frankfurt 39.4 29.7;Milan 41.1 43.8;Rome 44.7 58.2;Palermo 51.9 53.2;Berlin 47.3 20.9;Copenhagen 43.4 13.1;Oslo 34.8 4.8;Stockholm 49.5 6.8;Helsinki 70.1 4;Saint Petersburg 84.9 6;Riga 64.2 17.8;Warsaw 67.6 25.6;Vilnius 72.9 18.5;Kyiv 79.1 28.6;Moscow 90.9 19.7;Vienna 49.2 35.6;Budapest 60.3 37.8;Zagreb 47 44.4;Belgrade 55.8 45.3;Bucharest 72 38.1;Sofia 70 49.7;Athens 72.3 58.2;Istanbul 79.5 42.2;Odesa 89.4 34.7;Ankara 88.3 49.8`,
    '0-1:2** 0-3:2b 3-1:2g 3-2:2* 1-2:3hb 1-4:3c^ 2-4:4d^ 2-6:4c 4-5:4eg 4-6:5f 5-6:5b 5-7:4**~ 7-8:3df 7-9:3*~ 8-9:2*~ 7-10:3*~ 5-10:2* 5-12:2ha 10-12:2fg 5-11:2**^ 6-11:3g^ 6-13:2* 11-13:1*^ 11-12:2* 11-27:3h^ 12-16:3dc 12-27:3e 10-16:4b 10-17:4*~ 16-17:2*~ 16-23:6ae 16-27:4f 17-18:3*~ 17-19:2** 18-19:4a 18-8:7*~ 19-20:6*~ 20-21:4** 20-22:4*~ 21-22:7h 21-26:4df 22-24:2* 24-23:2* 24-26:5c 24-25:3* 26-25:4hb 23-27:6* 23-25:3fc 27-28:3bd 27-29:2* 13-29:1* 13-14:4cg 14-15:2*~ 2-14:7*~ 15-33:6*~ 29-28:4a 29-30:2* 28-30:2* 28-25:6g^ 28-31:3e^ 30-32:4e^ 32-31:3h^ 32-33:2*^ 32-34:3g 33-34:5*~ 31-34:2* 31-35:5d 35-25:3* 35-26:4a 34-36:3af 35-36:4*~ 33-36:5*~',
    '28-23:9 30-16:8 29-17:8 31-12:9 11-2:7 33-14:8 10-6:7 27-25:9 18-5:9 32-13:7 19-7:9 34-24:13 14-4:11 24-12:11 15-1:12 35-16:12 27-0:13 34-23:13 25-19:13 9-4:11 10-3:11 31-2:14 36-17:17 20-7:15 21-13:19 33-18:19 22-6:15 26-11:16 32-8:17 26-5:18', '21-3:27 26-0:25 36-9:22 35-8:22 22-1:22 20-15:22'),
  north: map('The Frozen North', 'The holds of Skyrim: short and fierce', 30,
    `Markarth 8.8 42.6;Karthwasten 14.8 25.8;Dragon Bridge 21.5 15.9;Solitude 29.1 11.3;Morthal 32.8 19.3;Rorikstead 28.9 36.9;Dawnstar 49.9 14.1;Winterhold 75.5 6;Windhelm 75.3 24;Whiterun 49.4 32.1;Riverwood 52.9 40.3;Falkreath 33.4 54.1;Helgen 60.4 56.4;High Hrothgar 61.8 39.7;Ivarstead 69.3 44.3;Riften 84.3 54.3;Kynesgrove 76.5 39;Shor’s Stone 88.5 40.1;Raven Rock 95.7 11.2`,
    '0-1:5ec 0-5:6b 0-11:8h 1-2:3ad 1-5:5* 2-3:2** 2-4:3e 3-4:2*~ 3-6:6*~ 4-5:5a 4-9:6dc 4-6:5b 5-9:6fh 5-11:5c 9-10:2** 9-13:4b^ 9-6:5* 9-8:8a 6-8:8c 6-7:8gf 7-8:5hd 7-18:6*~ 8-18:7*~ 8-16:4gb 16-17:3a 8-17:6e 17-15:4hd 16-14:2* 14-15:5fg 13-14:2c^ 13-16:4e^ 10-13:2d^ 10-12:5f 10-11:7g 12-11:8bd 12-14:4h 12-15:7a 9-11:8e',
    '14-10:4 12-9:7 13-6:9 10-4:8 17-14:5 6-2:8 4-1:6 16-7:9 5-3:7 15-13:7 17-12:9 9-0:12 11-6:13 10-8:10 18-16:11 8-3:14 18-14:13 12-4:13 15-9:11 11-1:10 13-7:13 10-0:14 14-2:15 7-5:18 15-11:15 18-9:15 12-0:16 8-2:16 13-1:15 17-5:17', '18-0:27 17-1:22 11-7:21 15-2:20 16-3:16 8-5:14'),
  mana: map('The Five Realms', 'Five colours, and portals between them', 32,
    `Highkeep 47.7 10;Pearlgate 42.9 17.5;Dawnfield 50.8 15.4;Lantern Abbey 48.7 21.1;Tidespire 80.9 19.7;Coralhold 73.1 21.4;Mistport 78.7 25.4;Stormglass 60.4 28.8;Gravemoor 93.2 45.3;Duskwater 75.3 40.1;Bonebridge 65.9 56.6;Ravensend 56.2 40.3;Cinderpeak 6.7 43.3;Emberforge 30.9 53.1;Skullgap 23.4 36.1;Dragonrest 36.9 42.1;Greatroot 14.2 19.8;Thornwood 18.9 27.8;Mosshollow 28.8 22.9;Beastwatch 33.8 30.5;Prismgate 45.3 32.3`,
    '0-1:2** 0-2:1ha 1-3:1d 2-3:1g 3-20:3ea 4-5:1** 4-6:1** 5-7:3h 6-7:4g 7-20:3bd 8-9:4gf 8-10:7hb 9-11:4* 10-11:5c 11-20:3gf 12-13:6ea 12-14:4cd 13-15:3c 14-15:3a 15-20:3he 16-17:2fa 16-18:3bg 17-19:3c 18-19:2d 19-20:2eb 2-5:5*~ 6-9:4*~ 10-13:8*~ 14-17:2*~ 18-1:3*~ 3-7:3*~ 7-11:3*~ 11-15:4*~ 15-19:3*~ 19-3:4*~ 0-4:8*~ 4-8:8*~ 12-16:7*~ 16-0:8*~ 1-2:1* 5-6:1f^ 9-10:5d^ 13-14:5f^ 17-18:2*^',
    '15-3:6 19-2:5 7-1:4 20-0:5 11-5:6 20-18:4 17-1:5 19-7:5 11-3:6 16-14:4 4-2:6 15-12:7 10-6:9 13-3:9 15-9:8 11-8:8 14-0:9 10-5:10 17-0:7 4-1:7 19-12:9 16-7:10 18-9:11 20-8:11 13-6:13 12-2:12 10-2:12 15-8:12 9-1:11 13-0:11', '12-8:19 16-10:15 14-6:13 13-4:13 17-9:12 18-5:9'),
} as const satisfies Record<string, RailMap>;
export type RailMapId = keyof typeof RAIL_MAPS;
