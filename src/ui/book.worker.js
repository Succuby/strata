// Turns a downloaded plain-text book into a PDF without holding up the window.
import { makeBook } from '../engine/bookpdf.js';
const font = async (base, f) => new Uint8Array(await (await fetch(`${base}vendor/fonts/${f}`)).arrayBuffer());
onmessage = async ({ data: { text, info, base } }) => {
  try {
    const [regular, bold] = await Promise.all([font(base, 'DejaVuSerifCondensed.ttf'), font(base, 'DejaVuSerifCondensed-Bold.ttf')]);
    const pdf = await makeBook(text, info, { regular, bold }); postMessage({ pdf }, [pdf.buffer]);
  } catch (e) { postMessage({ error: e.message || String(e) }); }
};
