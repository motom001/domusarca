/** Line icons for the views of the book, in the manner of the family's own (24 × 24, 2 px lines). */
const SHAPES = {
  overview: "M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20",
  bookings: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  pots: "M7 4h10M8 4v3.5C6 8.7 5 10.5 5 13c0 4 2 7 4 7h6c2 0 4-3 4-7 0-2.5-1-4.3-3-5.5V4M5.3 12h13.4",
  reports: "M4 20h16M7 20v-6M12 20V5M17 20v-10",
  outlook: "M4 4v16h16M7.5 15l4-4.5 3 2.5L20 7M20 11V7h-4",
  plans: "M4 6.5h16v13H4zM4 10.5h16M8 4v4M16 4v4M9 15l2 2 4-4",
  ways: "M12 21v-7M12 14c0-4-7-3-7-9M12 14c0-4 7-3 7-9M2.5 7.5 5 5l2.5 2.5M16.5 7.5 19 5l2.5 2.5",
  wealth: "M4 5h16v13H4zM7 18v2M17 18v2M12 15a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M12 8v1.5M7 9.5v4",
  import: "M12 3v11M7.5 10 12 14.5 16.5 10M4 15v5h16v-5",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  plus: "M12 5v14M5 12h14",
  transfer: "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4",
  split: "M4 12h6M10 12c4 0 4-6 10-6M10 12c4 0 4 6 10 6",
  chevron: "M9 6l6 6-6 6",
  undo: "M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-3",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
} as const;
export type BookIconName = keyof typeof SHAPES;

export const BookIcon = ({ name, size = 18 }: { name: BookIconName; size?: number }) => (
  <svg
    className="book-icon"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d={SHAPES[name]} />
  </svg>
);
