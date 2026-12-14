const paths = {
  message: "M4 4h16v12H9l-5 4V4Z M8 8h8M8 12h5",
  team: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 4a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.87 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  pin: "M12 21s7-6 7-12A7 7 0 0 0 5 9c0 6 7 12 7 12Z M12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  bag: "M5 7h14l1 14H4L5 7Z M9 8V6a3 3 0 0 1 6 0v2",
  bread: "M5 10C1 8 3 3 7 4c1-3 5-3 6 0 5-2 9 4 5 6v10H5V10Z M9 11v5m5-5v5",
  coffee:
    "M4 8h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Z M17 9h2a3 3 0 0 1 0 6h-2 M7 3v2m5-2v2",
  cut: "M4 20 20 4c2 8-6 11-10 8 M4 20l-2-2 5-5 2 2",
  fish: "M3 12c4-8 11-8 15 0-4 8-11 8-15 0Zm15 0 4-5v10l-4-5 M7 11h.01",
  basket: "m4 9 2 12h12l2-12H4Zm4 0 4-7 4 7 M9 12v6m6-6v6",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12M6 18 18 6",
  sun: "M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  instagram:
    "M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 7h.01",
  facebook: "M14 21v-8h3l.5-4H14V7c0-1 .5-2 2-2h2V2h-3c-3 0-5 2-5 5v2H7v4h3v8",
  book: "M12 5C8 3 5 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-6-1-10 1v16",
  phone: "M5 3h4l2 6-3 2c2 3 3 4 5 5l2-3 6 2v4c-1 6-20-5-18-14l2-2",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  search: "M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  heart: "M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-4 4 2 10 8 15 6-5 12-11 8-15Z",
  clock: "M12 7v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  grid: "M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6",
  check: "m5 12 4 4L19 6",
  target: "M12 2v3m0 14v3M2 12h3m14 0h3 M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0",
};
export const icon = (name) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.pin}"/></svg>`;
