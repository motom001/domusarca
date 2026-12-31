/*
 * The picture of the website: a house in cross-section, drawn as one SVG. Both languages use it,
 * so it carries no text except numbers. site.js moves the camera from room to room.
 */

/** The part of the picture that the camera shows for each stop: x, y, width, height. */
export const views = {
  start: [90, -20, 820, 990],
  attic: [285, 90, 430, 250],
  studio: [204, 336, 300, 206],
  desk: [496, 336, 300, 206],
  kitchen: [204, 536, 300, 206],
  living: [496, 536, 300, 206],
  laundry: [204, 736, 300, 206],
  cellar: [496, 736, 300, 206],
};

const wood = "#a8683a";
const dark = "#7d4926";
const petrol = "#0f5e5c";
const amber = "#f0a93b";

const box = (x, y, w, h, fill, r = 0, more = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
const dot = (x, y, r, fill, more = "") =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const shape = (d, fill, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d, color, width, more = "") =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const at = (x, y, content, more = "") =>
  `<g transform="translate(${x} ${y})" ${more}>${content}</g>`;

/** A room: its wall, its floor, what stands in it, and the shade that lies over it while another room is shown. */
const room = (id, x, y, wall, floor, content) =>
  `<g class="room" data-room="${id}"><svg x="${x}" y="${y}" width="282" height="188" viewBox="0 0 282 188">
    ${box(0, 0, 282, 188, wall)}${content}${box(0, 178, 282, 10, floor)}
  </svg>${box(x, y, 282, 188, "#062c2c", 0, 'class="shade"')}</g>`;

const lamp = (x, length, color) =>
  shape(
    `M${x - 10} ${length + 12}L${x - 62} 178H${x + 62}L${x + 10} ${length + 12}Z`,
    "#fff3c4",
    'opacity=".35"',
  ) +
  line(`M${x} 0V${length}`, "#5c4a3a", 2) +
  shape(`M${x - 20} ${length + 14}a20 18 0 0 1 40 0Z`, color) +
  dot(x, length + 15, 5, "#fff6d8");

const plant = (x, y, size = 1) =>
  at(
    x,
    y,
    `<g transform="scale(${size})">${shape("M0 -14C-22 -18 -26 -40 -22 -48C-8 -44 0 -30 0 -14Z", "#2f8f6b")}
    ${shape("M0 -14C20 -20 24 -44 18 -56C4 -48 -2 -32 0 -14Z", "#3fa77f")}
    ${shape("M0 -14C-8 -34 -4 -56 2 -64C10 -52 8 -30 0 -14Z", "#26795a")}
    ${shape("M-12 -16H12L9 0H-9Z", "#d8703f")}${shape("M3 -16H12L9 0H3Z", "#b9562b")}</g>`,
  );

const attic = `<g class="room" data-room="attic">
  ${shape("M500 98 796 334H204Z", "#f3c98b")}
  ${shape("M500 98 796 334H640Z", "#e9b670")}
  ${line("M410 170H590M350 222H650", "#c98d4c", 7)}
  <g class="coin">${dot(500, 200, 34, "#ffd98a", 'opacity=".5"')}${dot(500, 200, 25, amber)}${shape("M500 175a25 25 0 0 1 0 50a32 32 0 0 0 0 -50Z", "#d98d1f")}${line("M500 191V209", petrol, 5)}</g>
  ${/* suitcase with labels */ ""}
  ${at(
    392,
    334,
    `${line("M-16 -58v-10q0 -6 6 -6h20q6 0 6 6v10", "#5a2f1b", 5)}${box(-46, -60, 92, 58, "#c2492f", 8)}${box(20, -60, 26, 58, "#9f3722", 8)}
     ${box(-34, -60, 7, 58, "#f0d4a8")}${box(22, -60, 7, 58, "#dcb987")}${dot(-4, -38, 10, "#8cc4be")}${box(-16, -22, 26, 12, "#fff6e0", 2)}`,
  )}
  ${/* globe */ ""}
  ${at(
    612,
    334,
    `${line("M0 -10V-22M-18 -4H18", dark, 6)}${line("M-20 -74A34 34 0 1 0 28 -36", dark, 4)}
     <g class="globe">${dot(0, -50, 25, "#3b93b8")}${shape("M-18 -62q10 -12 18 -6q2 8 -6 10q2 10 -6 12q-10 -4 -6 -16Z", "#7cc08d")}${shape("M4 -44q12 -6 18 2q-2 12 -12 14q-8 -6 -6 -16Z", "#7cc08d")}</g>`,
  )}
  ${/* tent, rolled map, boxes */ ""}
  ${box(676, 296, 62, 38, "#c99a62", 2)}${box(676, 296, 62, 9, "#b3834b", 2)}
  ${shape("M282 334 328 280 352 334Z", "#1c7c78")}${shape("M328 280 352 334H322Z", petrol)}${shape("M306 334 320 300 326 334Z", "#062c2c")}
  ${at(500, 334, `${shape("M-54 0 L-46 -34 L-16 -26 L12 -36 L46 -26 L54 0Z", "#fff6e0")}${shape("M-16 -26L12 -36L14 -5L-18 0Z", "#ecd9b2")}${line("M-38 -12Q-18 -28 0 -14T34 -20", "#c2492f", 3, 'stroke-dasharray="1 7" class="route"')}${dot(34, -20, 4, "#c2492f")}`)}
  ${shape("M500 98 796 334H204Z", "#062c2c", 'class="shade"')}
</g>`;

const parcel = (x, y, w, h) =>
  box(x, y, w, h, "#cf9a5d", 2) +
  box(x + w * 0.62, y, w * 0.38, h, "#b98145", 2) +
  box(x + w * 0.42, y, w * 0.16, h, "#ecd3a6");

const studio = room(
  "studio",
  212,
  346,
  "#8fb8c9",
  "#6d4a35",
  `${lamp(62, 26, "#c2492f")}
  ${box(150, 24, 74, 52, "#fff", 3)}${box(155, 29, 64, 42, "#1b3f56")}${dot(200, 44, 7, "#ffe6a6")}${line("M187 24V76M150 50H224", "#fff", 4)}
  ${/* a bicycle on the wall side */ ""}
  <g transform="translate(24 178)">${line("M20 -20m-20 0a20 20 0 1 0 40 0a20 20 0 1 0 -40 0M88 -20m-20 0a20 20 0 1 0 40 0a20 20 0 1 0 -40 0", "#23343f", 4)}${line("M20 -20L40 -52H74L54 -20ZM40 -52L54 -20M88 -20L72 -62H84M34 -58H46", "#d8432f", 4)}</g>
  ${/* parcels that arrived */ ""}
  <g class="drop d3">${parcel(196, 142, 72, 36)}</g><g class="drop d2">${parcel(206, 112, 52, 30)}</g><g class="drop d1">${parcel(214, 88, 38, 24)}</g>
  ${/* headphones and trainers on top of a stool */ ""}
  ${box(142, 134, 44, 6, dark, 2)}${line("M148 140L144 178M180 140L184 178", dark, 4)}
  ${line("M152 126a12 13 0 0 1 24 0", "#22303a", 4)}${box(148, 120, 8, 14, "#d8432f", 4)}${box(172, 120, 8, 14, "#d8432f", 4)}`,
);

const desk = room(
  "desk",
  506,
  346,
  "#cfe3d9",
  "#6d4a35",
  `${lamp(226, 22, petrol)}
  ${/* calendar with one free day a week */ ""}
  ${at(24, 24, `${box(0, 0, 66, 56, "#fff", 4)}${box(0, 0, 66, 13, "#c2492f", 4)}${[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => box(7 + c * 11, 19 + r * 11, 8, 8, c === 4 ? amber : "#c7d6d3", 2)).join("")).join("")}`)}
  ${/* shelf */ ""}
  ${box(196, 92, 74, 5, dark)}${box(202, 66, 9, 26, "#c2492f")}${box(212, 62, 8, 30, petrol)}${box(221, 68, 10, 24, amber)}${plant(252, 92, 0.42)}
  ${/* desk, screen with a rising line */ ""}
  ${box(98, 72, 88, 56, "#1d2b30", 5)}${box(103, 77, 78, 44, "#f4fbfa", 2)}
  ${line("M110 112L126 104L140 107L156 92L174 84", "#008a83", 4, 'class="draw" pathLength="1"')}
  ${line("M110 112L130 110L150 108L174 104", amber, 4, 'class="draw" pathLength="1"')}
  ${box(136, 128, 12, 10, "#1d2b30")}${box(68, 137, 190, 8, wood, 2)}${line("M80 145V178M246 145V178", dark, 7)}
  ${box(208, 119, 14, 18, "#d8703f", 3)}${line("M222 123q8 0 6 7t-6 4", "#d8703f", 3)}
  ${line("M212 114q-4 -6 0 -11M219 114q-4 -6 0 -11", "#fff", 2.5, 'class="steam"')}
  ${/* someone sits there, seen from behind */ ""}
  <g transform="translate(-42 0)">${shape("M104 178V142q0 -20 20 -20t20 20V178Z", "#d8703f")}${shape("M128 122q16 2 16 20V178H132Z", "#b9562b")}
  ${dot(124, 104, 14, "#e2b08a")}${shape("M109 106q-2 -20 15 -20t15 20q-2 8 -8 9h-14q-6 -1 -8 -9Z", "#8f8a86")}
  ${box(100, 156, 48, 7, "#22303a", 3)}${line("M124 163V174M110 176H138", "#22303a", 5)}</g>`,
);

const kitchen = room(
  "kitchen",
  212,
  546,
  "#f6dfae",
  "#8a5a38",
  `${lamp(174, 26, petrol)}
  ${/* wall cupboards and stove */ ""}
  ${box(0, 18, 98, 42, "#1c7c78", 3)}${line("M49 22V56", petrol, 3)}${dot(42, 40, 2.5, amber)}${dot(56, 40, 2.5, amber)}
  ${box(0, 112, 98, 66, "#fff8ea")}${box(0, 106, 102, 8, dark, 2)}${box(52, 126, 38, 34, "#33434a", 3)}${box(57, 134, 28, 20, "#f0a93b", 2, 'class="glow"')}${line("M12 128H38M12 146H38", "#d5c6a5", 3)}
  ${box(56, 84, 34, 22, "#c2492f", 4)}${box(52, 82, 42, 5, "#9f3722", 2)}${line("M66 76q-6 -7 0 -13M80 76q-6 -7 0 -13", "#fff", 3.5, 'class="steam"')}
  ${/* table with bag and receipt */ ""}
  ${box(122, 128, 124, 8, wood, 2)}${line("M134 136V178M234 136V178", dark, 7)}
  ${shape("M136 128L140 84H184L188 128Z", "#d9a969")}${shape("M170 84H184L188 128H172Z", "#c08c4b")}
  ${line("M154 84q-6 -22 -14 -26M160 84q2 -20 8 -28", "#3fa77f", 6)}${dot(174, 82, 9, "#d8432f")}${line("M146 86L142 62", "#e0b35d", 8)}
  <g class="receipt">${shape("M198 128V96l4 3 4 -3 4 3 4 -3 4 3 4 -3V128Z", "#fff")}${line("M203 106H217M203 112H217M203 118H212", "#9ab5b1", 2)}</g>
  ${/* a parent and a child */ ""}
  ${shape("M240 178V114q0 -18 16 -18t16 18V178Z", petrol)}${shape("M260 96q12 2 12 18V178H262Z", "#0a4644")}${line("M246 112L228 122L218 120", "#1c7c78", 8)}
  ${dot(256, 80, 13, "#c98f68")}${shape("M242 82q-2 -18 14 -18q16 0 15 18q2 14 0 20q-8 2 -8 -8q2 -10 -6 -14q-8 4 -15 2Z", "#3a2419")}
  ${shape("M104 178V158q0 -12 11 -12t11 12V178Z", "#d8703f")}${dot(115, 136, 11, "#c98f68")}${shape("M103 136q0 -14 12 -13q13 0 12 12q-12 -4 -24 1Z", "#3a2419")}`,
);

const living = room(
  "living",
  506,
  546,
  "#e3b9a2",
  "#6d4a35",
  `${lamp(196, 24, amber)}
  ${/* pictures, sideboard with radio */ ""}
  ${box(22, 26, 40, 32, dark, 2)}${box(26, 30, 32, 24, "#8cc4be")}${shape("M26 54L38 40L46 48L52 42L58 54Z", petrol)}
  ${box(74, 34, 26, 32, amber, 2)}${box(78, 38, 18, 24, "#fff6e0")}${dot(87, 47, 5, "#7d4926")}${shape("M79 62q0 -9 8 -9t8 9Z", "#7d4926")}
  ${box(10, 126, 104, 44, wood, 3)}${line("M62 130V166", dark, 3)}${line("M18 170V178M106 170V178", dark, 6)}
  ${box(18, 100, 42, 26, "#c2492f", 5)}${dot(31, 113, 8, "#5a2418")}${box(43, 106, 12, 5, "#fff6e0", 1)}${dot(49, 118, 3, amber)}
  ${/* envelopes stand on the sideboard */ ""}
  <g class="envelopes">${[0, 1, 2]
    .map((i) =>
      at(
        68 + i * 14,
        126 - i * 2,
        box(0, -20 + i * 2, 24, 20, ["#fff", "#f7ead0", "#fff"][i], 2) +
          line(`M1 ${-19 + i * 2}l11 9 11 -9`, "#b59a75", 1.8) +
          box(6, -27 + i * 2, 13, 8, ["#6aa884", "#d69a5e", "#7aa7c7"][i], 1),
      ),
    )
    .join("")}</g>
  ${/* armchair with someone in it, and a cat */ ""}
  ${shape("M160 178V104q0 -16 18 -16h38q18 0 18 16V178Z", "#1c7c78")}${shape("M216 88q18 0 18 16V178H214Z", petrol)}
  ${shape("M176 150V118q0 -16 20 -16t20 16V150Z", "#e8e0d2")}${dot(196, 86, 13, "#edc1a0")}${shape("M183 84q0 -12 13 -12t13 12q-4 -5 -13 -5t-13 5Z", "#f4f2ee")}
  ${line("M190 86H193M199 86H202", "#4a3528", 2.4)}${line("M192 93q4 3 8 0", "#a8694c", 2)}
  ${line("M180 122L190 138H204L212 122", "#cfc4b1", 7)}${box(184, 128, 26, 17, "#fff", 2)}${line("M185 129l12 9 12 -9", "#b59a75", 1.8)}
  ${box(172, 148, 48, 14, "#54616e", 6)}${line("M182 160V176M210 160V176", "#54616e", 11)}
  ${box(150, 130, 20, 48, "#23908b", 8)}${box(222, 130, 20, 48, "#0b4d4b", 8)}
  <g transform="translate(258 178)">${line("M10 -4q14 -2 10 -18", "#33302e", 5, 'class="tail"')}${shape("M-12 0q-2 -26 10 -28q14 2 12 28Z", "#33302e")}${dot(-3, -32, 9, "#33302e")}${shape("M-11 -35L-10 -46L-3 -40ZM5 -35L4 -46L-3 -40Z", "#33302e")}${dot(-6, -33, 1.5, amber)}${dot(1, -33, 1.5, amber)}</g>`,
);

const laundry = room(
  "laundry",
  212,
  746,
  "#8fb0b4",
  "#50686b",
  `${lamp(92, 18, "#e7eeee")}
  ${line("M0 26H282", "#6f9297", 8)}${line("M206 26V88", "#6f9297", 8)}
  ${/* washing line */ ""}
  ${line("M8 56Q52 68 96 56", "#fff", 2)}${shape("M18 58h22v26h-22Z", "#f0a93b")}${shape("M48 62l8 -2 6 4 6 -4 8 2v28H48Z", "#c2492f")}
  ${/* the machine */ ""}
  <g class="shake">${box(150, 86, 88, 92, "#fff", 6)}${shape("M214 86h18q6 0 6 6v80q0 6 -6 6h-18Z", "#dbe4e5")}${box(158, 93, 32, 10, "#cfdadb", 2)}${dot(204, 98, 5, "#8aa3a6")}${dot(222, 98, 5, "#d8432f", 'class="blink"')}
  ${dot(194, 138, 30, "#8aa3a6")}${dot(194, 138, 24, "#23404a")}<g class="drum">${shape("M174 146q10 -12 20 -4t20 -4a24 24 0 0 1 -40 8Z", "#5fb3cf")}${dot(186, 132, 6, amber)}${dot(202, 130, 5, "#c2492f")}</g></g>
  ${/* puddle and basket */ ""}
  <g class="puddle">${shape("M104 178q4 -10 30 -8q12 -8 34 -3q44 -5 62 2q24 0 26 9Z", "#5fb3cf")}${shape("M136 174q14 -5 30 -2", "#a6dcec")}</g>
  <circle class="drip" cx="162" cy="160" r="4" fill="#5fb3cf"/>
  ${shape("M26 138H88L80 178H34Z", "#d9a969")}${line("M31 150H84M33 162H82", "#b98145", 3)}${shape("M30 138q8 -16 24 -10q18 -8 30 10Z", "#fff")}`,
);

const cellar = room(
  "cellar",
  506,
  746,
  "#2d5c60",
  "#1d4144",
  `${line("M0 26H282", "#45787c", 8)}${line("M160 26V104", amber, 4, 'stroke-dasharray="5 8" class="data"')}
  ${/* preserves on a shelf */ ""}
  ${box(14, 74, 84, 6, wood)}${box(14, 130, 84, 6, wood)}${line("M18 60V178M94 60V178", dark, 6)}
  ${[0, 1, 2].map((i) => box(25 + i * 22, 52, 16, 22, ["#d8432f", "#e0b35d", "#7cc08d"][i], 4) + box(26 + i * 22, 48, 14, 5, "#fff6e0", 1)).join("")}
  ${box(26, 104, 58, 26, "#c99a62", 2)}${box(26, 104, 58, 7, "#b3834b", 2)}
  ${/* wine crate below */ ""}${box(28, 152, 54, 26, dark, 2)}${line("M30 165H80", wood, 3)}
  ${/* the small server, with the app's sign glowing on it */ ""}
  ${dot(178, 118, 74, amber, 'opacity=".12" class="pulse"')}
  ${box(118, 150, 128, 8, wood, 2)}${line("M130 158V178M234 158V178", dark, 7)}
  ${box(134, 82, 88, 68, "#e9efee", 7)}${shape("M204 82h11q7 0 7 7v54q0 7 -7 7h-11Z", "#c3d0ce")}
  ${[0, 1, 2].map((i) => box(178, 92 + i * 17, 34, 12, "#28464a", 2) + dot(206, 98 + i * 17, 2.6, "#7fe0b0", `class="led l${i}"`)).join("")}
  <svg x="142" y="98" width="30" height="30" viewBox="0 0 64 64">${box(0, 0, 64, 64, petrol, 14)}${dot(32, 33, 8.5, amber)}${line("M12 29 32 13 52 29", "#fff", 6)}${shape("M13 37H51V48a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4Z", "#fff")}${line("M32 41.5V46", petrol, 4.5)}</svg>`,
);

const stars = Array.from({ length: 60 }, (_, i) =>
  dot(
    ((i * 397) % 3000) - 1500,
    ((i * 211) % 620) - 560,
    1.4 + (i % 3) * 0.7,
    "#fff",
    `class="star s${i % 4}"`,
  ),
).join("");

const tree = (x, y, size, a, b) =>
  at(
    x,
    y,
    `<g transform="scale(${size})">${line("M0 0V-70M0 -36L16 -54", "#3a2a22", 9)}${dot(-22, -92, 34, a)}${dot(24, -88, 32, a)}${dot(2, -124, 38, a)}${shape("M2 -162a38 38 0 0 1 36 42a32 32 0 0 1 0 62q-24 4 -30 -14q18 -40 -6 -90Z", b)}</g>`,
  );

const outside = `
  <g class="stars">${stars}</g>
  <circle cx="905" cy="560" r="330" fill="#f0a93b" opacity=".12"/><circle cx="905" cy="560" r="235" fill="#f0a93b" opacity=".18"/>
  <circle cx="905" cy="560" r="150" fill="#f7bd5e"/>
  <g class="cloud c1">${shape("M-120 210q4 -34 44 -30q18 -36 58 -22q34 -14 50 18q38 0 38 34Z", "#5fa8a2", 'opacity=".35"')}</g>
  <g class="cloud c2">${shape("M800 150q4 -28 36 -26q18 -32 54 -18q36 -10 44 20q30 0 32 24Z", "#8cc4be", 'opacity=".4"')}</g>
  ${shape("M-3000 640Q-1500 420 -700 600T300 560T1100 610T2200 540T4000 640V1200H-3000Z", "#13706c")}
  ${shape("M-3000 700Q-1400 560 -500 680T600 650T1500 680T4000 620V1200H-3000Z", "#0d5351")}
  ${tree(70, 742, 1.15, "#1c7c62", "#125c49")}${tree(-90, 746, 0.85, "#17694f", "#0f4d3b")}${tree(985, 744, 1, "#1c7c62", "#125c49")}${tree(1300, 748, 1.3, "#17694f", "#0f4d3b")}
  ${box(-3000, 734, 7000, 3000, "#0a3b3b")}${box(-3000, 734, 7000, 12, "#2c8a62")}
  ${[...Array(26)].map((_, i) => shape(`M${((i * 613) % 2600) - 800} ${790 + ((i * 97) % 420)}q14 -12 30 0q-2 14 -16 13t-14 -13Z`, "#0f4a49")).join("")}
  ${/* a car and a lamp beside the house */ ""}
  <g transform="translate(872 736)">${shape("M-6 -16q0 -20 20 -22l16 -22q4 -6 12 -6h42q8 0 13 6l16 22q17 2 17 22v2H-6Z", "#d8432f")}${shape("M31 -38L43 -57H60V-38ZM66 -57H83L96 -38H66Z", "#bfe3e6")}${box(-8, -18, 140, 9, "#a92f20", 4)}${[26, 98].map((x) => dot(x, -8, 14, "#1c2a2c") + dot(x, -8, 6, "#b9c8c8")).join("")}${dot(126, -26, 4, "#ffe6a6")}</g>`;

export const house = `<svg class="house" aria-hidden="true" focusable="false"><g class="camera">
  ${outside}
  ${box(700, 130, 40, 100, "#c2492f")}${box(722, 130, 18, 100, "#9f3722")}${box(694, 122, 52, 14, "#7d2a19", 3)}
  <g class="smoke">${dot(722, 104, 11, "#cfe6e3")}${dot(732, 80, 15, "#cfe6e3")}${dot(748, 48, 20, "#cfe6e3")}</g>
  ${box(196, 330, 608, 620, "#fff", 26)}${box(196, 330, 608, 60, "#fff")}
  ${attic}${studio}${desk}${kitchen}${living}${laundry}${cellar}
  ${line("M176 340 500 82 824 340", "#fff", 30)}${line("M512 92 824 340", "#cfe2df", 10, 'opacity=".9"')}
  ${box(196, 734, 16, 12, "#fff")}${box(788, 734, 16, 12, "#fff")}
</g></svg>`;
