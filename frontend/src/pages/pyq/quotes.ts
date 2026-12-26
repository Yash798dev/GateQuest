export interface Quote {
  text: string;
}

/** Short lines from Nolan's Dark Knight trilogy, shown after a wrong answer. */
export const WRONG_QUOTES: Quote[] = [
  { text: 'Why do we fall? So we can learn to pick ourselves up.' },
  { text: 'The night is darkest just before the dawn.' },
  { text: "It's not who you are underneath, it's what you do that defines you." },
  { text: 'Endure, Master Wayne. Take it.' },
  { text: 'Why so serious? Try again.' },
  { text: 'Whatever doesn’t kill you simply makes you stranger.' }
];

/** …and after a right answer. */
export const RIGHT_QUOTES: Quote[] = [
  { text: 'Training is nothing. Will is everything.' },
  { text: 'A hero can be anyone.' },
  { text: 'I’m whatever Gotham needs me to be.' },
  { text: 'Because he’s the hero Gotham deserves.' },
  { text: 'You merely adopted the dark. I was born in it.' }
];

/** Different line each time: seeded by question + attempt, never the same twice in a row. */
export function pickQuote(list: Quote[], seed: string): Quote {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}
