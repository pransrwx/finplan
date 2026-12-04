// Receipt scan: photo -> downscale -> offline OCR -> prefilled draft for the user to confirm. Never auto-saves.
import { h, sheet, progress, confirmSheet, toast } from './dom.js';
import { processImage } from '../images.js';
import { runOCR, OCR_DOWNLOAD_NOTE } from '../ocr.js';
import { extractReceipt } from '../receipt.js';
import { parseEntry } from '../parser.js';
import { app, getSetting, setSetting, parserContext, lastWalletId } from '../data.js';
import { today } from '../dates.js';
import { openTxEditor } from './forms.js';
import { logError } from '../errors.js';

export async function scanReceipt(file) {
  let img;
  try {
    img = await processImage(file);
  } catch (e) {
    logError('image', e);
    toast('Could not read that photo. Try again.', { kind: 'error' });
    return;
  }
  if (!getSetting('ocrNoteShown')) {
    const ok = await confirmSheet(OCR_DOWNLOAD_NOTE, { title: 'Scan receipts offline', okLabel: 'Continue' });
    if (!ok) return;
    await setSetting('ocrNoteShown', true);
  }
  const label = h('p', { text: 'Preparing' });
  let bar = progress(0, 'green', 'OCR progress');
  const wrap = h('div', { class: 'form' }, label, bar);
  const s = sheet({ title: 'Reading receipt', content: wrap });
  let result = null;
  try {
    result = await runOCR(new Blob([img.bytes], { type: img.mime }), (f, l) => {
      label.textContent = l;
      const nb = progress(Math.round(f * 100), 'green', 'OCR progress');
      bar.replaceWith(nb);
      bar = nb;
    });
  } catch (e) {
    logError('ocr', e);
  }
  s.close();
  const t = today();
  const draft = { type: 'expense', date: t, walletId: lastWalletId() || null, attachmentIds: [] };
  if (result) {
    const r = extractReceipt(result.text, t);
    if (r.amount) draft.amount = r.amount;
    if (r.merchant) draft.name = r.merchant;
    if (r.date) draft.date = r.date;
    if (r.merchant) {
      const p = parseEntry(r.merchant + ' 1', parserContext());
      if (p.categoryId && p.type !== 'income') draft.categoryId = p.categoryId;
    }
  } else toast('Could not read the receipt. Enter the details yourself.');
  openTxEditor(draft, { isNew: true, pendingImages: [img], ocr: result, title: 'Check receipt' });
  void app;
}
