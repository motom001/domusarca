import { house, views } from "./house.js";

const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const lang = document.documentElement.lang;
const euro = (value, digits = 0) =>
  new Intl.NumberFormat(lang, {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
/** Puts values into a text of the page: "{km} km" becomes "300 km". */
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);

/* The house and its camera */

const stage = $(".stage");
stage.innerHTML = house;
document.documentElement.classList.add("live");

const camera = stage.querySelector(".camera");
const steps = all(".step");
const headline = $("h1");
let current = "start";

function look() {
  const { clientWidth: width, clientHeight: height } = stage;
  const narrow = width <= 820;
  // The part of the screen that the words leave free.
  const beside = Math.max(width * 0.48, width * 0.05 + 464);
  const free = !narrow
    ? { x: beside, y: 76, w: width - beside - 24, h: height - 100 }
    : current === "start"
      ? { x: 0, y: 64, w: width, h: headline.offsetTop - 80 }
      : { x: 0, y: 64, w: width, h: height * 0.46 - 64 };
  const [x, y, w, h] = views[current];
  const scale = Math.min(free.w / w, free.h / h);
  const left = free.x + free.w / 2 - (x + w / 2) * scale;
  const top = free.y + free.h / 2 - (y + h / 2) * scale;
  camera.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
}

function enter(step) {
  current = step.dataset.view;
  for (const one of steps) one.classList.toggle("on", one === step);
  for (const room of stage.querySelectorAll(".room")) {
    room.classList.toggle("on", current === "start" || room.dataset.room === current);
  }
  stage.classList.toggle("inside", current !== "start");
  look();
}

const walking = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) if (entry.isIntersecting) enter(entry.target);
  },
  { rootMargin: "-50% 0px -50% 0px" },
);
for (const step of steps) walking.observe(step);
enter(steps[0]);
new ResizeObserver(look).observe(stage);

// Nothing in the house moves once it is out of sight.
new IntersectionObserver(([entry]) =>
  stage.classList.toggle("away", !entry.isIntersecting),
).observe(stage);

const revealing = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) if (entry.isIntersecting) entry.target.classList.add("on");
  },
  { threshold: 0.35 },
);
for (const element of all(".reveal")) revealing.observe(element);

/* The attic: when is the goal reached? */

const goal = $("#goal");
function reach() {
  const rate = Number(goal.querySelector(":checked").value);
  const months = Math.ceil((Number(goal.dataset.goal) - Number(goal.dataset.saved)) / rate);
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() + months, 1);
  $("#goal-date").textContent = date.toLocaleDateString(lang, { month: "long", year: "numeric" });
  $("#goal-text").textContent = fill(goal.dataset.text, { months });
}
goal.addEventListener("change", reach);
reach();

/* The kitchen: one receipt, split in euros or percent */

const split = $("#split");
split.addEventListener("change", () => {
  const percent = split.querySelector(":checked").value === "percent";
  for (const part of all("[data-share]")) {
    const share = Number(part.dataset.share);
    part.textContent = percent
      ? new Intl.NumberFormat(lang, { style: "percent" }).format(share / 100)
      : euro((Number(split.dataset.total) * share) / 100, 2);
  }
});

/* The comparison: three ways, one slider */

const compare = $("#compare");
const slider = $("#km");
const chart = $("#chart");
const ways = all("#compare [data-fixed]").map((row) => ({
  row,
  name: row.dataset.name,
  sentence: row.dataset.sentence,
  fixed: Number(row.dataset.fixed),
  perKm: Number(row.dataset.km),
  color: row.dataset.color,
}));
const cost = (way, km) => way.fixed + way.perKm * km;
const most = Number(slider.max);
const top = 600;

function draw() {
  const km = Number(slider.value);
  const best = ways.reduce((a, b) => (cost(b, km) < cost(a, km) ? b : a));

  const text = fill(best.sentence, { km, cost: euro(cost(best, km)) });
  $("#km-value").textContent = `${km} km`;
  slider.setAttribute("aria-valuetext", `${km} km`);
  $("#answer").textContent = text;
  for (const way of ways) {
    way.row.classList.toggle("best", way === best);
    way.row.querySelector("dd").textContent = euro(cost(way, km));
  }

  const width = chart.clientWidth;
  const height = chart.clientHeight;
  const area = { left: 52, right: width - 14, top: 34, bottom: height - 34 };
  const x = (value) => area.left + (value / most) * (area.right - area.left);
  const y = (value) => area.bottom - (value / top) * (area.bottom - area.top);
  // Where each name stands clear of the other lines. A narrow chart leaves the names to the list.
  const names =
    width < 520
      ? {}
      : { "way-a": [500, 26, "start"], "way-b": [590, -12, "end"], "way-c": [795, -14, "end"] };

  chart.innerHTML =
    [0, 200, 400, 600]
      .map(
        (value) =>
          `<path d="M${area.left} ${y(value)}H${area.right}" stroke="var(--line)"/>
           <text x="${area.left - 8}" y="${y(value) + 5}" text-anchor="end">${euro(value)}</text>`,
      )
      .join("") +
    [0, 200, 400, 600, 800]
      .map(
        (value) =>
          `<text x="${x(value)}" y="${area.bottom + 24}" text-anchor="${value === most ? "end" : "middle"}">${value}${value === most ? " km" : ""}</text>`,
      )
      .join("") +
    `<path d="M${x(km)} ${area.top - 8}V${area.bottom}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="2 5"/>` +
    ways
      .map(
        (way) =>
          `<path class="way${way === best ? " best" : ""}" stroke="var(--${way.color})" d="M${x(0)} ${y(cost(way, 0))}L${x(most)} ${y(cost(way, most))}"/>`,
      )
      .join("") +
    ways
      .map(
        (way) =>
          `<circle cx="${x(km)}" cy="${y(cost(way, km))}" r="${way === best ? 10 : 6}" fill="var(--${way.color})" stroke="var(--ground)" stroke-width="2"/>`,
      )
      .join("");
  for (const way of ways) {
    if (!names[way.color]) continue;
    const [at, shift, anchor] = names[way.color];
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("class", "name");
    label.setAttribute("x", x(at));
    label.setAttribute("y", y(cost(way, at)) + shift);
    label.setAttribute("text-anchor", anchor);
    label.textContent = way.name;
    chart.append(label);
  }
}
slider.addEventListener("input", draw);
new ResizeObserver(draw).observe(compare);
draw();
